// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
    addOrSetTrait,
    DamageRefusedEvent,
    destroy,
    findCharacter,
    HealthTrait,
    isHitSpared,
    launchProjectile,
    readGameSeconds,
    readInstigator,
    readTickRate,
    requireAuthority,
    setTrait,
    spawn,
    TargetableTrait,
    teleport,
    editTrait,
    teleportActor,
    TransformTrait,
    readControlled,
    readPlayerId,
    type Authority,
    type Entity,
    type WeaponSettings,
    WeaponKind,
} from "@spawnite/engine/core";
import {
    addPlayer,
    readHeldEvents,
    removePlayer,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
    WorldRole,
} from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../../src/game";
import { gameValley } from "../../src/lantern/valley";
import { readGroundHeight } from "../../src/night/ground";
import { RosterRefusal } from "../../src/night/roster";
import { createShadeTraits, ShadeKind } from "../../src/night/shades";
import {
    createSiegeShadeTrait,
    SealedRosterTrait,
    SiegeStage,
    SiegeTrait,
    spawnSealedRoster,
} from "../../src/night/siege";
import { PineEventTrait } from "../../src/pine/eventTrait";
import { isInPineFight, keepPineFighters } from "../../src/pine/reach";
import { isInPineDark, pineDarkRadius } from "../../src/pine/rules";
import { openNight, type NightOptions, type NightScene } from "./scene";

//  The roster's rule as the game's hit rule, in a room: a slow round Ann
//  fires down an empty lane meets a called night's creature that walks into
//  it afterwards, and the rule is asked there, at each step of its flight.
//  The meadow is flat and clear to 20 m down +z. Noon, so no watcher
//  gathers.

const noon = 300;

/** A shade's 30 health, three of the slow round's 10-a-hit shots. */
const shadeHealth = 30;

/** A round slow enough to be in flight as a creature walks into it, as a
 *  creator's projectile weapon would be. */
const slowRound: WeaponSettings = {
    kind: WeaponKind.Projectile,
    damage: 10,
    range: 60,
    speed: 50,
    shotsPerSecond: 1,
    automatic: false,
    autoFire: false,
};

interface LaneOptions {
    accounts: string[];
    map?: NightOptions["map"];
}

/** A night at noon run as a room's world, Ann's character at the origin
 *  facing +z, and a siege 6 m down +z whose sealed roster
 *  is `accounts`; `seal` writes the roster again. */
async function openLane({ accounts, map }: LaneOptions) {
    const night = await openNight({
        second: noon,
        lanterns: [[80, 80]],
        role: WorldRole.Room,
        map,
    });
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(0, 0, 0),
        facing: Math.PI,
        health: HealthTrait.schema,
    });
    const ann = addPlayer(night.world, {
        name: "ann",
        account: "ann",
        controlled: character,
    });
    const authority = requireAuthority(night.world);
    const siege = spawnSiege(authority, [0, 0, 6], accounts);
    const seal = (sealed: string[]) => sealSiege(authority, siege, sealed);
    night.step(1 / 30);
    return { night, ann, character, siege, seal };
}

/** A siege's record at `position`, its roster sealed as `accounts` on an
 *  entity every page holds, as `callSiege` spawns the two. */
function spawnSiege(
    authority: Authority,
    position: [number, number, number],
    accounts: string[],
) {
    const sealedRoster = spawnSealedRoster(authority, accounts);
    return spawn(authority, {
        position,
        traits: [SiegeTrait({ sealedRoster })],
    });
}

/** The traits that make a still shade with a shade's health, come for
 *  `siege` where one is given. */
function createStandTraits(siege?: Entity) {
    return [
        ...createShadeTraits(ShadeKind.Shade, null),
        HealthTrait({ current: shadeHealth, maximum: shadeHealth }),
        TargetableTrait,
        ...(siege ? [createSiegeShadeTrait(siege, 0)] : []),
    ];
}

/** Seals `siege`'s roster again as `accounts`. */
function sealSiege(authority: Authority, siege: Entity, accounts: string[]) {
    const sealedRoster = siege.get(SiegeTrait)?.sealedRoster;
    if (!sealedRoster) throw new Error("The siege has no sealed roster.");
    setTrait(authority, sealedRoster, SealedRosterTrait, { accounts });
}

/** Metres down +z past the page's interest edge: the game's 60 m radius
 *  and the edge a page lets an entity go at. */
const pastInterest = 150;

/** A still shade at `x`, `z`, come for `siege` where one is given. */
function standShade(night: NightScene, x: number, z: number, siege?: Entity) {
    const shade = spawn(requireAuthority(night.world), {
        position: [x, readGroundHeight(night.world, x, z), z],
        traits: createStandTraits(siege),
    });
    night.step(1 / 30);
    return shade;
}

interface LanePlacement {
    entity: Entity;
    x: number;
    z: number;
    y?: number;
}

