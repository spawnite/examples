// @vitest-environment node
import { throws } from "node:assert/strict";
import { inspect } from "node:util";
import { bellLeadSeconds, homeGapSeconds } from "../../src/night/table";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import {
    addOrSetTrait,
    CommandStatus,
    createQuery,
    dealDamage,
    definePlugin,
    defineSystem,
    destroy,
    findCommandResult,
    findNavMeshPoint,
    findPath,
    HealthTrait,
    MeasureKind,
    NavMeshTrait,
    Phase,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    requireAuthority,
    editTrait,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    type BotTurn,
    type CharacterBotTurn,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    removePlayer,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";

import {
    LanternTrait,
    readLightRadius,
    topLightRadius,
    type LanternLevel,
} from "../../src/lantern/lantern";
import { designValley, mapValleys } from "../../src/lantern/valley";
import { lanternPosition } from "../../src/scenes/ForestEdge";
import { findValleyGroundRefusal } from "../../src/lantern/claims";
import { lineRadius, pine } from "../../src/night/dark";
import { Band, readBand } from "../../src/gathering/bands";
import {
    benchSpacing,
    bot,
    nightBench,
    landRuleHomes,
    placeBenchHomes,
    placeBenchLanterns,
    readDeepBudgetBench,
    readBenchIdle,
    readSiegeBench,
    readDeepBotBand,
    readDeepWalk,
    DeepWalk,
    areBenchGaugesOn,
    leanSampleSeconds,
    leanTimeline,
    pickTimeline,
    timeline,
    homeSpacing,
    isPostInSweep,
} from "../../src/night/bench";
import { readLandingTally } from "../../src/night/arena";
import { countThreatsLeft } from "../../src/night/stream";
import { readHeldPlaces } from "../../src/night/admission";
import { PieceTrait } from "@spawnite/engine/building";
import {
    benchHomeWidestBlocks,
    linkBuiltHome,
    listBenchHomePieces,
    readBuiltLinks,
    readHomeReach,
} from "../../src/home/benchBuilt";
import { LanternPieceTrait } from "../../src/lantern/save";
import { countDeepBodies } from "../../src/deep/population";
import { readDeepEncounters } from "../../src/deep/encounters";
import { readHuntDestination } from "../../src/night/hunter";
import { readGroundHeight } from "../../src/night/ground";
import {
    deepBudget,
    DeepCellsTrait,
    type DeepCellRecord,
} from "../../src/deep/population";
import { NightCardTrait } from "../../src/night/list";
import { night, NightTrait } from "../../src/night/night.plugin";
import { readNightKnobs, setNightKnobs } from "../../src/night/knobs";
import {
    bellWindowSeconds,
    cycleSeconds,
    nightSeconds,
} from "../../src/night/clock";
import {
    endSiege,
    isRunning,
    readSealedAccounts,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
    type SiegeEndStage,
} from "../../src/night/siege";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import {
    composeNight,
    readEliteCap,
    readHomeAliveCap,
    startingKnobs,
} from "../../src/night/table";
import { joinBench, openNight, type NightScene } from "./scene";
import { writeStart } from "./startNight";
import {
    readTestGroup,
    spawnTestGroup,
    spawnTestLantern,
} from "../group/fixtures";
import { GroupTrait, setGroupRecord } from "../../src/group/group";
import { ringBell } from "../../src/night/lanterns";
import { NightRecordTrait } from "../../src/night/record";
import { game } from "../../src/game";

//  A development world adds about a second to these cases: the
//  slowest takes 4.2 s alone with the development checks and 3.1 s
//  without, measured on a Linux desktop under load, past 5 s in a loaded
//  suite.
vi.setConfig({ testTimeout: 15_000 });

//  These cases run on the engine's 100 m meadow, whose valley has the Pine
//  at its middle, as the night's watchers and the bench read it.
vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

//  The scheduled homes' cases stand level-1 lanterns where their 12 m
//  circles overlap or keep apart, and the forest edge's planted homes are
//  checked on that light. They test the bench's bells, which no light's
//  size changes, so the level-1 light stays 12 m here.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  The timeline's counters read the encounters by band; their own cases
//  are in test/deep/encounters.test.ts.
vi.mock("../../src/deep/encounters", () => ({ readDeepEncounters: vi.fn() }));
//  The lean timeline's landing counters read the hold's tally, which its
//  own file proves; here a case stands in the values it reads.
//  The Deep's living bodies, which the gauges read, stand in a case's
//  values where a case sets them.
vi.mock("../../src/deep/population", async (importOriginal) => {
    const population =
        await importOriginal<typeof import("../../src/deep/population")>();
    return {
        ...population,
        countDeepBodies: vi.fn(population.countDeepBodies),
    };
});
vi.mock("../../src/night/arena", async (importOriginal) => {
    const arena =
        await importOriginal<typeof import("../../src/night/arena")>();
    return { ...arena, readLandingTally: vi.fn(arena.readLandingTally) };
});

const nightStart = cycleSeconds - nightSeconds;
const sieges = createQuery(SiegeTrait);

/** Ends `siege` at `stage` as the game ends it. */
const endAs = (night: NightScene, siege: Entity, stage: SiegeEndStage) =>
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        (step) => endSiege(step, siege, stage),
    );
const creatures = createQuery(SiegeShadeTrait);

