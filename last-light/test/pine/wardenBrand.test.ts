// @vitest-environment node
import { afterAll, expect, it, onTestFinished, vi } from "vitest";
import {
    createGameWorld,
    mountHeadlessScene,
    stepSeconds,
} from "@spawnite/engine";
import {
    DamagedEvent,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { CastingTrait } from "@spawnite/engine/abilities";
import { readHeldEvents } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { pineThrowerBrand } from "../../src/night/claw";
import { dawnSeconds, daySeconds, readCycleHour } from "../../src/night/clock";
import { readGroundHeight } from "../../src/night/ground";
import { findPineBoss, PineBossPlanTrait } from "../../src/pine/boss";
import { PineBossRestTrait } from "../../src/pine/eventTrait";
import {
    PineBossBrandPlanTrait,
    PineBossBrandTrait,
    wardenBrand,
} from "../../src/pine/brand";
import {
    pineFortDimensions,
    pineFortSides,
    pineFortWalkMiddle,
    readFortPoint,
} from "../../src/pine/fortLayout";
import { stepPine } from "../../src/devtools/pine";
import { PlaytestPineStep } from "../../src/devtools/playtest";
import { Valley } from "../../src/scenes/Valley";
import {
    joinPlayers,
    requireSiege,
    ring,
    runStep,
    type Joined,
    type PineScene,
} from "./pineScene";

//  The Warden's brand at the walls, in the valley's fort: it marks the
//  stretch of walk a defender holds, and when it lands, a defender who
//  stayed on the stretch is hurt once and one who stepped off takes
//  nothing.

vi.hoisted(() => vi.stubEnv("SCENE_GAME_MAP", "valley"));
afterAll(() => vi.unstubAllEnvs());

const tick = (night: PineScene) => night.step(1 / readTickRate(night.world));

/** A point on `side`'s walk, on its planks, which stand over the
 *  gateway's ground as the fort lays them. */
function onWalk(night: PineScene, side: number, across: number) {
    const fortSide = pineFortSides[side];
    const { x, z } = readFortPoint(fortSide, {
        across,
        inward: pineFortWalkMiddle,
    });
    const { gateway } = fortSide;
    const y =
        readGroundHeight(night.world, gateway.x, gateway.z) +
        pineFortDimensions.walk.height;
    return { x, y, z };
}

/** The valley's fort with the Warden standing and `names` joined. */
async function openFortWarden(names: readonly string[]) {
    const world = createGameWorld(game);
    const scene = await mountHeadlessScene(Valley, world);
    onTestFinished(async () => {
        await scene.unmount();
        world.destroy();
    }, 60_000);
    const night: PineScene = {
        world,
        step: (seconds) => stepSeconds(scene, seconds),
    };
    const joined = joinPlayers(night, names);
    night.step(1);
    runStep(night, (step) =>
        setTimeOfDay(step, readCycleHour(dawnSeconds + daySeconds + 1)),
    );
    ring(night, joined[0]);
    requireSiege(night);
    runStep(night, (step) =>
        stepPine(step, joined[0].player, PlaytestPineStep.Boss),
    );
    for (let index = 0; index < 8 * 30 && !findPineBoss(world); index++)
        tick(night);
    const boss = findPineBoss(world);
    if (!boss) throw new Error("The Warden never rose in the fort.");
    return { night, boss, joined };
}

/** Adds the brand's hits the world holds now on each of `joined` to
 *  `hits`, each hit once however many steps hold it. */
function noteBrandHits(
    night: PineScene,
    joined: readonly Joined[],
    hits: readonly Set<object>[],
) {
    joined.forEach(({ character }, index) => {
        for (const hit of readHeldEvents(night.world, DamagedEvent, {
            entity: character,
        }))
            if (hit.weapon === pineThrowerBrand.name) hits[index].add(hit);
    });
}

/** Steps `night` until `condition` holds, at most `seconds`. */
function until(night: PineScene, seconds: number, condition: () => boolean) {
    const ticks = Math.ceil(seconds * readTickRate(night.world));
    for (let count = 0; count < ticks && !condition(); count++) tick(night);
    return condition();
}

it("hurts a defender who stays on the marked stretch once, and one who steps off not at all", async () => {
    const { night, boss, joined } = await openFortWarden(["stays", "leaves"]);
    const [stays, leaves] = joined;
    const authority = requireAuthority(night.world);
    //  The walls the Warden faces as it strikes its tree, a quarter to its
    //  left: side 1's walk, two defenders a metre apart.
    teleport(authority, stays.character, { position: onWalk(night, 1, 5) });
    teleport(authority, leaves.character, { position: onWalk(night, 1, 6) });
    tick(night);
    //  Its count stands at the brand's gap, as if it stood from the
    //  room's start.
    setTrait(authority, boss, PineBossBrandPlanTrait, {
        gaps: wardenBrand.everyGaps,
        standsAtSeconds: 0,
    });
    const isThrown = (warden: Entity) =>
        (warden.get(PineBossBrandTrait)?.atSeconds ?? -1) >= 0;
    expect(until(night, 14, () => isThrown(boss))).toBe(true);
    const brand = { ...boss.get(PineBossBrandTrait) };
    if (brand.atSeconds === undefined || brand.landsAtSeconds === undefined)
        throw new Error("No brand.");
    expect(brand.landsAtSeconds - brand.atSeconds).toBeGreaterThanOrEqual(
        wardenBrand.warnSeconds,
    );
    //  One reads the mark and steps along the walk just past its end.
    const plan = boss.get(PineBossBrandPlanTrait);
    if (!plan) throw new Error("No plan.");
    expect(plan.side).toBe(1);
    const half = wardenBrand.stretchMetres / 2;
    teleport(authority, leaves.character, {
        position: onWalk(night, 1, plan.across + half + 0.6),
    });
    const hits = [new Set<object>(), new Set<object>()];
    until(night, brand.landsAtSeconds - brand.atSeconds + 1.5, () => {
        noteBrandHits(night, joined, hits);
        return false;
    });
    expect(hits.map((each) => each.size)).toEqual([1, 0]);
}, 120_000);

it("throws on its own count, after its third strike since it stands, and still strikes its tree on its tick with a defender beside it", async () => {
    const { night, boss, joined } = await openFortWarden(["walker", "near"]);
    const [walker, near] = joined;
    const authority = requireAuthority(night.world);
    teleport(authority, walker.character, { position: onWalk(night, 1, 5) });
    //  The other waits on the far walk, out of the Warden's leash.
    teleport(authority, near.character, { position: onWalk(night, 3, 5) });
    const siege = requireSiege(night);
    const readDue = () => siege.get(PineBossPlanTrait)?.biteAtSeconds ?? -1;
    const isThrown = () => (boss.get(PineBossBrandTrait)?.atSeconds ?? -1) >= 0;
    //  Each strike moves the next one's due time on.
    let strikes = 0;
    let due = readDue();
    expect(
        until(night, 60, () => {
            if (readDue() !== due) {
                strikes++;
                due = readDue();
            }
            return isThrown();
        }),
    ).toBe(true);
    const plan = boss.get(PineBossBrandPlanTrait);
    const brand = boss.get(PineBossBrandTrait);
    if (!plan || !brand) throw new Error("No throw.");
    expect(strikes).toBeGreaterThanOrEqual(wardenBrand.everyGaps);
    expect(brand.atSeconds - plan.standsAtSeconds).toBeGreaterThanOrEqual(
        wardenBrand.firstSeconds,
    );
    //  A defender steps up within its slam's reach as it throws, on the
    //  yard side away from the trunk, and stays.
    const feet = boss.get(TransformTrait)?.position;
    if (!feet) throw new Error("No Warden.");
    const middle = { x: 0, z: 0 };
    for (const { gateway } of pineFortSides) {
        middle.x += gateway.x / pineFortSides.length;
        middle.z += gateway.z / pineFortSides.length;
    }
    const out = Math.atan2(feet.z - middle.z, feet.x - middle.x);
    const beside = {
        x: feet.x + 3 * Math.cos(out),
        z: feet.z + 3 * Math.sin(out),
    };
    teleport(authority, near.character, {
        position: {
            ...beside,
            y: readGroundHeight(night.world, beside.x, beside.z),
        },
    });
    //  It slams nobody between the throw and the strike due as it threw,
    //  which lands on its tick.
    const dueAt = readDue();
    const rate = readTickRate(night.world);
    let ticks = 0;
    let isSlammed = false;
    expect(
        until(night, dueAt - brand.atSeconds + 2, () => {
            ticks++;
            isSlammed ||= boss.has(CastingTrait);
            return readDue() > dueAt;
        }),
    ).toBe(true);
    expect(isSlammed).toBe(false);
    expect(brand.atSeconds + (ticks - 1) / rate).toBeLessThanOrEqual(
        dueAt + 1 / rate + 1e-6,
    );
    //  Nor does it rest them for a hunt it never made: no rest it gave
    //  them, as at its rise beside them, runs past the throw's start.
    expect(
        near.character.get(PineBossRestTrait)?.untilSeconds ?? -1,
    ).toBeLessThanOrEqual(brand.atSeconds);
}, 240_000);
