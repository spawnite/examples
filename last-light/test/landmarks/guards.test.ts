// @vitest-environment node
import { afterAll, describe, expect, it } from "vitest";
import { registerMap } from "@spawnite/engine";
import { gridMap } from "@spawnite/schema";
import {
    addItem,
    countItem,
    inventory,
    InventoryTrait,
} from "@spawnite/engine/inventory";
import { hasLineOfSight } from "@spawnite/engine/abilities";
import {
    addOrSetTrait,
    addTrait,
    ChaseTrait,
    CommandStatus,
    emitEvent,
    createQuery,
    dealDamage,
    destroy,
    findCharacter,
    findCommandResult,
    HealthTrait,
    readInstigator,
    readPlayers,
    readTickRate,
    spawn,
    measureLength,
    readEach,
    readUnixSeconds,
    requireAuthority,
    TransformTrait,
    writeCommand,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    readHeldEvents,
    readWritableWorld,
    removePlayer,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { Vector3 } from "three";
import {
    deepBodyBound,
    DeepShadeState,
    DeepShadeTrait,
    guardNoticeReaches,
    NoticeCue,
    spawnDeepShade,
    wildNoticeReaches,
} from "../../src/deep/population";
import { guardCell, LandmarkGuardTrait } from "../../src/deep/traits";
import {
    casterLeash,
    casterNoticeSeconds,
    guardBarkSeconds,
    guardPassSeconds,
    GuardsStirredEvent,
    guardSleepReach,
    guardWakeReach,
    readGuardReturnAt,
    readPatrolPoint,
} from "../../src/landmarks/guards";
import { readSiteState, SiteState } from "../../src/landmarks/siteStates";
import { findGuardian } from "../../src/landmarks/guardian";
import { readSiteReserve } from "../../src/landmarks/siteRoom";
import { findCampChest } from "../../src/landmarks/chest";
import {
    burntCamps,
    deepBurntCamps,
    guardReturn,
    isInLandmarkClearing,
    placeInYard,
    roadPosts,
    sulfurWorkings,
    watchpost,
    type BurntCampSite,
    type SulfurWorkingSite,
    type WatchFortSite,
} from "../../src/landmarks/sites";
import { ShadeKind, shadeCapsules, ShadeTrait } from "../../src/night/shades";
import { keeperCapsule } from "../../src/movement/keeperBody";
import { Band, readSiteId } from "../../src/gathering/bands";
import { NodeHitEvent } from "../../src/gathering/gather";
import {
    findNodeEntity,
    GatherNodeTrait,
    NodeStatesTrait,
    writeNodeState,
} from "../../src/gathering/nodes";
import { gathering } from "../../src/gathering/gathering.plugin";
import { GatherSitesTrait } from "../../src/gathering/scatter";
import { Tool } from "../../src/gathering/kinds";
import { openDeepNight, type DeepNightScene } from "../deep/nightScene";
import { creatureWalkShare } from "../../src/night/table";
import { carriedLantern } from "../../src/night/light";
import { readGroundHeight } from "../../src/night/ground";

//  A landmark's own watch on the meadow, by day: its patrol's two shades
//  and its caster stand as a player nears, apart from every cell; the
//  patrol walks its loop; the caster warns before it runs and gives up at
//  its leash; and its guards stand again by the one return rule, out of the
//  player's sight.

/** The watchpost, moved onto the meadow's middle, its gate to the east. */
const site: WatchFortSite = {
    ...watchpost,
    middle: { x: 0, z: 0 },
    gateBearing: 0,
    band: Band.Second,
    patrol: { ...watchpost.patrol, shades: 2 },
};
const daySecond = 600;

const guardQuery = createQuery(LandmarkGuardTrait, ShadeTrait);

/** The standing guards, by slot. */
function readGuards(world: World): Map<number, Entity> {
    const found = new Map<number, Entity>();
    readEach(world, guardQuery, ([guard], entity) => {
        //  A guardian, slot -1, is `guardian.test.ts`'s.
        if (entity.isAlive() && guard.slot >= 0) found.set(guard.slot, entity);
    });
    return found;
}

const caster = (world: World) => readGuards(world).get(site.patrol.shades);

function addStillPlayer(
    scene: DeepNightScene,
    name: string,
    x: number,
    z: number,
) {
    const world = readWritableWorld(scene.world);
    const character = spawnBareCharacter(world, {
        position: new Vector3(x, readGroundHeight(world, x, z) + 0.5, z),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(world, { name, controlled: character });
}

function stepUntilWatchStands(scene: DeepNightScene) {
    const tickRate = readTickRate(scene.world);
    for (
        let tick = 0;
        tick <= guardPassSeconds * tickRate &&
        readGuards(scene.world).size === 0;
        tick++
    )
        scene.step(1 / tickRate);
    return readGuards(scene.world);
}

describe("a landmark's watch", () => {
    it("stands its patrol's two shades and its caster as a player nears, and none for a cell", async () => {
        const scene = await openDeepNight({ second: daySecond, sites: [site] });
        scene.join("ada", 0, 45);
        scene.step(1);
        const guards = readGuards(scene.world);
        expect(guards.size).toBe(3);
        expect(
            [...guards.values()].map((each) => each.get(ShadeTrait)?.kind),
        ).toEqual([ShadeKind.Shade, ShadeKind.Shade, ShadeKind.Caster]);
        for (const guard of guards.values())
            expect(guard.get(DeepShadeTrait)?.cell).toBe(guardCell);
        if (!site.caster) throw new Error("The fort has no caster post.");
        const post = placeInYard(site, site.caster);
        expect(
            caster(scene.world)?.get(TransformTrait)?.position.x,
        ).toBeCloseTo(post.x, 0);
        expect(
            caster(scene.world)?.get(TransformTrait)?.position.z,
        ).toBeCloseTo(post.z, 0);
        expect(guardWakeReach).toBeGreaterThan(45);
    });

    it("wakes the fort watch outside an in-yard player's sight with room between every body", async () => {
        const scene = await openDeepNight({ second: daySecond, sites: [site] });
        scene.join("ada", site.middle.x, site.middle.z);
        scene.step(0.5);
        const guards = [...readGuards(scene.world).values()];
        expect(guards).toHaveLength(3);
        const points = guards.map((guard) => {
            const at = guard.get(TransformTrait)?.position;
            if (!at) throw new Error("A standing guard has no position.");
            return at;
        });
        for (const [index, point] of points.entries()) {
            expect(Math.hypot(point.x, point.z)).toBeGreaterThan(40);
            for (const other of points.slice(index + 1))
                expect(
                    Math.hypot(point.x - other.x, point.z - other.z),
                ).toBeGreaterThan(3);
        }
    });

    it("returns the fort watch with room between guards when a crowd watches the whole ring", async () => {
        const scene = await openDeepNight({ second: daySecond, sites: [site] });
        const ada = scene.join("ada", 0, 46);
        scene.step(1);
        const guards = readGuards(scene.world);
        expect(guards.size).toBe(3);
        for (const guard of guards.values()) fell(scene, guard);
        scene.step(1);
        scene.moveTo(ada.character, 0, 0);
        if (!site.caster) throw new Error("The fort has no caster post.");
        const posts = [
            { x: site.patrol.radius, z: 0 },
            { x: -site.patrol.radius, z: 0 },
            placeInYard(site, site.caster),
        ];
        for (const [index, { x, z }] of posts.entries())
            addStillPlayer(scene, "post" + index, x, z);
        const ring = Array.from({ length: 24 }, (_, turn) => {
            const angle = (turn * Math.PI) / 12;
            return addStillPlayer(
                scene,
                "ring" + turn,
                45 * Math.cos(angle),
                45 * Math.sin(angle),
            );
        });
        wait(scene, guardReturn.mostSeconds + 30);
        const [bark] = stepHearing(scene, 1);
        expect(bark).toBeDefined();
        expect(readGuards(scene.world).size).toBe(0);
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(0);
        const world = readWritableWorld(scene.world);
        for (const [turn, player] of ring.entries())
            if (turn % 2 === 1) removePlayer(world, player);
        const returned = [...stepUntilWatchStands(scene).values()];
        expect(returned).toHaveLength(3);
        const points = returned.map((guard) => {
            const at = guard.get(TransformTrait)?.position;
            const kind = guard.get(ShadeTrait)?.kind;
            if (!at || !kind) throw new Error("A returned guard needs a body.");
            return { at, radius: shadeCapsules[kind].radius };
        });
        for (const [index, { at, radius }] of points.entries()) {
            for (const player of readPlayers(scene.world)) {
                const feet = findCharacter(scene.world, player)?.get(
                    TransformTrait,
                )?.position;
                if (!feet) throw new Error("A player has no position.");
                expect(
                    Math.hypot(at.x - feet.x, at.z - feet.z),
                ).toBeGreaterThan(keeperCapsule.radius + radius);
            }
            for (const other of points.slice(index + 1))
                expect(
                    Math.hypot(at.x - other.at.x, at.z - other.at.z),
                ).toBeGreaterThan(radius + other.radius);
        }
    }, 60_000);

    it("returns the whole watch when the breaker fits in fewer places", async () => {
        const fort: WatchFortSite = {
            ...site,
            band: Band.Third,
            patrol: { ...site.patrol, shades: 3 },
            heavy: { right: 23.5, ahead: 0 },
        };
        const scene = await openDeepNight({ second: daySecond, sites: [fort] });
        const ada = scene.join("ada", 0, 46);
        scene.step(1);
        const guards = readGuards(scene.world);
        expect(guards.size).toBe(5);
        for (const guard of guards.values()) fell(scene, guard);
        scene.step(1);
        scene.moveTo(ada.character, 0, 0);
        if (!fort.caster || !fort.heavy)
            throw new Error("The fort needs both elite posts.");
        const posts = [
            ...Array.from({ length: 3 }, (_, slot) =>
                readPatrolPoint(fort, (slot * 2 * Math.PI) / 3),
            ),
            placeInYard(fort, fort.caster),
            placeInYard(fort, fort.heavy),
        ];
        for (const [index, { x, z }] of posts.entries())
            addStillPlayer(scene, "post" + index, x, z);
        for (let turn = 1; turn < 24; turn++) {
            const angle = (turn * Math.PI) / 12;
            addStillPlayer(
                scene,
                "ring" + turn,
                46 * Math.cos(angle),
                46 * Math.sin(angle),
            );
        }
        wait(scene, guardReturn.mostSeconds + 30);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        wait(scene, guardBarkSeconds);
        const returned = stepUntilWatchStands(scene);
        expect(returned.size).toBe(5);
        const breaker = [...returned.values()].find(
            (guard) => guard.get(ShadeTrait)?.kind === ShadeKind.Breaker,
        );
        const at = breaker?.get(TransformTrait)?.position;
        if (!at) throw new Error("The breaker needs a place.");
        for (const player of readPlayers(scene.world)) {
            const feet = findCharacter(scene.world, player)?.get(
                TransformTrait,
            )?.position;
            if (!feet) throw new Error("A player has no place.");
            expect(Math.hypot(at.x - feet.x, at.z - feet.z)).toBeGreaterThan(
                keeperCapsule.radius + shadeCapsules[ShadeKind.Breaker].radius,
            );
        }
    }, 60_000);

    it.each([true, false])(
        "plans a warned return with its guardian standing: %s",
        async (guardianStands) => {
            const scene = await openDeepNight({
                second: daySecond,
                sites: [site],
            });
            const ada = scene.join("ada", 0, 46);
            scene.step(1);
            const guardian = findGuardian(scene.world, site.id);
            if (!guardian) throw new Error("The fort needs a guardian.");
            if (!guardianStands) fell(scene, guardian);
            for (const guard of readGuards(scene.world).values())
                fell(scene, guard);
            scene.step(1);
            scene.moveTo(ada.character, 0, 0);
            addStillPlayer(scene, "east", 45, 0);
            addStillPlayer(scene, "north", 0, 45);
            wait(scene, guardReturn.mostSeconds + 30);
            expect(stepHearing(scene, 1)).toHaveLength(1);
            const x = 45 * Math.cos((5 * Math.PI) / 6);
            const z = 45 * Math.sin((5 * Math.PI) / 6);
            if (guardianStands) scene.moveTo(guardian, x, z);
            wait(scene, guardBarkSeconds);
            const returned = stepUntilWatchStands(scene);
            expect(returned.size).toBe(3);
            if (guardianStands) {
                const guardianAt = guardian.get(TransformTrait)?.position;
                if (!guardianAt) throw new Error("The guardian has no place.");
                for (const guard of returned.values()) {
                    const at = guard.get(TransformTrait)?.position;
                    const kind = guard.get(ShadeTrait)?.kind;
                    if (!at || !kind) throw new Error("A guard needs a body.");
                    expect(
                        Math.hypot(at.x - guardianAt.x, at.z - guardianAt.z),
                    ).toBeGreaterThan(
                        shadeCapsules[ShadeKind.Guardian].radius +
                            shadeCapsules[kind].radius,
                    );
                }
            } else {
                const at = returned.get(0)?.get(TransformTrait)?.position;
                expect(at?.x).toBeCloseTo(x);
                expect(at?.z).toBeCloseTo(z);
            }
        },
        60_000,
    );

    it("walks its patrol round the yard's loop", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [site],
        });
        scene.join("ada", 0, 48);
        scene.step(1);
        const shade = readGuards(scene.world).get(0);
        const from = shade?.get(TransformTrait)?.position.clone();
        scene.step(10);
        const to = shade?.get(TransformTrait)?.position;
        if (!from || !to) throw new Error("no patrol");
        // About 10 m of its 1.05 m/s walk around the patrol loop.
        expect(measureLength(to.x - from.x, to.z - from.z)).toBeGreaterThan(6);
        expect(measureLength(to.x, to.z)).toBeGreaterThan(
            site.patrol.radius - 3,
        );
        expect(measureLength(to.x, to.z)).toBeLessThan(site.patrol.radius + 3);
    }, 30_000);

    it("holds its caster on its notice for its warning, then gives up past its leash", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [site],
        });
        if (!site.caster) throw new Error("The test's fort has a caster.");
        const post = placeInYard(site, site.caster);
        // She wakes the watch from far enough that its caster can stand
        // directly at the post this warning test measures.
        const { character } = scene.join("ada", post.x, post.z + 46);
        scene.step(1);
        const watch = caster(scene.world);
        if (!watch) throw new Error("no caster");
        scene.moveTo(character, post.x + 6, post.z);
        const at = watch.get(TransformTrait)?.position;
        expect(
            measureLength((at?.x ?? 0) - post.x, (at?.z ?? 0) - post.z),
        ).toBeLessThan(1.5);
        scene.step(0.6);
        expect(watch.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Chasing);
        expect(watch.get(ChaseTrait)?.speed).toBe(0);
        expect(casterNoticeSeconds).toBe(1.2);
        // Put the caster past its leash from its post and watch it head home.
        scene.moveTo(watch, post.x + casterLeash + 2, post.z);
        scene.step(0.2);
        expect(watch.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Returning);
    }, 60_000);

    it("sees a lit lamp from its watch's 25 m, past a wild caster's 17 m, and holds its player to its leash and its 40 m gunshot", async () => {
        //  A fort's watch sees from afar, by the lamp every character
        //  carries lit; the wild Deep's creatures notice from two thirds
        //  of it.
        expect(guardNoticeReaches[ShadeKind.Caster]).toEqual({
            [NoticeCue.Lamp]: 25,
            [NoticeCue.Gunshot]: 40,
        });
        expect(wildNoticeReaches[ShadeKind.Caster][NoticeCue.Lamp]).toBe(17);
        // Keep the caster over the meadow's sightline fixture as its yard moves.
        const sightlineFort = { ...site, middle: { x: -3, z: 0 } };
        const scene = await openDeepNight({
            second: daySecond,
            sites: [sightlineFort],
            carried: carriedLantern,
        });
        if (!sightlineFort.caster)
            throw new Error("The test's fort has a caster.");
        const post = placeInYard(sightlineFort, sightlineFort.caster);
        const { character } = scene.join("ada", post.x + 32, post.z);
        //  35 s at the speeds the creatures were built at.
        scene.step(35 / creatureWalkShare);
        const watch = caster(scene.world);
        if (!watch) throw new Error("no caster");
        expect(watch.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Idle);
        //  East of its post, 22 m off, the meadow's rise hides her, and it
        //  sees nothing.
        scene.moveTo(character, post.x + 22, post.z);
        scene.step(0.6);
        expect(watch.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Idle);
        //  South (+z), as far, it sees her clear.
        scene.moveTo(character, post.x, post.z + 22);
        scene.step(0.6);
        expect(watch.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Chasing);
        //  Still on its notice at its post, it holds a player inside its
        //  25 m leash and 40 m gunshot, 65 m, where a wild caster's 27 m
        //  would have let her go at 52 m: 64 m and 66 m off toward the
        //  meadow's far corner, the one way it runs that far.
        expect(
            casterLeash +
                guardNoticeReaches[ShadeKind.Caster][NoticeCue.Gunshot],
        ).toBe(65);
        scene.moveTo(character, post.x - 50.75, post.z - 38.99);
        scene.step(0.2);
        expect(watch.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Chasing);
        scene.moveTo(character, post.x - 52.34, post.z - 40.21);
        scene.step(0.2);
        //  It gives up for its den, where it stands already.
        expect(watch.isAlive()).toBe(true);
        expect(watch.get(DeepShadeTrait)?.state).not.toBe(
            DeepShadeState.Chasing,
        );
        expect(watch.get(ChaseTrait)?.target).toBe(
            watch.get(DeepShadeTrait)?.den,
        );
    }, 60_000);

    it("stands no fallen guard again while one of its watch stands, and stands the whole watch once it sleeps", async () => {
        const scene = await openDeepNight({ second: daySecond, sites: [site] });
        const { player } = scene.join("ada", 0, 30);
        scene.step(1);
        const first = readGuards(scene.world).get(0);
        if (!first) throw new Error("no guard");
        dealDamage(requireAuthority(scene.world), first, { amount: 1000 });
        scene.step(1);
        expect(readGuards(scene.world).has(0)).toBe(false);
        //  Long past the old 5 minutes, the fight is not cleared.
        const writable = readWritableWorld(scene.world);
        setUnixSeconds(writable, readUnixSeconds(scene.world) + 20 * 60);
        scene.step(1);
        expect(readGuards(scene.world).has(0)).toBe(false);
        //  She leaves, the watch sleeps, and the fight she left is dropped.
        removePlayer(writable, player);
        scene.step(20);
        expect(readGuards(scene.world).size).toBe(0);
        const back = scene.join("ada", 0, 30);
        scene.step(1);
        const again = readGuards(scene.world).get(0);
        expect(again).toBeDefined();
        const at = again?.get(TransformTrait)?.position;
        const feet = back.character.get(TransformTrait)?.position;
        if (!at || !feet) throw new Error("no position");
        expect(
            measureLength(at.x - feet.x, at.z - feet.z),
        ).toBeGreaterThanOrEqual(39);
    }, 30_000);
});