describe("the bench of sieges", () => {
    it("places 20 lanterns inside the line, none's land touching another's", () => {
        const places = placeBenchLanterns(20);
        expect(places).toHaveLength(20);
        for (const [x, z] of places)
            expect(Math.hypot(x - pine.x, z - pine.z)).toBeLessThan(lineRadius);
        expect(benchSpacing).toBeGreaterThan(2 * readLightRadius(12));
    });

    //  The bench scene runs 20 of these at once on the forest map, as
    //  `spawnite simulate --scene night-bench` and `play bench` do; this
    //  runs two on the meadow.
    //  About 110 s of a siege on the meadow, past the default 5 s and
    //  near a minute on a loaded machine.
    it("rings every bell at once and keeps every siege fighting at its alive cap, one place held for a threat to come", async () => {
        onTestFinished(() => {
            vi.unstubAllEnvs();
        });
        const night = await openNight({
            second: nightStart,
            lanterns: [
                [0, -20],
                [0, 20],
            ],
            level: 11,
            plugins: [nightBench({ holdFlames: true })],
        });
        night.step(bellLeadSeconds + 1);
        //  Each home siege's first wave streams out and falls, then its
        //  second fills its 8 places but the one it holds for the threats
        //  still to come, a caster among them.
        const isBetweenWaves = () =>
            night.world
                .query(sieges)
                .every(
                    (siege) => siege.get(SiegeTrait)?.stage === SiegeStage.Gap,
                );
        for (let round = 0; round < 60 && !isBetweenWaves(); round++) {
            for (const creature of night.world.query(creatures))
                dealDamage(requireAuthority(night.world), creature, {
                    amount: 100,
                });
            night.step(1);
        }
        night.step(homeGapSeconds + 1);
        //  A wave's caster comes once 0.6 of its hunters are out, so the
        //  defence downs a siege's oldest hunter whenever it stands one
        //  short of its cap, until its caster is out.
        const isThreatsOut = (siege: Entity) => {
            const record = siege.get(SiegeTrait);
            return (
                record?.stage === SiegeStage.Wave && record.castersLeft === 0
            );
        };
        for (
            let round = 0;
            round < 240 && !night.world.query(sieges).every(isThreatsOut);
            round++
        ) {
            for (const siege of night.world.query(sieges)) {
                if (isThreatsOut(siege)) continue;
                const own = night.world
                    .query(creatures)
                    .filter(
                        (creature) =>
                            creature.get(SiegeShadeTrait)?.siege === siege,
                    );
                const hunters = own
                    .filter((creature) => {
                        const shade = creature.get(SiegeShadeTrait);
                        return (
                            creature.get(ShadeTrait)?.kind ===
                                ShadeKind.Shade &&
                            !shade?.isRunner &&
                            !shade?.isFlameBiter
                        );
                    })
                    .sort((a, b) => a.id() - b.id());
                if (own.length >= readHomeAliveCap(1) - 1 && hunters[0])
                    dealDamage(requireAuthority(night.world), hunters[0], {
                        amount: 100,
                    });
            }
            night.step(1);
        }
        night.step(30);
        const fought = night.world.query(sieges);
        expect(fought).toHaveLength(2);
        expect(fought.every(isRunning)).toBe(true);
        expect(fought.map((siege) => siege.get(SiegeTrait)?.wave)).toEqual([
            2, 2,
        ]);
        expect(
            night.world
                .query(sieges)
                .every((siege) => countThreatsLeft(siege.get(SiegeTrait)!) > 0),
        ).toBe(true);
        expect(night.world.query(creatures)).toHaveLength(
            2 * (readHomeAliveCap(1) - 1),
        );
        const casters = night.world
            .query(creatures)
            .filter(
                (creature) =>
                    creature.get(ShadeTrait)?.kind === ShadeKind.Caster,
            );
        expect(casters).toHaveLength(2 * readEliteCap(1));
    }, 180_000);

    //  The hundred's bench rings the lanterns its bots planted at their
    //  spread homes, level 1 each, so it caps the bells at the world's
    //  siege count and stands each rung lantern at the bench's level.
    it("rings no more than its sieges' bells, each at its level", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [
                [0, -40],
                [0, 0],
                [0, 40],
            ],
            level: 1,
            plugins: [nightBench({ sieges: 2, level: 11 })],
        });
        night.step(1);
        const lanterns = night.world.query(createQuery(LanternTrait));
        const readGroup = (lantern: Entity) =>
            readTestGroup(lantern).get(GroupTrait);
        const rung = lanterns.filter(
            (lantern) => readGroup(lantern)?.bellNight !== -1,
        );
        expect(rung).toHaveLength(2);
        expect(rung.map((lantern) => readGroup(lantern)?.level)).toEqual([
            11, 11,
        ]);
        const unrung = lanterns.find((lantern) => !rung.includes(lantern));
        expect(unrung && readGroup(unrung)?.level).toBe(1);
        night.step(bellLeadSeconds + 1);
        expect(night.world.query(sieges)).toHaveLength(2);
    }, 30_000);

    //  A looped row's window holds every home fighting, however soon its
    //  bots clear a home's last wave.
    it("calls a home's siege again once it ends where it loops, and leaves it ended where not", async () => {
        const openHome = (loop: boolean) =>
            openNight({
                second: nightStart,
                lanterns: [[0, 0]],
                level: 1,
                plugins: [nightBench({ sieges: 1, level: 11, loop })],
            });
        const holdHome = (night: Awaited<ReturnType<typeof openHome>>) => {
            const siege = night.world.queryFirst(sieges);
            if (!siege) throw new Error("No siege.");
            endAs(night, siege, SiegeStage.Held);
            return siege;
        };
        const looped = await openHome(true);
        looped.step(bellLeadSeconds + 1);
        const first = holdHome(looped);
        const level = first.get(SiegeTrait)?.level;
        looped.step(1);
        const [again] = looped.world.query(sieges);
        expect(again).toBeDefined();
        expect(again).not.toBe(first);
        expect(again?.get(SiegeTrait)?.stage).not.toBe(SiegeStage.Held);
        expect(level).toBeDefined();
        expect(again?.get(SiegeTrait)?.level).toBe(level);
        expect(timeline.measures?.siegesQuiet?.read(looped.world)).toBe(0);
        expect(timeline.measures?.homeLoops?.read(looped.world)).toBe(1);
        const once = await openHome(false);
        once.step(bellLeadSeconds + 1);
        const ended = holdHome(once);
        once.step(1);
        const left = once.world.query(sieges);
        expect(left).toHaveLength(1);
        expect(left[0]).toBe(ended);
        expect(ended.get(SiegeTrait)?.stage).toBe(SiegeStage.Held);
        expect(timeline.measures?.siegesQuiet?.read(once.world)).toBe(1);
    }, 30_000);

    //  A held night raises its home a level; the loop must not climb with it.
    it("calls a looped home again at the level it was first rung at, whatever its night raised", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [[0, 0]],
            level: 1,
            plugins: [nightBench({ sieges: 1, loop: true })],
        });
        night.step(bellLeadSeconds + 1);
        const first = night.world.queryFirst(sieges);
        const record = first?.get(SiegeTrait);
        const lantern = night.world.queryFirst(createQuery(LanternTrait));
        if (!first || !record || !lantern) throw new Error("No siege.");
        const group = readTestGroup(lantern);
        const raised = group.get(GroupTrait);
        if (!raised) throw new Error("No group.");
        setGroupRecord(requireAuthority(night.world), group, {
            level: (raised.level + 1) as LanternLevel,
        });
        setTrait(requireAuthority(night.world), first, SiegeTrait, {
            ...record,
            stage: SiegeStage.Held,
        });
        night.step(1);
        const [again] = night.world.query(sieges);
        expect(again).not.toBe(first);
        expect(again?.get(SiegeTrait)?.level).toBe(record.level);
    }, 30_000);

    //  A row reads `siegesQuiet` as the homes the bench rang, never another
    //  siege of the night, and never a home whose lantern went dark.
    it("loops only the homes it rang, and counts a rung home gone dark as quiet", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [
                [0, -40],
                [0, 40],
            ],
            level: 1,
            plugins: [nightBench({ sieges: 1, level: 11, loop: true })],
        });
        night.step(bellLeadSeconds + 1);
        const home = night.world.queryFirst(sieges);
        const homeLantern = home?.get(SiegeTrait)?.lantern;
        const other = night.world
            .query(createQuery(LanternTrait))
            .find((lantern) => lantern !== homeLantern);
        const number = night.world
            .queryFirst(createQuery(NightTrait))
            ?.get(NightTrait)?.number;
        if (!home || !homeLantern || !other || number === undefined)
            throw new Error("No home siege.");
        ringBell(requireAuthority(night.world), other, number);
        night.step(1);
        const theirs = night.world
            .query(sieges)
            .find((siege) => siege !== home);
        if (!theirs) throw new Error("No second siege.");
        const end = (siege: Entity, stage: SiegeEndStage) =>
            endAs(night, siege, stage);
        end(theirs, SiegeStage.Held);
        night.step(1);
        expect(theirs.get(SiegeTrait)?.stage).toBe(SiegeStage.Held);
        expect(timeline.measures?.siegesQuiet?.read(night.world)).toBe(0);
        //  The night freezes the tank's clock, so the lantern goes dark
        //  only with the hold let go. A held rise would fill the tank, so
        //  the home's night ends interrupted, which fills nothing.
        setTrait(requireAuthority(night.world), homeLantern, LanternTrait, {
            emptyAtSeconds: readUnixSeconds(night.world) - 1,
            pausedAtSeconds: -1,
        });
        end(home, SiegeStage.Retreat);
        night.step(1);
        expect(timeline.measures?.homeLoops?.read(night.world)).toBe(0);
        expect(timeline.measures?.siegesQuiet?.read(night.world)).toBe(1);
    }, 30_000);

    //  A bench bot plants its lantern with an empty bag, and a bell whose
    //  planter cannot stake the offering calls nothing.
    it("calls a planted lantern's rise as it rings, its materials from the planter and a spark for its group", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [],
            plugins: [nightBench({ level: 11 })],
        });
        const planter = addPlayer(night.world, {
            name: "Bot 1",
            controlled: spawnBareCharacter(night.world, {
                position: new Vector3(2, 0, 0),
                facing: 0,
                health: HealthTrait.schema,
            }),
        });
        spawnTestLantern(night.world, {
            emptyAtSeconds: readUnixSeconds(night.world) + 3600,
            planter: readPlayerId(planter),
            members: [],
            isPrefab: true,
        });
        night.step(1);
        const [siege] = night.world.query(sieges);
        expect(siege?.get(SiegeTrait)?.level).toBe(12);
        expect(siege?.get(NightRecordTrait)?.stake).toEqual(
            composeNight(12, 1).riseCost,
        );
    });

    it("lists its planter wherever they stand, then the circle until eight, and calls no night for a planter not in the room", async () => {
        const openBench = async (planter: string) => {
            const night = await openNight({
                second: nightStart,
                lanterns: [],
                plugins: [nightBench({ level: 11 })],
            });
            const join = (account: string, x: number) =>
                addPlayer(night.world, {
                    name: account,
                    account,
                    controlled: spawnBareCharacter(night.world, {
                        position: new Vector3(x, 0, 0),
                        facing: 0,
                        health: HealthTrait.schema,
                    }),
                });
            if (planter === "far") join("far", 90);
            for (let index = 1; index <= 8; index++)
                join(`bot-${index}`, index);
            spawnTestLantern(night.world, {
                emptyAtSeconds: readUnixSeconds(night.world) + 3600,
                planter,
                members: planter === "" ? [] : [planter],
                leader: planter,
                isPrefab: true,
            });
            night.step(1);
            return night.world.queryFirst(sieges);
        };
        const homed = (await openBench("far"))?.get(NightRecordTrait)?.list;
        expect(homed).toHaveLength(8);
        expect(homed?.[0]?.account).toBe("far");
        expect(homed?.map(({ account }) => account)).not.toContain("bot-8");
        expect(await openBench("gone")).toBeUndefined();
        //  A fixture lists its circle alone.
        expect(
            (await openBench(""))
                ?.get(NightRecordTrait)
                ?.list.map(({ account }) => account),
        ).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((index) => `bot-${index}`));
    }, 60_000);

    describe("two overlapping homes' bells", () => {
        /** A night with the level-1 homes of Ada at 0 and of Ben 41 m east,
         *  whose circles reach 32 m, so the two overlap. */
        const openOverlap = async () => {
            const night = await openNight({ second: nightStart, lanterns: [] });
            const join = (account: string, x: number, z = 0) =>
                addPlayer(night.world, {
                    name: account,
                    account,
                    controlled: spawnBareCharacter(night.world, {
                        position: new Vector3(x, 0, z),
                        facing: 0,
                        health: HealthTrait.schema,
                    }),
                });
            const plant = (
                planter: string,
                position: [number, number, number],
                options: Partial<Parameters<typeof spawnTestLantern>[1]> = {},
            ) =>
                spawnTestLantern(night.world, {
                    emptyAtSeconds: readUnixSeconds(night.world) + 3600,
                    planter,
                    members: [planter],
                    leader: planter,
                    position,
                    isPrefab: true,
                    ...options,
                });
            const ring = (...homes: Entity[]) => {
                const number = night.world
                    .queryFirst(createQuery(NightTrait))
                    ?.get(NightTrait)?.number;
                if (number === undefined) throw new Error("No night.");
                for (const home of homes)
                    ringBell(requireAuthority(night.world), home, number);
                night.step(0.5);
            };
            const listOf = (home: Entity) =>
                night.world
                    .query(sieges)
                    .find((siege) => siege.get(SiegeTrait)?.lantern === home)
                    ?.get(NightRecordTrait)
                    ?.list.map(({ account }) => account);
            const west = plant("ada", [0, 0, 0]);
            const east = plant("ben", [41, 0, 0]);
            return { night, join, plant, ring, listOf, west, east };
        };

        it("list a player of no ringing home once, and each home's own on its own", async () => {
            const { night, join, plant, ring, listOf, west, east } =
                await openOverlap();
            //  An idle home stands nearer the stranger than either bell, and
            //  rings none.
            plant("cy", [13, 0, 12]);
            join("ada", 31);
            join("ben", 40);
            join("stranger", 13, 5);
            join("between", 20.5);
            //  On both homes' open cards.
            for (const lantern of [west, east])
                spawn(requireAuthority(night.world), {
                    traits: [
                        NightCardTrait({
                            lantern,
                            isOpen: true,
                            helpers: ["between"],
                        }),
                    ],
                });
            night.step(0.1);
            ring(west, east);
            expect(night.world.query(sieges)).toHaveLength(2);
            expect(listOf(west)?.[0]).toBe("ada");
            expect(listOf(west)).toContain("stranger");
            expect(listOf(east)?.[0]).toBe("ben");
            expect(listOf(east)).not.toContain("ada");
            expect(listOf(east)).not.toContain("stranger");
            expect(
                [...(listOf(west) ?? []), ...(listOf(east) ?? [])].sort(),
            ).toEqual(["ada", "ben", "between", "stranger"]);
        }, 30_000);

        it("pass over one whose planter is away: its circle's players and its members are the other's", async () => {
            const { night, join, plant, ring, listOf, west, east } =
                await openOverlap();
            const away = plant("cy", [20, 0, 30], { members: ["cy", "dee"] });
            join("ada", 1);
            join("stranger", 30);
            join("dee", 20, 5);
            //  Ben is in the room with no character, and Cy is not in it.
            addPlayer(night.world, { name: "ben", account: "ben" });
            night.step(0.1);
            ring(west, east, away);
            expect(listOf(east)).toBeUndefined();
            expect(listOf(away)).toBeUndefined();
            expect(listOf(west)).toEqual(["ada", "stranger", "dee"]);
        }, 30_000);

        it("pass over one whose night runs: its list stays its own, and its circle's others are the new one's", async () => {
            const { night, join, ring, listOf, west, east } =
                await openOverlap();
            join("ada", 1);
            join("ben", 40);
            join("held", 20);
            night.step(0.1);
            ring(east);
            expect(listOf(east)).toEqual(["ben", "held"]);
            join("stranger", 30);
            night.step(0.1);
            ring(west);
            expect(listOf(west)).toEqual(["ada", "stranger"]);
        }, 30_000);
    });

    //  The forest edge's land rules hold about 40 solo homes, and the
    //  hundred bench's spread bots planted 11 of 100, so the
    //  bench stands the homes its sieges ask for on places of its own.
    it("places a hundred homes inside the forest edge's line, out of the plaza, no two lights touching", () => {
        const valley = mapValleys["forest-edge"];
        const line = designValley.lineRadius * valley.scale;
        //  The ward room's 100 homes, with the places the spawn's fixture
        //  lantern's light takes, as the bench passes them over.
        const [fixtureX, , fixtureZ] = lanternPosition;
        const free = placeBenchHomes(Infinity, valley).filter(
            ([x, z]) =>
                Math.hypot(x - fixtureX, z - fixtureZ) > 2 * topLightRadius,
        );
        expect(free.length).toBeGreaterThanOrEqual(100);
        const places = placeBenchHomes(100, valley);
        expect(places).toHaveLength(100);
        const fromPine = places.map(([x, z]) =>
            Math.hypot(x - valley.pine.x, z - valley.pine.z),
        );
        for (const [index, metres] of fromPine.slice(1).entries())
            expect(metres).toBeGreaterThanOrEqual(fromPine[index] - 1e-9);
        for (const [index, [x, z]] of places.entries()) {
            expect(fromPine[index]).toBeLessThanOrEqual(line);
            expect(fromPine[index]).toBeGreaterThanOrEqual(valley.plazaRadius);
            expect(
                Math.max(Math.abs(x), Math.abs(z)) + topLightRadius,
            ).toBeLessThanOrEqual(valley.halfSize);
            for (const [otherX, otherZ] of places.slice(index + 1))
                expect(Math.hypot(otherX - x, otherZ - z)).toBeGreaterThan(
                    2 * topLightRadius,
                );
        }
    });

    //  A home in the plaza's land or on a road lights the Pine's roads
    //  where its waves come out, so on a map whose grid holds the
    //  hundred's places the land rules allow, the bench keeps to them.
    it("keeps the land rules' plaza and roads on the valley, and the forest edge's grid", () => {
        const valley = mapValleys.valley;
        const places = placeBenchHomes(Infinity, valley);
        expect(places.length).toBeGreaterThanOrEqual(landRuleHomes);
        for (const [x, z] of places)
            expect(findValleyGroundRefusal(valley, x, z)).toBeNull();
        const forestEdge = mapValleys["forest-edge"];
        const refused = placeBenchHomes(Infinity, forestEdge).filter(
            ([x, z]) => findValleyGroundRefusal(forestEdge, x, z) !== null,
        );
        expect(refused.length).toBeGreaterThan(0);
    });

    //  The forest edge's grid puts places in the lake and on its island,
    //  whose sieges' creatures never reach their lantern and whose spawns
    //  search every step. The first 40 places hold both.
    it("passes over a forest-edge place with no floor a route joins to the Pine, and plants every home on joined floor", async () => {
        const night = await openNight({
            second: nightStart,
            map: "forest-edge",
            lanterns: [],
            plugins: [
                nightBench({
                    sieges: 40,
                    fixtures: false,
                    plantHomes: true,
                }),
            ],
        });
        for (let number = 1; number <= 40; number++)
            addPlayer(night.world, {
                name: `Bot ${number}`,
                account: `bot-${number}`,
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(number, 8, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
        night.step(0.1);
        const world = night.world;
        const handle = world
            .queryFirst(createQuery(NavMeshTrait))
            ?.get(NavMeshTrait)?.handle;
        const valley = mapValleys["forest-edge"];
        const pineFloor = findNavMeshPoint(
            world,
            {
                x: valley.pine.x,
                y: readGroundHeight(world, valley.pine.x, valley.pine.z),
                z: valley.pine.z,
            },
            { maxDistance: 8 },
        ).point;
        if (!handle || !pineFloor) throw new Error("No navmesh or Pine.");
        const lanterns = world.query(createQuery(LanternTrait));
        expect(lanterns).toHaveLength(40);
        const unjoined = lanterns.filter((lantern) => {
            const at = lantern.get(TransformTrait)!.position;
            const floor = findNavMeshPoint(
                world,
                {
                    x: at.x,
                    y: readGroundHeight(world, at.x, at.z),
                    z: at.z,
                },
                { maxDistance: 3 },
            ).point;
            if (!floor) return true;
            const route = findPath(handle, { from: floor, to: pineFloor });
            return route.refusal !== undefined || route.partial;
        });
        expect(
            unjoined.map((lantern) => lantern.get(TransformTrait)!.position),
        ).toEqual([]);
    }, 120_000);

    //  A second of night and a siege's lead on the meadow: 2 to 5 s alone,
    //  past the default 5 s on a loaded machine.
    it("plants a home for each player who holds none until its sieges stand, and rings each", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [],
            plugins: [
                nightBench({
                    sieges: 2,
                    level: 11,
                    fixtures: false,
                    plantHomes: true,
                }),
            ],
        });
        for (const number of [1, 2, 3])
            addPlayer(night.world, {
                name: `Bot ${number}`,
                account: `bot-${number}`,
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(2 * number, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
        //  Bot 1 planted its own, as a spread bot whose home was legal.
        spawnTestLantern(night.world, {
            planter: "bot-1",
            members: ["bot-1"],
            isPrefab: true,
        });
        night.step(1);
        const lanterns = night.world.query(createQuery(LanternTrait));
        expect(
            lanterns.map((lantern) => lantern.get(LanternTrait)?.planter),
        ).toEqual(["bot-1", "bot-2"]);
        for (const lantern of lanterns) {
            const group = readTestGroup(lantern).get(GroupTrait);
            expect(group?.bellNight).not.toBe(-1);
            expect(group?.level).toBe(11);
        }
        night.step(bellLeadSeconds + 1);
        expect(night.world.query(sieges)).toHaveLength(2);
    }, 30_000);

    it("links the built home on a planted home's place to its lantern, so that home's night sweeps it", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [],
            plugins: [
                nightBench({
                    sieges: 1,
                    fixtures: false,
                    plantHomes: true,
                    built: { homes: [20, 20], atOpening: false },
                }),
            ],
        });
        night.step(0.1);
        addPlayer(night.world, {
            name: "Bot 1",
            account: "bot-1",
            controlled: spawnBareCharacter(night.world, {
                position: new Vector3(2, 0, 0),
                facing: 0,
                health: HealthTrait.schema,
            }),
        });
        night.step(1);
        const [lantern] = night.world.query(createQuery(LanternTrait));
        if (!lantern) throw new Error("No home planted.");
        //  The bot is its home's member, so the home never sleeps while
        //  the bot is in the room, as test/home/sleeping.test.ts shows.
        expect(readTestGroup(lantern).get(GroupTrait)?.members).toEqual([
            "bot-1",
        ]);
        const links = night.world
            .query(createQuery(PieceTrait))
            .map((piece) => piece.get(LanternPieceTrait)?.lantern ?? null);
        //  The planted home's 20 pieces are its own; the next home's are
        //  nobody's.
        expect(links.filter((link) => link === lantern)).toHaveLength(20);
        expect(links.filter((link) => link === null)).toHaveLength(20);
        expect(readBuiltLinks(night.world)).toEqual({ homes: 1, pieces: 20 });
        //  The load line counts what stands linked now: a piece taken down
        //  leaves the count, and a lost lantern takes its home out.
        const authority = requireAuthority(night.world);
        const [piece] = night.world
            .query(createQuery(PieceTrait))
            .filter((each) => each.get(LanternPieceTrait)?.lantern === lantern);
        destroy(authority, piece);
        expect(readBuiltLinks(night.world)).toEqual({ homes: 1, pieces: 19 });
        destroy(authority, lantern);
        expect(readBuiltLinks(night.world)).toEqual({ homes: 0, pieces: 0 });
    }, 30_000);

    //  A post moves up to 24 m onto floor a route joins, and its night
    //  sweeps only what stands inside its reach: the move keeps the whole
    //  built home linked to it inside that reach.
    it("stands a moved post where its night's sweep still reaches every piece of its built home", async () => {
        //  The second place is one the bench plants a home on, with floor
        //  a route joins to the Pine round it.
        const place = placeBenchHomes(2)[1];
        const { pine } = mapValleys["forest-edge"];
        const away = Math.hypot(pine.x - place[0], pine.z - place[1]);
        const night = await openNight({
            second: nightStart - 120,
            map: "forest-edge",
            lanterns: [
                [
                    place[0] + (24 * (pine.x - place[0])) / away,
                    place[1] + (24 * (pine.z - place[1])) / away,
                ],
            ],
            level: 5,
            plugins: [
                nightBench({
                    sieges: 1,
                    built: { homes: [75, 440], atOpening: false },
                }),
            ],
        });
        night.step(0.1);
        const [lantern] = night.world.query(createQuery(LanternTrait));
        if (!lantern) throw new Error("No lantern.");
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => linkBuiltHome(step, place, lantern),
        );
        const reach = readHomeReach(
            listBenchHomePieces(440, benchHomeWidestBlocks),
            place,
        );
        const isSwept = () => {
            const at = lantern.get(TransformTrait)!.position;
            return isPostInSweep({ place, reach }, at.x, at.z, 5);
        };
        //  Off its place on floor a route joins, past the reach a level 5
        //  night, the row's lowest, sweeps the home from.
        expect(isSwept()).toBe(false);
        expect(night.world.query(sieges)).toHaveLength(0);
        for (let second = 0; second < 300; second++) {
            night.step(1);
            if (night.world.query(sieges).length > 0) break;
        }
        expect(night.world.query(sieges)).toHaveLength(1);
        expect(isSwept()).toBe(true);
    }, 120_000);

    //  The bell moves a home onto joined floor, up to 24 m, which must not
    //  take a later player's place.
    it("plants a later player's home on its own place after the bell moved an earlier one", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [],
            plugins: [
                nightBench({
                    sieges: 2,
                    fixtures: false,
                    plantHomes: true,
                }),
            ],
        });
        const join = (number: number) =>
            addPlayer(night.world, {
                name: `Bot ${number}`,
                account: `bot-${number}`,
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(2 * number, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
        const [first, second] = placeBenchHomes(2);
        join(1);
        night.step(0.1);
        const [planted] = night.world.query(createQuery(LanternTrait));
        teleport(requireAuthority(night.world), planted, {
            position: {
                x: (first[0] + second[0]) / 2,
                y: 0,
                z: (first[1] + second[1]) / 2,
            },
        });
        join(2);
        night.step(0.1);
        const later = night.world
            .query(createQuery(LanternTrait))
            .find((lantern) => lantern.get(LanternTrait)?.planter === "bot-2");
        const at = later?.get(TransformTrait)?.position;
        expect(at && [at.x, at.z]).toEqual(second);
    }, 30_000);

    //  A short bench waits for a change before it looks again, and a player
    //  who takes a leaver's place is such a change, with the count the same.
    it("plants a home for a player who joins as another leaves while it stands short", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [],
            plugins: [
                nightBench({
                    sieges: 2,
                    fixtures: false,
                    plantHomes: true,
                }),
            ],
        });
        const join = (number: number) =>
            addPlayer(night.world, {
                name: `Bot ${number}`,
                account: `bot-${number}`,
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(2 * number, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
        //  Bot 1 holds a group with no home, so the bench plants nothing
        //  for it and stands short of the same two sieges after it goes.
        spawnTestGroup(night.world, { leader: "bot-1" });
        const first = join(1);
        night.step(0.1);
        expect(night.world.query(createQuery(LanternTrait))).toHaveLength(0);
        removePlayer(night.world, first);
        join(2);
        night.step(0.1);
        expect(
            night.world
                .query(createQuery(LanternTrait))
                .map((lantern) => lantern.get(LanternTrait)?.planter),
        ).toEqual(["bot-2"]);
    }, 30_000);

    //  A scene's own fixture, such as the forest edge's lantern by the
    //  spawn where every player joins, is no player's to ring.
    it("leaves a fixture's bell alone where asked", async () => {
        const night = await openNight({
            second: nightStart,
            lanterns: [[0, 0]],
            plugins: [nightBench({ fixtures: false })],
        });
        night.step(bellLeadSeconds + 1);
        expect(night.world.query(sieges)).toHaveLength(0);
    }, 30_000);
    it("lists a bot standing at its post as the bell rings, and the bot asks for nothing", async () => {
        const night = await openNight({
            second: nightStart,
            plugins: [nightBench({ holdFlames: true })],
        });
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(1.5, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        const player = addPlayer(night.world, {
            name: "Bot 1",
            account: "bot-1",
            controlled: character,
        });
        night.step(1);
        const sent: string[] = [];
        const turn: BotTurn = {
            world: night.world,
            player,
            controlled: [character],
            character,
            input: { set: () => undefined },
            moveSeconds: 0.05,
            send: (name) => sent.push(name),
        };
        bot.play?.(turn);
        expect(sent).toEqual([]);
        const siege = night.world.queryFirst(sieges);
        expect(siege && readSealedAccounts(siege)).toEqual(["bot-1"]);
        //  The row's gauge of the defenders every siege listed.
        night.step(bellLeadSeconds);
        expect(timeline.measures?.enrolled?.read(night.world)).toBe(1);
    }, 30_000);
});

