// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    addTrait,
    ChaseTrait,
    createQuery,
    dealDamage,
    HealthTrait,
    InvulnerableTrait,
    readControlled,
    readEvents,
    readGameSeconds,
    readGameSecondsAfter,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    TransformTrait,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    readWritableWorld,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import {
    LanternTrait,
    readLanternLights as readOwnLights,
    readLightRadius,
} from "../../src/lantern/lantern";
import { readLightField } from "../../src/night/night.plugin";
import { readLanternLights } from "../../src/night/lanterns";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import {
    destroySiegeCreatures,
    readSiegeClock,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
    fuelPauseSeconds,
    readHomeSpawnBands,
    SideOpenedEvent,
} from "../../src/night/siege";
import { NightPhase, readNightClock } from "../../src/night/clock";
import {
    composeNight,
    heldSettleSeconds,
    homeGapSeconds,
    lastCreatureMarkSeconds,
    nightBackstopSeconds,
    nightCommonSpeed,
    flameBiterSpeed,
    runner as runnerRow,
    stream,
} from "../../src/night/table";
import { isLastMarked, readStandingCreatures } from "../../src/hud/NightStrip";
import { WorldRole } from "@spawnite/engine/testing";
import { type NightScene } from "./scene";
import { openWardNight, seeNightCard, tick } from "./wardNight";

//  A home night's wave as a stream on a real night: its opening of 2, one
//  more each 8 s from a side that moves, the cap by heads it waits at,
//  the place it keeps for a flame threat, the 10 s gap, the mark on a stuck
//  last creature, and a night with no timer that no dawn ends.

//  The ring of lanterns below is placed for level-1 lights 12 m round, so
//  it lights the runner's band and leaves the ground nearer in dark. The
//  stream's rules read no light's size, so the level-1 light stays 12 m
//  here.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));
vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const sieges = createQuery(SiegeTrait);
const creatures = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);

const readSiegeEntity = (night: NightScene) => {
    const siege = night.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    return siege;
};
const readSiege = (night: NightScene) => {
    const record = readSiegeEntity(night).get(SiegeTrait);
    if (!record) throw new Error("No siege.");
    return record;
};
const living = (night: NightScene) =>
    night.world
        .query(creatures)
        .filter(
            (each) =>
                each.isAlive() && (each.get(HealthTrait)?.current ?? 0) > 0,
        );
const isRunner = (creature: Entity) =>
    creature.get(SiegeShadeTrait)?.isRunner === true;
const isFlameBiter = (creature: Entity) =>
    creature.get(SiegeShadeTrait)?.isFlameBiter === true;

/** Opens a ward night as `openWardNight` does, its defenders' characters
 *  taking no blow, so a case that watches the stream
 *  runs on while nobody fights. */
async function openStandingNight(...options: Parameters<typeof openWardNight>) {
    const opened = await openWardNight(...options);
    for (const player of opened.players) standUp(opened.night, player);
    if (!options[2]?.isInLead) fillEight(opened.night);
    return opened;
}

/** Raises the running wave's cap from the first night's to a solo's 8, so a
 *  case that tests the cap fills it. */
const fillEight = (night: NightScene) =>
    setTraitForTest(readSiegeEntity(night), SiegeTrait, { aliveCap: 8 });

/** Makes `player`'s characters take no creature's blow. */
function standUp(night: NightScene, player: PlayerEntity) {
    for (const character of readControlled(night.world, player))
        addTrait(requireAuthority(night.world), character, InvulnerableTrait);
}

/** Kills `creature` and steps a tick. */
function kill(night: NightScene, creature: Entity) {
    dealDamage(requireAuthority(night.world), creature, { amount: 10_000 });
    tick(night);
}

/** The bearing of `creature` from the post at the origin, in radians. */
function bearingOf(creature: Entity) {
    const at = creature.get(TransformTrait)?.position;
    if (!at) throw new Error("No creature stands.");
    return Math.atan2(at.z, at.x);
}

/** The turn from `a` to `b`, from -π to π. */
const turnBetween = (a: number, b: number) =>
    Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Steps tick by tick for `seconds`, keeping each creature's first second
 *  and bearing as it comes out. */