/** The first burnt camp, moved onto the meadow's middle. */
const camp: BurntCampSite = {
    ...burntCamps[0],
    middle: { x: 0, z: 0 },
    gateBearing: 0,
};

/** The camp off the meadow's south edge, so a player at its north edge
 *  stands past the wake reach and within the bark's. */
const farCamp: BurntCampSite = { ...camp, middle: { x: 0, z: -90 } };

/** On the meadow, inside `farCamp`'s wake reach, and past it. */
const nearFarCamp = -40;
const pastFarCamp = 5;

/** Takes the whole health of `guard`, as a player's last shot does. */
function fell(scene: DeepNightScene, guard: Entity | undefined) {
    if (!guard) throw new Error("no guard");
    //  By the room's first player, so the clear credits someone.
    const [player] = readPlayers(scene.world);
    const character = player && findCharacter(scene.world, player);
    dealDamage(requireAuthority(scene.world), guard, {
        amount: 1000,
        ...(character && {
            instigator: readInstigator(scene.world, character),
        }),
    });
}

/** Steps `scene` `seconds` a tick at a time, and every bark held on any
 *  tick, since a held event lasts its tick alone. */
function stepHearing(scene: DeepNightScene, seconds: number) {
    const heard: { returnAtSeconds: number }[] = [];
    for (let tick = 0; tick < Math.round(seconds * 60); tick++) {
        scene.step(1 / 60);
        heard.push(...readHeldEvents(scene.world, GuardsStirredEvent));
    }
    return heard;
}