describe("the bench's bells held for their defenders", () => {
    //  So the bell lists every bot, however long its join and its walk
    //  took.
    it("rings no bell until the room holds every bot it waits for, each at its post", async () => {
        const night = await openNight({
            second: nightStart,
            plugins: [nightBench({ holdFlames: true, waitForPosts: 2 })],
        });
        const first = joinBench(night.world, 1, [1.5, 0]);
        night.step(1);
        //  The second bot has not joined.
        expect(night.world.query(sieges)).toHaveLength(0);
        const second = joinBench(night.world, 2, [30, 30]);
        night.step(1);
        //  It has joined, away from the post.
        expect(night.world.query(sieges)).toHaveLength(0);
        teleport(requireAuthority(night.world), second, {
            position: { x: -1.5, y: 0, z: 0 },
            keepVelocity: false,
        });
        night.step(1);
        expect(night.world.query(sieges)).toHaveLength(1);
        expect(first.get(TransformTrait)).toBeDefined();
    }, 30_000);

    //  So a bot's walk ends at the post its siege will stand at: a grid
    //  point in the forest edge's lake would move only as its bell rang.
    it("stands every lantern on floor a route joins to the Pine, or takes it away, before it holds the bells", async () => {
        const night = await openNight({
            second: nightStart,
            map: "forest-edge",
            lanterns: placeBenchLanterns(20),
            level: 11,
            plugins: [nightBench({ holdFlames: true, waitForPosts: 1 })],
        });
        for (let ticks = 0; ticks < 20; ticks++) night.step(0.1);
        const world = night.world;
        expect(world.query(sieges)).toHaveLength(0);
        const handle = world
            .queryFirst(createQuery(NavMeshTrait))
            ?.get(NavMeshTrait)?.handle;
        const valley = mapValleys["forest-edge"];
        const pineFloor = findNavMeshPoint(
            world,
            {
                x: valley.pine.x,
                y: readGroundHeight(world, valley.pine.x, valley.pine.z),
                z: valley.pine.z,
            },
            { maxDistance: 8 },
        ).point;
        if (!handle || !pineFloor) throw new Error("No navmesh or Pine.");
        //  The grid's three lake places go; the other 17 stay as posts.
        expect(world.query(createQuery(LanternTrait))).toHaveLength(17);
        const unjoined = world
            .query(createQuery(LanternTrait))
            .filter((lantern) => {
                const at = lantern.get(TransformTrait)!.position;
                const floor = findNavMeshPoint(
                    world,
                    {
                        x: at.x,
                        y: readGroundHeight(world, at.x, at.z),
                        z: at.z,
                    },
                    { maxDistance: 3 },
                ).point;
                if (!floor) return true;
                const route = findPath(handle, {
                    from: floor,
                    to: pineFloor,
                });
                return route.refusal !== undefined || route.partial;
            });
        expect(
            unjoined.map((lantern) => lantern.get(TransformTrait)!.position),
        ).toEqual([]);
        //  A home already fought tonight, such as one a restart brings
        //  back, keeps its place: in the lake, where an unrung one goes.
        const [fought, unrung] = placeBenchLanterns(20)
            .filter(([x, z]) =>
                world.query(createQuery(LanternTrait)).every((lantern) => {
                    const at = lantern.get(TransformTrait)!.position;
                    return Math.hypot(at.x - x, at.z - z) > 25;
                }),
            )
            .map(([x, z]) =>
                spawnTestLantern(world, {
                    position: [x, readGroundHeight(world, x, z), z],
                    planter: "",
                }),
            );
        const number = world
            .queryFirst(createQuery(NightTrait))
            ?.get(NightTrait)?.number;
        if (!fought || !unrung || number === undefined)
            throw new Error("No lake places.");
        const { x, y, z } = fought.get(TransformTrait)!.position;
        spawn(requireAuthority(world), {
            traits: [
                SiegeTrait({
                    lantern: fought,
                    night: number,
                    stage: SiegeStage.Held,
                    isSettled: true,
                }),
            ],
        });
        for (let ticks = 0; ticks < 20; ticks++) night.step(0.1);
        expect(unrung.isAlive()).toBe(false);
        expect(fought.isAlive()).toBe(true);
        expect(fought.get(TransformTrait)?.position).toMatchObject({ x, y, z });
    }, 120_000);

    it("rings at the last call whoever stands at the post", async () => {
        const night = await openNight({
            second: nightStart + bellWindowSeconds - 11,
            plugins: [nightBench({ holdFlames: true, waitForPosts: 2 })],
        });
        joinBench(night.world, 1, [1.5, 0]);
        night.step(0.5);
        expect(night.world.query(sieges)).toHaveLength(0);
        night.step(1);
        expect(night.world.query(sieges)).toHaveLength(1);
    }, 30_000);
});

