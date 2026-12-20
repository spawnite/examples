import {
    createQuery,
    hashNumbers,
    measureLength,
    readEach,
    readGameSeconds,
    TransformTrait,
    type BotPoint,
    type CharacterBotTurn,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { isFightNear } from "./benchCoal";
import { EmberCarryTrait, EmberDropTrait } from "./embers";
import { readEncounterLantern } from "./siege";
import { emberDrop } from "./table";

//  The bench's ember takes, a measuring option off by default: with it, a
//  bench bot at a post or at the Pine walks to the landed ember drops near
//  it that the share picks, once no shade stands close, as a runner does,
//  and walks its pocket home to the lantern's light once full or once no
//  picked drop lies near. The room takes and banks them as it does a
//  player's. Without it no bot takes an ember, so drops lie until they go
//  and the bench's embers' step is a ceiling.

/** Metres from a bot within which it walks to a picked drop, an estimate:
 *  a night's drops land 4 to 8 m past its rim, so a defender at the post
 *  reaches every drop of its own night and few of a neighbour's. */
export const emberDetourRadius = 20;

/** Seconds a bot walks to one drop before it leaves it: a drop of a night
 *  it runs for no one, or one it cannot reach, never holds it. */
export const emberGiveUpSeconds = 10;

/** The share of landed ember drops the bench's bots take, from the bots'
 *  `BENCH_EMBER_TAKE`, a number from 0 to 1: 0, none, where it names none,
 *  so a bench row before the switch still compares. The bots read it in
 *  their own process, where a bot's hooks run. */
export function readBenchEmberTake(): number {
    const value =
        typeof process === "undefined"
            ? undefined
            : process.env.BENCH_EMBER_TAKE;
    if (value === undefined) return 0;
    const share = /^\d+(\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
    if (!(share >= 0 && share <= 1))
        throw new Error(
            `BENCH_EMBER_TAKE=${value} names no share of ember drops: give a number from 0 to 1, such as BENCH_EMBER_TAKE=0.5, or 0 for none.`,
        );
    return share;
}

/** Whether the share picks the drop at `x`, `z`: its spot to the
 *  decimetre, so every bot that sees the drop answers alike. */
export function isPickedEmber(x: number, z: number, share: number) {
    return hashNumbers(0xe3b, Math.round(x * 10), Math.round(z * 10)) < share;
}

/** One bot's ember walk: its character, the drop it walks to and the
 *  seconds it has walked to it, and the drops it left. */
interface EmberWalk {
    character: Entity | null;
    drop: Entity | null;
    walked: number;
    left: Set<Entity>;
}

//  Each bot's walk, by its player, by world: an entity is a number, so the
//  world is the weak key.
const walks = new WeakMap<World, Map<Entity, EmberWalk>>();

function readWalk(world: World, player: Entity): EmberWalk {
    let byBot = walks.get(world);
    if (!byBot) walks.set(world, (byBot = new Map()));
    let walk = byBot.get(player);
    if (!walk)
        byBot.set(
            player,
            (walk = {
                character: null,
                drop: null,
                walked: 0,
                left: new Set(),
            }),
        );
    return walk;
}

const drops = createQuery(EmberDropTrait, TransformTrait);

/** The nearest landed drop the share picks within `emberDetourRadius` of
 *  `feet` that `walk` has not left: none where no such drop lies. */
function findPickedDrop(
    world: World,
    feet: { x: number; z: number },
    walk: EmberWalk,
    share: number,
) {
    const now = readGameSeconds(world);
    let nearest: Entity | null = null;
    let nearestMetres = emberDetourRadius;
    readEach(world, drops, ([drop, { position }], entity) => {
        if (now < drop.landsAtSeconds || walk.left.has(entity)) return;
        const metres = measureLength(position.x - feet.x, position.z - feet.z);
        if (metres > nearestMetres) return;
        if (!isPickedEmber(position.x, position.z, share)) return;
        nearest = entity;
        nearestMetres = metres;
    });
    return nearest as Entity | null;
}

/** Beside the lantern of the night `siege` fought, where its light banks
 *  a pocket: none where the lantern is gone. */
function readBankPoint(siege: Entity | null): BotPoint | undefined {
    const lantern = siege && readEncounterLantern(siege);
    const at = lantern?.get(TransformTrait)?.position;
    return at && [at.x + 1.5, at.y, at.z];
}

/** Where a bench bot walks for embers on this move: home to its pocket's
 *  lantern once full, else to the nearest picked drop within
 *  `emberDetourRadius` once no shade stands close, else home where it
 *  carries any. None while the share is 0, while a shade is close with a
 *  pocket not full, or where it carries none and no picked drop lies
 *  near. It leaves a drop after `emberGiveUpSeconds` of moves spent
 *  walking to it. */
export function readEmberDestination(
    turn: CharacterBotTurn,
): BotPoint | undefined {
    const { world, player, character } = turn;
    const share = readBenchEmberTake();
    if (share === 0 || !player) return undefined;
    const feet = character.get(TransformTrait)?.position;
    if (!feet) return undefined;
    const carry = character.get(EmberCarryTrait);
    const carried = carry?.count ?? 0;
    if (carried >= emberDrop.carry) return readBankPoint(carry?.siege ?? null);
    const walk = readWalk(world, player);
    if (walk.character !== character) {
        walk.character = character;
        walk.drop = null;
    }
    for (const left of walk.left) if (!left.isAlive()) walk.left.delete(left);
    if (walk.drop && !walk.drop.isAlive()) walk.drop = null;
    if (walk.drop && walk.walked >= emberGiveUpSeconds) {
        walk.left.add(walk.drop);
        walk.drop = null;
    }
    if (isFightNear(world, feet)) return undefined;
    if (!walk.drop) {
        walk.drop = findPickedDrop(world, feet, walk, share);
        walk.walked = 0;
    }
    const goal = walk.drop?.get(TransformTrait)?.position;
    if (!goal)
        return carried > 0 ? readBankPoint(carry?.siege ?? null) : undefined;
    walk.walked += turn.moveSeconds;
    return [goal.x, goal.y, goal.z];
}
