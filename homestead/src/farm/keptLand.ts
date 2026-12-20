import {
    defineTrait,
    setTrait,
    type Authority,
    type World,
} from "@spawnite/engine/core";
import type { VillagerJob } from "./jobs";
import { FarmMap, FarmMapTrait } from "./maps";
import type { KeptJob, KeptMapLand, SavedReport } from "./save";

//  Apart from the save, so a job's rules read the land a map was left
//  with, such as the farm board's requests from the village, and the
//  save, which runs the jobs, imports no job that imports it back.

/** On the world: the land the save brought back and each map the player
 *  left kept, which each plot, patch, piece of debris and workshop takes
 *  as it spawns on its map. Empty for a new farm. */
export const SavedLandTrait = defineTrait("savedLand", {
    maps: (): Partial<Record<FarmMap, KeptMapLand>> => ({}),
    /** The hour the save kept, until the day clock stands at it. */
    hour: null as number | null,
    /** Whether a load has yet to settle every map the player left
     *  through the time it stood unsettled. */
    isLoadSettling: false,
});

/** Whether the save keeps a job's villager's part they have not taken up
 *  again yet: whether the job stood, and what they carried. */
export function isJobPending(job: Pick<KeptJob, "working" | "carried">) {
    if (job.working) return true;
    //  A key's loop, so the guide's check each step makes no array.
    for (const _item in job.carried) return true;
    return false;
}

/** Whether the save is still giving `world` back a villager's job or its
 *  hour, which come a step or more after the farm loads. */
export function isLandRestoring(world: World) {
    const land = world.get(SavedLandTrait);
    if (!land) return false;
    if (land.hour !== null) return true;
    const jobs = land.maps[world.get(FarmMapTrait)?.map ?? FarmMap.Farm]?.jobs;
    if (!jobs) return false;
    //  A key's loop makes no array, since every step reads this; it types
    //  its key as a string, which names one of the jobs kept.
    for (const job in jobs) {
        const kept = jobs[job as VillagerJob];
        if (kept && isJobPending(kept)) return true;
    }
    return false;
}

/** `map`'s land as the world keeps it while the player is away, or none
 *  before the player has left it. */
export const readKeptMap = (world: World, map: FarmMap) =>
    world.get(SavedLandTrait)?.maps[map];

/** What `writeKeptMap` takes: the map, and the land to keep for it. */
export interface WriteKeptMapOptions {
    map: FarmMap;
    part: KeptMapLand;
}

/** Writes `part` over `map`'s kept land. */
export function writeKeptMap(
    writer: Authority,
    world: World,
    { map, part }: WriteKeptMapOptions,
) {
    const kept = world.get(SavedLandTrait);
    if (!kept) return;
    setTrait(writer, world, SavedLandTrait, {
        maps: { ...kept.maps, [map]: part },
    });
}

/** What `writeKeptJob` takes: the map, its job, and what to lay over the
 *  job as the kept land holds it. */
export interface WriteKeptJobOptions {
    map: FarmMap;
    job: VillagerJob;
    fields: Partial<KeptJob>;
}

/** Lays `fields` over the `job` of `map`'s kept land, where it keeps
 *  one. */
export function writeKeptJob(
    writer: Authority,
    world: World,
    { map, job, fields }: WriteKeptJobOptions,
) {
    const part = readKeptMap(world, map);
    const saved = part?.jobs[job];
    if (!part || !saved) return;
    writeKeptMap(writer, world, {
        map,
        part: {
            ...part,
            jobs: { ...part.jobs, [job]: { ...saved, ...fields } },
        },
    });
}

/** A report with nothing run. */
export const createEmptyReport = (): SavedReport => ({
    stacked: {},
    earned: {},
    coins: 0,
});

/** `report` as a record of its own, apart from the kept one. */
export const copyReport = (report: KeptMapLand["report"]): SavedReport => ({
    stacked: Object.fromEntries(
        Object.entries(report.stacked).map(([job, counts]) => [
            job,
            { ...counts },
        ]),
    ),
    earned: { ...report.earned },
    coins: report.coins,
});