describe("the bench's scheduled home nights", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    async function openScheduledHomes(defenders: string, count: number) {
        vi.stubEnv("BENCH_HOME_DEFENDERS", defenders);
        vi.stubEnv("BENCH_SIEGES", String(count));
        vi.stubEnv("BENCH_LOOP", "1");
        return openNight({
            second: 600,
            lanterns: [],
            plugins: [nightBench(readSiegeBench())],
        });
    }

    function moveBenchBot(night: NightScene, bot: Entity, x: number) {
        teleport(requireAuthority(night.world), bot, {
            position: { x, y: 0, z: 0 },
        });
    }

    function readHomeSiege(night: NightScene, home: Entity) {
        return night.world
            .query(sieges)
            .find((siege) => siege.get(SiegeTrait)?.lantern === home);
    }

    it.each(["first", "repeat"])(
        "checks a %s assigned bell against other stamped bells",
        async (kind) => {
            const night = await openScheduledHomes("2", 1);
            if (kind === "first") {
                night.moveClock(nightStart);
                night.step(1);
            }
            const home = spawnTestLantern(night.world, {
                position: [-20, 0, 0],
                planter: "bot-1",
            });
            joinBench(night.world, 1, [-20, 0]);
            joinBench(night.world, 2, [-19, 0]);
            if (kind === "repeat") {
                night.moveClock(nightStart);
                night.step(1);
            }
            const previous = readHomeSiege(night, home);
            if (kind === "repeat" && !previous)
                throw new Error("The home needs a first siege.");
            if (previous)
                setTraitForTest(previous, SiegeTrait, {
                    stage: SiegeStage.Held,
                });
            const other = spawnTestLantern(night.world, {
                position: [20, 0, 0],
                planter: "bot-2",
            });
            const number = night.world
                .queryFirst(NightTrait)
                ?.get(NightTrait)?.number;
            if (number === undefined)
                throw new Error("The case needs a night.");
            ringBell(requireAuthority(night.world), other, number);
            night.step(0.1);
            expect(readHomeSiege(night, home)).toBe(previous);
            const called = readHomeSiege(night, other);
            if (!called) throw new Error("The other clock bell needs a siege.");
            expect(readSealedAccounts(called)).toEqual(["bot-2"]);
            setTraitForTest(called, SiegeTrait, { stage: SiegeStage.Held });
            night.step(0.1);
            const resumed = readHomeSiege(night, home);
            if (!resumed) throw new Error("The assigned home needs a siege.");
            expect(resumed).not.toBe(previous);
            expect(readSealedAccounts(resumed)).toEqual(["bot-1", "bot-2"]);
        },
        30_000,
    );

    it.each(["first", "repeat"])(
        "checks a %s assigned bell after a player order takes the remaining places",
        async (kind) => {
            const night = await openScheduledHomes("2", 1);
            const fill = () =>
                runAuthoritativeSystemForTest(
                    { world: night.world, step: () => night.step(1 / 60) },
                    (step) =>
                        setNightKnobs(step, {
                            aliveBound: 150,
                            // Leave 14 places for the bench pair. The player's
                            // level 2 replay reserves 3 of them.
                            boundFill: 136,
                        }),
                );
            if (kind === "first") {
                night.moveClock(nightStart);
                night.step(1);
                fill();
            }
            const home = spawnTestLantern(night.world, {
                position: [-20, 0, 0],
                planter: "bot-1",
            });
            const join = () => {
                joinBench(night.world, 1, [-20, 0]);
                joinBench(night.world, 2, [-22, 0]);
            };
            if (kind === "repeat") {
                join();
                night.moveClock(nightStart);
                night.step(1);
                fill();
            } else join();
            const previous = readHomeSiege(night, home);
            if (kind === "repeat" && !previous)
                throw new Error("The home needs a first siege.");
            if (previous)
                setTraitForTest(previous, SiegeTrait, {
                    stage: SiegeStage.Held,
                });
            const keeper = addPlayer(night.world, {
                name: "keeper",
                controlled: spawnBareCharacter(night.world, {
                    position: new Vector3(40, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            });
            const other = spawnTestLantern(night.world, {
                position: [40, 0, 0],
                planter: "keeper",
                level: 2,
            });
            const sent = writeStart(night.world, keeper, { lantern: other });
            night.step(0.1);
            expect(findCommandResult(night.world, keeper, sent)?.status).toBe(
                CommandStatus.Accepted,
            );
            const called = readHomeSiege(night, other);
            if (!called) throw new Error("The player's bell needs a siege.");
            expect(readHomeSiege(night, home)).toBe(previous);
            expect(readHeldPlaces(night.world)).toBe(139);
            setTraitForTest(called, SiegeTrait, { stage: SiegeStage.Held });
            night.step(0.1);
            const resumed = readHomeSiege(night, home);
            if (!resumed) throw new Error("The assigned home needs a siege.");
            expect(resumed).not.toBe(previous);
            expect(readSealedAccounts(resumed)).toEqual(["bot-1", "bot-2"]);
        },
        30_000,
    );

    it.each(["away", "rejoined away"])(
        "holds an assigned leader's repeat when %s and starts a ready neighbor",
        async (state) => {
            const night = await openScheduledHomes("1", 2);
            const leader = joinBench(night.world, 1, [-45, 0]);
            joinBench(night.world, 2, [45, 0]);
            const firstHome = spawnTestLantern(night.world, {
                position: [-45, 0, 0],
                planter: "bot-1",
            });
            const secondHome = spawnTestLantern(night.world, {
                position: [45, 0, 0],
                planter: "bot-2",
            });
            night.moveClock(nightStart);
            night.step(1);
            const first = readHomeSiege(night, firstHome);
            const second = readHomeSiege(night, secondHome);
            if (!first || !second) throw new Error("Both homes need sieges.");
            if (state === "rejoined away") {
                const player = readPlayers(night.world).find(
                    (each) => readPlayerId(each) === "bot-1",
                );
                if (!player)
                    throw new Error("The first home needs its player.");
                removePlayer(night.world, player);
                joinBench(night.world, 1, [0, 0]);
            } else moveBenchBot(night, leader, 0);
            setTraitForTest(first, SiegeTrait, { stage: SiegeStage.Held });
            setTraitForTest(second, SiegeTrait, { stage: SiegeStage.Held });
            night.step(0.1);
            expect(readHomeSiege(night, firstHome)).toBe(first);
            const ready = readHomeSiege(night, secondHome);
            if (!ready) throw new Error("The ready home needs a repeat.");
            expect(ready).not.toBe(second);
            expect(readSealedAccounts(ready)).toEqual(["bot-2"]);
        },
        30_000,
    );

    it("starts a ready repeat beside an overlapping bell whose ringer is away", async () => {
        vi.stubEnv("BENCH_LEVEL", "1");
        const night = await openScheduledHomes("1,2", 2);
        const away = joinBench(night.world, 1, [-12, 0]);
        joinBench(night.world, 2, [18, 0]);
        const helper = joinBench(night.world, 3, [19, 0]);
        const firstHome = spawnTestLantern(night.world, {
            position: [-12, 0, 0],
            planter: "bot-1",
        });
        const secondHome = spawnTestLantern(night.world, {
            position: [18, 0, 0],
            planter: "bot-2",
        });
        night.moveClock(nightStart);
        night.step(1);
        const first = readHomeSiege(night, firstHome);
        const second = readHomeSiege(night, secondHome);
        if (!first || !second) throw new Error("Both homes need sieges.");
        expect(readSealedAccounts(first)).toEqual(["bot-1"]);
        expect(readSealedAccounts(second)).toEqual(["bot-2", "bot-3"]);
        //  Bot 3 is inside both circles and closer to the absent ringer's post.
        moveBenchBot(night, away, -48);
        moveBenchBot(night, helper, 0);
        setTraitForTest(first, SiegeTrait, { stage: SiegeStage.Held });
        setTraitForTest(second, SiegeTrait, { stage: SiegeStage.Held });
        night.step(0.1);
        expect(readHomeSiege(night, firstHome)).toBe(first);
        const resumed = readHomeSiege(night, secondHome);
        if (!resumed) throw new Error("The ready home needs a repeat.");
        expect(resumed).not.toBe(second);
        expect(readSealedAccounts(resumed)).toEqual(["bot-2", "bot-3"]);
    }, 30_000);

    it.each([false, true])(
        "retries a short home with reversed lantern order set to %s",
        async (reverse) => {
            vi.stubEnv("BENCH_LEVEL", "1");
            const night = await openScheduledHomes("1,2", 2);
            joinBench(night.world, 1, [-20, 0]);
            joinBench(night.world, 2, [21, 0]);
            const defender = joinBench(night.world, 3, [22, 0]);
            const homes = new Map(
                (reverse ? [2, 1] : [1, 2]).map((number) => [
                    number,
                    spawnTestLantern(night.world, {
                        position: [number === 1 ? -20 : 21, 0, 0],
                        planter: `bot-${number}`,
                    }),
                ]),
            );
            const soloHome = homes.get(1);
            const duoHome = homes.get(2);
            if (!soloHome || !duoHome)
                throw new Error("Both homes need posts.");
            night.moveClock(nightStart);
            night.step(1);
            const solo = readHomeSiege(night, soloHome);
            const duo = readHomeSiege(night, duoHome);
            if (!solo || !duo) throw new Error("Both homes need sieges.");
            expect(readSealedAccounts(solo)).toEqual(["bot-1"]);
            expect(readSealedAccounts(duo)).toEqual(["bot-2", "bot-3"]);

            joinBench(night.world, 99, [0, 45]);
            const stamped = spawnTestLantern(night.world, {
                position: [0, 0, 45],
                planter: "bot-99",
            });
            const number = night.world
                .queryFirst(NightTrait)
                ?.get(NightTrait)?.number;
            if (number === undefined)
                throw new Error("The case needs a night.");
            ringBell(requireAuthority(night.world), stamped, number);
            //  Bot 3 still fits the duo's circle and is nearer the solo.
            moveBenchBot(night, defender, 0);
            setTraitForTest(solo, SiegeTrait, { stage: SiegeStage.Held });
            setTraitForTest(duo, SiegeTrait, { stage: SiegeStage.Held });
            night.step(1 / 60);

            expect(readHomeSiege(night, soloHome)).toBe(solo);
            const repeated = readHomeSiege(night, duoHome);
            const ordinary = readHomeSiege(night, stamped);
            if (!repeated || !ordinary)
                throw new Error("The duo and the ordinary bell need sieges.");
            expect(repeated).not.toBe(duo);
            expect(readSealedAccounts(repeated)).toEqual(["bot-2", "bot-3"]);
            expect(readSealedAccounts(ordinary)).toEqual(["bot-99"]);

            night.step(0.1);
            const resumed = readHomeSiege(night, soloHome);
            if (!resumed) throw new Error("The solo home needs a repeat.");
            expect(resumed).not.toBe(solo);
            expect(readSealedAccounts(resumed)).toEqual(["bot-1"]);
        },
        30_000,
    );

    it("keeps competing repeats open until cyclic assignments return to their posts", async () => {
        vi.stubEnv("BENCH_LEVEL", "1");
        const night = await openScheduledHomes("2", 3);
        const posts = [
            [-22, 0],
            [22, 0],
            [0, 38],
        ] as const;
        const homes = posts.map(([x, z], index) => {
            joinBench(night.world, index + 1, [x, z]);
            return spawnTestLantern(night.world, {
                position: [x, 0, z],
                planter: `bot-${index + 1}`,
            });
        });
        const defenders = posts.map(([x, z], index) =>
            joinBench(night.world, index + 4, [x + 1, z]),
        );
        const readSieges = () =>
            homes.map((home) => readHomeSiege(night, home));
        night.moveClock(nightStart);
        night.step(1);
        const first = readSieges();
        for (const siege of first) {
            if (!siege) throw new Error("Each home needs a siege.");
            setTraitForTest(siege, SiegeTrait, { stage: SiegeStage.Held });
        }

        const positions = [
            [1, 0],
            [10, 21],
            [-12, 17],
        ] as const;
        for (const [index, [x, z]] of positions.entries())
            teleport(requireAuthority(night.world), defenders[index], {
                position: { x, y: 0, z },
            });
        night.step(0.1);
        expect(readSieges()).toEqual(first);

        for (const [index, [x, z]] of posts.entries())
            teleport(requireAuthority(night.world), defenders[index], {
                position: { x: x + 1, y: 0, z },
            });
        night.step(0.1);
        const repeated = readSieges();
        expect(repeated).not.toEqual(first);
        expect(
            repeated.map((siege) => siege && readSealedAccounts(siege)),
        ).toEqual([
            ["bot-1", "bot-4"],
            ["bot-2", "bot-5"],
            ["bot-3", "bot-6"],
        ]);
    }, 30_000);

    it.each(["missing defender", "passing bot"])(
        "holds a repeat bell with a %s until its roster fits",
        async (change) => {
            const night = await openScheduledHomes("2", 1);
            joinBench(night.world, 1, [-20, 0]);
            const defender = joinBench(night.world, 2, [-19, 0]);
            spawnTestLantern(night.world, {
                position: [-20, 0, 0],
                planter: "bot-1",
            });
            night.moveClock(nightStart);
            night.step(1);
            const first = night.world.queryFirst(sieges);
            if (!first) throw new Error("The home needs a first siege.");
            let passing: Entity | undefined;
            if (change === "missing defender")
                moveBenchBot(night, defender, 40);
            else passing = joinBench(night.world, 3, [-18, 0]);
            endAs(night, first, SiegeStage.Held);
            night.step(0.1);
            expect(night.world.query(sieges)).toHaveLength(1);
            expect(night.world.queryFirst(sieges)).toBe(first);
            expect(first.get(SiegeTrait)?.stage).toBe(SiegeStage.Held);
            moveBenchBot(night, defender, -19);
            if (passing) moveBenchBot(night, passing, 40);
            night.step(0.1);
            const again = night.world.queryFirst(sieges);
            if (!again) throw new Error("The home needs a repeat siege.");
            expect(again).not.toBe(first);
            expect(readSealedAccounts(again)).toEqual(["bot-1", "bot-2"]);
        },
        30_000,
    );

    it("holds multiple repeats against the live admission budget beside a running home", async () => {
        const night = await openScheduledHomes("1", 3);
        const homes = [-30, 0, 30].map((x, index) => {
            const planter = `bot-${index + 1}`;
            joinBench(night.world, index + 1, [x, 0]);
            return spawnTestLantern(night.world, {
                position: [x, 0, 0],
                planter,
            });
        });
        const readSiege = (home: Entity) =>
            night.world
                .query(sieges)
                .find((siege) => siege.get(SiegeTrait)?.lantern === home);
        const setCapacity = (boundFill: number) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => setNightKnobs(step, { aliveBound: 100, boundFill }),
            );
        night.moveClock(nightStart);
        night.step(1);
        const [first, second, third] = homes.map(readSiege);
        if (!first || !second || !third)
            throw new Error("Each home needs a siege.");
        // The running home holds 8 places. No Pine is active.
        setCapacity(92);
        endAs(night, first, SiegeStage.Held);
        endAs(night, second, SiegeStage.Held);
        night.step(0.1);
        expect(homes.map(readSiege)).toEqual([first, second, third]);
        expect(isRunning(third)).toBe(true);
        setCapacity(76);
        night.step(0.1);
        const [firstAgain, secondAgain, stillRunning] = homes.map(readSiege);
        if (!firstAgain || !secondAgain)
            throw new Error("Both homes need repeats.");
        expect([firstAgain, secondAgain]).not.toEqual([first, second]);
        expect(stillRunning).toBe(third);
        expect([
            readSealedAccounts(firstAgain),
            readSealedAccounts(secondAgain),
        ]).toEqual([["bot-1"], ["bot-2"]]);
    }, 30_000);

    it("repeats one of two homes whose nights ended together where the budget holds one, then the other once room frees", async () => {
        const night = await openScheduledHomes("1", 3);
        //  Homes as far apart as the bench's places, so no home's light
        //  holds another's defender.
        const homes = [-homeSpacing, 0, homeSpacing].map((x, index) => {
            const planter = `bot-${index + 1}`;
            joinBench(night.world, index + 1, [x, 0]);
            return spawnTestLantern(night.world, {
                position: [x, 0, 0],
                planter,
            });
        });
        const readSiege = (home: Entity) =>
            night.world
                .query(sieges)
                .find((siege) => siege.get(SiegeTrait)?.lantern === home);
        const setCapacity = (boundFill: number) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => setNightKnobs(step, { aliveBound: 100, boundFill }),
            );
        night.moveClock(nightStart);
        night.step(1);
        const [first, second, third] = homes.map(readSiege);
        if (!first || !second || !third)
            throw new Error("Each home needs a siege.");
        //  The running home holds 8 places, so 84 more leaves room for one
        //  repeat of 8, never for both: offered as one batch, neither fit.
        setCapacity(84);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => {
                endSiege(step, first, SiegeStage.Held);
                endSiege(step, second, SiegeStage.Held);
            },
        );
        night.step(0.1);
        const again = homes
            .slice(0, 2)
            .map(readSiege)
            .filter((siege, index) => siege !== [first, second][index]);
        expect(again).toHaveLength(1);
        expect(again[0] && isRunning(again[0])).toBe(true);
        expect(readSiege(homes[2])).toBe(third);
        //  The other once the bound has room for it.
        setCapacity(76);
        night.step(0.1);
        const [firstNow, secondNow] = homes.map(readSiege);
        expect(firstNow).not.toBe(first);
        expect(secondNow).not.toBe(second);
    }, 30_000);

    it("repeats an assigned siege while another post is missing", async () => {
        const night = await openScheduledHomes("1", 2);
        joinBench(night.world, 1, [-30, 0]);
        joinBench(night.world, 2, [30, 0]);
        const home = spawnTestLantern(night.world, {
            position: [-30, 0, 0],
            planter: "bot-1",
        });
        const missing = spawnTestLantern(night.world, {
            position: [30, 0, 0],
            planter: "bot-2",
        });
        night.moveClock(nightStart);
        night.step(1);
        const readSiege = () =>
            night.world
                .query(sieges)
                .find((siege) => siege.get(SiegeTrait)?.lantern === home);
        const first = readSiege();
        if (!first) throw new Error("The home needs a first siege.");
        destroy(requireAuthority(night.world), missing);
        endAs(night, first, SiegeStage.Held);
        night.step(0.1);
        const again = readSiege();
        if (!again) throw new Error("The home needs a repeat siege.");
        expect(again).not.toBe(first);
        expect(readSealedAccounts(again)).toEqual(["bot-1"]);
    }, 30_000);

    it.each([
        ["BENCH_HOME_DEFENDERS", "1", "lit"],
        ["BENCH_HOME_DEFENDERS", "1", "rung"],
        ["BENCH_LEVELS", "6", "lit"],
        ["BENCH_LEVELS", "6", "rung"],
    ])(
        "plants its assigned home with %s=%s beside a %s unrelated home",
        async (key, value, state) => {
            vi.stubEnv("BENCH_SIEGES", "1");
            vi.stubEnv("BENCH_HOMES", "1");
            vi.stubEnv(key, value);
            const night = await openNight({
                second: nightStart,
                lanterns: [],
                plugins: [nightBench(readSiegeBench())],
            });
            const outsider = spawnTestLantern(night.world, {
                position: [-25, 0, -25],
                planter: "other",
            });
            if (state === "rung") {
                const number = night.world
                    .queryFirst(NightTrait)
                    ?.get(NightTrait)?.number;
                if (number === undefined)
                    throw new Error("The test needs a night.");
                ringBell(requireAuthority(night.world), outsider, number);
            }
            joinBench(night.world, 1, [5, 5]);
            night.step(0.1);
            expect(
                night.world
                    .query(LanternTrait)
                    .map((each) => each.get(LanternTrait)?.planter),
            ).toEqual(["other", "bot-1"]);
        },
        30_000,
    );

    it("rings each leader's home at its listed level with its defenders", async () => {
        vi.stubEnv("BENCH_SIEGES", "3");
        vi.stubEnv("BENCH_HOME_DEFENDERS", "2,1");
        vi.stubEnv("BENCH_LEVELS", "6,7");
        vi.stubEnv("BENCH_DAY", "1");
        vi.stubEnv("MAX_PLAYERS", "6");
        const night = await openNight({
            second: 600,
            lanterns: [],
            plugins: [nightBench(readSiegeBench())],
        });
        const homes = [3, 1, 2].map((number, index) => {
            const [x, z] = [
                [0, 20],
                [-28, 0],
                [28, 0],
            ][index];
            joinBench(night.world, number, [x, z]);
            return spawnTestLantern(night.world, {
                position: [x, 0, z],
                planter: `bot-${number}`,
            });
        });
        joinBench(night.world, 6, [40, 40]);
        joinBench(night.world, 4, [-28, 0]);
        night.moveClock(nightStart);
        expect(night.world.query(sieges)).toHaveLength(0);
        joinBench(night.world, 5, [0, 20]);
        night.step(1);
        const byHome = new Map(
            night.world.query(sieges).map((siege) => [
                siege.get(SiegeTrait)?.lantern,
                {
                    level: siege.get(SiegeTrait)?.level,
                    defenders: readSealedAccounts(siege),
                },
            ]),
        );
        expect(homes.map((home) => byHome.get(home))).toEqual([
            { level: 6, defenders: ["bot-3", "bot-5"] },
            { level: 6, defenders: ["bot-1", "bot-4"] },
            { level: 7, defenders: ["bot-2"] },
        ]);
    }, 30_000);
});