/** Moves the room's clock on `seconds`. */
function wait(scene: DeepNightScene, seconds: number) {
    const writable = readWritableWorld(scene.world);
    setUnixSeconds(writable, readUnixSeconds(scene.world) + seconds);
}

describe("a burnt camp's guards", () => {
    it("stand as two band-1 shades on the built patrol, with no caster", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [camp],
        });
        scene.join("ada", 0, 40);
        scene.step(1);
        const guards = readGuards(scene.world);
        expect(
            [...guards.values()].map((each) => each.get(ShadeTrait)?.kind),
        ).toEqual([ShadeKind.Shade, ShadeKind.Shade]);
        for (const guard of guards.values()) {
            expect(guard.get(DeepShadeTrait)?.cell).toBe(guardCell);
            expect(guard.get(LandmarkGuardTrait)?.site).toBe(camp.id);
        }
        expect(camp.band).toBe(Band.First);
    });

    it("return 5 minutes after the clear while a player stays in the yard, and none stands while one is up", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [camp],
        });
        scene.join("ada", 0, 5);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        scene.step(1);
        //  One stands, so the fallen one waits, long past any return.
        wait(scene, guardReturn.mostSeconds + 30);
        scene.step(1);
        expect([...readGuards(scene.world).keys()]).toEqual([1]);
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        //  She stays: past the 90 s, short of the 5 minutes.
        wait(scene, guardReturn.mostSeconds - 20);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(0);
        wait(scene, 13);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        expect(readGuards(scene.world).size).toBe(0);
        scene.step(guardBarkSeconds + 1);
        expect(
            [...readGuards(scene.world).keys()].sort((a, b) => a - b),
        ).toEqual([0, 1]);
        expect(guardReturn).toEqual({ emptySeconds: 90, mostSeconds: 300 });
    });

    it("wait the 5 minutes while a player stands 3 m outside the yard, inside the wake reach", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [camp],
        });
        const { character } = scene.join("ada", 0, 5);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        scene.moveTo(character, 0, camp.yardRadius + 3);
        scene.step(1);
        //  Past the 90 s: no bark and no guard while she stands near.
        wait(scene, guardReturn.emptySeconds + 10);
        expect(stepHearing(scene, 1)).toEqual([]);
        expect(readGuards(scene.world).size).toBe(0);
        wait(scene, guardReturn.mostSeconds - guardReturn.emptySeconds - 18);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(2);
    });

    it("return 90 s after the last player leaves the wake reach, warned by the bark once one comes back", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [farCamp],
        });
        const { character } = scene.join("ada", 0, nearFarCamp);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        const clearedAt = readUnixSeconds(scene.world);
        //  Past the wake reach and inside the sleep reach, which keeps the
        //  clear's watch.
        expect(pastFarCamp - farCamp.middle.z).toBeGreaterThan(guardWakeReach);
        expect(pastFarCamp - farCamp.middle.z).toBeLessThan(guardSleepReach);
        scene.moveTo(character, 0, pastFarCamp);
        scene.step(1);
        wait(scene, guardReturn.emptySeconds + 2);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(0);
        //  Back inside the reach, long short of the 5 minutes.
        scene.moveTo(character, 0, nearFarCamp);
        const [bark] = stepHearing(scene, 1);
        expect(bark).toMatchObject({ site: farCamp.id });
        expect((bark?.returnAtSeconds ?? 0) - clearedAt).toBeLessThan(
            guardReturn.mostSeconds - 60,
        );
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(2);
        expect(guardBarkSeconds).toBe(5);
    });

    it("wait the 5 minutes while one of two players stays inside the wake reach", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [farCamp],
        });
        const ada = scene.join("ada", 0, nearFarCamp);
        scene.join("bo", 0, nearFarCamp);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        scene.moveTo(ada.character, 0, pastFarCamp);
        scene.step(1);
        wait(scene, guardReturn.emptySeconds + 10);
        expect(stepHearing(scene, 1)).toEqual([]);
        expect(readGuards(scene.world).size).toBe(0);
        wait(scene, guardReturn.mostSeconds - guardReturn.emptySeconds - 18);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(2);
    });
});

