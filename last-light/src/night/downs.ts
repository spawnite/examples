import {
    createQuery,
    DownedTrait,
    findCharacter,
    readEach,
    readGameSeconds,
    readPlayerId,
    readPlayers,
    measureLength,
    RespawningTrait,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { getUpSeconds, knockoutSeconds, revive } from "../deep/knockout";
import { isPineSiege } from "../pine/eventTrait";
import { readLanternLight } from "../lantern/lantern";
import { standAtPost } from "./returns";
import {
    endSiege,
    isInArenaHold,
    isSiegeEndStage,
    putOutFlame,
    readBaseFlame,
    readSealedAccounts,
    SiegeLoss,
    SiegeStage,
    SiegeTrait,
    spentFlame,
} from "./siege";
import { startGetUpGrace, sweepGetUpGraces } from "./grace";
import { arenaPastRim, soloGetUp } from "./table";

//  The home night's downs: a defender who goes down stays in the arena,
//  lying, until a teammate's touch or the wave's end gets them up, and
//  never bleeds out home while the night is fought. A solo defender gets
//  up by themselves once a night, with a grace on their health after it,
//  and the flame drains while they wait for it. The night is lost when
//  every defender in the room is down at once, a solo's one get-up still
//  to come excepted. The night's end, held, lost or at its dawn, stands
//  every defender still down beside its lantern, so nobody waits out a
//  knockout after it. The touch and the get-up clip are the knockout's.

/** Seconds left on a downed defender's wait under which the night moves
 *  it on again, so the knockout's bleed-out never stands them at home
 *  mid-night. */
const holdMarginSeconds = 30;

/** Metres from the lantern's post a defender down at the night's end
 *  stands, on the side it lay. */
const endStandMetres = 2;

const sieges = createQuery(SiegeTrait);

/** The game seconds each downed defender went down at, by world, the
 *  room's own. */
const downAt = new WeakMap<World, Map<Entity, number>>();
/** The drain's pulses each downed solo defender's wait has cost, by
 *  world, the room's own. */
const pulsesTaken = new WeakMap<World, Map<Entity, number>>();
/** The stage each home night stood in last step, by world. */
const lastStage = new WeakMap<World, Map<Entity, SiegeStage>>();

//  The defenders' characters of the siege walked, written in place.
const characters: Entity[] = [];

//  The room's players read once a step, on the first siege that needs
//  them, in room order, with each account's place in that order: a
//  sealed roster of a few accounts then finds its players without a walk
//  of the whole room for each night. Written in place.
const roomPlayers: PlayerEntity[] = [];
const roomAccounts: string[] = [];
let roomOrder = new Map<string, number>();
let isRoomRead = false;
//  Whether two players share an account, where the step walks the room
//  for each night as it reads every match.
let isRoomShared = false;
//  A roster's places in room order, written in place.
const rosterOrder: number[] = [];

/** Tends every home night's downed defenders, after the sieges' step:
 *  holds their wait, gets a solo up once, gets everyone up as a wave
 *  ends but the last, and beside the lantern as the night ends, and loses
 *  the night when every defender is down at once. */
export function tendNightDowns(step: AuthoritativeStep) {
    const world = step.world;
    const now = readGameSeconds(step);
    let downs = downAt.get(world);
    if (!downs) {
        downs = new Map();
        downAt.set(world, downs);
    }
    let pulses = pulsesTaken.get(world);
    if (!pulses) {
        pulses = new Map();
        pulsesTaken.set(world, pulses);
    }
    let stages = lastStage.get(world);
    if (!stages) {
        stages = new Map();
        lastStage.set(world, stages);
    }
    isRoomRead = false;
    sweepGetUpGraces(world);
    for (const character of downs.keys())
        if (!character.isAlive() || !character.has(DownedTrait)) {
            downs.delete(character);
            pulses.delete(character);
        }
    for (const siege of stages.keys())
        if (!siege.isAlive()) stages.delete(siege);
    readEach(world, sieges, ([record], siege) => {
        if (isPineSiege(siege)) return;
        const was = stages.get(siege);
        stages.set(siege, record.stage);
        const isFought =
            record.stage === SiegeStage.Wave || record.stage === SiegeStage.Gap;
        const isEnded =
            isSiegeEndStage(record.stage) &&
            (was === undefined || !isSiegeEndStage(was));
        if (!isFought && !isEnded) return;
        const accounts = readSealedAccounts(siege);
        gatherCharacters(world, siege, accounts);
        //  The settle after the last wave keeps the downed down, their
        //  waits held, so the night's end stands them up at its lantern.
        if (
            record.stage === SiegeStage.Gap &&
            record.waves > 0 &&
            record.wave >= record.waves
        ) {
            for (const character of characters)
                if (character.has(DownedTrait)) holdWait(step, character, now);
            return;
        }
        //  The night's end gets everyone up at its lantern, and a wave's
        //  end where they lie.
        if (record.stage === SiegeStage.Gap || isEnded) {
            standUp(step, record.lantern, isEnded);
            return;
        }
        let down = 0;
        let isGetUpDue = false;
        let isFlameOut = false;
        for (const character of characters) {
            if (!character.has(DownedTrait)) continue;
            down++;
            if (!downs.has(character)) downs.set(character, now);
            holdWait(step, character, now);
            const isSolo = accounts.length === 1;
            if (!isSolo || record.isGetUpSpent) continue;
            isGetUpDue = true;
            const downSeconds = now - (downs.get(character) ?? now);
            if (downSeconds < soloGetUp.seconds) {
                isFlameOut = drainWhileDown(
                    step,
                    siege,
                    character,
                    downSeconds,
                    pulses,
                );
                if (isFlameOut) break;
                continue;
            }
            revive(step, character, character);
            //  Its grace runs through the get-up's clip, which takes no
            //  move, and on past its end.
            startGetUpGrace(
                step,
                character,
                getUpSeconds + soloGetUp.graceAfterClipSeconds,
            );
            downs.delete(character);
            pulses.delete(character);
            down--;
            const latest = siege.get(SiegeTrait);
            if (latest)
                setTrait(step, siege, SiegeTrait, {
                    ...latest,
                    isGetUpSpent: true,
                });
        }
        //  The drain put the flame out: lost to the flame, and up in the
        //  same step, as a loss to the downs is.
        if (isFlameOut) {
            stages.set(siege, SiegeStage.Lost);
            standUp(step, record.lantern, true);
            return;
        }
        if (
            characters.length > 0 &&
            down === characters.length &&
            !isGetUpDue
        ) {
            const latest = siege.get(SiegeTrait);
            if (latest)
                setTrait(step, siege, SiegeTrait, {
                    ...latest,
                    lostTo: SiegeLoss.Downs,
                });
            endSiege(step, siege, SiegeStage.Lost);
            //  Up in the step that loses it: a ring, a stall or a dawn in
            //  the next could take the night away before its end is seen.
            stages.set(siege, SiegeStage.Lost);
            standUp(step, record.lantern, true);
        }
    });
}

/** Drains `siege`'s flame for each pulse `character`'s wait of
 *  `downSeconds` has reached since the last, a share of the base flame
 *  each, so a boost's flame takes the same pulses. Answers whether it put
 *  the flame out, through the night's own loss to the flame. */
function drainWhileDown(
    step: AuthoritativeStep,
    siege: Entity,
    character: Entity,
    downSeconds: number,
    pulses: Map<Entity, number>,
) {
    //  A tick's float may land a hair under the pulse's second.
    const due = Math.floor(downSeconds / soloGetUp.drainEverySeconds + 1e-6);
    const taken = pulses.get(character) ?? 0;
    if (due <= taken) return false;
    pulses.set(character, due);
    const record = siege.get(SiegeTrait);
    if (!record) return false;
    const left =
        record.flame -
        (due - taken) * soloGetUp.drainShare * readBaseFlame(record);
    if (left <= spentFlame * record.fullFlame) {
        putOutFlame(step, siege, {});
        return true;
    }
    setTrait(step, siege, SiegeTrait, { ...record, flame: left });
    return false;
}

/** Gets every downed character of the night walked up, beside `lantern`
 *  where the night `isEnded`, and where it lies otherwise. */
function standUp(
    step: AuthoritativeStep,
    lantern: Entity | null,
    isEnded: boolean,
) {
    for (const character of characters) {
        if (!character.has(DownedTrait)) continue;
        if (isEnded) standAtLantern(step, character, lantern);
        revive(step, character, character);
    }
}

/** Reads into `characters` the characters of `accounts` in the room
 *  that `siege`'s arena holds: one far outside it, as stood at home by a
 *  respawn, neither keeps the night from its loss nor waits on it. */
function gatherCharacters(
    world: World,
    siege: Entity,
    accounts: readonly string[],
) {
    characters.length = 0;
    if (!isRoomRead) readRoom(world);
    if (isRoomShared) {
        for (let index = 0; index < roomPlayers.length; index++)
            if (accounts.includes(roomAccounts[index]))
                keepCharacter(world, siege, roomPlayers[index]);
        return;
    }
    //  The roster's players in room order, each once.
    rosterOrder.length = 0;
    for (const account of accounts) {
        const order = roomOrder.get(account);
        if (order === undefined) continue;
        let index = rosterOrder.length;
        while (index > 0 && rosterOrder[index - 1] > order) index--;
        if (index > 0 && rosterOrder[index - 1] === order) continue;
        for (let at = rosterOrder.length; at > index; at--)
            rosterOrder[at] = rosterOrder[at - 1];
        rosterOrder[index] = order;
    }
    for (const order of rosterOrder)
        keepCharacter(world, siege, roomPlayers[order]);
}

/** Keeps `player`'s character in `characters` where `siege`'s arena holds
 *  it. */
function keepCharacter(world: World, siege: Entity, player: PlayerEntity) {
    const character = findCharacter(world, player);
    if (character && isInArenaHold(world, siege, character))
        characters.push(character);
}

/** Reads the room's players and their accounts, in room order. */
function readRoom(world: World) {
    isRoomRead = true;
    isRoomShared = false;
    roomPlayers.length = 0;
    roomAccounts.length = 0;
    roomOrder = new Map();
    for (const player of readPlayers(world)) {
        const account = readPlayerId(player);
        if (roomOrder.has(account)) isRoomShared = true;
        else roomOrder.set(account, roomPlayers.length);
        roomPlayers.push(player);
        roomAccounts.push(account);
    }
}

/** Moves `character`'s knockout wait on once it runs low, so it lies in
 *  the arena until the night gets it up. */
function holdWait(step: AuthoritativeStep, character: Entity, now: number) {
    const waiting = character.get(RespawningTrait);
    if (!waiting || waiting.respawnAtSeconds - now > holdMarginSeconds) return;
    setTrait(step, character, RespawningTrait, {
        ...waiting,
        respawnAtSeconds: now + knockoutSeconds,
    });
}

/** Stands `character` `endStandMetres` from `lantern`'s post, on the side
 *  it lay, or where it lies with no clear ground there. */
function standAtLantern(
    step: AuthoritativeStep,
    character: Entity,
    lantern: Entity | null,
) {
    const post = lantern?.get(TransformTrait)?.position;
    const feet = character.get(TransformTrait)?.position;
    if (!post || !feet) return;
    const away = measureLength(feet.x - post.x, feet.z - post.z);
    const outX = away > 0 ? (feet.x - post.x) / away : 1;
    const outZ = away > 0 ? (feet.z - post.z) / away : 0;
    const x = post.x + outX * endStandMetres;
    const z = post.z + outZ * endStandMetres;
    const light = lantern && readLanternLight(step, lantern);
    //  Where nothing is clear this tick, it gets up where it lay.
    if (light)
        standAtPost(step, character, {
            x: post.x,
            z: post.z,
            wall: light.radius + arenaPastRim,
            isRising: false,
            from: { x, z },
        });
}