describe("the bench's bot by its role", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    /** Bot `number`'s turn beside the night's lantern at the middle, with
     *  the lanterns `plant` stands too. */
    async function joinBot(
        number: number,
        plant: (world: Parameters<typeof spawnTestLantern>[0]) => void = () =>
            undefined,
    ) {
        const night = await openNight({ second: 600 });
        plant(night.world);
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(5, 0, 5),
            facing: 0,
            health: HealthTrait.schema,
        });
        const player = addPlayer(night.world, {
            name: `Bot ${number}`,
            account: `bot-${number}`,
            controlled: character,
        });
        night.step(0.1);
        const turn: CharacterBotTurn = {
            world: night.world,
            player,
            controlled: [character],
            character,
            input: { set: () => undefined },
            send: () => undefined,
            moveSeconds: 0.05,
        };
        return turn;
    }

    it("gives the last bots distinct walks clear of the home lights", async () => {
        vi.stubEnv("BENCH_SIEGES", "1");
        vi.stubEnv("BENCH_DAY", "2");
        vi.stubEnv("MAX_PLAYERS", "4");
        const first = await joinBot(3, (world) => {
            spawnTestLantern(world, { position: [5, 0, 5], level: 12 });
        });
        const second = await joinBot(4);
        const firstPoint = bot.destination?.(first);
        expect(firstPoint).toBeDefined();
        const secondPoint = bot.destination?.(second);
        expect(secondPoint).toBeDefined();
        expect(secondPoint).not.toEqual(firstPoint);
        if (!firstPoint) throw new Error("The day bot has no destination.");
        expect(
            Math.hypot(firstPoint[0] - 5, firstPoint[2] - 5),
        ).toBeGreaterThan(topLightRadius);
        //  The meadow's teleport clamps to its edge. Set the feet as a
        //  valley bot's stream would read them after reaching this point.
        setTraitForTest(first.character, TransformTrait, (record) => ({
            ...record,
            position: new Vector3(...firstPoint),
        }));
        expect(bot.destination?.(first)).not.toEqual(firstPoint);
    });

    it("sends a home's extra defenders to its leader's post", async () => {
        vi.stubEnv("BENCH_SIEGES", "3");
        vi.stubEnv("BENCH_HOME_DEFENDERS", "2,1");
        const turn = await joinBot(5, (world) => {
            joinBench(world, 3, [15, 0]);
            joinBench(world, 1, [-15, 0]);
            spawnTestLantern(world, {
                position: [-15, 0, 0],
                planter: "bot-1",
            });
            spawnTestLantern(world, { position: [15, 0, 0], planter: "bot-3" });
        });
        expect(bot.destination?.(turn)).toEqual([16.5, expect.any(Number), 0]);
    });

    it("follows the leader of its Deep party with the Pine's bots skipped", async () => {
        vi.stubEnv("BENCH_PINE", "1");
        vi.stubEnv("BENCH_DEEP", "3");
        vi.stubEnv("BENCH_DEEP_PARTY", "3");
        vi.stubEnv("BENCH_DEEP_BANDS", "1-3");
        const turn = await joinBot(3, (world) => {
            joinBench(world, 1, [7, 7]);
            joinBench(world, 2, [5, 8]);
            joinBench(world, 4, [7, 10]);
        });
        const point = bot.destination?.(turn);
        if (!point)
            throw new Error("The Deep party member has no destination.");
        expect(point[0]).toBeCloseTo(5 + Math.cos((2 * Math.PI) / 3) * 3);
        expect(point[2]).toBeCloseTo(8 + Math.sin((2 * Math.PI) / 3) * 3);
    });

    it("starts the Deep at Bot 1 when the bench skips the Pine", async () => {
        vi.stubEnv("BENCH_DEEP", "1");
        vi.stubEnv("BENCH_DEEP_BANDS", "2");
        const turn = await joinBot(1);
        expect(() => bot.destination?.(turn)).not.toThrow();
        const point = bot.destination?.(turn);
        if (!point) throw new Error("The first Deep bot has no destination.");
        expect(readBand(point[0], point[2])).toBe(Band.Second);
    });

    it("gives a final short Deep party a band of its own", async () => {
        vi.stubEnv("BENCH_PINE", "1");
        vi.stubEnv("BENCH_DEEP", "5");
        vi.stubEnv("BENCH_DEEP_PARTY", "3");
        vi.stubEnv("BENCH_DEEP_BANDS", "2-3");
        const first = await joinBot(2);
        const last = await joinBot(5);
        const points = [bot.destination?.(first), bot.destination?.(last)];
        expect(
            points.map((point) => point && readBand(point[0], point[2])),
        ).toEqual([Band.Second, Band.Third]);
    });

    it("hunts the Deep where BENCH_HUNTERS takes it", async () => {
        vi.stubEnv("BENCH_HUNTERS", "0.5");
        const turn = await joinBot(2);
        const destination = bot.destination?.(turn);
        expect(destination).toBeDefined();
        //  The hunter's own walk, which keeps its point.
        expect(destination).toEqual(readHuntDestination(turn, 2));
    });

    //  A room's spread replaces every bot's destination, so the refusal
    //  comes from the move's play, which the spread keeps.
    it("refuses hunters on its first move in a room whose bots spread", async () => {
        const turn = await joinBot(2);
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BOT_SPREAD", '{"map":"forest-edge"}');
        expect(() => bot.play?.(turn)).toThrow("drop the room's spread");
    });

    it("refuses a party on its first move in a room with no hunters", async () => {
        const turn = await joinBot(2);
        vi.stubEnv("BENCH_PARTY", "3");
        expect(() => bot.play?.(turn)).toThrow("groups no hunters");
    });

    //  So a bot the bench planted for stands at its own siege's post.
    it("walks to the lantern it planted before any other", async () => {
        const turn = await joinBot(1, (world) => {
            spawnTestLantern(world, {
                position: [-20, 0, 20],
                planter: "bot-2",
                members: ["bot-2"],
                isPrefab: true,
            });
            spawnTestLantern(world, {
                position: [20, 0, -20],
                planter: "bot-1",
                members: ["bot-1"],
                isPrefab: true,
            });
        });
        expect(bot.destination?.(turn)).toEqual([
            21.5,
            expect.any(Number),
            -20,
        ]);
    });

    it("walks to its lantern where BENCH_HUNTERS leaves it out, or names none", async () => {
        vi.stubEnv("BENCH_HUNTERS", "0.5");
        const passed = await joinBot(1);
        expect(bot.destination?.(passed)).toEqual([1.5, expect.any(Number), 0]);
        vi.unstubAllEnvs();

        const standing = await joinBot(2);
        expect(bot.destination?.(standing)).toEqual([
            1.5,
            expect.any(Number),
            0,
        ]);
    });
});