describe("readGuardReturnAt", () => {
    it("returns 5 minutes after the clear while the yard is held, and 90 s after it empties, whichever comes first", () => {
        expect(
            readGuardReturnAt({ clearedAtSeconds: 1000, emptiedAtSeconds: -1 }),
        ).toBe(1300);
        expect(
            readGuardReturnAt({
                clearedAtSeconds: 1000,
                emptiedAtSeconds: 1000,
            }),
        ).toBe(1090);
        expect(
            readGuardReturnAt({
                clearedAtSeconds: 1000,
                emptiedAtSeconds: 1100,
            }),
        ).toBe(1190);
        expect(
            readGuardReturnAt({
                clearedAtSeconds: 1000,
                emptiedAtSeconds: 1250,
            }),
        ).toBe(1300);
    });
});

describe("a burnt camp's return past a crowd", () => {
    it("stands every guard at its return, warned by the bark, though a crowd watches every point", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [camp],
        });
        //  The posts stand at (7.5, 0) and (-7.5, 0), slot 0's and slot 1's.
        const { character } = scene.join("ada", 0, 35);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        expect(findCampChest(scene.world, camp.id)).not.toBeNull();
        //  Every point of the 45 m ring and both posts within 40 m of a
        //  player.
        scene.moveTo(character, 0, 48);
        scene.join("bo", 48, 0);
        scene.join("cy", -48, 0);
        scene.join("di", 0, -48);
        scene.join("ed", -35, 0);
        scene.join("fay", 35, 0);
        //  Past the return, the bark still comes first, 5 s ahead.
        wait(scene, guardReturn.mostSeconds + 30);
        const [bark] = stepHearing(scene, 1);
        expect(bark).toBeDefined();
        expect(readGuards(scene.world).size).toBe(0);
        scene.step(guardBarkSeconds + 1);
        expect(findCampChest(scene.world, camp.id)).toBeNull();
        expect(
            [...readGuards(scene.world).keys()].sort((a, b) => a - b),
        ).toEqual([0, 1]);
    });

    it("keeps a clear whose return passed while nobody was near, and barks and stands its guards past a crowd once one comes", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [camp],
        });
        const ada = scene.join("ada", 0, 35);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        //  Nobody near through the return.
        removePlayer(readWritableWorld(scene.world), ada.player);
        wait(scene, guardReturn.mostSeconds + 30);
        scene.step(1);
        expect(findCampChest(scene.world, camp.id)).not.toBeNull();
        //  A crowd comes, watching every point and both posts.
        scene.join("bo", 0, 48);
        scene.join("cy", 48, 0);
        scene.join("di", -48, 0);
        scene.join("ed", 0, -48);
        scene.join("fay", -35, 0);
        scene.join("gus", 35, 0);
        const [bark] = stepHearing(scene, 1);
        expect(bark).toBeDefined();
        expect(readGuards(scene.world).size).toBe(0);
        scene.step(guardBarkSeconds + 1);
        expect(findCampChest(scene.world, camp.id)).toBeNull();
        expect(readGuards(scene.world).size).toBe(2);
    });
});

