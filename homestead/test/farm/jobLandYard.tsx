import {
    findTimeOfDay,
    readTickRate,
    stepSeconds,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import {
    runAuthoritativeSystemForTest,
    type Scene,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import { cartRules } from "../../src/farm/cart";
import { jobPlaces } from "../../src/farm/days";
import { jobRules } from "../../src/farm/farmJob";
import { FarmItem } from "../../src/farm/items";
import { readKeptLand, readStandingLand } from "../../src/farm/jobLand";
import { type JobLand } from "../../src/farm/jobs/land";
import { readJobLayout } from "../../src/farm/jobLayouts";
import { readKeptMap, writeKeptMap } from "../../src/farm/keptLand";
import { VillagerJob } from "../../src/farm/jobs";
import { LarderKind } from "../../src/farm/larder";
import { FarmMap } from "../../src/farm/maps";
import { keepStandingMap } from "../../src/farm/save";
import { createEmptyNightRun } from "../../src/farm/tally";
import { advanceJob, villagerJobs } from "../../src/farm/villagerJobs";
import { readDaySeconds } from "../../src/farm/workHours";
import { bakery } from "../../src/farm/workshops";
import { bakeryPace } from "./bakeryYard";
import {
    BakeSource,
    farmPace,
    readFarmUnderWayPace,
    readFirstBakePace,
    type BatchState,
} from "./farmJobYard";
import type { Farmyard } from "./farmyard";
import { fieldsPace } from "./fieldsYard";
import { minerPace } from "./minerYard";
import { woodlotPace } from "./woodlotYard";

//  The two backings of a job's land as jobLand.test and its extended
//  sweep read them: the scene's entities while it stands, and the land
//  save's record once the player leaves it.

/** Milliseconds a test may take: the village's yards walk the road from
 *  the farm and repair a house first. */
export const villageMilliseconds = 60_000;

/** Each crate job with the yard that opens it working. */
export const crateJobs = [
    { job: VillagerJob.Farm, pace: farmPace },
    { job: VillagerJob.Fields, pace: fieldsPace },
    { job: VillagerJob.Woodlot, pace: woodlotPace },
    { job: VillagerJob.Bakery, pace: bakeryPace },
    { job: VillagerJob.Mine, pace: minerPace },
] as const;

/** The farm with its oven idle and Hazel's first bake to come from the
 *  flour in her bag, the flour at the mill or her ripe plot, which her
 *  run claims a bake at a time. */
export const firstBakes = Object.values(BakeSource).map((source) => ({
    source,
    job: VillagerJob.Farm,
    pace: readFirstBakePace(source),
    label: `the farm with its first bake from her ${source}`,
}));

/** Each crate job's settle in parts, and the farm's left with its work
 *  under way, its oven's batch ready, baking or none, which the run lands
 *  as Hazel collects it, or with its first bake to come. */
export const splitJobs = [
    ...crateJobs.map((entry) => ({
        ...entry,
        label: entry.job,
        oven: null as BatchState | null,
    })),
    ...(["ready", "working", "idle"] as const).map((oven) => ({
        job: VillagerJob.Farm,
        pace: readFarmUnderWayPace({ state: oven, waitedSeconds: 10 }),
        label: `the farm with its work under way and its oven ${oven}`,
        oven,
    })),
    ...firstBakes.map((entry) => ({ ...entry, oven: "idle" as const })),
];

/** The full crate's oven in the settle-in-parts sweep: ready, or baking
 *  for 25 seconds more as the player leaves. */
export const fullCrateOvens = [
    { label: "a ready", bakeSeconds: 0 },
    { label: "a baking", bakeSeconds: 25 },
];

/** A place's x and z, which every walk a run reads measures. */
export const readGround = (place: Readonly<[number, number, number]> | null) =>
    place && [place[0], place[2]];

/** Everything `land` gives a run of `map`'s stations, places by their x
 *  and z, each list sorted so the two backings' orders compare. */
export function readStations(land: JobLand, map: FarmMap) {
    const layout = readJobLayout(map);
    const plots: string[] = [];
    land.eachPlot(({ stand, ...plot }) =>
        plots.push(JSON.stringify({ ...plot, stand: readGround(stand) })),
    );
    const spots: string[] = [];
    land.eachSpot(({ stand, ...spot }) =>
        spots.push(JSON.stringify({ ...spot, stand: readGround(stand) })),
    );
    const sources: string[] = [];
    land.eachSource((source) => sources.push(JSON.stringify(source)));
    const workshops = Object.keys(layout?.workshops ?? {}).map((recipe) => {
        const workshop = land.readWorkshop(recipe);
        return (
            workshop && {
                ...workshop,
                place: readGround(workshop.place),
            }
        );
    });
    const jobs = Object.values(VillagerJob)
        .filter((job) => villagerJobs[job].map === map)
        .map((job) => {
            const villager = land.readVillager(job);
            return {
                job,
                crate: readGround(land.findCratePlace(job)),
                goods: land.readCrateGoods(job),
                //  A villager who holds no job runs nothing, whether they
                //  have moved in or not.
                villager: villager?.isWorking
                    ? {
                          key: villager.key,
                          speed: villager.speed,
                          isWorking: villager.isWorking,
                          //  A villager with a day keeps the home its stop now
                          //  names, and a run reads its job's place instead.
                          home: jobPlaces[job]
                              ? null
                              : readGround(villager.home),
                      }
                    : null,
                carried: villagerJobs[job].goods.map((item) =>
                    land.countBag(job, item),
                ),
            };
        });
    const larders = [LarderKind.Bakery].map((kind) => ({
        place: readGround(land.findLarderPlace(kind)),
        goods: land.readLarderGoods(kind),
    }));
    return {
        plots: plots.sort(),
        spots: spots.sort(),
        sources: sources.sort(),
        workshops,
        jobs,
        larders,
    };
}

/** Runs `system` in one step of `yard`'s world, as a verb that takes the
 *  step runs. */
export const runInStep = <Result,>(
    { farm }: Pick<Farmyard, "farm">,
    system: (step: AuthoritativeStep) => Result,
) =>
    runAuthoritativeSystemForTest(
        {
            world: farm.world,
            step: (steps = 1) =>
                stepSeconds(farm, steps / readTickRate(farm.world)),
        },
        system,
    );

/** Keeps the map the player stands on as a map the player has left,
 *  beside its standing scene, and returns its two ports. */
export function readBothLands(step: AuthoritativeStep, map: FarmMap) {
    keepStandingMap(step, step.world);
    return {
        standing: readStandingLand(step.world),
        kept: readKeptLand(step.world, map),
    };
}

/** Settles `pace`'s kept map once over a day, and again cut at each of a
 *  set of seconds, and expects the same land of each: the cut in half
 *  and in three, or with `isSwept`, in eighths and in five more. */
export async function expectSplitSettles(
    scene: Scene,
    { job, pace, oven }: (typeof splitJobs)[number],
    isSwept: boolean,
) {
    const yard = await pace.open(scene);
    const { world } = yard.farm;
    const seconds = readDaySeconds(world) ?? 0;
    const fromHour = findTimeOfDay(world) ?? null;
    const thirds = [seconds / 5, seconds / 3, (seconds * 2) / 3];
    const cuts = isSwept
        ? [
              ...[1, 2, 3, 4, 5, 6, 7].map((part) => [(seconds * part) / 8]),
              thirds,
          ]
        : [[seconds / 2], thirds];
    const settled = runInStep(yard, (step) => {
        const { kept } = readBothLands(step, pace.map);
        const start = structuredClone(readKeptMap(world, pace.map));
        if (!start) throw new Error("the map keeps no land");
        /** Settles the kept map from its leaving, in a settle ending at
         *  each of `ends` in turn. */
        const settle = (ends: readonly number[]) => {
            writeKeptMap(step, world, { map: pace.map, part: start });
            const run = createEmptyNightRun();
            let cursor = start.jobs[job]?.run;
            let fromSeconds = 0;
            for (const end of [...ends, seconds]) {
                cursor = advanceJob(step, kept, {
                    job,
                    seconds: end,
                    fromSeconds,
                    fromHour,
                    fromDay: 0,
                    isMapStood: false,
                    visits: undefined,
                    inParts: true,
                    run,
                    cursor,
                });
                fromSeconds = end;
            }
            const part = readKeptMap(world, pace.map);
            return {
                cursor,
                plots: part?.plots,
                workshops: part?.workshops,
                crate: kept.readCrateGoods(job),
                carried: readKeptMap(world, pace.map)?.jobs[job]?.carried,
                stacked: run.stacked,
            };
        };
        return { whole: settle([]), parts: cuts.map(settle) };
    });
    expect(settled.whole.stacked[job]).toBeDefined();
    //  The oven's batch landed and the mill's flour was baked, leaving
    //  both idle.
    if (oven)
        expect(settled.whole.workshops?.map(({ state }) => state)).toEqual([
            "idle",
            "idle",
        ]);
    for (const parts of settled.parts) expect(parts).toEqual(settled.whole);
}

/** Settles the farm left with a full crate and its oven `bakeSeconds`
 *  from ready, a cart freeing half the crate on the way, once and cut
 *  around the room it frees, and expects the same land of each: cut once
 *  each side of it, or with `isSwept`, in four ways. */
export async function expectFullCrateSettles(
    scene: Scene,
    bakeSeconds: number,
    isSwept: boolean,
) {
    const job = VillagerJob.Farm;
    const pace = readFarmUnderWayPace(
        bakeSeconds > 0
            ? {
                  state: "working",
                  waitedSeconds: bakery.seconds - bakeSeconds,
              }
            : { state: "ready" },
    );
    const yard = await pace.open(scene);
    const { world } = yard.farm;
    const seconds = readDaySeconds(world) ?? 0;
    const fromHour = findTimeOfDay(world) ?? null;
    //  A cart takes half the full crate, a quarter into the day or, for a
    //  bake under way, before it is done, and the span ends just past her
    //  collection after both, so a cut during the collection that lands
    //  it later shows.
    const roomAt = bakeSeconds > 0 ? bakeSeconds / 3 : seconds / 4;
    const endSeconds = Math.max(roomAt, bakeSeconds) + 8;
    const cuts = isSwept
        ? [
              [roomAt + 1],
              [roomAt + 2, roomAt + 4],
              [roomAt + 0.5, roomAt + 1.5, roomAt + 3],
              [roomAt / 2, roomAt + 4],
          ]
        : [[roomAt / 2, roomAt + 1.5]];
    const settled = runInStep(yard, (step) => {
        const { kept } = readBothLands(step, pace.map);
        const left = readKeptMap(world, pace.map);
        const leftJob = left?.jobs[job];
        if (!left || !leftJob) throw new Error("the map keeps no job");
        const start = structuredClone({
            ...left,
            jobs: {
                ...left.jobs,
                [job]: {
                    ...leftJob,
                    crate: { [FarmItem.Bread]: jobRules.crateLoaves },
                },
            },
        });
        /** Settles the kept map from its leaving to `toSeconds`, in a
         *  settle ending at the cart's second and each of `ends`. */
        const settle = (ends: readonly number[], toSeconds = endSeconds) => {
            writeKeptMap(step, world, { map: pace.map, part: start });
            const run = createEmptyNightRun();
            let cursor = start.jobs[job]?.run;
            let fromSeconds = 0;
            const all = [...new Set([roomAt, ...ends, toSeconds])]
                .filter((end) => end <= toSeconds)
                .sort((a, b) => a - b);
            for (const end of all) {
                cursor = advanceJob(step, kept, {
                    job,
                    seconds: end,
                    fromSeconds,
                    fromHour,
                    fromDay: 0,
                    isMapStood: false,
                    visits: undefined,
                    inParts: true,
                    run,
                    cursor,
                });
                if (end === roomAt)
                    kept.takeCrateGoods(step, job, {
                        item: FarmItem.Bread,
                        count: cartRules.room,
                    });
                fromSeconds = end;
            }
            const part = readKeptMap(world, pace.map);
            return {
                cursor,
                workshops: part?.workshops,
                crate: kept.readCrateGoods(job),
                carried: part?.jobs[job]?.carried,
                stacked: run.stacked,
            };
        };
        return {
            whole: settle([]),
            parts: cuts.map((ends) => settle(ends)),
            baking: settle([], Math.max(roomAt, bakeSeconds - 1)),
        };
    });
    expect(settled.whole.workshops?.map(({ state }) => state).sort()).toEqual([
        "idle",
        "ready",
    ]);
    //  Nothing lands of a bake still under way as room opens.
    if (bakeSeconds > 0) {
        expect(settled.baking.crate).toEqual({
            [FarmItem.Bread]: jobRules.crateLoaves - cartRules.room,
        });
        expect(settled.baking.workshops?.map(({ state }) => state)).toContain(
            "working",
        );
    }
    for (const parts of settled.parts) expect(parts).toEqual(settled.whole);
}