describe("the siege bench a room and its pages both name", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it.each([
        ["BENCH_ALIVE_BOUND", "aliveBound", "100", "200", ["99", "201"]],
        [
            "BENCH_DEEP_BODY_BOUND",
            "deepBodyBound",
            "100",
            "260",
            ["99", "261", "120.5"],
        ],
        ["BENCH_DEEP_SLEEP_REACH", "deepSleepReach", "80", "90", ["79", "91"]],
    ] as const)("reads and validates %s", (name, knob, min, max, outside) => {
        for (const value of [min, max]) {
            vi.stubEnv(name, value);
            expect(readSiegeBench()?.nightKnobs).toEqual({
                [knob]: Number(value),
            });
        }
        for (const value of [...outside, "", "bad"]) {
            vi.stubEnv(name, value);
            throws(
                () => readSiegeBench(),
                (error: unknown) => {
                    const printed = inspect(error, { depth: null });
                    expect(printed).toContain(`${name}=${value}.`);
                    expect(printed).toMatch(
                        new RegExp(`Set ${name} .* or unset it\\.`),
                    );
                    expect(printed).not.toContain(" in src/night/table.ts.");
                    return true;
                },
            );
        }
    });

    it("checks the assigned roster against the configured alive bound", () => {
        vi.stubEnv("BENCH_PINE", "30");
        vi.stubEnv("BENCH_SIEGES", "8");
        vi.stubEnv("BENCH_HOME_DEFENDERS", "1,1,1,1,2,2,2,4");
        vi.stubEnv("BENCH_ALIVE_BOUND", "120");
        expect(() => readSiegeBench()).toThrow(/needs 132 slots.*allows 120/);
    });

    it.each([
        ["1,1,1,1,2,2,2,4", 100, true],
        ["1,1,1,1,2,2,2,4", 120, true],
        ["2,1,1,1,2,2,2,4", 100, false],
    ] as const)(
        "checks the home-only roster %s at an alive bound of %i",
        (counts, bound, fits) => {
            vi.stubEnv("BENCH_SIEGES", "8");
            vi.stubEnv("BENCH_LEVELS", "6,7,8,9");
            vi.stubEnv("BENCH_HOME_DEFENDERS", counts);
            vi.stubEnv("BENCH_ALIVE_BOUND", String(bound));
            if (fits)
                expect(readSiegeBench()?.homeDefenders).toEqual(
                    counts.split(",").map(Number),
                );
            else
                expect(() => readSiegeBench()).toThrow(
                    /needs 106 slots.*allows 100/,
                );
        },
    );

    //  Homes that hold the whole bound before the Pine rings: the total a
    //  room reaches in play when the Pine opens after its hold.
    const fullHomes = "7,4,3,2,2,3,1,1";

    it("plans homes that hold the whole bound beside the Pine where the homes ring first, and refuses them otherwise", () => {
        vi.stubEnv("BENCH_ALIVE_BOUND", "150");
        vi.stubEnv("BENCH_PINE", "30");
        vi.stubEnv("BENCH_SIEGES", "8");
        vi.stubEnv("BENCH_HOME_DEFENDERS", fullHomes);
        expect(() => readSiegeBench()).toThrow(/needs 182 slots.*allows 150/);
        vi.stubEnv("BENCH_HOMES_FIRST", "1");
        const info = vi
            .spyOn(console, "info")
            .mockImplementation(() => undefined);
        onTestFinished(() => info.mockRestore());
        expect(readSiegeBench()).toMatchObject({
            homesFirst: true,
            homeDefenders: [7, 4, 3, 2, 2, 3, 1, 1],
        });
        //  Each bot reads the settings again, so the room prints the plan
        //  as its bench starts, and a read prints nothing.
        expect(readSiegeBench()?.homesFirst).toBe(true);
        expect(info).not.toHaveBeenCalled();
    });

    it("still refuses homes that need more than the bound alone where they ring first", () => {
        vi.stubEnv("BENCH_ALIVE_BOUND", "150");
        vi.stubEnv("BENCH_PINE", "30");
        vi.stubEnv("BENCH_SIEGES", "8");
        vi.stubEnv("BENCH_HOME_DEFENDERS", "7,4,3,2,2,3,2,1");
        vi.stubEnv("BENCH_HOMES_FIRST", "1");
        expect(() => readSiegeBench()).toThrow(/needs 156 slots.*allows 150/);
    });

    it.each([
        [
            {
                BENCH_HOMES_FIRST: "yes",
                BENCH_PINE: "30",
                BENCH_SIEGES: "2",
                BENCH_HOME_DEFENDERS: "1",
            },
            "only as 1",
        ],
        [
            {
                BENCH_HOMES_FIRST: "1",
                BENCH_SIEGES: "2",
                BENCH_HOME_DEFENDERS: "1",
            },
            "name BENCH_PINE too",
        ],
        [{ BENCH_HOMES_FIRST: "1" }, "name BENCH_PINE too"],
        [{ BENCH_HOMES_FIRST: "yes" }, "only as 1"],
        [
            { BENCH_HOMES_FIRST: "1", BENCH_ALIVE_BOUND: "120" },
            "name BENCH_PINE too",
        ],
        [
            { BENCH_HOMES_FIRST: "1", BENCH_PINE: "30" },
            "name BENCH_SIEGES and BENCH_HOME_DEFENDERS too",
        ],
        [
            { BENCH_HOMES_FIRST: "1", BENCH_PINE: "30", BENCH_SIEGES: "2" },
            "name BENCH_SIEGES and BENCH_HOME_DEFENDERS too",
        ],
        [
            {
                BENCH_HOMES_FIRST: "1",
                BENCH_PINE: "30",
                BENCH_SIEGES: "2",
                BENCH_LEVELS: "6",
            },
            "name BENCH_SIEGES and BENCH_HOME_DEFENDERS too",
        ],
        [
            {
                BENCH_HOMES_FIRST: "1",
                BENCH_PINE: "30",
                BENCH_SIEGES: "2",
                BENCH_HOME_DEFENDERS: "1",
                BENCH_LEVELS: "6,4",
            },
            "full alive cap",
        ],
        [
            {
                BENCH_HOMES_FIRST: "1",
                BENCH_PINE: "30",
                BENCH_SIEGES: "2",
                BENCH_HOME_DEFENDERS: "1",
                BENCH_LEVEL: "3",
            },
            "full alive cap",
        ],
        [
            {
                BENCH_HOMES_FIRST: "1",
                BENCH_PINE: "30",
                BENCH_SIEGES: "2",
                BENCH_HOME_DEFENDERS: "1",
                BENCH_PINE_BOSS: "1",
            },
            "leave BENCH_PINE_BOSS out",
        ],
    ] as const)("refuses BENCH_HOMES_FIRST in %o", (settings, refusal) => {
        for (const [name, value] of Object.entries(settings))
            vi.stubEnv(name, value);
        expect(() => readSiegeBench()).toThrow(refusal);
    });

    it("prints no plan without BENCH_HOMES_FIRST", () => {
        vi.stubEnv("BENCH_ALIVE_BOUND", "150");
        vi.stubEnv("BENCH_PINE", "30");
        vi.stubEnv("BENCH_SIEGES", "8");
        vi.stubEnv("BENCH_HOME_DEFENDERS", "1,1,1,1,2,2,2,4");
        const info = vi
            .spyOn(console, "info")
            .mockImplementation(() => undefined);
        onTestFinished(() => info.mockRestore());
        expect(readSiegeBench()?.homesFirst).toBeUndefined();
        expect(info).not.toHaveBeenCalled();
    });

    it("sets all three room knobs before the first night step", async () => {
        vi.stubEnv("BENCH_ALIVE_BOUND", "120");
        vi.stubEnv("BENCH_DEEP_BODY_BOUND", "100");
        vi.stubEnv("BENCH_DEEP_SLEEP_REACH", "85");
        const beforeNight = vi.fn();
        const watchKnobs = definePlugin(() => ({
            name: "bench-knobs-probe",
            systems: [
                defineSystem({
                    name: "readKnobsBeforeNight",
                    phase: Phase.Rules,
                    before: [night.systems.advanceNight],
                    run: ({ world }) => beforeNight(readNightKnobs(world)),
                }),
            ],
        }));
        await openNight({
            second: 0,
            lanterns: [],
            plugins: [nightBench(readSiegeBench()), watchKnobs()],
        });
        expect(beforeNight.mock.calls[0]?.[0]).toMatchObject({
            aliveBound: 120,
            deepBodyBound: 100,
            deepSleepReach: 85,
        });
    });

    //  A bench room's idle bots stand in waves that never end, so a
    //  configured bench turns the home wave's time limit off unless
    //  BENCH_WAVE_LIMIT=1 keeps it.
    it("keeps the game's room defaults but the wave's time limit without overrides", async () => {
        vi.stubEnv("BENCH_SIEGES", "1");
        expect(readSiegeBench()?.nightKnobs).toEqual({ isWaveLimit: false });
        const night = await openNight({
            second: 0,
            lanterns: [],
            plugins: [nightBench(readSiegeBench())],
        });
        night.step(0.1);
        expect(readNightKnobs(night.world)).toEqual({
            ...startingKnobs,
            isWaveLimit: false,
        });
        expect(readNightKnobs(night.world)).toMatchObject({
            aliveBound: 125,
            deepBodyBound: 260,
            deepSleepReach: 90,
        });
        vi.stubEnv("BENCH_WAVE_LIMIT", "1");
        expect(readSiegeBench()?.nightKnobs).toEqual({ isWaveLimit: true });
        vi.stubEnv("BENCH_WAVE_LIMIT", "yes");
        expect(() => readSiegeBench()).toThrow(/BENCH_WAVE_LIMIT=1/);
    });

    it("turns the wave's time limit off in a bench room built straight from its options, as the night bench scene builds one", async () => {
        const night = await openNight({
            second: 0,
            lanterns: [],
            plugins: [nightBench({ sieges: 0 })],
        });
        night.step(0.1);
        expect(readNightKnobs(night.world)).toEqual({
            ...startingKnobs,
            isWaveLimit: false,
        });
        const kept = await openNight({
            second: 0,
            lanterns: [],
            plugins: [
                nightBench({ sieges: 0, nightKnobs: { isWaveLimit: true } }),
            ],
        });
        kept.step(0.1);
        expect(readNightKnobs(kept.world).isWaveLimit).toBe(true);
    });

    it("rings the bench's own homes inside the Pine's fight only where BENCH_RING_IN_PINE=1 asks", () => {
        vi.stubEnv("BENCH_SIEGES", "1");
        expect(readSiegeBench()?.ringInPine).toBeUndefined();
        vi.stubEnv("BENCH_RING_IN_PINE", "1");
        expect(readSiegeBench()?.ringInPine).toBe(true);
        vi.stubEnv("BENCH_RING_IN_PINE", "yes");
        expect(() => readSiegeBench()).toThrow(/BENCH_RING_IN_PINE=1/);
    });

    it("reads the wave limit and the ring in the Pine alike on a page and its room", () => {
        vi.stubEnv("BENCH_SIEGES", "1");
        vi.stubEnv("BENCH_WAVE_LIMIT", "1");
        vi.stubEnv("BENCH_RING_IN_PINE", "1");
        const room = readSiegeBench();
        vi.unstubAllEnvs();
        vi.stubGlobal("window", {
            location: {
                search: "?benchSieges=1&benchWaveLimit=1&benchRingInPine=1",
            },
        });
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        expect(readSiegeBench()).toEqual(room);
        expect(room).toMatchObject({
            nightKnobs: { isWaveLimit: true },
            ringInPine: true,
        });
    });

    it("refuses the Pine's old hold, naming the setting that replaces it", () => {
        vi.stubEnv("BENCH_SIEGES", "1");
        vi.stubEnv("BENCH_PINE_HOLD_SECONDS", "0");
        expect(() => readSiegeBench()).toThrow(
            /BENCH_PINE_HOLD_SECONDS=0 is gone.*BENCH_RING_IN_PINE=1/,
        );
    });

    it("accepts BENCH_IDLE=1 and refuses an invalid value or an armed bot", () => {
        vi.stubEnv("BENCH_GUN", undefined);
        vi.stubEnv("BENCH_IDLE", "yes");
        expect(() => readBenchIdle()).toThrow(/BENCH_IDLE=1/);
        vi.stubEnv("BENCH_IDLE", "1");
        expect(readBenchIdle()).toBe(true);
        vi.stubEnv("BENCH_GUN", "blackwood-revolver");
        expect(() => readBenchIdle()).toThrow(/drop BENCH_GUN/);
    });

    it("reads BENCH_SIEGES, none without it", () => {
        expect(readSiegeBench()).toBeUndefined();
        vi.stubEnv("BENCH_SIEGES", "20");
        expect(readSiegeBench()).toEqual({
            sieges: 20,
            level: 11,
            fixtures: false,
            plantHomes: false,
            gun: "revolver",
            nightKnobs: { isWaveLimit: false },
        });
        vi.stubEnv("BENCH_HOMES", "1");
        expect(readSiegeBench()?.plantHomes).toBe(true);
    });

    it("refuses a count it cannot ring, naming the setting", () => {
        vi.stubEnv("BENCH_SIEGES", "many");
        expect(() => readSiegeBench()).toThrow(/BENCH_SIEGES=many/);
    });

    it("reads BENCH_PINE alone as the Pine's bench, its bots firing BENCH_GUN and its bells held for NIGHT_DEFENDERS", () => {
        vi.stubEnv("BENCH_PINE", "40");
        expect(readSiegeBench()).toEqual({
            sieges: 0,
            level: 11,
            fixtures: false,
            plantHomes: false,
            gun: "revolver",
            pine: 40,
            nightKnobs: { isWaveLimit: false },
        });
        vi.stubEnv("BENCH_SIEGES", "15");
        vi.stubEnv("BENCH_GUN", "blackwood-revolver");
        vi.stubEnv("NIGHT_DEFENDERS", "60");
        expect(readSiegeBench()).toMatchObject({
            sieges: 15,
            pine: 40,
            gun: "blackwood-revolver",
            waitForPosts: 60,
        });
    });

    it("loops its sieges only where BENCH_LOOP=1 names it beside the sieges or the Pine", () => {
        vi.stubEnv("BENCH_LOOP", "1");
        expect(() => readSiegeBench()).toThrow(/BENCH_PINE=40/);
        vi.stubEnv("BENCH_SIEGES", "15");
        expect(readSiegeBench()?.loop).toBe(true);
        vi.stubEnv("BENCH_PINE", "40");
        expect(readSiegeBench()?.loop).toBe(true);
        vi.stubEnv("BENCH_LOOP", "yes");
        expect(() => readSiegeBench()).toThrow(/BENCH_LOOP=yes/);
    });

    //  Idle bots clear no wave, so a home stands in its first: the night
    //  to level 4's overfills every cap, 46 against 26 for four, and the
    //  top night's holds 20.
    it("stands the siege bench's homes at BENCH_LEVEL, 11 where left out, and refuses a level with no night above it", () => {
        vi.stubEnv("BENCH_SIEGES", "5");
        expect(readSiegeBench()?.level).toBe(11);
        vi.stubEnv("BENCH_LEVEL", "3");
        expect(readSiegeBench()?.level).toBe(3);
        for (const text of ["0", "12", "3.5", "four"]) {
            vi.stubEnv("BENCH_LEVEL", text);
            expect(() => readSiegeBench()).toThrow(/BENCH_LEVEL=3/);
        }
    });

    //  The hundred bench's bots fire BENCH_GUN, Pine or not. The held
    //  count is the Pine's bench's alone, so a siege bench that names it
    //  for the night bench's scene runs as it did.
    it("arms every siege bench's bots with BENCH_GUN, and reads NIGHT_DEFENDERS for the Pine's alone", () => {
        vi.stubEnv("BENCH_SIEGES", "15");
        vi.stubEnv("BENCH_GUN", "blackwood-revolver");
        vi.stubEnv("NIGHT_DEFENDERS", "60");
        expect(readSiegeBench()).toEqual({
            sieges: 15,
            level: 11,
            fixtures: false,
            plantHomes: false,
            gun: "blackwood-revolver",
            nightKnobs: { isWaveLimit: false },
        });
    });

    it("refuses a Pine's count or a held count it cannot stand, naming the setting", () => {
        vi.stubEnv("BENCH_PINE", "0");
        expect(() => readSiegeBench()).toThrow(/BENCH_PINE=0/);
        vi.stubEnv("BENCH_PINE", "40");
        vi.stubEnv("NIGHT_DEFENDERS", "some");
        expect(() => readSiegeBench()).toThrow(/NIGHT_DEFENDERS=some/);
    });

    it("reads the last bots as day workers beside the Pine and the Deep", () => {
        vi.stubEnv("BENCH_PINE", "30");
        vi.stubEnv("BENCH_DEEP", "15");
        vi.stubEnv("BENCH_DAY", "41");
        vi.stubEnv("MAX_PLAYERS", "100");
        expect(readSiegeBench()?.day).toEqual({ first: 60, count: 41 });
    });

    it.each(["", "-1", "1.5", "many", "101", "56"])(
        "refuses BENCH_DAY=%s when it cannot fit beside the Pine and the Deep",
        (day) => {
            vi.stubEnv("BENCH_PINE", "30");
            vi.stubEnv("BENCH_DEEP", "15");
            vi.stubEnv("BENCH_DAY", day);
            vi.stubEnv("MAX_PLAYERS", "100");
            expect(() => readSiegeBench()).toThrow(/BENCH_DAY/);
        },
    );

    it("requires the room's bot total for BENCH_DAY", () => {
        vi.stubEnv("BENCH_DAY", "2");
        vi.stubEnv("MAX_PLAYERS", undefined);
        expect(() => readSiegeBench()).toThrow(/MAX_PLAYERS/);
    });

    it("refuses day work when a room bot's walk is overridden", () => {
        vi.stubEnv("BENCH_DAY", "2");
        vi.stubEnv("MAX_PLAYERS", "4");
        vi.stubEnv("BOT_SPREAD", "{}");
        expect(() => readSiegeBench()).toThrow(/BENCH_DAY.*BOT_SPREAD/);
    });

    it("fits T100's defender list in the room's admission budget", () => {
        vi.stubEnv("BENCH_ALIVE_BOUND", "150");
        vi.stubEnv("BENCH_PINE", "30");
        vi.stubEnv("BENCH_DEEP", "15");
        vi.stubEnv("BENCH_SIEGES", "8");
        vi.stubEnv("BENCH_HOME_DEFENDERS", "1,1,1,1,2,2,2,4");
        vi.stubEnv("BENCH_DAY", "41");
        vi.stubEnv("MAX_PLAYERS", "100");
        expect(readSiegeBench()?.waitForPosts).toBe(14);
    });

    it.each([
        { counts: "1,7", loop: "1", allowed: true },
        { counts: "1,8", loop: "1", allowed: false },
        { counts: "1,8", loop: undefined, allowed: true },
    ])(
        "checks the repeat defender limit with $counts and BENCH_LOOP=$loop",
        ({ counts, loop, allowed }) => {
            vi.stubEnv("BENCH_SIEGES", "2");
            vi.stubEnv("BENCH_HOME_DEFENDERS", counts);
            vi.stubEnv("BENCH_LOOP", loop);
            if (allowed)
                expect(readSiegeBench()?.homeDefenders).toEqual(
                    counts.split(",").map(Number),
                );
            else
                expect(() => readSiegeBench()).toThrow(
                    "BENCH_LOOP=1 supports at most 7 defenders per assigned home. Use 7 or fewer in BENCH_HOME_DEFENDERS, or unset BENCH_LOOP.",
                );
        },
    );

    it("refuses a home defender list whose caps exceed real admission", () => {
        vi.stubEnv("BENCH_SIEGES", "4");
        vi.stubEnv("BENCH_HOME_DEFENDERS", "8");
        expect(() => readSiegeBench()).toThrow(/BENCH_HOME_DEFENDERS.*125/);
    });

    it.each(["BENCH_HUNTERS", "BOT_SPREAD", "BOT_BUILD", "BOT_PLACES"])(
        "refuses %s when it would replace an assigned home walk",
        (setting) => {
            vi.stubEnv("BENCH_SIEGES", "1");
            vi.stubEnv("BENCH_HOMES", "1");
            vi.stubEnv("BENCH_HOME_DEFENDERS", "1");
            vi.stubEnv(setting, "1");
            expect(() => readSiegeBench()).toThrow(
                new RegExp(`BENCH_HOME_DEFENDERS.*${setting}`),
            );
        },
    );

    it("expands the defender counts and holds the bells for their sum", () => {
        vi.stubEnv("BENCH_SIEGES", "5");
        vi.stubEnv("BENCH_HOME_DEFENDERS", "1,2,3");
        expect(readSiegeBench()).toMatchObject({
            homeDefenders: [1, 2, 3, 1, 2],
            waitForPosts: 9,
        });
    });

    it.each(["", "1,foo", "1,", "1.5", "1,0", "9", "1,1,1"])(
        "refuses BENCH_HOME_DEFENDERS=%s for two homes",
        (defenders) => {
            vi.stubEnv("BENCH_SIEGES", "2");
            vi.stubEnv("BENCH_HOME_DEFENDERS", defenders);
            expect(() => readSiegeBench()).toThrow(/BENCH_HOME_DEFENDERS/);
        },
    );

    it("expands the levels of the nights each home calls", () => {
        vi.stubEnv("BENCH_SIEGES", "5");
        vi.stubEnv("BENCH_LEVELS", "6,7,8");
        expect(readSiegeBench()?.nightLevels).toEqual([6, 7, 8, 6, 7]);
    });

    it.each(["", "6,no", "6,", "6.5", "1", "13", "6,7,8"])(
        "refuses BENCH_LEVELS=%s for two homes",
        (levels) => {
            vi.stubEnv("BENCH_SIEGES", "2");
            vi.stubEnv("BENCH_LEVELS", levels);
            expect(() => readSiegeBench()).toThrow(/BENCH_LEVELS/);
        },
    );

    it("reads BENCH_DEEP beside BENCH_PINE as the bots that hunt the Deep", () => {
        vi.stubEnv("BENCH_PINE", "40");
        vi.stubEnv("BENCH_DEEP", "30");
        vi.stubEnv("BENCH_SIEGES", "15");
        expect(readSiegeBench()).toMatchObject({
            sieges: 15,
            pine: 40,
            deep: 30,
        });
    });

    it("reads Deep parties and their inclusive band range", () => {
        vi.stubEnv("BENCH_DEEP", "15");
        vi.stubEnv("BENCH_DEEP_PARTY", "3");
        vi.stubEnv("BENCH_DEEP_BANDS", "1-3");
        expect(() => readSiegeBench()).not.toThrow();
        expect(readSiegeBench()).toMatchObject({
            sieges: 0,
            deep: 15,
            deepParty: 3,
            deepBands: [1, 2, 3],
        });
    });

    it("refuses Deep bots when a room spread overrides their walk", () => {
        vi.stubEnv("BENCH_DEEP", "3");
        vi.stubEnv("BOT_SPREAD", "{}");
        expect(() => readSiegeBench()).toThrow(/BENCH_DEEP.*BOT_SPREAD/);
    });

    it.each(["", "0", "-1", "1.5", "four", "4"])(
        "refuses BENCH_DEEP_PARTY=%s for three Deep bots",
        (size) => {
            vi.stubEnv("BENCH_PINE", "1");
            vi.stubEnv("BENCH_DEEP", "3");
            vi.stubEnv("BENCH_DEEP_PARTY", size);
            expect(() => readSiegeBench()).toThrow(/BENCH_DEEP_PARTY/);
        },
    );

    it.each(["", "0", "5", "3-1", "1-5", "1,3", "2-"])(
        "refuses BENCH_DEEP_BANDS=%s outside the band range syntax",
        (bands) => {
            vi.stubEnv("BENCH_PINE", "1");
            vi.stubEnv("BENCH_DEEP", "3");
            vi.stubEnv("BENCH_DEEP_BANDS", bands);
            expect(() => readSiegeBench()).toThrow(/BENCH_DEEP_BANDS/);
        },
    );

    it.each(["BENCH_DEEP_PARTY", "BENCH_DEEP_BANDS"])(
        "refuses %s when there are no Deep bots",
        (setting) => {
            vi.stubEnv(setting, "1");
            expect(() => readSiegeBench()).toThrow(
                new RegExp(setting + ".*BENCH_DEEP"),
            );
        },
    );

    it("walks the Deep's bots as travellers unless BENCH_DEEP_WALK names the hunt", () => {
        expect(readDeepWalk()).toBe(DeepWalk.Travel);
        vi.stubEnv("BENCH_DEEP_WALK", "hunt");
        expect(readDeepWalk()).toBe(DeepWalk.Hunt);
        vi.stubEnv("BENCH_DEEP_WALK", "run");
        expect(() => readDeepWalk()).toThrow(/BENCH_DEEP_WALK=run/);
    });

    //  So every band's ceiling can bind, band 4's too.
    it("shares the Deep's bots among the bands as the ceilings share its camps", () => {
        const countBands = () => {
            const counts = [0, 0, 0, 0];
            for (let index = 1; index <= 30; index++)
                counts[readDeepBotBand(index, { count: 30 }) - 1]++;
            return counts;
        };
        //  40, 55, 50 and 30 camps of 175.
        expect(countBands()).toEqual([7, 9, 9, 5]);
        vi.stubEnv("DEEP_CEILINGS", "none");
        expect(countBands()).toEqual([8, 8, 7, 7]);
    });

    it("refuses an invalid Deep count or a conflicting hunter share", () => {
        vi.stubEnv("BENCH_PINE", "40");
        vi.stubEnv("BENCH_DEEP", "0");
        expect(() => readSiegeBench()).toThrow(/BENCH_DEEP=0/);
        vi.stubEnv("BENCH_DEEP", "30");
        vi.stubEnv("BENCH_HUNTERS", "0.25");
        expect(() => readSiegeBench()).toThrow(/drop BENCH_HUNTERS/);
    });

    //  The game's two lines for a bench: with every setting unset, the
    //  game composes no bench, so nothing outside its paths runs.
    it("composes no bench into the game with every bench setting unset", () => {
        //  The game read its settings as it loaded, with none set.
        for (const name of benchSettings)
            expect(process.env[name]).toBeUndefined();
        const names = game.plugins.map((plugin) => plugin.name);
        expect(names).not.toContain("night-bench");
        expect(names).not.toContain("shade-bench");
        expect(names).not.toContain("loaded-bench");
        expect(readSiegeBench()).toBeUndefined();
    });
});