describe("a burnt camp's return after its warned player left", () => {
    it("barks again for the next player to wake it, and stands its guards 5 s after", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [camp],
        });
        const ada = scene.join("ada", 0, 35);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        wait(scene, guardReturn.mostSeconds);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        //  Ada leaves before the guards stand; nobody wakes the site.
        removePlayer(readWritableWorld(scene.world), ada.player);
        scene.step(guardBarkSeconds + 2);
        expect(readGuards(scene.world).size).toBe(0);
        expect(findCampChest(scene.world, camp.id)).not.toBeNull();
        //  Bo comes: a bark of Bo's own, then the guards.
        scene.join("bo", 0, 35);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        expect(readGuards(scene.world).size).toBe(0);
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(2);
    });
});

describe("a burnt camp's warning when its player leaves before its return", () => {
    it("takes the warning away on its first pass asleep, so a comer before the return hears a bark of its own", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [camp],
        });
        const ada = scene.join("ada", 0, 35);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        wait(scene, guardReturn.mostSeconds - guardBarkSeconds);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        removePlayer(readWritableWorld(scene.world), ada.player);
        scene.step(1);
        //  Bo comes before the warned second.
        scene.join("bo", 0, 35);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        expect(readGuards(scene.world).size).toBe(0);
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(2);
    });
});

describe("a burnt camp's warning as its player crosses the wake reach", () => {
    it("keeps its warning while its player stays within its bark's reach, so a step out of 80 m and back barks no second time", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [farCamp],
        });
        const ada = scene.join("ada", 0, -40);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        wait(scene, guardReturn.mostSeconds - guardBarkSeconds);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        //  Ada steps past the wake reach and back, twice, inside the
        //  bark's 120 m.
        for (let crossing = 0; crossing < 2; crossing++) {
            scene.moveTo(ada.character, 0, farCamp.middle.z + 95);
            expect(stepHearing(scene, 0.5)).toEqual([]);
            scene.moveTo(ada.character, 0, -40);
            expect(stepHearing(scene, 0.5)).toEqual([]);
        }
        //  Ada waits past the wake reach through the warned second: the
        //  guards stand as the bark said, and the chest goes with them.
        scene.moveTo(ada.character, 0, farCamp.middle.z + 95);
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(2);
        expect(findCampChest(scene.world, farCamp.id)).toBeNull();
    });
});

describe("a burnt camp's return as a player comes back", () => {
    it("starts the 90 s again on a return into the wake reach before them", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [farCamp],
        });
        const { character } = scene.join("ada", 0, nearFarCamp);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        scene.moveTo(character, 0, pastFarCamp);
        scene.step(1);
        //  Back in the reach 60 s on, then out again.
        wait(scene, 60);
        scene.moveTo(character, 0, nearFarCamp);
        scene.step(1);
        scene.moveTo(character, 0, pastFarCamp);
        scene.step(1);
        //  Past the first 90 s, short of the second: no bark on a return.
        wait(scene, 40);
        scene.moveTo(character, 0, nearFarCamp);
        expect(stepHearing(scene, 1)).toEqual([]);
        expect(readGuards(scene.world).size).toBe(0);
    });
});

describe("a burnt camp's return at the 90 s", () => {
    it("starts them over on a return just short of them, and warns a whole 5 s on a return once they ran", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [farCamp],
        });
        const { character } = scene.join("ada", 0, nearFarCamp);
        scene.step(1);
        fell(scene, readGuards(scene.world).get(0));
        fell(scene, readGuards(scene.world).get(1));
        scene.step(1);
        scene.moveTo(character, 0, pastFarCamp);
        scene.step(1);
        //  Back 3 s short of the 90 s: no bark, and the count starts over.
        wait(scene, guardReturn.emptySeconds - 3);
        scene.moveTo(character, 0, nearFarCamp);
        expect(stepHearing(scene, 1)).toEqual([]);
        scene.moveTo(character, 0, pastFarCamp);
        scene.step(1);
        //  Back once the 90 s ran: the bark gives its whole 5 s.
        wait(scene, guardReturn.emptySeconds + 1);
        scene.moveTo(character, 0, nearFarCamp);
        const heardAt = readUnixSeconds(scene.world);
        const [bark] = stepHearing(scene, 1);
        expect(bark).toMatchObject({ site: farCamp.id });
        expect((bark?.returnAtSeconds ?? 0) - heardAt).toBeGreaterThanOrEqual(
            guardBarkSeconds,
        );
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(2);
    });
});