/** Moves `entity`'s feet to `x`, `z`, on the ground where no height is given. */
function standAt(
    night: NightScene,
    { entity, x, z, y = readGroundHeight(night.world, x, z) }: LanePlacement,
) {
    const authority = requireAuthority(night.world);
    editTrait(authority, entity, TransformTrait).position.set(x, y, z);
    teleportActor(authority, entity);
}

interface LaneShot {
    character: Entity;
    origin?: Vector3;
}

/** Fires Ann's slow round down +z at a shade's body height, as the room's
 *  judge launches one it accepted. */
function fireRound(night: NightScene, { character, origin }: LaneShot) {
    return launchProjectile(requireAuthority(night.world), {
        origin:
            origin ??
            new Vector3(0, readGroundHeight(night.world, 0, 1) + 0.8, 1),
        direction: new Vector3(0, 0, 1),
        weapon: slowRound,
        weaponName: "slow-round",
        shooter: character,
    });
}

/** Steps the room a tick at a time until `round` is gone, at most two
 *  seconds; answers each reason a hit on `walker` was refused for. */
function flyOut(night: NightScene, round: Entity, walker: Entity) {
    const refused: string[] = [];
    const tickSeconds = 1 / readTickRate(night.world);
    for (let tick = 0; tick < 2 / tickSeconds && round.isAlive(); tick++) {
        night.step(tickSeconds);
        for (const { reason } of readHeldEvents(
            night.world,
            DamageRefusedEvent,
            { entity: walker },
        ))
            refused.push(reason);
    }
    expect(round.isAlive()).toBe(false);
    return [...new Set(refused)];
}

/** Ann's round down the empty lane, then a shade come for `siege` walking
 *  into it 10 m down as it flies, an unsieged shade standing 16 m down
 *  behind; `beforeWalk` runs as the round leaves. Answers each shade's
 *  health after and why a hit on the walker was refused. */
async function shootTheWalkIn(
    accounts: string[],
    beforeWalk?: (lane: Awaited<ReturnType<typeof openLane>>) => void,
) {
    const lane = await openLane({ accounts });
    const { night, character, siege } = lane;
    //  Off the lane as the round leaves: nothing stands in its path.
    const walker = standShade(night, 4, 10, siege);
    const behind = standShade(night, 0, 16);
    const round = fireRound(night, { character });
    night.step(1 / 30);
    beforeWalk?.(lane);
    standAt(night, { entity: walker, x: 0, z: 10 });
    const refused = flyOut(night, round, walker);
    return {
        walker: walker.get(HealthTrait)?.current,
        behind: behind.get(HealthTrait)?.current,
        refused,
    };
}

