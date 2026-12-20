// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    box,
    ChaseTrait,
    DamagedEvent,
    dealDamage,
    definePrefab,
    DiedEvent,
    DownedTrait,
    launchProjectile,
    HealthTrait,
    readGameSeconds,
    readGameSecondsAfter,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    TargetableTrait,
    teleport,
    TransformTrait,
    WeaponKind,
    type Entity,
    type WeaponSettings,
} from "@spawnite/engine/core";
import { AbilityKind, CastingTrait } from "@spawnite/engine/abilities";
import {
    addPlayer,
    pressInteract,
    readHeldEvents,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { Material } from "../../src/gathering/resources";
import { readCargoBags } from "../../src/pvp/cargo";
import { PineReceiptTrait } from "../../src/pine/receipt";
import { BoardTallyTrait } from "../../src/board/tally";
import { BoardColumn } from "../../src/board/rules";
import { BoardRankingTrait } from "../../src/board/traits";
import { activityWindowSeconds } from "../../src/night/activity";
import { dawnSeconds, daySeconds } from "../../src/night/clock";
import { EmberDropTrait } from "../../src/night/embers";
import { readGroundHeight } from "../../src/night/ground";
import {
    createSiegeShadeTrait,
    destroySiege,
    noteActive,
    SiegeLoss,
    SiegeRosterTrait,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import {
    createShadeTraits,
    ShadeKind,
    ShadeNoticeTrait,
    ShadeTrait,
} from "../../src/night/shades";
import { wardenBodyRadius } from "../../src/creatures/kindScales";
import { keeperCapsule } from "../../src/movement/keeperBody";
import { pineBossSlam } from "../../src/night/claw";
import { gameValley } from "../../src/lantern/valley";
import { WeaponId } from "../../src/weapons/arms";
import { PineFallTrait } from "../../src/pine/fight";
import { sustainedFire } from "../../src/weapons/sustainedFire";
import {
    hasWindow,
    markWindow,
    PineEnd,
    pineWard,
    pineWaves,
} from "../../src/pine/rules";
import {
    pineBossBetween,
    pineBossBlow,
    pineBossFloor,
    pineBossHold,
    pineBossStrike,
    pineStaggerSeconds,
    readBossBite,
    readStaggerNeed,
    wrapRadians,
} from "../../src/pine/bossRules";
import {
    PineBellTrait,
    PinePostTrait,
    readPostSpot,
} from "../../src/pine/bell";
import {
    isBossKneeling,
    PineBossTrait,
    PineBossTurnTrait,
    PineEndedEvent,
    PineEventTrait,
} from "../../src/pine/eventTrait";
import {
    findPineSiege,
    readPineCounted,
    readRoadBearing,
} from "../../src/pine/event";
import {
    endWardenTurn,
    measureWardenTurn,
    readBearing,
    readYaw,
} from "../../src/pine/between";
import {
    findPineBoss,
    kneelPineBoss,
    PineBossPlanTrait,
    pineBossKind,
} from "../../src/pine/boss";
import { ShadeFlinchTrait, ShadeHitTrait } from "../../src/creatures/flinch";
import { HitSide } from "../../src/creatures/shadeHits";
import { CreatureZone } from "../../src/weapons/cores";
import { readBossAtSeconds } from "../../src/pine/settle";
import { openNight, type NightScene } from "../night/scene";

// The Warden at the Pine on the forest edge. It rises after the third
// wave for the last round's two waves, strikes the tree after a wind-up
// the crowd's head hits can stop, kneels through the last wave where the
// gap's fire meets its need, slams defenders, and never falls to fire.
// Fixtures can clear a stage to reach the Warden quickly.

const openPine = () =>
    openNight({
        second: dawnSeconds + daySeconds + 1,
        lanterns: [],
        pine: true,
        map: "forest-edge",
    });

/** A player whose character stands `x`, `z` from the Pine's post. */
function joinPlayer(night: NightScene, name: string, x: number, z = 0) {
    const spot = readPostSpot(night.world);
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(spot.x + x, spot.y, spot.z + z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
    return { player, character };
}

const requireSiege = (night: NightScene) => {
    const siege = findPineSiege(night.world);
    if (!siege) throw new Error("No Pine's event.");
    return siege;
};

/** Runs `write` as the room's step. */
const runStep = (
    night: NightScene,
    write: Parameters<typeof runAuthoritativeSystemForTest>[1],
) =>
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        write,
    );

/** Rings the rested bell with `names` in the plaza, and skips the gather. */
function ringAndGather(night: NightScene, names = ["ada"]) {
    const players = names.map((name, index) =>
        joinPlayer(night, name, index * 1.5, 1),
    );
    const post = night.world.queryFirst(PinePostTrait);
    const bell = post?.get(PineBellTrait);
    if (!post || !bell) throw new Error("No post.");
    const now = readUnixSeconds(night.world);
    setTrait(requireAuthority(night.world), post, PineBellTrait, {
        ...bell,
        restEndsAtSeconds: now,
    });
    setTrait(requireAuthority(night.world), post, PinePostTrait, {
        restEndsAtSeconds: now,
    });
    night.step(1 / 60);
    pressInteract(night.world, players[0].character, post);
    night.step(1 / 60);
    night.step(1 / 60);
    skipStage(night);
    return players;
}

/** Brings the siege's stage end to now, so its next step moves on. */
function skipStage(night: NightScene) {
    const siege = requireSiege(night);
    const record = siege.get(SiegeTrait);
    if (!record) throw new Error("No siege.");
    setTrait(requireAuthority(night.world), siege, SiegeTrait, {
        ...record,
        stageEndAtSeconds: readGameSeconds(night.world),
    });
    night.step(1 / 60);
}

/** Takes away every creature of the wave but the boss, its window
 *  closed. */
function clearAllButBoss(night: NightScene) {
    const siege = requireSiege(night);
    const pine = siege.get(PineEventTrait);
    if (!pine) throw new Error("No event.");
    const authority = requireAuthority(night.world);
    setTrait(authority, siege, PineEventTrait, {
        ...pine,
        spawnEndsAtSeconds: readGameSeconds(night.world),
    });
    for (const creature of night.world.query(SiegeShadeTrait))
        if (!creature.has(PineBossTrait))
            dealDamage(authority, creature, { amount: 100_000 });
    night.step(1 / 60);
}

/** Clears all three stages, leaving the Warden's arrival to the room. */
function callBossThroughStages(night: NightScene) {
    for (let wave = 0; wave < 3; wave++) {
        const siege = requireSiege(night);
        const before = siege.get(SiegeTrait)?.wave;
        for (let tick = 0; tick < 200; tick++) {
            clearAllButBoss(night);
            const record = siege.get(SiegeTrait);
            if (
                record?.stage !== SiegeStage.Wave ||
                record.wave !== before ||
                siege.get(PineBossPlanTrait)?.isDue
            )
                break;
        }
        if (wave < 2) skipStage(night);
    }
}

function reachBoss(night: NightScene) {
    callBossThroughStages(night);
    for (let tick = 0; tick < 100 && !findPineBoss(night.world); tick++)
        night.step(0.1);
    const boss = findPineBoss(night.world);
    if (!boss) throw new Error("The boss never came out.");
    return boss;
}

/** Opens the last round's next wave from its gap, its creatures held
 *  back, so only the Warden and what a test places act. Answers the
 *  wave. */
function openLastWave(night: NightScene) {
    skipStage(night);
    const siege = requireSiege(night);
    const record = siege.get(SiegeTrait);
    if (record?.stage !== SiegeStage.Wave)
        throw new Error("No last wave opened.");
    setTrait(requireAuthority(night.world), siege, SiegeTrait, {
        ...record,
        spawnAtSeconds: readGameSeconds(night.world) + 10_000,
    });
    return record.wave;
}

/** Fells the running wave: nothing more to come, and every creature but
 *  the Warden killed. */
function fellWave(night: NightScene) {
    const siege = requireSiege(night);
    for (let tick = 0; tick < 200; tick++) {
        clearAllButBoss(night);
        if (
            siege.get(SiegeTrait)?.stage !== SiegeStage.Wave ||
            siege.get(PineEventTrait)?.end !== ""
        )
            return;
    }
    throw new Error("The wave never fell.");
}

/** Takes the event to its last wave, the Warden standing, its creatures
 *  held back. */
function reachLastWave(night: NightScene) {
    const boss = reachBoss(night);
    openLastWave(night);
    fellWave(night);
    openLastWave(night);
    return boss;
}

/** A creature of the running wave with `hp` health, the one its fall
 *  waits on, the wave's window closed so nothing more comes. */
function placeLast(night: NightScene, hp = 1) {
    const last = placeAdd(night, { across: 14, hp });
    const siege = requireSiege(night);
    const pine = siege.get(PineEventTrait);
    if (!pine) throw new Error("No event.");
    setTrait(requireAuthority(night.world), siege, PineEventTrait, {
        ...pine,
        spawnEndsAtSeconds: readGameSeconds(night.world),
    });
    night.step(1 / 60);
    return last;
}

/** A head hit on `boss` of `base` damage before the head's 2x. */
const headHit = (
    night: NightScene,
    boss: Entity,
    base: number,
    source: Entity | null = null,
) =>
    dealDamage(requireAuthority(night.world), boss, {
        amount: 2 * base,
        baseAmount: base,
        appliedZoneScale: 2,
        zone: CreatureZone.Core,
        source,
    });

/** A body hit on `boss` of `amount` damage. */
const bodyHit = (
    night: NightScene,
    boss: Entity,
    amount: number,
    source: Entity | null = null,
) => dealDamage(requireAuthority(night.world), boss, { amount, source });

/** Whether `boss` winds up a strike on its tree now. */
const isWindingUpNow = (night: NightScene, boss: Entity) =>
    (boss.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1) >
    readGameSeconds(night.world);

/** Steps until `boss` winds up a strike, and answers when it began. */
function untilWindUp(night: NightScene, boss: Entity) {
    for (let tick = 0; tick < 20 * 60; tick++) {
        if (isWindingUpNow(night, boss)) return readGameSeconds(night.world);
        night.step(1 / 60);
    }
    throw new Error("The Warden never wound up.");
}

/** The players the event counts now. */
const readPineCountedNow = (night: NightScene) => {
    let counted = 0;
    runStep(night, (step) => {
        counted = readPineCounted(step, requireSiege(night)).length;
    });
    return counted;
};

/** Marks `account` active in the event's current window. */
const markActive = (night: NightScene, account: string) =>
    runStep(night, (step) => noteActive(step, requireSiege(night), account));

const health = (entity: Entity) => entity.get(HealthTrait);

/** Holds `boss` to its death on the win's own step: at no health and still
 *  in the world, which the engine's reap then takes and every page plays. */
function expectFall(night: NightScene, boss: Entity) {
    expect(boss.isAlive()).toBe(true);
    expect(health(boss)?.current).toBe(0);
    night.step(1 / 60);
    expect(
        readHeldEvents(night.world, DiedEvent).length +
            Number(boss.isAlive() && boss.has(DownedTrait)),
    ).toBeGreaterThan(0);
    night.step(1);
    expect(findPineBoss(night.world)).toBeUndefined();
}

/** A slow round in flight, 10 a hit, so a shot lands in the hit phase of
 *  the step after it leaves, as a late hit at a deadline does. */
const lateShot: WeaponSettings = {
    kind: WeaponKind.Projectile,
    damage: 10,
    range: 60,
    speed: 50,
    shotsPerSecond: 1,
    automatic: false,
    autoFire: false,
};
const lateShotName = "late-shot";

function shootAt(
    night: NightScene,
    shooter: Entity,
    target: Entity,
    distance = 1.45,
) {
    const feet = target.get(TransformTrait)?.position;
    if (!feet) throw new Error("The target stands nowhere.");
    launchProjectile(requireAuthority(night.world), {
        origin: new Vector3(feet.x - distance, feet.y + 1.4, feet.z),
        direction: new Vector3(1, 0, 0),
        weapon: lateShot,
        weaponName: lateShotName,
        shooter,
    });
}

function placeCreature(
    night: NightScene,
    entity: Entity,
    x: number,
    z: number,
) {
    teleport(requireAuthority(night.world), entity, {
        position: { x, y: readGroundHeight(night.world, x, z), z },
    });
}

function placeAdd(
    night: NightScene,
    {
        across,
        hp,
        isRunner = false,
    }: { across: number; hp: number; isRunner?: boolean },
) {
    const authority = requireAuthority(night.world);
    const siege = requireSiege(night);
    const kind = isRunner ? ShadeKind.Shade : ShadeKind.Breaker;
    const post = siege.get(SiegeTrait)?.lantern ?? null;
    const { x, z } = gameValley.pine;
    const atX = x + (isRunner ? 6 : 12);
    const atZ = z + across;
    return spawn(authority, {
        position: [atX, readGroundHeight(night.world, atX, atZ), atZ],
        traits: [
            ...createShadeTraits(kind, post, 1, { isRunner }),
            createSiegeShadeTrait(siege, 0, isRunner),
            HealthTrait({ current: hp, maximum: hp }),
            TargetableTrait,
            ...(isRunner ? [ChaseTrait({ target: siege })] : []),
        ],
    });
}

function standAwayFromTree(night: NightScene, character: Entity) {
    const tree = gameValley.pine;
    const x = tree.x + 28;
    const z = tree.z;
    runStep(night, (step) =>
        teleport(step, character, {
            position: { x, y: readGroundHeight(night.world, x, z), z },
        }),
    );
}

it("plants one runner when two reach the Pine's trunk at the same spot", async () => {
    const night = await openPine();
    ringAndGather(night);
    const { x, z } = gameValley.pine;
    const runners = [
        placeAdd(night, { across: 0, hp: 30, isRunner: true }),
        placeAdd(night, { across: 0, hp: 30, isRunner: true }),
    ];
    for (const runner of runners) placeCreature(night, runner, x + 3, z);
    night.step(1 / 60);
    expect(
        runners.filter(
            (runner) =>
                (runner.get(SiegeShadeTrait)?.burstAtSeconds ?? -1) >= 0,
        ),
    ).toHaveLength(1);
});

describe("the Pine's Warden in the last round", () => {
    it("channels at the tree for a few seconds and rises at its foot", async () => {
        const night = await openPine();
        ringAndGather(night);
        markActive(night, "ada");
        callBossThroughStages(night);
        night.step(2);
        expect(findPineBoss(night.world)).toBeUndefined();
        for (let tick = 0; tick < 20 && !findPineBoss(night.world); tick++)
            night.step(0.1);
        const boss = findPineBoss(night.world);
        const feet = boss?.get(TransformTrait)?.position;
        if (!feet) throw new Error("No Warden in the marked ring.");
        const tree = gameValley.pine;
        expect(Math.hypot(feet.x - tree.x, feet.z - tree.z)).toBeLessThan(5);
    });

    it("rises as the third wave falls, as the warden at its floor, and stands through the gap with no meter", async () => {
        const night = await openPine();
        ringAndGather(night);
        markActive(night, "ada");
        const boss = reachBoss(night);
        const siege = requireSiege(night);
        expect(siege.get(SiegeTrait)).toMatchObject({
            stage: SiegeStage.Gap,
            wave: 3,
            waves: pineWaves,
        });
        //  The three timed waves held count for a loss's pay.
        expect(siege.get(PineEventTrait)?.wavesDone).toBe(3);
        expect(siege.get(PineEventTrait)?.end).toBe("");
        expect(readBossAtSeconds(siege)).toBeGreaterThan(0);
        expect(boss.get(ShadeTrait)?.kind).toBe(pineBossKind);
        expect(pineBossKind).toBe(ShadeKind.Warden);
        expect(health(boss)).toEqual({
            current: pineBossFloor,
            maximum: pineBossFloor,
        });
        //  Fire in this gap kneels nothing: the first last wave always
        //  carries its strikes.
        headHit(night, boss, 100_000);
        night.step(1 / 60);
        expect(boss.get(PineBossTrait)).toMatchObject({
            kneels: 0,
            kneelEndsAtSeconds: -1,
        });
        expect(boss.isAlive()).toBe(true);
    });

    //  Places from the tree, metres east and south: two in its sight at
    //  24.7 m and 34.4 m, and one 13 m off behind a wall.
    const inSight = { x: -24, z: 6, isHidden: false };
    const inSightFarther = { x: -20, z: 28, isHidden: false };
    const hidden = { x: 5, z: 12, isHidden: true };
    const wall = definePrefab("pineRiseTestWall", {
        collider: { shape: box({ size: [8, 8, 0.4] }) },
    });
    it.each([
        ["the nearest of two it sees", [inSightFarther, inSight], 1],
        ["one farther off past a nearer a wall hides", [hidden, inSight], 1],
        ["out down the first road where a wall hides all", [hidden], -1],
    ] as const)("rises facing %s, and roars", async (_, places, faced) => {
        const night = await openPine();
        const names = ["ada", "ben"].slice(0, places.length);
        const players = ringAndGather(night, names);
        for (const name of names) markActive(night, name);
        callBossThroughStages(night);
        const tree = gameValley.pine;
        for (const [index, { x, z, isHidden }] of places.entries()) {
            placeCreature(
                night,
                players[index].character,
                tree.x + x,
                tree.z + z,
            );
            if (!isHidden) continue;
            const wallX = tree.x + x;
            const wallZ = tree.z + z - 2;
            spawn(requireAuthority(night.world), wall, {
                position: [
                    wallX,
                    readGroundHeight(night.world, wallX, wallZ) + 2,
                    wallZ,
                ],
            });
        }
        for (let tick = 0; tick < 100 && !findPineBoss(night.world); tick++)
            night.step(0.1);
        const boss = findPineBoss(night.world);
        const feet = boss?.get(TransformTrait)?.position;
        const rotation = boss?.get(TransformTrait)?.rotation;
        if (!boss || !feet || !rotation) throw new Error("No rise.");
        const road = readRoadBearing(0);
        const at =
            faced >= 0
                ? players[faced].character.get(TransformTrait)?.position
                : { x: feet.x + Math.cos(road), z: feet.z + Math.sin(road) };
        if (!at) throw new Error("The defender stands nowhere.");
        expect(
            Math.abs(wrapRadians(readYaw(rotation) - readBearing(feet, at))),
        ).toBeLessThan(Math.PI / 180);
        expect(boss.get(ShadeNoticeTrait)?.atSeconds).toBeCloseTo(
            readGameSeconds(night.world),
            1,
        );
    });

    it("winds up 3 s before each strike of a last wave, and a strike that lands takes its share and scatters embers a late defender can bank", async () => {
        const night = await openPine();
        const [{ character }] = ringAndGather(night);
        markActive(night, "ada");
        standAwayFromTree(night, character);
        const boss = reachBoss(night);
        expect(openLastWave(night)).toBe(4);
        const siege = requireSiege(night);
        const full = siege.get(SiegeTrait)?.fullFlame ?? 0;
        const windUpAt = untilWindUp(night, boss);
        const blowAt = boss.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
        expect(blowAt - windUpAt).toBeCloseTo(pineBossStrike.windUpSeconds, 1);
        expect(boss.get(SiegeShadeTrait)?.wardRunAtSeconds).toBeCloseTo(
            windUpAt,
            1,
        );
        expect(siege.get(SiegeTrait)?.flame).toBe(full);
        const prior = new Set(night.world.query(EmberDropTrait));
        night.step(blowAt - readGameSeconds(night.world) + 0.1);
        expect(siege.get(SiegeTrait)?.flame).toBeCloseTo(
            full - readBossBite(full),
        );
        const drops = night.world
            .query(EmberDropTrait)
            .filter((drop) => !prior.has(drop));
        //  2.4 embers a strike, the design's two each 10 s: two now.
        expect(drops).toHaveLength(2);
        const feet = drops[0].get(TransformTrait)?.position;
        if (!feet) throw new Error("No fallen ember.");
        const { character: runner } = joinPlayer(night, "bo", 0);
        teleport(requireAuthority(night.world), runner, { position: feet });
        night.step(0.6);
        expect(siege.get(SiegeRosterTrait)?.activity.bo).toBeDefined();
    }, 60_000);

    it("strikes every 12 s while a last wave runs, and nothing in the gap after it", async () => {
        const night = await openPine();
        const [{ character }] = ringAndGather(night);
        markActive(night, "ada");
        standAwayFromTree(night, character);
        const boss = reachBoss(night);
        openLastWave(night);
        const siege = requireSiege(night);
        const flame = () => siege.get(SiegeTrait)?.flame ?? 0;
        const full = siege.get(SiegeTrait)?.fullFlame ?? 0;
        night.step(pineBossStrike.intervalSeconds + 0.5);
        expect(flame()).toBeCloseTo(full - readBossBite(full));
        night.step(pineBossStrike.intervalSeconds);
        expect(flame()).toBeCloseTo(full - 2 * readBossBite(full));
        fellWave(night);
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Gap);
        const left = flame();
        for (let tick = 0; tick < 10 * 30; tick++) {
            night.step(1 / 30);
            expect(isWindingUpNow(night, boss)).toBe(false);
        }
        expect(flame()).toBe(left);
    }, 60_000);

    it("stops a strike when one counted player fires at its head from 1.2 s into the tell, with the start revolver", async () => {
        const night = await openPine();
        const [{ character }] = ringAndGather(night);
        addItem(requireAuthority(night.world), character, {
            item: WeaponId.Revolver,
            count: 1,
        });
        markActive(night, "ada");
        const boss = reachBoss(night);
        openLastWave(night);
        const siege = requireSiege(night);
        const full = siege.get(SiegeTrait)?.fullFlame ?? 0;
        const windUpAt = untilWindUp(night, boss);
        const blowAt = boss.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
        //  The meter stands at the strike's need for one counted revolver.
        night.step(1 / 60);
        expect(health(boss)?.maximum).toBeCloseTo(
            pineBossFloor +
                readStaggerNeed([sustainedFire[WeaponId.Revolver].slow]),
        );
        //  Nothing from a body hit through the wind-up.
        bodyHit(night, boss, 100_000, character);
        expect(health(boss)?.current).toBe(health(boss)?.maximum);
        while (readGameSeconds(night.world) < windUpAt + 1.2)
            night.step(1 / 60);
        //  The revolver's slow sustained fire, each step's share of it at
        //  the head, twice a body's.
        const shot = sustainedFire[WeaponId.Revolver].slow / 60;
        while (
            readGameSeconds(night.world) < blowAt &&
            isWindingUpNow(night, boss)
        ) {
            headHit(night, boss, shot, character);
            night.step(1 / 60);
        }
        expect(readGameSeconds(night.world)).toBeLessThan(blowAt);
        expect(boss.get(SiegeShadeTrait)?.wardBlowAtSeconds).toBe(-1);
        //  It staggers, its next strike a whole interval on.
        expect(boss.get(ShadeHitTrait)?.atSeconds).toBeCloseTo(
            readGameSeconds(night.world),
            1,
        );
        expect(siege.get(PineBossPlanTrait)?.biteAtSeconds).toBeCloseTo(
            readGameSeconds(night.world) + pineBossStrike.intervalSeconds,
            1,
        );
        night.step(4);
        expect(siege.get(SiegeTrait)?.flame).toBe(full);
        expect(boss.isAlive()).toBe(true);
    }, 60_000);

    it.each([
        ["left", HitSide.Left, -1],
        ["right", HitSide.Right, 1],
    ] as const)(
        "staggers on its %s as a hit from there stops its strike, and stands still through it",
        async (_, side, across) => {
            const night = await openPine();
            const [{ character }] = ringAndGather(night);
            markActive(night, "ada");
            standAwayFromTree(night, character);
            const boss = reachBoss(night);
            openLastWave(night);
            untilWindUp(night, boss);
            night.step(0.5);
            expect(boss.get(ShadeHitTrait)?.atSeconds ?? -1).toBe(-1);
            //  Beside it as it faces its trunk, clear of its slam's reach.
            const tree = gameValley.pine;
            const feet = boss.get(TransformTrait)?.position;
            if (!feet) throw new Error("The boss stands nowhere.");
            const ahead = new Vector3(tree.x - feet.x, 0, tree.z - feet.z);
            ahead.normalize();
            placeCreature(
                night,
                character,
                feet.x - ahead.z * across * 12,
                feet.z + ahead.x * across * 12,
            );
            headHit(night, boss, 100_000, character);
            night.step(1 / 60);
            const stoppedAt = boss.get(ShadeHitTrait)?.atSeconds ?? -1;
            expect(stoppedAt).toBeCloseTo(readGameSeconds(night.world), 1);
            expect(boss.get(ShadeHitTrait)?.side).toBe(side);
            //  The stagger's own hold, never the flinch rule's shorter one.
            expect(
                (boss.get(ShadeFlinchTrait)?.untilAtSeconds ?? -1) - stoppedAt,
            ).toBeCloseTo(pineStaggerSeconds, 2);
            expect(boss.get(SiegeShadeTrait)?.wardBlowAtSeconds).toBe(-1);
            const stood = boss.get(TransformTrait)!;
            const at = new Vector3().copy(stood.position);
            const facing = readYaw(stood.rotation);
            night.step(pineStaggerSeconds - 0.1);
            const now = boss.get(TransformTrait)!;
            expect(at.distanceTo(now.position)).toBeLessThan(0.05);
            expect(wrapRadians(readYaw(now.rotation) - facing)).toBeCloseTo(0);
            //  It turns on the defender only once the stagger has played.
            let turnedAt = -1;
            for (let tick = 0; tick < 180 && turnedAt < 0; tick++) {
                night.step(1 / 60);
                turnedAt = boss.get(PineBossTurnTrait)?.atSeconds ?? -1;
            }
            expect(turnedAt).toBeGreaterThan(
                stoppedAt + pineStaggerSeconds - 0.05,
            );
        },
        60_000,
    );

    it("stops a strike whose meter is met on the wind-up's last tick", async () => {
        const night = await openPine();
        const [{ character }] = ringAndGather(night);
        markActive(night, "ada");
        standAwayFromTree(night, character);
        const boss = reachBoss(night);
        openLastWave(night);
        const siege = requireSiege(night);
        const full = siege.get(SiegeTrait)?.flame ?? 0;
        untilWindUp(night, boss);
        night.step(1);
        //  The last step, a tick back on the clock, still wound up, and the
        //  next lands the strike.
        const tick = 1 / readTickRate(night.world);
        const blowAt = readGameSeconds(night.world) - tick / 2;
        const writer = requireAuthority(night.world);
        const plan = siege.get(PineBossPlanTrait);
        if (!plan) throw new Error("No plan.");
        setTrait(writer, boss, SiegeShadeTrait, { wardBlowAtSeconds: blowAt });
        setTrait(writer, siege, PineBossPlanTrait, {
            ...plan,
            biteAtSeconds: blowAt,
        });
        headHit(night, boss, 100_000, character);
        night.step(tick);
        expect(boss.get(SiegeShadeTrait)?.wardBlowAtSeconds).toBe(-1);
        night.step(1);
        expect(siege.get(SiegeTrait)?.flame).toBe(full);
    }, 60_000);

    it("keeps its slam through the kneel gap's hits, which flinch it nowhere", async () => {
        const night = await openPine();
        const [{ character }] = ringAndGather(night);
        markActive(night, "ada");
        const boss = reachBoss(night);
        openLastWave(night);
        fellWave(night);
        const stand = () => {
            const feet = boss.get(TransformTrait)?.position;
            if (!feet) throw new Error("The boss stands nowhere.");
            const away = new Vector3(
                feet.x - gameValley.pine.x,
                0,
                feet.z - gameValley.pine.z,
            ).normalize();
            placeCreature(
                night,
                character,
                feet.x + away.x * 3,
                feet.z + away.z * 3,
            );
        };
        for (let tick = 0; tick < 240 && !boss.has(CastingTrait); tick++) {
            stand();
            night.step(1 / 60);
        }
        expect(boss.has(CastingTrait)).toBe(true);
        const full = health(boss);
        if (!full) throw new Error("No meter.");
        //  Over a quarter of the meter, which a creature's flinch breaks on.
        headHit(night, boss, full.maximum / 5, character);
        night.step(1 / 60);
        expect(health(boss)?.current).toBeLessThan(full.maximum * 0.7);
        expect(boss.has(CastingTrait)).toBe(true);
        expect(boss.get(ShadeFlinchTrait)?.untilAtSeconds ?? -1).toBe(-1);
    }, 60_000);

    it("takes no hit between its strikes or while it kneels, and never falls to fire", async () => {
        const night = await openPine();
        ringAndGather(night);
        markActive(night, "ada");
        const boss = reachBoss(night);
        openLastWave(night);
        night.step(1);
        headHit(night, boss, 100_000);
        expect(health(boss)?.current).toBe(pineBossFloor);
        runStep(night, (step) =>
            kneelPineBoss(step, requireSiege(night), boss),
        );
        headHit(night, boss, 100_000);
        night.step(1 / 60);
        expect(health(boss)?.current).toBe(pineBossFloor);
        expect(boss.isAlive()).toBe(true);
    });

    it("kneels through the last wave once the gap's fire meets its need, strikes nothing, and falls as the wave is held", async () => {
        const night = await openPine();
        const players = ringAndGather(night, ["ada", "ben"]);
        for (const account of ["ada", "ben"]) markActive(night, account);
        standAwayFromTree(night, players[0].character);
        standAwayFromTree(night, players[1].character);
        const boss = reachBoss(night);
        openLastWave(night);
        fellWave(night);
        const siege = requireSiege(night);
        for (const account of ["ada", "ben"]) markActive(night, account);
        night.step(1 / 60);
        const need = health(boss)?.maximum ?? 0;
        expect(need).toBeGreaterThan(pineBossFloor);
        //  A body hit counts in this gap.
        bodyHit(night, boss, need, players[1].character);
        night.step(1 / 60);
        const knelt = boss.get(PineBossTrait);
        expect(knelt?.kneels).toBe(1);
        expect(knelt?.kneelEndsAtSeconds).toBeGreaterThan(
            readGameSeconds(night.world),
        );
        openLastWave(night);
        expect(siege.get(SiegeTrait)?.wave).toBe(pineWaves);
        const full = siege.get(SiegeTrait)?.flame ?? 0;
        night.step(2 * pineBossStrike.intervalSeconds);
        expect(siege.get(SiegeTrait)?.flame).toBe(full);
        expect(isWindingUpNow(night, boss)).toBe(false);
        expect(isBossKneeling(boss)).toBe(true);
        fellWave(night);
        expect(siege.get(PineEventTrait)?.end).toBe(PineEnd.Held);
        expectFall(night, boss);
    }, 60_000);

    it("strikes through the last wave where its gap's need is not met", async () => {
        const night = await openPine();
        const [{ character }] = ringAndGather(night);
        markActive(night, "ada");
        standAwayFromTree(night, character);
        const boss = reachBoss(night);
        openLastWave(night);
        fellWave(night);
        night.step(1 / 60);
        const need = (health(boss)?.maximum ?? 0) - pineBossFloor;
        bodyHit(night, boss, need / 2, character);
        openLastWave(night);
        const siege = requireSiege(night);
        const flame = siege.get(SiegeTrait)?.flame ?? 0;
        night.step(pineBossStrike.intervalSeconds + 0.5);
        expect(siege.get(SiegeTrait)?.flame).toBeLessThan(flame);
        expect(boss.get(PineBossTrait)?.kneels).toBe(0);
    }, 60_000);

    it("roars as it rises when the wave it knelt through is held", async () => {
        const night = await openPine();
        ringAndGather(night);
        markActive(night, "ada");
        const boss = reachBoss(night);
        openLastWave(night);
        runStep(night, (step) =>
            kneelPineBoss(step, requireSiege(night), boss),
        );
        expect(isBossKneeling(boss)).toBe(true);
        fellWave(night);
        expect(isBossKneeling(boss)).toBe(false);
        expect(boss.get(ShadeNoticeTrait)?.atSeconds).toBeCloseTo(
            readGameSeconds(night.world),
            0,
        );
    });

    it("sizes a strike's need by the players counted as it winds up", async () => {
        const night = await openPine();
        const players = ringAndGather(night, ["ada", "ben"]);
        const authority = requireAuthority(night.world);
        for (const { character } of players)
            addItem(authority, character, { item: WeaponId.Rifle, count: 1 });
        for (const account of ["ada", "ben"]) markActive(night, account);
        const boss = reachBoss(night);
        openLastWave(night);
        untilWindUp(night, boss);
        for (const account of ["ada", "ben"]) markActive(night, account);
        //  The meter stood as the wind-up began, for whoever was counted.
        const rifle = sustainedFire[WeaponId.Rifle].slow;
        const counted = readPineCountedNow(night);
        expect(health(boss)?.maximum).toBeCloseTo(
            pineBossFloor + readStaggerNeed(Array(counted).fill(rifle)),
        );
    });

    it("turns from its tree by whole quarters to the defender it sees between strikes, roars once a gap facing them, and still strikes on its clock", async () => {
        const night = await openPine();
        const [{ character }] = ringAndGather(night);
        markActive(night, "ada");
        standAwayFromTree(night, character);
        const boss = reachBoss(night);
        openLastWave(night);
        const siege = requireSiege(night);
        const full = siege.get(SiegeTrait)?.fullFlame ?? 0;
        const flame = () => siege.get(SiegeTrait)?.flame ?? 0;
        const roars = new Set<number>();
        //  The roar it rose with, which is none of a gap's.
        const risenAt = boss.get(ShadeNoticeTrait)?.atSeconds ?? -1;
        const turns = new Set<string>();
        let worstRoarAim = 0;
        const tickSeconds = 1 / 30;
        for (let tick = 0; tick < Math.round(37 / tickSeconds); tick++) {
            night.step(tickSeconds);
            const at = boss.get(ShadeNoticeTrait)?.atSeconds ?? -1;
            const feet = character.get(TransformTrait)?.position;
            //  Its aim at the defender on the step each roar starts.
            if (at > risenAt && !roars.has(at) && feet)
                worstRoarAim = Math.max(
                    worstRoarAim,
                    measureWardenTurn(boss, feet),
                );
            if (at > risenAt) roars.add(at);
            const turn = boss.get(PineBossTurnTrait);
            if (turn && turn.atSeconds >= 0)
                turns.add(`${turn.atSeconds}:${turn.quarters}`);
        }
        //  Three gaps, one roar in each within a quarter of the defender,
        //  and a second at the lone defender where the gap has room, and
        //  three strikes.
        expect(roars.size).toBeGreaterThanOrEqual(3);
        expect(roars.size).toBeLessThanOrEqual(6);
        expect(worstRoarAim).toBeLessThanOrEqual(pineBossBetween.faceRadians);
        for (const turn of turns) {
            const quarters = Number(turn.split(":")[1]);
            expect(Number.isInteger(quarters)).toBe(true);
            expect(Math.abs(quarters)).toBeGreaterThan(0);
            expect(Math.abs(quarters)).toBeLessThanOrEqual(2);
        }
        expect(flame()).toBeCloseTo(full - 3 * readBossBite(full));
    }, 60_000);

    it.each([1, -1])(
        "turns its body the way its half turn's clips step, with the defender %s side of straight behind it",
        async (side) => {
            const night = await openPine();
            const [{ character }] = ringAndGather(night);
            markActive(night, "ada");
            standAwayFromTree(night, character);
            const boss = reachBoss(night);
            openLastWave(night);
            const tree = gameValley.pine;
            const feet = boss.get(TransformTrait)?.position;
            if (!feet) throw new Error("The boss stands nowhere.");
            //  Out past the boss from the trunk, 12 degrees off its line.
            const away = Math.atan2(feet.z - tree.z, feet.x - tree.x);
            const angle = away + (side * 12 * Math.PI) / 180;
            const x = tree.x + 28 * Math.cos(angle);
            const z = tree.z + 28 * Math.sin(angle);
            runStep(night, (step) =>
                teleport(step, character, {
                    position: { x, y: readGroundHeight(night.world, x, z), z },
                }),
            );
            //  Through its first strike, which leaves it facing the trunk.
            night.step(pineBossStrike.intervalSeconds + 0.5);
            const yaw = () => {
                const r = boss.get(TransformTrait)?.rotation;
                return r
                    ? Math.atan2(
                          2 * (r.x * r.z + r.w * r.y),
                          1 - 2 * (r.x * r.x + r.y * r.y),
                      )
                    : 0;
            };
            let halfAt = -1;
            let quarters = 0;
            let last = yaw();
            let turned = 0;
            let wrongWay = 0;
            for (let tick = 0; tick < 14 * 30; tick++) {
                night.step(1 / 30);
                const turn = boss.get(PineBossTurnTrait);
                const now = yaw();
                const delta = Math.atan2(
                    Math.sin(now - last),
                    Math.cos(now - last),
                );
                last = now;
                if (halfAt < 0 && turn && Math.abs(turn.quarters) === 2) {
                    halfAt = turn.atSeconds;
                    quarters = turn.quarters;
                }
                if (halfAt < 0 || turn?.atSeconds !== halfAt) {
                    if (halfAt >= 0) break;
                    continue;
                }
                turned += delta;
                if (delta * quarters < -1e-6) wrongWay++;
            }
            expect(halfAt).toBeGreaterThanOrEqual(0);
            expect(wrongWay).toBe(0);
            expect(turned * Math.sign(quarters)).toBeGreaterThan(Math.PI / 2);
        },
        60_000,
    );

    it.each([
        ["late, its wind-up already due", 0.5],
        ["with its turn's lead", 4],
    ] as const)(
        "turns back to its tree %s and holds that heading through its wind-up",
        async (_, leadSeconds) => {
            const night = await openPine();
            const [{ character }] = ringAndGather(night);
            markActive(night, "ada");
            standAwayFromTree(night, character);
            const boss = reachBoss(night);
            openLastWave(night);
            const siege = requireSiege(night);
            //  Past its first strike and the strike's recovery.
            night.step(pineBossStrike.intervalSeconds + 1.5);
            const tree = gameValley.pine;
            const feet = boss.get(TransformTrait)?.position;
            if (!feet) throw new Error("The boss stands nowhere.");
            const yaw = () => {
                const r = boss.get(TransformTrait)?.rotation;
                return r
                    ? Math.atan2(
                          2 * (r.x * r.z + r.w * r.y),
                          1 - 2 * (r.x * r.x + r.y * r.y),
                      )
                    : 0;
            };
            const trunkYaw = Math.atan2(-(tree.x - feet.x), -(tree.z - feet.z));
            //  60 degrees off its trunk, its strike due `leadSeconds` on.
            runStep(night, (step) => {
                endWardenTurn(step, boss);
                teleport(step, boss, {
                    rotation: new Quaternion().setFromAxisAngle(
                        new Vector3(0, 1, 0),
                        trunkYaw + Math.PI / 3,
                    ),
                });
                const plan = siege.get(PineBossPlanTrait);
                if (plan)
                    setTrait(step, siege, PineBossPlanTrait, {
                        ...plan,
                        biteAtSeconds: readGameSecondsAfter(step, leadSeconds),
                    });
            });
            let armedYaw: number | null = null;
            let drift = 0;
            let offAtBlow = -1;
            let armingTurn = -1;
            for (let tick = 0; tick < 8 * 30; tick++) {
                const before = yaw();
                night.step(1 / 30);
                const blowAt =
                    boss.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
                if (blowAt < 0) {
                    if (armedYaw !== null) break;
                    continue;
                }
                if (armedYaw === null) {
                    armedYaw = yaw();
                    const step = armedYaw - before;
                    armingTurn = Math.abs(
                        Math.atan2(Math.sin(step), Math.cos(step)),
                    );
                }
                const turned = yaw() - armedYaw;
                drift = Math.max(
                    drift,
                    Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned))),
                );
                if (offAtBlow < 0 && readGameSeconds(night.world) >= blowAt)
                    offAtBlow = measureWardenTurn(boss, tree);
            }
            expect(armedYaw).not.toBeNull();
            expect(drift).toBeLessThan(1e-6);
            //  The arming tick turns it at its turn rate, and snaps it no
            //  more than a degree.
            expect(armingTurn).toBeLessThanOrEqual(
                pineBossBetween.turnRadiansPerSecond / 30 + Math.PI / 180,
            );
            expect(offAtBlow).toBeGreaterThanOrEqual(0);
            expect(offAtBlow).toBeLessThanOrEqual(pineBossBetween.facedRadians);
        },
        60_000,
    );

    it("settles a loss on the step the Warden's tree strike empties the flame", async () => {
        const night = await openPine();
        const [{ character }] = ringAndGather(night);
        markActive(night, "ada");
        standAwayFromTree(night, character);
        const boss = reachBoss(night);
        openLastWave(night);
        const siege = requireSiege(night);
        const authority = requireAuthority(night.world);
        const fight = siege.get(SiegeTrait);
        if (!fight) throw new Error("No event.");
        setTrait(authority, siege, SiegeTrait, {
            ...fight,
            flame: readBossBite(fight.fullFlame),
        });
        untilWindUp(night, boss);
        const strike = boss.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
        expect(strike).toBeGreaterThan(readGameSeconds(night.world));
        const flame = () => siege.get(SiegeTrait)?.flame ?? 0;
        const end = () => siege.get(PineEventTrait)?.end;
        for (let tick = 0; tick < 240 && flame() > 0; tick++)
            night.step(1 / 60);
        expect(flame()).toBe(0);
        expect(end()).toBe(PineEnd.Lost);
        expect(siege.get(PineEventTrait)?.endedAtSeconds).toBeCloseTo(
            strike,
            1,
        );
    }, 60_000);

    it.each([
        ["its deadline passes", "deadline"],
        ["its flame stands empty", "flame"],
    ] as const)(
        "counts in its loss a player whose hit lands on the step %s",
        async (_, ending) => {
            const night = await openPine();
            ringAndGather(night);
            reachBoss(night);
            openLastWave(night);
            const siege = requireSiege(night);
            const authority = requireAuthority(night.world);
            const wounded = placeAdd(night, { across: 24, hp: 100 });
            const now = readGameSeconds(night.world);
            const pine = siege.get(PineEventTrait);
            const fight = siege.get(SiegeTrait);
            if (!pine || !fight) throw new Error("No event.");
            if (ending === "deadline")
                setTrait(authority, siege, PineEventTrait, {
                    ...pine,
                    deadlineAtSeconds: now,
                });
            else setTrait(authority, siege, SiegeTrait, { ...fight, flame: 0 });
            //  Bo, never active before, lands a hit as the event is lost.
            const { character } = joinPlayer(night, "bo", 30, 0);
            dealDamage(authority, wounded, { amount: 5, source: character });
            night.step(1 / 60);
            const [ended] = readHeldEvents(night.world, PineEndedEvent);
            expect(ended?.end).toBe(PineEnd.Lost);
            expect([...(ended?.counted ?? [])]).toContain("bo");
        },
        60_000,
    );

    it("holds once the last wave falls, the Warden standing to the end, where it dies", async () => {
        const night = await openPine();
        ringAndGather(night);
        markActive(night, "ada");
        const boss = reachBoss(night);
        openLastWave(night);
        fellWave(night);
        expect(requireSiege(night).get(PineEventTrait)?.end).toBe("");
        expect(boss.isAlive()).toBe(true);
        openLastWave(night);
        expect(requireSiege(night).get(SiegeTrait)?.wave).toBe(pineWaves);
        fellWave(night);
        expect(requireSiege(night).get(PineEventTrait)?.end).toBe(PineEnd.Held);
        expectFall(night, boss);
    }, 60_000);

    it.each([
        { state: "with flame left", flame: 100, outcome: PineEnd.Held },
        {
            state: "with the flame already out",
            flame: 0,
            outcome: PineEnd.Lost,
        },
        {
            state: "as a runner puts the flame out",
            flame: 1,
            outcome: PineEnd.Lost,
        },
    ])(
        "settles on the late shot's hit step $state, with a fall in the fight",
        async ({ flame, outcome }) => {
            const night = await openPine();
            const [ada] = ringAndGather(night);
            markActive(night, "ada");
            reachLastWave(night);
            const last = placeLast(night);
            const siege = requireSiege(night);
            const { x, z } = gameValley.pine;
            placeCreature(night, last, x + 12, z + 4);
            placeCreature(night, ada.character, x + 8, z + 4);
            const fight = siege.get(SiegeTrait);
            const event = siege.get(PineEventTrait);
            if (!fight || !event) throw new Error("No Warden encounter.");
            const authority = requireAuthority(night.world);
            const tick = 1 / readTickRate(night.world);
            const deadlineAtSeconds = readGameSecondsAfter(night.world, tick);
            setTrait(authority, siege, SiegeTrait, { ...fight, flame });
            setTrait(authority, siege, PineEventTrait, {
                ...event,
                deadlineAtSeconds,
            });

            const runner =
                outcome === PineEnd.Lost && flame > 0
                    ? placeAdd(night, { across: 0, hp: 30, isRunner: true })
                    : undefined;
            if (runner)
                setTrait(authority, runner, SiegeShadeTrait, {
                    burstAtSeconds: readGameSeconds(night.world),
                });
            shootAt(night, ada.character, last);
            addItem(authority, ada.character, {
                item: Material.Sulfur,
                count: 12,
            });
            if (flame > 0) {
                const keeper = ada.character.get(TransformTrait)?.position;
                if (!keeper) throw new Error("No keeper.");
                setTrait(authority, ada.character, HealthTrait, { current: 1 });
                launchProjectile(authority, {
                    origin: new Vector3(
                        keeper.x + 1.05,
                        keeper.y + 0.9,
                        keeper.z,
                    ),
                    direction: new Vector3(-1, 0, 0),
                    weapon: lateShot,
                    weaponName: lateShotName,
                    shooter: last,
                });
            } else {
                dealDamage(authority, ada.character, {
                    amount: 10_000,
                    source: last,
                });
            }
            night.step(tick);
            if (runner) {
                expect(runner.isAlive()).toBe(false);
                expect(siege.get(SiegeTrait)?.lostTo).toBe(SiegeLoss.Runner);
            }
            if (flame > 0) {
                expect(health(last)?.current).toBe(0);
                expect(health(ada.character)?.current).toBe(0);
                expect(ada.character.has(DownedTrait)).toBe(false);
            }
            const ended = siege.get(PineEventTrait);
            expect(ended?.end).toBe(outcome);
            expect(
                deadlineAtSeconds - (ended?.endedAtSeconds ?? 0),
            ).toBeCloseTo(tick, 3);
            expect(ada.character.has(PineFallTrait)).toBe(true);
            night.step(2 * tick);
            expect(ada.character.has(DownedTrait)).toBe(true);
            expect(readCargoBags(night.world)).toHaveLength(0);
            expect(countItem(ada.character, Material.Sulfur)).toBe(12);
            expect(ada.player.get(PineReceiptTrait)?.endedAtSeconds).toBe(
                siege.get(SiegeTrait)?.endedAtSeconds,
            );
            if (outcome === PineEnd.Held)
                expect(siege.get(BoardTallyTrait)?.kills.ada).toBe(1);
        },
        60_000,
    );

    it("keeps every last-step hit and both killing blows on the Pine's board", async () => {
        const night = await openPine();
        const [ada, ben] = ringAndGather(night, ["ada", "ben"]);
        reachLastWave(night);
        const last = placeLast(night);
        const siege = requireSiege(night);
        const authority = requireAuthority(night.world);
        const { x, z } = gameValley.pine;
        placeCreature(night, last, x + 12, z + 4);
        const fallen = placeAdd(night, { across: 14, hp: 1 });
        const wounded = placeAdd(night, { across: 24, hp: 7 + 10 });
        dealDamage(authority, wounded, { amount: 7, source: ben.character });
        expect(health(wounded)?.current).toBe(10);
        shootAt(night, ben.character, fallen);
        shootAt(night, ben.character, wounded);
        shootAt(night, ada.character, last);
        const tick = 1 / readTickRate(night.world);
        night.step(tick);

        expect(siege.get(PineEventTrait)?.end).toBe(PineEnd.Held);
        //  Dead on the closing step, its body left for the kill's credit.
        expect(health(wounded)?.current).toBe(0);
        const amounts = (entity: Entity) =>
            readHeldEvents(night.world, DamagedEvent, { entity }).map(
                (hit) => hit.healthTaken,
            );
        expect(amounts(fallen)).toEqual([1]);
        const woundedHits = amounts(wounded);
        expect(woundedHits.at(-1)).toBe(lateShot.damage);
        night.step(2 * tick);
        const tally = siege.get(BoardTallyTrait);
        const damage = 7 + 1 + lateShot.damage;
        expect(tally?.players.ben?.[BoardColumn.Damage].value).toBe(damage);
        //  Ben's two creatures, the fallen and the wounded.
        expect(tally?.kills).toMatchObject({ ada: 1, ben: 2 });
        const ranking = ben.player.get(BoardRankingTrait);
        expect(
            ranking?.own.find(({ column }) => column === BoardColumn.Damage)
                ?.value,
        ).toBe(damage);
        expect(ben.player.get(PineReceiptTrait)?.endedAtSeconds).toBe(
            siege.get(SiegeTrait)?.endedAtSeconds,
        );
    }, 60_000);

    it.each(["deadline", "empty flame"] as const)(
        "credits the last shots against adds before a loss to %s",
        async (loss) => {
            const night = await openPine();
            const [ada] = ringAndGather(night);
            reachLastWave(night);
            //  The wave stands on while this one does.
            const last = placeLast(night, 1_000);
            const siege = requireSiege(night);
            const authority = requireAuthority(night.world);
            const tick = 1 / readTickRate(night.world);
            const event = siege.get(PineEventTrait);
            if (!event) throw new Error("No last round.");
            const deadline = readGameSecondsAfter(night.world, tick);
            if (loss === "deadline")
                setTrait(authority, siege, PineEventTrait, {
                    ...event,
                    deadlineAtSeconds: deadline,
                });

            const fallen = placeAdd(night, { across: 14, hp: 1 });
            const wounded = placeAdd(night, { across: 24, hp: 100 });
            shootAt(night, ada.character, fallen);
            shootAt(night, ada.character, wounded);
            night.step(tick);
            expect(siege.get(PineEventTrait)?.end).toBe("");
            expect(health(last)?.current).toBeGreaterThan(0);
            expect(health(fallen)?.current).toBe(0);
            expect(fallen.has(DownedTrait)).toBe(false);
            expect(health(wounded)?.current).toBe(100 - lateShot.damage);
            if (loss === "empty flame") {
                const fight = siege.get(SiegeTrait);
                if (!fight) throw new Error("No Warden siege.");
                setTrait(authority, siege, SiegeTrait, { ...fight, flame: 0 });
            }
            night.step(tick);
            expect(siege.get(PineEventTrait)?.end).toBe(PineEnd.Lost);
            expect(siege.get(PineEventTrait)?.endedAtSeconds).toBe(deadline);
            expect(wounded.isAlive()).toBe(false);
            night.step(tick);
            expect(siege.get(BoardTallyTrait)?.kills.ada).toBe(1);
            expect(
                ada.player
                    .get(BoardRankingTrait)
                    ?.own.find(({ column }) => column === BoardColumn.Damage)
                    ?.value,
            ).toBe(1 + lateShot.damage);
        },
        60_000,
    );

    it("ranks tied damage by the late shot's hit step on the closing board", async () => {
        const night = await openPine();
        const [ada, ben, cy] = ringAndGather(night, ["ada", "ben", "cy"]);
        reachLastWave(night);
        const last = placeLast(night);
        const siege = requireSiege(night);
        const authority = requireAuthority(night.world);
        const { x, z } = gameValley.pine;
        const tick = 1 / readTickRate(night.world);
        placeCreature(night, last, x + 12, z + 4);
        const damage = lateShot.damage;
        const earlier = placeAdd(night, { across: 14, hp: 2 * damage });
        const later = placeAdd(night, { across: 24, hp: 2 * damage });
        dealDamage(authority, later, { amount: damage, source: ada.character });
        dealDamage(authority, earlier, {
            amount: damage,
            source: ben.character,
        });
        night.step(tick);
        expect(siege.get(BoardTallyTrait)?.order.slice(0, 2)).toEqual([
            "ada",
            "ben",
        ]);

        shootAt(night, ben.character, earlier);
        night.step(tick);
        expect(health(earlier)?.current).toBe(0);
        expect(siege.get(PineEventTrait)?.end).toBe("");
        shootAt(night, ada.character, later);
        shootAt(night, cy.character, last);
        night.step(tick);
        expect(siege.get(PineEventTrait)?.end).toBe(PineEnd.Held);
        expect(health(later)?.current).toBe(0);
        night.step(2 * tick);
        const ranking = (player: typeof ada.player) =>
            player
                .get(BoardRankingTrait)
                ?.own.find(({ column }) => column === BoardColumn.Damage);
        //  The same damage, ben's reached a step sooner.
        expect(ranking(ben.player)).toMatchObject({
            rank: 1,
            value: 2 * damage,
        });
        expect(ranking(ada.player)).toMatchObject({
            rank: 2,
            value: 2 * damage,
        });
    }, 60_000);

    it("keeps a prior shot in its own activity window on a second hold", async () => {
        const night = await openPine();
        const [ada] = ringAndGather(night);
        reachLastWave(night);
        let last = placeLast(night);
        const { x, z } = gameValley.pine;
        placeCreature(night, last, x + 12, z + 4);
        const authority = requireAuthority(night.world);
        const tick = 1 / readTickRate(night.world);
        shootAt(night, ada.character, last);
        night.step(3 * tick);
        const first = requireSiege(night);
        expect(first.get(PineEventTrait)?.end).toBe(PineEnd.Held);
        runStep(night, (step) => destroySiege(step, first));

        const [ben, cy] = ringAndGather(night, ["ben", "cy"]);
        reachLastWave(night);
        last = placeLast(night, 100);
        night.step(activityWindowSeconds + 1);
        placeCreature(night, last, x + 12, z + 4);
        const second = requireSiege(night);
        const event = second.get(PineEventTrait);
        if (!event) throw new Error("No second event.");
        const boundary = readGameSecondsAfter(night.world, tick);
        setTrait(authority, second, PineEventTrait, {
            ...event,
            firstWaveAtSeconds: boundary - activityWindowSeconds - 0.0001,
        });
        //  Only the two shots below mark a window.
        const roster = second.get(SiegeRosterTrait);
        if (!roster) throw new Error("No second roster.");
        setTrait(authority, second, SiegeRosterTrait, {
            ...roster,
            activity: {},
        });
        const before = health(last)?.current ?? 0;
        shootAt(night, ben.character, last);
        night.step(tick);
        expect(health(last)?.current).toBeLessThan(before);
        setTrait(authority, last, HealthTrait, { current: 1 });
        shootAt(night, cy.character, last);
        night.step(tick);
        expect(second.get(PineEventTrait)?.end).toBe(PineEnd.Held);
        const ended = readHeldEvents(night.world, PineEndedEvent).at(-1);
        expect(ended?.windows.ben).toBe(markWindow(0, 0));
        expect(hasWindow(ended?.windows.cy ?? 0, 1)).toBe(true);
    }, 60_000);
});