describe("a sulfur working's return", () => {
    const noticeGround = "working-notice";
    afterAll(registerMap(noticeGround, { ...gridMap, size: 100, cell: 2 }));
    /** The first working, moved onto the meadow's middle. */
    const working: SulfurWorkingSite = {
        ...sulfurWorkings[0],
        middle: { x: 0, z: 0 },
        gateBearing: 0,
    };

    it("keeps each idle common's den at its post", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [working],
        });
        scene.join("ada", 0, 65);
        scene.step(1);
        const guards = [...readGuards(scene.world).values()];
        expect(guards.length).toBeGreaterThan(0);
        const posts = guards.map((guard) =>
            guard
                .get(DeepShadeTrait)
                ?.den?.get(TransformTrait)
                ?.position.clone(),
        );
        expect(posts.every((post) => post !== undefined)).toBe(true);
        scene.step(8);
        expect(
            guards.map(
                (guard) =>
                    guard.get(DeepShadeTrait)?.den?.get(TransformTrait)
                        ?.position,
            ),
        ).toEqual(posts);
    });

    it("turns each idle common standing at its post through a slow look round, out from the yard and to either side", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [working],
        });
        scene.join("ada", 0, 65);
        scene.step(1);
        const guards = [...readGuards(scene.world).values()];
        expect(guards.length).toBeGreaterThan(0);
        /** Each guard's turn from the way out of the yard's middle through
         *  its post, its place's distance from its post, a reading a half
         *  second for 30 s. */
        const reads = guards.map(() => ({ turns: [] as number[], off: 0 }));
        for (let read = 0; read < 60; read++) {
            scene.step(0.5);
            for (const [index, guard] of guards.entries()) {
                const post = guard
                    .get(DeepShadeTrait)
                    ?.den?.get(TransformTrait)?.position;
                const transform = guard.get(TransformTrait);
                if (!post || !transform) throw new Error("no post");
                const out = Math.atan2(
                    -(post.x - working.middle.x),
                    -(post.z - working.middle.z),
                );
                const ahead = new Vector3(0, 0, -1).applyQuaternion(
                    transform.rotation,
                );
                const facing = Math.atan2(-ahead.x, -ahead.z);
                const turn = Math.atan2(
                    Math.sin(facing - out),
                    Math.cos(facing - out),
                );
                reads[index].turns.push(turn);
                reads[index].off = Math.max(
                    reads[index].off,
                    Math.hypot(
                        transform.position.x - post.x,
                        transform.position.z - post.z,
                    ),
                );
            }
        }
        for (const { turns, off } of reads) {
            //  0.6 rad either side, so it reads as a look round, once it
            //  has turned from the way it stood up facing.
            const settled = turns.slice(10);
            expect(Math.min(...settled)).toBeLessThan(-0.55);
            expect(Math.max(...settled)).toBeGreaterThan(0.55);
            expect(Math.max(...settled.map(Math.abs))).toBeLessThan(0.65);
            expect(off).toBeLessThan(0.5);
        }
    });

    it.each([
        {
            label: "its guard within 25 m of the node",
            metres: 24.8,
            site: working.id,
            inYard: true,
            hears: true,
        },
        {
            label: "its guard past 25 m of the node",
            metres: 25.2,
            site: working.id,
            inYard: true,
            hears: false,
        },
        {
            label: "a guard from another watch",
            metres: 16,
            site: "another-watch",
            inYard: true,
            hears: false,
        },
        {
            label: "an ordinary Deep shade",
            metres: 16,
            site: null,
            inYard: true,
            hears: false,
        },
        {
            label: "its guard when the striker stands outside the yard",
            metres: 16,
            site: working.id,
            inYard: false,
            hears: false,
        },
    ])(
        "handles a strike heard by $label",
        async ({ metres, site, inYard, hears }) => {
            const scene = await openDeepNight({
                map: noticeGround,
                second: daySecond,
                sites: [working],
            });
            const writer = requireAuthority(scene.world);
            const vein = working.nodes[0];
            const { x, z } = placeInYard(working, vein.at);
            // The striker stands farther from the guard than the node does.
            const { character } = scene.join("ada", x + (inYard ? 1.4 : 18), z);
            const guardX = x - metres;
            const guard = spawnDeepShade(writer, {
                kind: ShadeKind.Shade,
                band: working.band,
                cell: site ? guardCell : 0,
                at: {
                    x: guardX,
                    y: readGroundHeight(scene.world, guardX, z),
                    z,
                },
            });
            if (site)
                addTrait(writer, guard, LandmarkGuardTrait, { site, slot: -1 });
            const node = spawn(writer, {
                position: [x, 0, z],
                traits: [
                    GatherNodeTrait({
                        kind: vein.kind,
                        siteId: readSiteId(vein.kind, x, z),
                    }),
                ],
            });

            scene.step(0.5);
            expect(guard.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Idle);
            expect(hasLineOfSight(scene.world, guard, character)).toBe(true);
            emitEvent(
                writer,
                NodeHitEvent,
                {
                    by: character,
                    health: 75,
                    swingStartAtSeconds: 0,
                    fallX: 1,
                    fallZ: 0,
                },
                { entity: node },
            );
            scene.step(0.7);
            expect(guard.get(DeepShadeTrait)?.state).toBe(
                hears ? DeepShadeState.Chasing : DeepShadeState.Idle,
            );
        },
    );

    it("alerts an idle guard on the pick's last hit and keeps it idle through an interrupted swing", async () => {
        const scene = await openDeepNight({
            map: noticeGround,
            second: daySecond,
            sites: [working],
        });
        const { world } = scene;
        const writer = requireAuthority(world);
        const [vein] = working.nodes;
        const { x, z } = placeInYard(working, vein.at);
        const siteId = readSiteId(vein.kind, x, z);
        const { player, character } = scene.join("ada", x + 1.4, z);
        addOrSetTrait(writer, world, GatherSitesTrait, {
            sites: [{ id: siteId, kind: vein.kind, x, z }],
        });
        if (countItem(character, Tool.Pick) === 0)
            addItem(writer, character, { item: Tool.Pick, count: 1 });
        const hotbarSlot = character
            .get(InventoryTrait)
            ?.stacks.findIndex((stack) => stack?.item === Tool.Pick);
        expect(hotbarSlot).toBeGreaterThanOrEqual(0);
        writeCommand(writer, player, {
            command: inventory.commands.select,
            entity: character,
            payload: { hotbarSlot: hotbarSlot! },
        });
        // The working's actual vein collider would block a guard looking
        // straight through the rock at the player.
        const guardZ = z - 24.8;
        const guard = spawnDeepShade(writer, {
            kind: ShadeKind.Shade,
            band: working.band,
            cell: guardCell,
            at: { x, y: readGroundHeight(world, x, guardZ), z: guardZ },
        });
        addTrait(writer, guard, LandmarkGuardTrait, {
            site: working.id,
            slot: -1,
        });
        const guardState = () => guard.get(DeepShadeTrait)?.state;
        scene.step(2);
        expect(hasLineOfSight(world, guard, character)).toBe(true);
        expect(guardState()).toBe(DeepShadeState.Idle);
        const node = findNodeEntity(world, siteId);
        expect(node).toBeDefined();
        writeNodeState(writer, world, node!, { health: 1, dawnsLeft: 0 });
        const swing = () =>
            writeCommand(writer, player, {
                command: gathering.commands.swing,
                entity: character,
                payload: {
                    kind: vein.kind,
                    x: Math.round(x * 10),
                    z: Math.round(z * 10),
                },
            });
        const interrupted = swing();
        scene.step(0.1);
        expect(findCommandResult(world, player, interrupted)?.status).toBe(
            CommandStatus.Accepted,
        );
        scene.moveTo(character, x + 6, z);
        scene.step(2);
        const health = () =>
            world.get(NodeStatesTrait)?.nodes.get(siteId)?.health;
        expect(health()).toBe(1);
        expect(guardState()).toBe(DeepShadeState.Idle);

        scene.moveTo(character, x + 1.4, z);
        const last = swing();
        scene.step(0.1);
        expect(findCommandResult(world, player, last)?.status).toBe(
            CommandStatus.Accepted,
        );
        scene.step(1.1);
        expect(health()).toBe(0);
        expect(guardState()).toBe(DeepShadeState.Chasing);
    });

    it("waits the 5 minutes while a player stands outside its yard, inside the wake reach, as a camp's does", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [working],
        });
        const { character } = scene.join("ada", 0, 5);
        scene.step(1);
        const stood = readGuards(scene.world);
        const count = stood.size;
        expect(count).toBeGreaterThan(0);
        for (const guard of [...stood.values()]) fell(scene, guard);
        scene.step(1);
        expect(working.yardRadius + 10).toBeLessThan(guardWakeReach);
        scene.moveTo(character, 0, working.yardRadius + 10);
        scene.step(1);
        wait(scene, guardReturn.emptySeconds + 10);
        expect(stepHearing(scene, 1)).toEqual([]);
        expect(readGuards(scene.world).size).toBe(0);
        wait(scene, guardReturn.mostSeconds - guardReturn.emptySeconds - 18);
        expect(stepHearing(scene, 1)).toHaveLength(1);
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(count);
    });
});