function watchBirths(night: NightScene, seconds: number) {
    const births = new Map<Entity, { at: number; bearing: number }>();
    const ticks = Math.round(seconds * readTickRate(night.world));
    for (let index = 0; index <= ticks; index++) {
        for (const creature of living(night))
            if (!births.has(creature))
                births.set(creature, {
                    at: readGameSeconds(night.world),
                    bearing: bearingOf(creature),
                });
        if (index < ticks) tick(night);
    }
    return [...births.values()];
}

describe("a home wave's stream", () => {
    it("brings its first creature out 8 to 10 s after the bell, so the wait reads as the night's start", async () => {
        //  A keeper past the first night's card, whose length the card's
        //  own test holds.
        const { night } = await openStandingNight(1, undefined, {
            isInLead: true,
            beforeStart: seeNightCard,
        });
        //  The bell's tick ran in the open, one tick back.
        const bellAt =
            readGameSeconds(night.world) - 1 / readTickRate(night.world);
        const births = watchBirths(night, 12);
        expect(births.length).toBeGreaterThanOrEqual(1);
        const wait = births[0].at - bellAt;
        expect(wait).toBeGreaterThanOrEqual(7.5);
        expect(wait).toBeLessThanOrEqual(10);
    }, 120_000);

    it("opens the first night's first wave with 1, releases one more each 12 s, and moves its side after its first three", async () => {
        const { night } = await openStandingNight(1, undefined, {
            isInLead: true,
        });
        const opensAt = readSiege(night).stageEndAtSeconds;
        night.step(opensAt - readGameSeconds(night.world) - 0.05);
        while (readSiege(night).stage !== SiegeStage.Wave) tick(night);
        fillEight(night);
        //  Five more than the first wave's three, so the stream runs on,
        //  with as many out as before.
        const { huntersPlanned, shadesLeft } = readSiege(night);
        setTraitForTest(readSiegeEntity(night), SiegeTrait, {
            huntersPlanned: huntersPlanned + 5,
            shadesLeft: shadesLeft + 5,
        });
        const births = watchBirths(night, 50);
        expect(births.length).toBeGreaterThanOrEqual(5);
        const firstAt = births[0].at;
        expect(births[1].at - firstAt).toBeCloseTo(12, 0);
        expect(births[2].at - firstAt).toBeCloseTo(24, 0);
        expect(births[3].at - firstAt).toBeCloseTo(36, 0);
        expect(births[4].at - firstAt).toBeCloseTo(48, 0);
        //  The first three on one side, the fourth on the next.
        const first = births.slice(0, 3).map(({ bearing }) => bearing);
        for (const bearing of first)
            expect(Math.abs(turnBetween(first[0], bearing))).toBeLessThan(0.8);
        expect(
            Math.abs(turnBetween(first[0], births[3].bearing)),
        ).toBeGreaterThan(0.8);
    }, 120_000);

    it("waits at a solo's 8 alive while nobody falls, counted on its record, and comes on again as one falls", async () => {
        const { night } = await openStandingNight(1);
        //  More than the teaching night's first wave holds, so it fills.
        setTraitForTest(readSiegeEntity(night), SiegeTrait, { shadesLeft: 20 });
        night.step(60);
        expect(readSiege(night).aliveCap).toBe(8);
        expect(living(night)).toHaveLength(8);
        expect(readSiege(night).alive).toBe(8);
        expect(readSiege(night).shadesLeft).toBeGreaterThan(0);
        kill(night, living(night)[0]);
        expect(living(night)).toHaveLength(7);
        //  The record counts the falling body out at once.
        expect(readSiege(night).alive).toBe(7);
        //  The creature the cap held comes out as the place frees, well
        //  inside the stream's 8 s.
        night.step(0.5);
        expect(living(night)).toHaveLength(8);
    }, 120_000);

    it("counts a heavy as one head under the cap", async () => {
        const { night } = await openStandingNight(1);
        const { huntersPlanned, shadesLeft } = readSiege(night);
        setTraitForTest(readSiegeEntity(night), SiegeTrait, {
            breakersLeft: 1,
            eliteCap: 1,
            //  More than the teaching night's first wave holds, so it fills.
            huntersPlanned: 10,
            shadesLeft: 10 - (huntersPlanned - shadesLeft),
            threatsPlanned: 1,
        });
        //  The first wave's 12 s releases fill the 8 by 84 s.
        night.step(100);
        const out = living(night);
        expect(out).toHaveLength(8);
        expect(
            out.filter(
                (each) => each.get(ShadeTrait)?.kind === ShadeKind.Breaker,
            ),
        ).toHaveLength(1);
    }, 240_000);

    it("brings no runner early however full the hunters stand, and comes on to its share as they fall", async () => {
        const { night } = await openStandingNight(1);
        const { huntersPlanned, shadesLeft } = readSiege(night);
        //  Twenty hunters and one runner, whose share is 12 hunters out,
        //  more than the 7 the kept place lets stand.
        setTraitForTest(readSiegeEntity(night), SiegeTrait, {
            huntersPlanned: 20,
            shadesLeft: 20 - (huntersPlanned - shadesLeft),
            runnersLeft: 1,
            runnersPlanned: 1,
            threatsPlanned: 1,
        });
        night.step(100);
        expect(living(night)).toHaveLength(7);
        expect(readSiege(night).runnersLeft).toBe(1);
        let runner: Entity | undefined;
        for (let at = 0; at < 120 && !runner; at++) {
            const [hunter] = living(night);
            if (hunter) kill(night, hunter);
            night.step(0.5);
            runner = living(night).find(isRunner);
        }
        expect(runner).toBeDefined();
        const { huntersPlanned: planned, shadesLeft: left } = readSiege(night);
        expect(planned - left).toBeGreaterThanOrEqual(12);
    }, 240_000);

    it("brings its runner out nearer in where other lanterns light the band at the wall, so the wave goes on", async () => {
        //  Twelve lanterns 39 m out light every point 16 to 19 m past the
        //  rim, the runner's band, and leave 11 m and nearer dark.
        const ring = Array.from({ length: 12 }, (_, index) => {
            const angle = (index / 12) * Math.PI * 2;
            return [39 * Math.cos(angle), 39 * Math.sin(angle)] as const;
        });
        const { night } = await openStandingNight(1, [[0, 0], ...ring]);
        //  The wave's last creature still due is its runner.
        setTraitForTest(readSiegeEntity(night), SiegeTrait, {
            shadesLeft: 0,
            runnersLeft: 1,
            runnersPlanned: 1,
            threatsPlanned: 1,
        });
        let runner: Entity | undefined;
        for (let at = 0; at < 60 && !runner; at++) {
            for (const hunter of living(night).filter(
                (each) => !isRunner(each),
            ))
                kill(night, hunter);
            night.step(0.5);
            runner = living(night).find(isRunner);
        }
        expect(runner).toBeDefined();
        const at = runner?.get(TransformTrait)?.position;
        expect(Math.hypot(at?.x ?? 0, at?.z ?? 0)).toBeLessThan(
            readLightRadius(1) + 16,
        );
    }, 120_000);

    it("sends the pages each side it opens, two opened on one tick as two", async () => {
        const { night } = await openStandingNight(1);
        //  Three hunters out, the fourth opening side 1, and the runner
        //  due at four out, from side 2: one tick takes both, its clock far
        //  behind and the step's two births free.
        setTraitForTest(readSiegeEntity(night), SiegeTrait, {
            huntersPlanned: 6,
            shadesLeft: 3,
            runnersLeft: 1,
            runnersPlanned: 1,
            castersLeft: 0,
            breakersLeft: 0,
            threatsPlanned: 1,
            releaseAtSeconds: readGameSeconds(night.world) - 100,
            isCapHeld: false,
        });
        const ticks: number[][] = [];
        for (let at = 0; at < readTickRate(night.world); at++)
            ticks.push(
                runAuthoritativeSystemForTest(
                    { world: night.world, step: () => tick(night) },
                    (step) =>
                        readEvents(step, SideOpenedEvent).map(
                            ({ record }) => record.side,
                        ),
                ),
            );
        expect(ticks).toContainEqual([1, 2]);
        expect(ticks.flat().filter((side) => side > 0)).toEqual([1, 2]);
    }, 120_000);

    it("searches a runner's inner band under every point its wall band tried, so dark floor no route joins at the wall never repeats", () => {
        //  A ray's points as the spawn steps them: 2 m inward from `from`.
        const samples = ({ from, to }: { from: number; to: number }) => {
            const points: number[] = [];
            for (let out = from; out >= to; out -= 2) points.push(out);
            return points;
        };
        for (const radius of [12, 16, 20]) {
            const [wall, inner, ...rest] = readHomeSpawnBands(radius, true);
            expect(rest).toHaveLength(0);
            const tried = samples(wall);
            const nearer = samples(inner);
            expect(Math.max(...nearer)).toBeLessThan(Math.min(...tried));
            //  The inner band reaches a hunter's nearest point.
            const [hunter] = readHomeSpawnBands(radius, false);
            expect(inner.to).toBe(hunter.to);
            expect(nearer.length).toBeGreaterThanOrEqual(2);
        }
    });

    it("keeps a place for the wave's flame-biter, the first threat coming once 0.6 of its hunters are out, never past the cap", async () => {
        const { night } = await openStandingNight(1);
        //  The first wave's hunters fall at once, the second's stand.
        for (
            let at = 0;
            at < 120 && readSiege(night).stage === SiegeStage.Wave;
            at++
        ) {
            for (const creature of living(night)) kill(night, creature);
            night.step(0.5);
        }
        night.step(homeGapSeconds + 0.5);
        fillEight(night);
        const wave = readSiege(night);
        expect(wave).toMatchObject({
            stage: SiegeStage.Wave,
            wave: 2,
        });
        expect(wave.bitersLeft).toBe(composeNight(2, 1).waves[1].flameBiters);
        const biters = wave.bitersLeft;
        //  Tick by tick: the hunters out when the flame-biter comes, and
        //  the most hunters standing at once before it, caught at its
        //  birth.
        const seen = new Set<Entity>();
        let huntersMost = 0;
        let huntersOutAtRunner = -1;
        const ticks = Math.round(40 * readTickRate(night.world));
        for (let index = 0; index < ticks && huntersOutAtRunner < 0; index++) {
            tick(night);
            const out = living(night);
            const runner = out.find(
                (each) => isFlameBiter(each) && !seen.has(each),
            );
            for (const each of out) seen.add(each);
            if (runner) {
                const record = readSiege(night);
                huntersOutAtRunner = record.huntersPlanned - record.shadesLeft;
            } else
                huntersMost = Math.max(
                    huntersMost,
                    out.filter((each) => !isFlameBiter(each)).length,
                );
        }
        expect(huntersOutAtRunner).toBe(
            Math.ceil(stream.threatFrom * wave.huntersPlanned),
        );
        expect(huntersMost).toBeLessThanOrEqual(wave.aliveCap - 1);
        expect(readSiege(night).bitersLeft).toBe(biters - 1);
    }, 120_000);

    it("brings night 3's runner no sooner than the gap after its flame-biter, with every creature of the wave out and never past the cap", async () => {
        //  The night to level 3, its own cap of 5 kept.
        const { night, players } = await openWardNight(1, [[0, 0]], {
            level: 2,
        });
        for (const player of players) standUp(night, player);
        //  Its first wave, no threats in it, falls as it comes.
        for (let at = 0; at < 240 && readSiege(night).wave < 2; at++) {
            for (const creature of living(night)) kill(night, creature);
            night.step(0.5);
        }
        const plan = composeNight(3, 1).waves[1];
        expect(plan).toMatchObject({ runners: 1, flameBiters: 1 });
        //  The second wave, every creature killed the tick after it comes,
        //  so no cap holds a release and the gap alone spaces the two.
        //  Each creature's first second, role and speed, read as it comes
        //  out.
        const births = new Map<
            Entity,
            { at: number; role: string; speed: number | undefined }
        >();
        let most = 0;
        const ticks = Math.round(90 * readTickRate(night.world));
        for (
            let index = 0;
            index < ticks && readSiege(night).wave === 2;
            index++
        ) {
            tick(night);
            const out = living(night);
            most = Math.max(most, out.length);
            for (const creature of out) {
                if (!births.has(creature))
                    births.set(creature, {
                        at: readGameSeconds(night.world),
                        role: isRunner(creature)
                            ? "runner"
                            : isFlameBiter(creature)
                              ? "biter"
                              : "hunter",
                        speed: creature.get(ChaseTrait)?.speed,
                    });
                kill(night, creature);
            }
        }
        const seconds = (role: string) =>
            [...births.values()].filter((each) => each.role === role);
        const [biter] = seconds("biter");
        const [runner] = seconds("runner");
        expect(biter.at).toBeLessThan(runner.at);
        expect(runner.at - biter.at).toBeGreaterThanOrEqual(
            stream.threatGapSeconds,
        );
        //  And no later than the next release after it.
        expect(runner.at - biter.at).toBeLessThanOrEqual(
            stream.threatGapSeconds + stream.cadenceSeconds + 0.5,
        );
        expect(births.size).toBe(plan.shades + plan.runners + plan.flameBiters);
        //  The hunters at the night's speed, the flame-biter and the runner
        //  at their own, from the tick each came out.
        expect(new Set(seconds("hunter").map((each) => each.speed))).toEqual(
            new Set([nightCommonSpeed]),
        );
        expect(biter.speed).toBe(flameBiterSpeed);
        expect(runner.speed).toBe(runnerRow.speed);
        expect(most).toBeLessThanOrEqual(composeNight(3, 1).aliveCap);
    }, 120_000);

    it("opens the next wave 10 s after the last creature falls", async () => {
        const { night } = await openStandingNight(1);
        for (
            let at = 0;
            at < 120 && readSiege(night).stage === SiegeStage.Wave;
            at++
        ) {
            for (const creature of living(night)) kill(night, creature);
            night.step(0.5);
        }
        const gap = readSiege(night);
        expect(gap.stage).toBe(SiegeStage.Gap);
        expect(
            gap.stageEndAtSeconds - readGameSeconds(night.world),
        ).toBeCloseTo(homeGapSeconds, 0);
        night.step(homeGapSeconds - 1);
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        night.step(1.5);
        expect(readSiege(night)).toMatchObject({
            stage: SiegeStage.Wave,
            wave: 2,
        });
    }, 120_000);

    it("holds the night 5 s after its last wave falls, not before", async () => {
        const { night } = await openStandingNight(1);
        for (let at = 0; at < 600 && readSiege(night).wave < 3; at++) {
            for (const creature of living(night)) kill(night, creature);
            night.step(0.5);
            if (readSiege(night).stage === SiegeStage.Gap)
                setTraitForTest(readSiegeEntity(night), SiegeTrait, {
                    stageEndAtSeconds: readGameSecondsAfter(night.world, 0),
                });
        }
        for (
            let at = 0;
            at < 240 && readSiege(night).stage === SiegeStage.Wave;
            at++
        ) {
            for (const creature of living(night)) kill(night, creature);
            night.step(0.5);
        }
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        night.step(heldSettleSeconds - 1);
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        night.step(1.5);
        expect(readSiege(night).stage).toBe(SiegeStage.Held);
    }, 180_000);
});