describe("the roster's rule on a hit", () => {
    it("does nothing to a called night's creature that walks into a round fired by a player off its roster, the round ending on it", async () => {
        expect(await shootTheWalkIn(["bo"])).toEqual({
            walker: shadeHealth,
            behind: shadeHealth,
            refused: [RosterRefusal.OffRoster],
        });
    });

    it("lets a defender's round hit a creature of the defender's night that walks into it", async () => {
        const hit = await shootTheWalkIn(["bo", "ann"]);
        expect(hit).toEqual({
            walker: expect.any(Number),
            behind: shadeHealth,
            refused: [],
        });
        //  A body hit or the spark's, as the round meets the common at its
        //  scale.
        expect(hit.walker).toBeLessThan(shadeHealth);
    });

    it("lets a round land whose shooter left the room before it did, as it cannot tell a defender's from an outsider's", async () => {
        const hit = await shootTheWalkIn(["bo"], ({ night, ann }) =>
            removePlayer(night.world, ann),
        );
        expect(hit).toEqual({
            walker: expect.any(Number),
            behind: shadeHealth,
            refused: [],
        });
        expect(hit.walker).toBeLessThan(shadeHealth);
    });

    it("judges rounds in a live Pine fight by where the shooter stands and through the stay", async () => {
        const { night, character, siege } = await openLane({
            accounts: [],
            map: "forest-edge",
        });
        const writer = requireAuthority(night.world);
        const startedAtSeconds = readGameSeconds(night.world);
        addOrSetTrait(writer, siege, PineEventTrait, {
            ...PineEventTrait.schema,
            firstWaveAtSeconds: startedAtSeconds,
            deadlineAtSeconds: startedAtSeconds + 60,
        });
        setTrait(writer, siege, SiegeTrait, { stage: SiegeStage.Wave });

        const { x, z } = gameValley.pine;
        const rim = z - pineDarkRadius;
        const targetZ = rim + 8;
        //  Put the lane above the terrain so the rounds only meet its shades.
        const laneY = readGroundHeight(night.world, x, targetZ) + 30;
        const placeShooter = (atZ: number, isFighting: boolean) => {
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => {
                    teleport(step, character, {
                        position: { x, y: laneY, z: atZ },
                    });
                    keepPineFighters(step, siege);
                },
            );
            expect(character.get(TransformTrait)?.position.z).toBeCloseTo(atZ);
            expect(isInPineFight(siege, character)).toBe(isFighting);
        };
        const behind = standShade(night, x, rim + 14);
        standAt(night, { entity: behind, x, z: rim + 14, y: laneY });
        const fire = () => {
            //  The room can retain a refusal until it sends a delta.
            //  Use a fresh target, so each shot sees only its own events.
            const walker = standShade(night, x + 4, targetZ, siege);
            standAt(night, { entity: walker, x: x + 4, z: targetZ, y: laneY });
            const feet = character.get(TransformTrait)?.position;
            if (!feet) throw new Error("The shooter has no position.");
            const origin = new Vector3(feet.x, laneY + 0.8, feet.z + 1);
            const round = fireRound(night, { character, origin });
            night.step(1 / 30);
            standAt(night, { entity: walker, x, z: targetZ, y: laneY });
            const refused = flyOut(night, round, walker);
            const health = walker.get(HealthTrait)?.current;
            destroy(writer, walker);
            return { refused, health };
        };

        expect(isInPineDark(x, rim - 1)).toBe(false);
        const refused = {
            refused: [RosterRefusal.OutsidePineFight],
            health: shadeHealth,
        };
        placeShooter(rim - 1, false);
        expect(fire()).toEqual(refused);

        placeShooter(rim + 1, true);
        const inside = fire();
        expect(inside.refused).toEqual([]);
        expect(inside.health).toBeLessThan(shadeHealth);

        placeShooter(rim - 1, true);
        const stayed = fire();
        expect(stayed.refused).toEqual([]);
        expect(stayed.health).toBeLessThan(shadeHealth);

        night.step(5.1);
        placeShooter(rim - 1, false);
        expect(fire()).toEqual(refused);
        expect(behind.get(HealthTrait)?.current).toBe(shadeHealth);
    });

    it("answers on the shooter's page as the room does, so aim assist pulls toward a creature only where the shot lands", async () => {
        const { night, ann, character, siege, seal } = await openLane({
            accounts: ["bo"],
        });
        const sieged = standShade(night, 0, 10, siege);
        const unsieged = standShade(night, 3, 10);
        const page = await night.joinPage({ player: ann });
        page.receive();
        const pageCharacter =
            page.player && findCharacter(page.world, page.player);
        const pageSieged = page.findPageEntity(sieged);
        const pageUnsieged = page.findPageEntity(unsieged);
        if (!pageCharacter || !pageSieged || !pageUnsieged)
            throw new Error("Ann's page holds no copy of the lane.");
        /** Whether the room and the page each spare Ann's hit on the shade. */
        const readSpared = () => ({
            room: [sieged, unsieged].map((target) =>
                isHitSpared(night.world, target, {
                    instigator: readInstigator(night.world, character),
                }),
            ),
            page: [pageSieged, pageUnsieged].map((target) =>
                isHitSpared(page.world, target, {
                    instigator: readInstigator(page.world, pageCharacter),
                }),
            ),
        });
        expect(readSpared()).toEqual({
            room: [true, false],
            page: [true, false],
        });
        seal(["bo", "ann"]);
        night.step(1 / 30);
        page.receive();
        expect(readSpared()).toEqual({
            room: [false, false],
            page: [false, false],
        });
    });
});

describe("the roster's rule on a page in a room", () => {
    let room: TestRoom | undefined;
    afterEach(async () => {
        await room?.close();
        room = undefined;
    });

    it.each([
        { case: "refuses", isDefender: false },
        { case: "lands", isDefender: true },
    ])(
        "$case a hit on Ann's page as the room does, for a creature whose siege stands past the page's interest",
        async ({ isDefender }) => {
            const opened = await startTestRoom({ game });
            room = opened;
            const ann = await opened.joinPage({ name: "Ann" });
            const [character] = readControlled(opened.world, ann.player);
            const feet = character?.get(TransformTrait)?.position;
            if (!character || !feet) throw new Error("Ann has no character.");
            const account = readPlayerId(ann.player);
            const { siege, creature } = await opened.runAuthoritativeSystem(
                (step) => {
                    const placed = spawnSiege(
                        step,
                        [feet.x, feet.y, feet.z + pastInterest],
                        isDefender ? ["bo", account] : ["bo"],
                    );
                    return {
                        siege: placed,
                        creature: spawn(step, {
                            position: [feet.x, feet.y, feet.z + 10],
                            traits: createStandTraits(placed),
                        }),
                    };
                },
            );
            await opened.playUntil(() => ann.findPageEntity(creature) !== null);
            await opened.play(0.5);
            expect(ann.findPageEntity(siege)).toBeNull();
            const pageCreature = ann.findPageEntity(creature);
            const pageCharacter = ann.findPageEntity(character);
            if (!pageCreature || !pageCharacter)
                throw new Error("Ann's page holds no copy of the creature.");
            expect({
                room: isHitSpared(opened.world, creature, {
                    instigator: readInstigator(opened.world, character),
                }),
                page: isHitSpared(ann.world, pageCreature, {
                    instigator: readInstigator(ann.world, pageCharacter),
                }),
            }).toEqual({ room: !isDefender, page: !isDefender });
        },
    );
});