describe("isInLandmarkClearing", () => {
    it("holds the watchpost's middle and not a point 40 m off it", () => {
        const { x, z } = watchpost.middle;
        expect(isInLandmarkClearing(x, z)).toBe(true);
        expect(isInLandmarkClearing(x + 40, z)).toBe(false);
    });

    it("holds each burnt camp's middle, where its own guards stand in a cell's stead, and no road post's", () => {
        for (const each of burntCamps)
            expect(isInLandmarkClearing(each.middle.x, each.middle.z)).toBe(
                true,
            );
        for (const post of roadPosts)
            expect(isInLandmarkClearing(post.middle.x, post.middle.z)).toBe(
                false,
            );
    });
});

describe("a site's wake", () => {
    it("stands its guards as a player comes within 80 m, and takes them away past 120 m", async () => {
        expect([guardWakeReach, guardSleepReach]).toEqual([80, 120]);
        //  Off the meadow's south edge, so every walk stays on it.
        const southCamp: BurntCampSite = { ...camp, middle: { x: 0, z: -80 } };
        const scene = await openDeepNight({
            second: daySecond,
            sites: [southCamp],
        });
        const { character } = scene.join("ada", 0, 5);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(0);
        scene.moveTo(character, 0, -5);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(2);
        //  Inside the sleep reach, past the wake's, they stay.
        scene.moveTo(character, 0, 35);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(2);
        scene.moveTo(character, 0, 45);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(0);
    }, 60_000);
});

/** Stands `count` bodies the Deep's bound counts, owing no cell and
 *  fielding no hunt, as other players' camps and guards fill the room. */
function fillBound(scene: DeepNightScene, count: number) {
    const writer = requireAuthority(scene.world);
    return Array.from({ length: count }, () =>
        spawn(writer, {
            traits: [
                DeepShadeTrait({ cell: guardCell }),
                HealthTrait({ current: 1, maximum: 1 }),
            ],
        }),
    );
}