/** Every setting a bench reads on the room. */
const benchSettings = [
    "BENCH_SIEGES",
    "BENCH_ALIVE_BOUND",
    "BENCH_DEEP_BODY_BOUND",
    "BENCH_DEEP_SLEEP_REACH",
    "BENCH_WAVE_LIMIT",
    "BENCH_RING_IN_PINE",
    "BENCH_PINE_HOLD_SECONDS",
    "BENCH_GAUGES",
    "BENCH_IDLE",
    "BENCH_LEVEL",
    "BENCH_LEVELS",
    "BENCH_HOME_DEFENDERS",
    "BENCH_DAY",
    "BENCH_HOMES",
    "BENCH_HOMES_FIRST",
    "BENCH_PINE",
    "BENCH_DEEP",
    "BENCH_DEEP_WALK",
    "BENCH_DEEP_PARTY",
    "BENCH_DEEP_BANDS",
    "BENCH_GUN",
    "BENCH_LOADED",
    "NIGHT_DEFENDERS",
    "SCENE_SHADES",
    "SCENE_ELITES",
    "SCENE_LINEUP",
] as const;

describe("the Deep's budget a bench names", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("reads DEEP_CEILINGS and DEEP_FASTER_REFILL over the game's own, keeping its walker grid, and none without either", () => {
        expect(readDeepBudgetBench()).toBeUndefined();
        vi.stubEnv("DEEP_CEILINGS", "10,25,22,15");
        expect(readDeepBudgetBench()).toEqual({
            ceilings: { 1: 10, 2: 25, 3: 22, 4: 15 },
            fasterRefill: false,
            takenWaitSeconds: deepBudget.takenWaitSeconds,
            walkerSpacing: deepBudget.walkerSpacing,
        });
        vi.stubEnv("DEEP_CEILINGS", "none");
        vi.stubEnv("DEEP_FASTER_REFILL", "1");
        expect(readDeepBudgetBench()).toEqual({
            ceilings: null,
            fasterRefill: true,
            takenWaitSeconds: deepBudget.takenWaitSeconds,
            walkerSpacing: deepBudget.walkerSpacing,
        });
        vi.unstubAllEnvs();

        vi.stubEnv("DEEP_FASTER_REFILL", "1");
        expect(readDeepBudgetBench()).toEqual({
            ceilings: deepBudget.ceilings,
            fasterRefill: true,
            takenWaitSeconds: deepBudget.takenWaitSeconds,
            walkerSpacing: deepBudget.walkerSpacing,
        });
    });

    it("reads DEEP_TAKEN_WAIT over the game's wait, 0 for none, and refuses what is no whole count", () => {
        vi.stubEnv("DEEP_TAKEN_WAIT", "90");
        expect(readDeepBudgetBench()).toEqual({
            ceilings: deepBudget.ceilings,
            fasterRefill: deepBudget.fasterRefill,
            takenWaitSeconds: 90,
            walkerSpacing: deepBudget.walkerSpacing,
        });
        vi.stubEnv("DEEP_TAKEN_WAIT", "0");
        expect(readDeepBudgetBench()?.takenWaitSeconds).toBe(0);
        for (const text of [
            "-1",
            "2.5",
            "thirty",
            "9".repeat(309),
            "9007199254740993",
        ]) {
            vi.stubEnv("DEEP_TAKEN_WAIT", text);
            expect(() => readDeepBudgetBench()).toThrow(
                `DEEP_TAKEN_WAIT=${text} names no wait`,
            );
        }
    });

    it("refuses a ceiling past the counts Number reads whole, naming the setting", () => {
        for (const text of [
            `${"9".repeat(309)},55,50,30`,
            "9007199254740993,55,50,30",
        ]) {
            vi.stubEnv("DEEP_CEILINGS", text);
            expect(() => readDeepBudgetBench()).toThrow(
                `DEEP_CEILINGS=${text} names a ceiling past`,
            );
        }
    });

    for (const text of [
        "40,55,50",
        ",,,",
        "40,,50,30",
        "40, ,50,30",
        ",55,50,30",
        "40,55,50,",
    ])
        it(`refuses the ceilings ${text}, which are not four whole counts, naming the setting`, () => {
            vi.stubEnv("DEEP_CEILINGS", text);
            expect(() => readDeepBudgetBench()).toThrow(
                `DEEP_CEILINGS=${text} names no ceilings`,
            );
        });
});