describe("the boss's blow", () => {
    it("is a guardian's slam of 40 within 4 m of its middle, after a 1.2 s tell", () => {
        expect(pineBossSlam.settings).toMatchObject({
            kind: AbilityKind.Area,
            radius: pineBossBlow.reach,
            castSeconds: pineBossBlow.windUpSeconds,
            damage: { min: pineBossBlow.damage, max: pineBossBlow.damage },
        });
    });

    //  Stand inside the tell with room for both capsules. A teleport
    //  into the Warden would make the room resolve the overlap.
    const insideRing =
        (wardenBodyRadius + keeperCapsule.radius + pineBossBlow.reach) / 2;
    //  The least gap that still leaves the two capsules apart.
    const edgeRing = wardenBodyRadius + keeperCapsule.radius + 0.15;

    /** Starts a slam with Ada near its edge on clear ground. */
    async function openTell(atEdge = false) {
        const night = await openPine();
        const [{ character }] = ringAndGather(night);
        markActive(night, "ada");
        standAwayFromTree(night, character);
        const boss = reachBoss(night);
        const at = boss.get(TransformTrait)?.position;
        if (!at) throw new Error("No boss.");
        const spot = readPostSpot(night.world);
        const away = new Vector3(at.x - spot.x, 0, at.z - spot.z).normalize();
        const standAt = (metres: number) => {
            const x = gameValley.pine.x + away.x * metres;
            const z = gameValley.pine.z + away.z * metres;
            return { x, y: readGroundHeight(night.world, x, z), z };
        };
        //  Inside the leash it hunts within, Ada at its edge or a metre in.
        //  At the edge she stands closer, as the bowl round the tree rises
        //  toward the leash.
        const ring = atEdge ? edgeRing : insideRing;
        const stand = pineBossHold.leash - ring - (atEdge ? 0.1 : 1);
        runStep(night, (step) => {
            teleport(step, boss, { position: standAt(stand) });
            teleport(step, character, {
                position: standAt(stand + ring),
            });
        });
        for (let tick = 0; tick < 120 && !boss.has(CastingTrait); tick++)
            night.step(1 / 20);
        expect(boss.has(CastingTrait)).toBe(true);
        return { night, boss, character, standAt };
    }

    it("deals 40 after its 1.2 s tell to the player still in reach", async () => {
        const { night, character } = await openTell();
        night.step(pineBossBlow.windUpSeconds + 0.3);
        expect(health(character)?.current).toBe(100 - pineBossBlow.damage);
    });

    it("lands a slam on a player who just stepped past its leash during its tell", async () => {
        const { night, character, standAt } = await openTell(true);
        runStep(night, (step) =>
            teleport(step, character, {
                position: standAt(pineBossHold.leash + 0.25),
            }),
        );
        night.step(pineBossBlow.windUpSeconds + 0.3);
        expect(health(character)?.current).toBe(60);
    });

    it("slams every player inside the ring its tell drew and spares one just past it", async () => {
        const { night, boss, character } = await openTell();
        const at = boss.get(TransformTrait)?.position.clone();
        const feet = character.get(TransformTrait)?.position;
        if (!at || !feet) throw new Error("No bodies.");
        //  Two more players beside it, square to Ada, one inside the ring
        //  and one just past it.
        const side = new Vector3(feet.z - at.z, 0, at.x - feet.x).normalize();
        const standAt = (metres: number) => ({
            x: at.x + side.x * metres,
            y: at.y,
            z: at.z + side.z * metres,
        });
        const inside = joinPlayer(night, "bo", 0).character;
        const past = joinPlayer(night, "cy", 0).character;
        runStep(night, (step) => {
            teleport(step, inside, { position: standAt(insideRing) });
            teleport(step, past, {
                position: standAt(-(pineBossBlow.reach + 0.25)),
            });
        });
        //  It stands where the tell's rings were laid through the tell.
        night.step(pineBossBlow.windUpSeconds - 0.1);
        const late = boss.get(TransformTrait)?.position;
        expect(late?.distanceTo(at)).toBeLessThan(0.1);
        night.step(0.4);
        expect(health(character)?.current).toBe(100 - pineBossBlow.damage);
        expect(health(inside)?.current).toBe(100 - pineBossBlow.damage);
        expect(health(past)?.current).toBe(100);
    });

    it("lands its slam on the rest of the ring when its target runs into the ward", async () => {
        const { night, boss, character } = await openTell();
        const at = boss.get(TransformTrait)?.position.clone();
        const feet = character.get(TransformTrait)?.position;
        if (!at || !feet) throw new Error("No bodies.");
        const side = new Vector3(feet.z - at.z, 0, at.x - feet.x).normalize();
        const inside = joinPlayer(night, "bo", 0).character;
        const spot = readPostSpot(night.world);
        runStep(night, (step) => {
            teleport(step, inside, {
                position: {
                    x: at.x + side.x * insideRing,
                    y: at.y,
                    z: at.z + side.z * insideRing,
                },
            });
            teleport(step, character, {
                position: { x: spot.x, y: spot.y, z: spot.z + 1 },
            });
        });
        //  The slam begun on her goes on, not a fresh one on Bo.
        night.step(1 / 20);
        expect(boss.get(CastingTrait)?.target).toBe(character);
        night.step(pineBossBlow.windUpSeconds + 0.3);
        expect(health(character)?.current).toBe(100);
        expect(health(inside)?.current).toBe(100 - pineBossBlow.damage);
    });

    it("slams a player inside the illuminated plaza and in reach", async () => {
        const { night, boss, character } = await openTell();
        const at = boss.get(TransformTrait)?.position;
        if (!at) throw new Error("No body.");
        //  The ward is the event's own circle, round where the event stands.
        const ward = requireSiege(night).get(TransformTrait)?.position;
        if (!ward) throw new Error("No event.");
        const away = new Vector3(at.x - ward.x, 0, at.z - ward.z).normalize();
        //  Where the boss stands at the ward's rim, its ring straddles the
        //  ward: Ada stands outside it and Bo inside the ward, both in the
        //  ring.
        const standAt = (metres: number) => ({
            x: ward.x + away.x * metres,
            y: at.y,
            z: ward.z + away.z * metres,
        });
        const rim = pineWard.radius.start;
        const bo = joinPlayer(night, "bo", 0).character;
        runStep(night, (step) => {
            teleport(step, boss, { position: standAt(rim + 1) });
            teleport(step, character, {
                position: standAt(rim + 1 + insideRing),
            });
            teleport(step, bo, { position: standAt(rim + 1 - insideRing) });
        });
        night.step(pineBossBlow.windUpSeconds + 0.3);
        expect(health(bo)?.current).toBe(100 - pineBossBlow.damage);
        expect(health(character)?.current).toBe(100 - pineBossBlow.damage);
    });

    it("misses a player who steps back out of reach during the tell", async () => {
        const { night, boss, character } = await openTell();
        const at = boss.get(TransformTrait)?.position;
        const feet = character.get(TransformTrait)?.position;
        if (!at || !feet) throw new Error("No bodies.");
        const back = new Vector3(feet.x - at.x, 0, feet.z - at.z).normalize();
        runStep(night, (step) =>
            teleport(step, character, {
                position: {
                    x: feet.x + back.x * 6,
                    y: feet.y,
                    z: feet.z + back.z * 6,
                },
            }),
        );
        night.step(pineBossBlow.windUpSeconds);
        expect(health(character)?.current).toBe(100);
    });
});