describe("a site at the room's bound", () => {
    it("keeps a crowded fort's guardian behind its watch without reserving bodies before there is room to stand", async () => {
        const fort: WatchFortSite = {
            ...site,
            band: Band.Third,
            patrol: { ...site.patrol, shades: 3 },
            heavy: { right: 23.5, ahead: 0 },
        };
        const scene = await openDeepNight({ second: daySecond, sites: [fort] });
        fillBound(scene, deepBodyBound - 5);
        const points = [
            [0, 0],
            [45, 0],
            [0, 45],
            [-45, 0],
        ] as const;
        const crowd = points.map(([x, z], index) =>
            addStillPlayer(scene, "player" + index, x, z),
        );
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(0);
        expect(findGuardian(scene.world, fort.id)).toBeNull();
        expect(readSiteReserve(scene.world)).toBe(0);
        for (const player of crowd.slice(1)) scene.leave(player);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(5);
        expect(findGuardian(scene.world, fort.id)).toBeNull();
    });

    it("stands no guard and reads Patrol returning while the bound has no room for its whole patrol, and stands them once it has", async () => {
        const scene = await openDeepNight({ second: daySecond, sites: [camp] });
        //  One short of room for the camp's two guards.
        const fillers = fillBound(scene, deepBodyBound - 1);
        scene.join("ada", 0, 45);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(0);
        expect(readSiteState(scene.world, camp.id)?.state).toBe(
            SiteState.PatrolReturning,
        );
        expect(readSiteState(scene.world, camp.id)?.returnAtSeconds).toBe(-1);
        const writer = requireAuthority(scene.world);
        destroy(writer, fillers[0]);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(2);
        expect(readSiteState(scene.world, camp.id)).toBeNull();
    }, 60_000);

    it("keeps a due return's clear and chest while the bound has no room, and stands its patrol for the player its bark warned once it has", async () => {
        //  Off the meadow's south edge, so a step past the wake stays on
        //  it: the meadow ends 50 m from its middle.
        const southCamp: BurntCampSite = { ...camp, middle: { x: 0, z: -40 } };
        const scene = await openDeepNight({
            second: daySecond,
            sites: [southCamp],
        });
        const ada = scene.join("ada", 0, -5);
        scene.step(1);
        for (const guard of [...readGuards(scene.world).values()])
            fell(scene, guard);
        scene.step(1);
        expect(findCampChest(scene.world, southCamp.id)).not.toBeNull();
        //  The bark warns her, and she steps back past the wake's 80 m,
        //  inside its own 120 m, as the room fills.
        wait(scene, guardReturn.mostSeconds + 30);
        const [bark] = stepHearing(scene, 1);
        expect(bark).toBeDefined();
        scene.moveTo(ada.character, 0, 49);
        const fillers = fillBound(scene, deepBodyBound);
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(0);
        expect(findCampChest(scene.world, southCamp.id)).not.toBeNull();
        expect(readSiteState(scene.world, southCamp.id)?.state).toBe(
            SiteState.PatrolReturning,
        );
        //  She leaves: no return is due, so none waits, and the clear
        //  keeps its chest.
        scene.leave(ada.player);
        scene.step(1);
        expect(readSiteState(scene.world, southCamp.id)?.state).toBe(
            SiteState.Resetting,
        );
        expect(findCampChest(scene.world, southCamp.id)).not.toBeNull();
        //  Another comes, a fresh bark, and room again: the return stands
        //  its patrol, though he stands past the wake.
        const bo = scene.join("bo", 0, -5);
        expect(stepHearing(scene, 1)[0]).toBeDefined();
        scene.moveTo(bo.character, 0, 49);
        const writer = requireAuthority(scene.world);
        for (const filler of fillers) destroy(writer, filler);
        scene.step(guardBarkSeconds + 1);
        expect(readGuards(scene.world).size).toBe(southCamp.patrol.shades + 1);
        expect(findCampChest(scene.world, southCamp.id)).toBeNull();
    }, 60_000);

    it("keeps a waiting patrol's ask while its player stands inside the sleep reach, and stands it there once the bound has room", async () => {
        //  Off the meadow's south edge, so a step past the wake stays on
        //  it: the meadow ends 50 m from its middle.
        const southCamp: BurntCampSite = { ...camp, middle: { x: 0, z: -40 } };
        const scene = await openDeepNight({
            second: daySecond,
            sites: [southCamp],
        });
        const fillers = fillBound(scene, deepBodyBound);
        const { character } = scene.join("ada", 0, -5);
        scene.step(1);
        expect(readSiteState(scene.world, southCamp.id)?.state).toBe(
            SiteState.PatrolReturning,
        );
        //  A step back past the wake's 80 m, inside the sleep's 120 m.
        scene.moveTo(character, 0, 49);
        scene.step(1);
        expect(readSiteState(scene.world, southCamp.id)?.state).toBe(
            SiteState.PatrolReturning,
        );
        const writer = requireAuthority(scene.world);
        for (const filler of fillers.splice(0, 2)) destroy(writer, filler);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(2);
        expect(readSiteState(scene.world, southCamp.id)).toBeNull();
    }, 60_000);

    it("never takes a standing guard away for the bound", async () => {
        const scene = await openDeepNight({ second: daySecond, sites: [camp] });
        scene.join("ada", 0, 30);
        scene.step(1);
        expect(readGuards(scene.world).size).toBe(2);
        fillBound(scene, deepBodyBound);
        scene.step(5);
        expect(readGuards(scene.world).size).toBe(2);
    }, 60_000);
});

describe("the room's bound across sites", () => {
    it("gives freed bodies to the site that waited first, never to a smaller one that woke after it", async () => {
        //  Depth 3's camp, four guards, and depth 1's, two, 80 m apart on
        //  the meadow, so each player wakes one.
        const large: BurntCampSite = {
            ...deepBurntCamps.find((camp) => camp.band === Band.Third)!,
            id: "large",
            middle: { x: -40, z: 0 },
            gateBearing: 0,
        };
        const small: BurntCampSite = {
            ...burntCamps[0],
            id: "small",
            middle: { x: 40, z: 0 },
            gateBearing: 0,
        };
        const scene = await openDeepNight({
            second: daySecond,
            sites: [small, large],
        });
        const writer = requireAuthority(scene.world);
        const fillers = Array.from({ length: deepBodyBound }, () =>
            spawn(writer, {
                traits: [
                    DeepShadeTrait({ cell: guardCell }),
                    HealthTrait({ current: 1, maximum: 1 }),
                ],
            }),
        );
        const count = (id: string) =>
            [...scene.world.query(guardQuery)].filter(
                (entity) => entity.get(LandmarkGuardTrait)?.site === id,
            ).length;
        scene.join("ada", -45, 0);
        scene.step(1);
        scene.join("bea", 45, 0);
        scene.step(1);
        expect(readSiteState(scene.world, "large")?.state).toBe(
            SiteState.PatrolReturning,
        );
        expect(readSiteState(scene.world, "small")?.state).toBe(
            SiteState.PatrolReturning,
        );
        //  Room for the small camp alone: it waits behind the large one.
        for (const filler of fillers.splice(0, 2)) destroy(writer, filler);
        scene.step(1);
        expect([count("large"), count("small")]).toEqual([0, 0]);
        //  Room for the large camp: it stands whole, and the small waits.
        for (const filler of fillers.splice(0, 2)) destroy(writer, filler);
        scene.step(1);
        expect([count("large"), count("small")]).toEqual([4, 0]);
        for (const filler of fillers.splice(0, 2)) destroy(writer, filler);
        scene.step(1);
        expect([count("large"), count("small")]).toEqual([4, 2]);
    }, 60_000);
});