describe("a wave's last creature", () => {
    it("is noted as the last the moment it is the one body alive with none to come, and marked on a page 5 s on", async () => {
        const { night, players } = await openStandingNight(1, undefined, {
            role: WorldRole.Room,
        });
        //  Every hunter of the wave out, then all but one fall.
        night.step(60);
        let last = readSiege(night);
        expect(last.lastAtSeconds).toBe(-1);
        setTraitForTest(readSiegeEntity(night), SiegeTrait, { shadesLeft: 0 });
        const out = living(night);
        for (const creature of out.slice(1)) kill(night, creature);
        last = readSiege(night);
        expect(last.lastAtSeconds).toBeGreaterThanOrEqual(0);
        //  Its place rides on the record, for a page it stands too far
        //  from to hold it.
        const lastAt = out[0].get(TransformTrait)?.position;
        expect(last.lastX).toBeCloseTo(lastAt?.x ?? NaN, 0);
        expect(last.lastZ).toBeCloseTo(lastAt?.z ?? NaN, 0);
        expect(last.last).toBe(out[0]);
        const page = await night.joinPage({ player: players[0] });
        //  A page's clock moves as it steps on what it received, so it
        //  steps beside the room.
        page.receive();
        page.step();
        page.receive();
        const pageSiege = page.world.queryFirst(SiegeTrait);
        const isMarked = () =>
            !!pageSiege &&
            isLastMarked(
                pageSiege.get(SiegeTrait) ?? { lastAtSeconds: -1 },
                readGameSeconds(page.world),
            );
        expect(isMarked()).toBe(false);
        const ticks = Math.round(
            (lastCreatureMarkSeconds + 0.5) * readTickRate(night.world),
        );
        for (let index = 0; index < ticks; index++) {
            tick(night);
            page.receive();
            page.step();
        }
        page.receive();
        expect(isMarked()).toBe(true);
        //  The page holds the one creature the mark stands on, where the
        //  room holds it.
        const standing = pageSiege
            ? readStandingCreatures(page.world, pageSiege)
            : [];
        expect(standing).toHaveLength(1);
        const at = out[0].get(TransformTrait)?.position;
        expect(standing[0]?.x).toBeCloseTo(at?.x ?? NaN, 0);
        expect(standing[0]?.z).toBeCloseTo(at?.z ?? NaN, 0);
    }, 120_000);

    it("is named with its place on the tick it comes out, when it comes out alone with none to come", async () => {
        const { night } = await openStandingNight(1);
        night.step(60);
        const siege = readSiegeEntity(night);
        //  One hunter left to come and no threat, held back while the
        //  wave's others fall.
        setTraitForTest(siege, SiegeTrait, {
            shadesLeft: 1,
            runnersLeft: 0,
            bitersLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            releaseAtSeconds: readGameSecondsAfter(night.world, 600),
        });
        for (let at = 0; at < 20 && living(night).length > 0; at++)
            for (const creature of living(night)) kill(night, creature);
        expect(living(night)).toHaveLength(0);
        setTraitForTest(siege, SiegeTrait, {
            releaseAtSeconds: readGameSeconds(night.world),
        });
        for (let at = 0; at < 200 && living(night).length === 0; at++)
            tick(night);
        const [born] = living(night);
        const record = readSiege(night);
        expect(record.lastAtSeconds).toBeGreaterThanOrEqual(0);
        expect(record.last).toBe(born);
        const at = born.get(TransformTrait)?.position;
        expect(record.lastX).toBeCloseTo(at?.x ?? NaN, 0);
        expect(record.lastY).toBeCloseTo(at?.y ?? NaN, 0);
        expect(record.lastZ).toBeCloseTo(at?.z ?? NaN, 0);
    }, 120_000);
});