describe("the bench's gauges switch", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("reads every gauge by default and with BENCH_GAUGES=1, the lean ones with 0, and refuses any other value", () => {
        expect(areBenchGaugesOn()).toBe(true);
        vi.stubEnv("BENCH_GAUGES", "1");
        expect(areBenchGaugesOn()).toBe(true);
        vi.stubEnv("BENCH_GAUGES", "0");
        expect(areBenchGaugesOn()).toBe(false);
        vi.stubEnv("BENCH_SIEGES", "5");
        expect(readSiegeBench()?.gauges).toBe(false);
        vi.stubEnv("BENCH_GAUGES", "off");
        expect(() => areBenchGaugesOn()).toThrow(/BENCH_GAUGES=0/);
    });

    it("with its gauges off, keeps the gauges a full room's row reads, each gauge read once every 5 s of the world's clock and each counter every step", async () => {
        expect(Object.keys(leanTimeline.measures ?? {}).sort()).toEqual([
            "alive",
            "bellWaits",
            "creatures",
            "deepBodies",
            "deepShades",
            "enrolled",
            "landingFallbacks",
            "landingMisses",
            "sieges",
        ]);
        expect(leanSampleSeconds).toBe(5);
        const night = await openNight({ second: 600 });
        const fallbacks = leanTimeline.measures?.landingFallbacks;
        expect(fallbacks?.kind).toBe(MeasureKind.Counter);
        vi.mocked(readLandingTally).mockReturnValue({
            fallbacks: 2,
            misses: 1,
        });
        expect(fallbacks?.read(night.world)).toBe(2);
        //  A counter's rise lands in the window of the step it came on.
        vi.mocked(readLandingTally).mockReturnValue({
            fallbacks: 5,
            misses: 1,
        });
        night.step(1 / 20);
        expect(fallbacks?.read(night.world)).toBe(5);
        expect(leanTimeline.measures?.landingMisses?.read(night.world)).toBe(1);
        const bodies = leanTimeline.measures?.deepBodies;
        expect(bodies?.kind).toBe(MeasureKind.Gauge);
        vi.mocked(countDeepBodies).mockReturnValue(7);
        expect(bodies?.read(night.world)).toBe(7);
        vi.mocked(countDeepBodies).mockReturnValue(9);
        night.step(leanSampleSeconds - 0.5);
        expect(bodies?.read(night.world)).toBe(7);
        night.step(1);
        expect(bodies?.read(night.world)).toBe(9);
        vi.mocked(countDeepBodies).mockRestore();
    }, 30_000);

    //  A player's page imports the bench with the game, so an address it
    //  does not know never stops the page, while a room refuses a value it
    //  does not know before it publishes a row under it.
    it("picks the lean timeline only for 0, refuses another value in a room, and reads every gauge for one on a page", () => {
        expect(pickTimeline()).toBe(timeline);
        vi.stubEnv("BENCH_GAUGES", "0");
        expect(pickTimeline()).toBe(leanTimeline);
        vi.stubEnv("BENCH_GAUGES", "off");
        expect(() => pickTimeline()).toThrow(/BENCH_GAUGES=0/);
        vi.stubGlobal("window", { location: { search: "?benchGauges=off" } });
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        expect(pickTimeline()).toBe(timeline);
        expect(readSiegeBench()).toBeUndefined();
        vi.stubGlobal("window", { location: { search: "?benchGauges=0" } });
        expect(pickTimeline()).toBe(leanTimeline);
    });

    it("reads the places held against the bound where the homes ring before the Pine, and only there", async () => {
        expect(pickTimeline().measures?.heldPlaces).toBeUndefined();
        vi.stubEnv("BENCH_GAUGES", "0");
        expect(pickTimeline()).toBe(leanTimeline);
        vi.stubEnv("BENCH_HOMES_FIRST", "1");
        const picked = pickTimeline();
        expect(Object.keys(picked.measures ?? {})).toEqual([
            ...Object.keys(leanTimeline.measures ?? {}),
            "heldPlaces",
            "fieldedPlaces",
            "pineOpenHeld",
            "fieldedMost",
        ]);
        expect(picked.measures?.pineOpenHeld?.kind).toBe(MeasureKind.Gauge);
        const held = picked.measures?.heldPlaces;
        expect(held?.kind).toBe(MeasureKind.Gauge);
        const night = await openNight({
            second: 0,
            lanterns: [],
            plugins: [nightBench({ sieges: 0 })],
        });
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => setNightKnobs(step, { boundFill: 40 }),
        );
        night.step(0.1);
        expect(held?.read(night.world)).toBe(readHeldPlaces(night.world));
        expect(readHeldPlaces(night.world)).toBe(40);
        //  No Pine opened, so none is quoted.
        expect(picked.measures?.pineOpenHeld?.read(night.world)).toBe(0);
    });

    it("with its gauges on, reads every lean gauge too, of the same kind, on every step", async () => {
        for (const [name, lean] of Object.entries(leanTimeline.measures ?? {}))
            expect(timeline.measures[name]?.kind, name).toBe(lean.kind);
        const night = await openNight({ second: 600 });
        vi.mocked(readLandingTally).mockReturnValue({
            fallbacks: 3,
            misses: 4,
        });
        expect(timeline.measures.landingFallbacks?.read(night.world)).toBe(3);
        vi.mocked(readLandingTally).mockReturnValue({
            fallbacks: 6,
            misses: 4,
        });
        night.step(0.5);
        expect(timeline.measures.landingFallbacks?.read(night.world)).toBe(6);
        expect(timeline.measures.landingMisses?.read(night.world)).toBe(4);
        expect(timeline.measures.alive?.read(night.world)).toBe(0);
        expect(timeline.measures.bellWaits?.read(night.world)).toBe(0);
    }, 30_000);
});

describe("the bench's timeline", () => {
    it("counts the Deep's camps met, found and cleared in each band, as counters the bench reads by their rise", async () => {
        vi.mocked(readDeepEncounters).mockReturnValue({
            met: [11, 12, 13, 14],
            found: [31, 32, 33, 34],
            cleared: [21, 22, 23, 24],
            stood: [41, 42, 43, 44],
            nearby: 0,
            players: 0,
            bare: 0,
            chasing: 0,
            hunted: 0,
        });
        const night = await openNight({ second: 600 });
        for (const band of [1, 2, 3, 4]) {
            const met = timeline.measures[`deepMet${band}`];
            const found = timeline.measures[`deepFound${band}`];
            const cleared = timeline.measures[`deepCleared${band}`];
            expect(met?.kind).toBe(MeasureKind.Counter);
            expect(found?.kind).toBe(MeasureKind.Counter);
            expect(cleared?.kind).toBe(MeasureKind.Counter);
            expect(met?.read(night.world)).toBe(10 + band);
            expect(found?.read(night.world)).toBe(30 + band);
            expect(cleared?.read(night.world)).toBe(20 + band);
        }
    });

    it("reads the camps stood in each band as counters, and each player's camps in notice and the shades chasing as gauges", async () => {
        vi.mocked(readDeepEncounters).mockReturnValue({
            met: [0, 0, 0, 0],
            found: [0, 0, 0, 0],
            cleared: [0, 0, 0, 0],
            stood: [41, 42, 43, 44],
            nearby: 15,
            players: 6,
            bare: 3,
            chasing: 7,
            hunted: 2,
        });
        const night = await openNight({ second: 600 });
        for (const band of [1, 2, 3, 4]) {
            const stood = timeline.measures[`deepStood${band}`];
            expect(stood?.kind).toBe(MeasureKind.Counter);
            expect(stood?.read(night.world)).toBe(40 + band);
        }
        const coverage = timeline.measures.deepCoverage;
        expect(coverage?.kind).toBe(MeasureKind.Gauge);
        expect(coverage?.read(night.world)).toBe(2.5);
        const chasing = timeline.measures.deepChasing;
        expect(chasing?.kind).toBe(MeasureKind.Gauge);
        expect(chasing?.read(night.world)).toBe(7);
        expect(timeline.measures.deepBare?.read(night.world)).toBe(0.5);
        expect(timeline.measures.deepHunted?.read(night.world)).toBe(1 / 3);
        //  No player reads as no coverage, not a division by none.
        vi.mocked(readDeepEncounters).mockReturnValue({
            met: [0, 0, 0, 0],
            found: [0, 0, 0, 0],
            cleared: [0, 0, 0, 0],
            stood: [0, 0, 0, 0],
            nearby: 0,
            players: 0,
            bare: 0,
            chasing: 0,
            hunted: 0,
        });
        expect(coverage?.read(night.world)).toBe(0);
    });

    //  The faster refill's wait reads that crowd, so a row shows whether
    //  its camps were cleared alone or by a group.
    it("reads the mean of the players round each emptied camp at its last kill", async () => {
        const night = await openNight({ second: 600 });
        const crowd = timeline.measures.deepCrowd;
        expect(crowd?.kind).toBe(MeasureKind.Gauge);
        expect(crowd?.read(night.world)).toBe(0);
        const owed = (isEmptied: boolean, players: number): DeepCellRecord => ({
            lost: { shade: 1, caster: 0, breaker: 0 },
            lostAtSeconds: 0,
            isEmptied,
            crowd: players,
        });
        addOrSetTrait(
            requireAuthority(night.world),
            night.world,
            DeepCellsTrait,
            {
                cells: new Map([
                    [1, owed(true, 1)],
                    [2, owed(true, 3)],
                    [3, owed(false, 9)],
                ]),
            },
        );
        expect(crowd?.read(night.world)).toBe(2);
    });

    it("counts a separated member in the last Deep party after the Pine's bots", async () => {
        vi.stubEnv("BENCH_PINE", "1");
        vi.stubEnv("BENCH_DEEP", "5");
        vi.stubEnv("BENCH_DEEP_PARTY", "3");
        onTestFinished(() => {
            vi.unstubAllEnvs();
        });
        const night = await openNight({ second: 600 });
        joinBench(night.world, 1, [-100, 0]);
        joinBench(night.world, 2, [-20, 0]);
        joinBench(night.world, 3, [-22, 0]);
        joinBench(night.world, 4, [-25, 0]);
        joinBench(night.world, 5, [0, 0]);
        const farMember = joinBench(night.world, 6, [100, 0]);
        night.step(1.1);
        expect(timeline.measures.partyApart?.read(night.world)).toBe(1);
        editTrait(
            requireAuthority(night.world),
            farMember,
            TransformTrait,
        ).position.x = 10;
        night.step(1.1);
        expect(timeline.measures.partyApart?.read(night.world)).toBe(0);
    });

    it("reads the party members apart from their lead as a gauge", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_PARTY", "3");
        onTestFinished(() => {
            vi.unstubAllEnvs();
        });
        const night = await openNight({ second: 600 });
        const apart = timeline.measures.partyApart;
        expect(apart?.kind).toBe(MeasureKind.Gauge);
        const second = spawnBareCharacter(night.world, {
            position: new Vector3(100, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        });
        for (const [number, character] of [
            [
                1,
                spawnBareCharacter(night.world, {
                    position: new Vector3(0, 0, 0),
                    facing: 0,
                    health: HealthTrait.schema,
                }),
            ],
            [2, second],
        ] as const)
            addPlayer(night.world, {
                name: `Bot ${number}`,
                account: `bot-${number}`,
                controlled: character,
            });
        night.step(1.1);
        expect(apart?.read(night.world)).toBe(1);
        editTrait(
            requireAuthority(night.world),
            second,
            TransformTrait,
        ).position.set(10, 0, 0);
        night.step(1.1);
        expect(apart?.read(night.world)).toBe(0);
    });
});