describe("a home night with no timer", () => {
    it("runs past its own night's 480 s, its column held dark, and only the hidden backstop ends a stalled one", async () => {
        const { night } = await openStandingNight(1);
        const siege = readSiegeEntity(night);
        //  A long gap stands for a night that runs on.
        setTraitForTest(siege, SiegeTrait, {
            stage: SiegeStage.Gap,
            stageEndAtSeconds: readGameSecondsAfter(night.world, 100_000),
        });
        night.jumpUnix(600);
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        const clock = readNightClock(night.world);
        if (!clock) throw new Error("No clock.");
        expect(readSiegeClock(night.world, readSiege(night), clock).phase).toBe(
            NightPhase.Night,
        );
        const rungAt = readSiege(night).rungAtSeconds;
        night.jumpUnix(
            rungAt + nightBackstopSeconds - readUnixSeconds(night.world) + 1,
        );
        expect(readSiege(night).stage).toBe(SiegeStage.Retreat);
        expect(readLanternLights(night.world)[0].isLit).toBe(true);
    }, 120_000);

    it("holds a night whose last creature was killed a tick before the backstop, its body still falling", async () => {
        const { night } = await openStandingNight(1);
        const siege = readSiegeEntity(night);
        night.step(1);
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            wave: record.waves,
            shadesLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
        }));
        const rungAt = readSiege(night).rungAtSeconds;
        night.jumpUnix(
            rungAt + nightBackstopSeconds - readUnixSeconds(night.world) - 0.5,
        );
        //  All on one tick, then on past the backstop while they fall.
        const authority = requireAuthority(night.world);
        for (const creature of living(night))
            dealDamage(authority, creature, { amount: 10_000 });
        night.step(1);
        expect(readSiege(night).stage).not.toBe(SiegeStage.Retreat);
        for (
            let at = 0;
            at < 40 && readSiege(night).stage !== SiegeStage.Held;
            at++
        )
            night.step(0.5);
        expect(readSiege(night).stage).toBe(SiegeStage.Held);
    }, 120_000);

    it("holds a night whose last wave fell just before the backstop, once its settle runs past it", async () => {
        const { night } = await openStandingNight(1);
        const siege = readSiegeEntity(night);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => destroySiegeCreatures(step, siege),
        );
        //  The last wave fell a second before the backstop: its settle
        //  runs.
        const rungAt = readSiege(night).rungAtSeconds;
        night.jumpUnix(
            rungAt + nightBackstopSeconds - readUnixSeconds(night.world) - 1,
        );
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            stage: SiegeStage.Gap,
            wave: record.waves,
            shadesLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            stageEndAtSeconds: readGameSecondsAfter(
                night.world,
                heldSettleSeconds,
            ),
        }));
        night.step(2);
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        night.step(heldSettleSeconds);
        expect(readSiege(night).stage).toBe(SiegeStage.Held);
    }, 120_000);

    it("holds a night whose settle a slow room stretches past the backstop on the wall clock once its settle ends, its lantern lit throughout", async () => {
        const { night } = await openStandingNight(1);
        const siege = readSiegeEntity(night);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => destroySiegeCreatures(step, siege),
        );
        const rungAt = readSiege(night).rungAtSeconds;
        ringOnLastSecond(night, rungAt);
        night.jumpUnix(
            rungAt + nightBackstopSeconds - readUnixSeconds(night.world) - 1,
        );
        setTraitForTest(siege, SiegeTrait, (record) => ({
            ...record,
            stage: SiegeStage.Gap,
            wave: record.waves,
            shadesLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            stageEndAtSeconds: readGameSecondsAfter(
                night.world,
                heldSettleSeconds,
            ),
        }));
        //  The wall clock runs on past the longest hold while the game
        //  clock has moved a tenth of a second of the settle.
        night.jumpUnix(
            rungAt + fuelPauseSeconds - readUnixSeconds(night.world) + 60,
        );
        night.step(0.1);
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        expect(readLitLanterns(night)).toBe(1);
        night.step(heldSettleSeconds);
        expect(readSiege(night).stage).toBe(SiegeStage.Held);
    }, 120_000);

    it("keeps a lantern rung on its last second lit for every reader on a stalled room's tick past the backstop, and charges the fuel after it", async () => {
        const { night } = await openStandingNight(1);
        const rungAt = readSiege(night).rungAtSeconds;
        const lantern = ringOnLastSecond(night, rungAt);
        setUnixSeconds(
            readWritableWorld(night.world),
            rungAt + nightBackstopSeconds + 35,
        );
        expect(readLitLanterns(night)).toBe(1);
        tick(night);
        expect(readSiege(night).stage).toBe(SiegeStage.Retreat);
        //  The clock stood still to the backstop and ran after it: the
        //  last second went 35 s ago.
        expect(lantern.get(LanternTrait)).toMatchObject({
            emptyAtSeconds: rungAt + 1 + nightBackstopSeconds,
            pausedAtSeconds: -1,
        });
    }, 120_000);
});

/** Sets the lantern's tank as if the bell at `rungAt` rang it with one
 *  second of fuel left. The lantern. */
function ringOnLastSecond(night: NightScene, rungAt: number) {
    const lantern = readLanternLights(night.world)[0].entity;
    setTraitForTest(lantern, LanternTrait, {
        emptyAtSeconds: rungAt + 1,
        pausedAtSeconds: rungAt,
    });
    return lantern;
}

/** The lanterns lit at the world's clock, by the night's light field and
 *  by the lantern's own read, which the claim ward and the view take: one
 *  count where both agree. */
function readLitLanterns(night: NightScene) {
    const clock = readNightClock(night.world);
    if (!clock) throw new Error("No clock.");
    const field = readLightField(night.world, clock).lights.length;
    const own = readOwnLights(night.world).filter(({ isLit }) => isLit).length;
    if (field !== own) throw new Error(`Field ${field}, lantern ${own}.`);
    return own;
}
