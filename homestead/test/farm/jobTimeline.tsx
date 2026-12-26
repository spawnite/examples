import {
    findTimeOfDay,
    readGameSeconds,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    type Entity,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { readOrder } from "@spawnite/engine/orders";
import type { Scene } from "@spawnite/engine/testing";
import { FarmItem } from "../../src/farm/items";
import { readKeptLand } from "../../src/farm/jobLand";
import { readKeptMap } from "../../src/farm/keptLand";
import {
    countCrateGoods,
    JobCrateTrait,
    VillagerJob,
    VillagerJobTrait,
} from "../../src/farm/jobs";
import { readAwaySeconds } from "../../src/farm/keptRun";
import { FarmMap } from "../../src/farm/maps";
import { PlotTrait } from "../../src/farm/plot";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { setTrait } from "../writes";
import { openWorkingBakery } from "./bakeryYard";
import {
    openBaking,
    openFirstBake,
    openMillDue,
    settleFarmNow,
} from "./cartAwayYard";
import { openHiredFarm, readHoursSeconds, type Yard } from "./cartYard";
import { BakeSource, setOven } from "./farmJobYard";
import {
    findJobCrate,
    leaveEarlier,
    leavingSeconds,
    meadowPosition,
    onRoad,
    readPosition,
    travel,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import {
    createLandingReader,
    isWithin,
    LandingOrder,
    listSettleSeconds,
    pairLandings,
    type Landing,
    type PairedLanding,
} from "./landings";

//  A villager's job waited on and left from the same start, on one timeline:
//  when each station changes, and when each batch lands in the crate.
//  jobTimeline.test.tsx prints it for the starts named below.

/** Where a timeline starts: a farm or a village with one villager's work
 *  as the name says. */
export enum JobStart {
    /** Hazel's home plot tilled, her stations empty. */
    Tilled = "tilled",
    /** Hazel's home plot cut to stubble, her stations empty. */
    Soil = "soil",
    /** Hazel's bake a second from done. */
    Baking = "baking",
    /** Flour in Hazel's bag and her grind 19 seconds from ready. */
    MillDue = "mill-due",
    /** As `MillDue`, with a full batch of hers just put in the oven. */
    MillDueBaking = "mill-due-baking",
    /** Hazel's first bake to come from flour in her bag. */
    Bag = "bag",
    /** From flour ready at the mill. */
    Mill = "mill",
    /** From a grind's wheat in her bag. */
    Wheat = "wheat",
    /** From a sack at the mill and wheat in her bag. */
    ShortGrind = "short-grind",
    /** From her home plot, ripe. */
    Plot = "plot",
    /** Elsie's village bakery, its larder stocked for puddings. */
    Puddings = "puddings",
}

/** The hour a start stands at, and whether the farm's locked meadow plot
 *  is open beside the home one, which a village start has none of. */
export interface OpenStartOptions {
    hour: number;
    isMeadowOpen?: boolean;
}

/** Sets the clock of `yard` to `hour` and lets the scene answer. */
function standAtHour(yard: Farmyard, hour: number) {
    setTimeOfDay(requireAuthority(yard.farm.world), hour);
    stepSeconds(yard.farm, 0.05);
    return yard;
}

/** Hazel's farm as `open` stands it, at the options' hour and plots. */
const openFarmStart =
    (open: (scene: Scene) => Promise<Farmyard>) =>
    async (scene: Scene, { hour, isMeadowOpen }: OpenStartOptions) => {
        const yard = await open(scene);
        if (isMeadowOpen) await writePatchOpen(yard, meadowPosition);
        return standAtHour(yard, hour);
    };

const openBakeStart =
    (source: BakeSource) => (scene: Scene, options: OpenStartOptions) =>
        openFirstBake(scene, { source, ...options });

/** Seconds a batch just put in the oven has baked. */
const justInSeconds = 5;

/** Opens each start fresh. */
const startOpeners: Record<
    JobStart,
    (scene: Scene, options: OpenStartOptions) => Promise<Farmyard>
> = {
    [JobStart.Tilled]: openFarmStart(openHiredFarm),
    [JobStart.Soil]: openFarmStart(async (scene) => {
        const yard = await openHiredFarm(scene);
        setTrait(requireAuthority(yard.farm.world), yard.plot, PlotTrait, {
            state: "stubble",
            planted: 0,
        });
        return yard;
    }),
    [JobStart.Baking]: openFarmStart(openBaking),
    [JobStart.MillDue]: openFarmStart(openMillDue),
    [JobStart.MillDueBaking]: openFarmStart(async (scene) => {
        const yard = await openMillDue(scene);
        setOven(yard, { state: "working", waitedSeconds: justInSeconds });
        return yard;
    }),
    [JobStart.Bag]: openBakeStart(BakeSource.Bag),
    [JobStart.Mill]: openBakeStart(BakeSource.Mill),
    [JobStart.Wheat]: openBakeStart(BakeSource.Wheat),
    [JobStart.ShortGrind]: openBakeStart(BakeSource.ShortGrind),
    [JobStart.Plot]: openBakeStart(BakeSource.Plot),
    [JobStart.Puddings]: async (scene, { hour }) =>
        standAtHour(await openWorkingBakery(scene), hour),
};

/** The yard of `start`, fresh. */
export const openJobStart = (
    scene: Scene,
    { start, ...options }: OpenStartOptions & { start: JobStart },
) => startOpeners[start](scene, options);

/** The map and the job `start` is of. */
export const readStartJob = (start: JobStart) =>
    start === JobStart.Puddings
        ? { map: FarmMap.Village, job: VillagerJob.Bakery }
        : { map: FarmMap.Farm, job: VillagerJob.Farm };

/** What `passAway` takes: the map left, the seconds since its leaving to
 *  move on to, and the hour it was left at. */
export interface PassAwayOptions {
    map: FarmMap;
    awaySeconds: number;
    leftHour: number;
}

/** Moves the time away from `map` and the farm's clock on to `awaySeconds`
 *  after the leaving, and settles nothing. */
export function passAway(
    yard: Yard,
    { map, awaySeconds, leftHour }: PassAwayOptions,
) {
    const { world } = yard.farm;
    const now = readAwaySeconds(world, map);
    if (now === null) throw new Error(`the ${map} was never left`);
    const hour = leftHour + awaySeconds / readHoursSeconds(yard, 1);
    //  ponytail: one day alone. A longer span would step at dusk and dawn,
    //  as `passTo` does, so the calendar counts each day.
    if (hour >= 24)
        throw new Error("the time away runs past midnight: shorten the span");
    setTimeOfDay(requireAuthority(world), hour);
    leaveEarlier(yard, map, awaySeconds - now);
}

/** The stations that changed at a second of live play, each with what it
 *  then stands in, and where the villager stood. */
export interface StationChange {
    seconds: number;
    stations: Record<string, string>;
    at: string;
}

/** A span played live: its stations' changes, the first of them how each
 *  stood at its start, and the crate's landings. */
export interface LiveTimeline {
    changes: StationChange[];
    landings: Landing[];
}

const formatPlace = (entity: Entity) => {
    const { x, z } = readPosition(entity);
    return `${x.toFixed(1)},${z.toFixed(1)}`;
};

/** What a timeline calls `station`: a workshop by its recipe, a plot and
 *  any other by its place. */
function nameStation(station: Entity) {
    const recipe = station.get(WorkshopTrait)?.recipe;
    if (recipe) return recipe;
    if (station.has(JobCrateTrait)) return "crate";
    const place = formatPlace(station);
    return station.has(PlotTrait) ? `plot ${place}` : place;
}

/** What each station on the map stands in, with the villager's order and
 *  bag. */
function readStations({ farm }: Farmyard, villager: Entity) {
    const { world } = farm;
    const ordered = readOrder(villager)?.station;
    const stations: Record<string, string> = {
        order: ordered ? nameStation(ordered) : "none",
        bag:
            Object.values(FarmItem)
                .map((item) => ({ item, count: countItem(villager, item) }))
                .filter(({ count }) => count > 0)
                .map(({ item, count }) => `${count} ${item}`)
                .join(" + ") || "empty",
    };
    for (const plot of world.query(PlotTrait)) {
        const record = plot.get(PlotTrait);
        stations[nameStation(plot)] = `${record?.state} ${record?.planted}`;
    }
    for (const workshop of world.query(WorkshopTrait)) {
        const record = workshop.get(WorkshopTrait);
        stations[nameStation(workshop)] = `${record?.state} ${record?.units}`;
    }
    return stations;
}

/** What `recordLive` takes: the job, the units its crate held at the
 *  timeline's start, the game second of that start, and the last second
 *  after it to read. */
export interface RecordLiveOptions {
    job: VillagerJob;
    held: number;
    startedAtSeconds: number;
    until: number;
}

/** Plays `yard` on to the last tick inside the span, and reads each. */
export function recordLive(
    yard: Farmyard,
    { job, held, startedAtSeconds, until }: RecordLiveOptions,
): LiveTimeline {
    const { world } = yard.farm;
    const villager = world
        .query(VillagerJobTrait)
        .find((entity) => entity.get(VillagerJobTrait)?.job === job);
    if (!villager) throw new Error(`nobody holds the ${job} job on the map`);
    const crate = findJobCrate(yard, job);
    const tickSeconds = 1 / readTickRate(world);
    //  The world's clock after a step is the second its state stands at: a
    //  wait that ends then has just ended. A settle to that second shows
    //  what the kept run had by it, so the two compare.
    const readSeconds = () => readGameSeconds(world) - startedAtSeconds;
    const changes: StationChange[] = [];
    const reader = createLandingReader(readSeconds());
    let last: Record<string, string> = {};
    for (;;) {
        const seconds = readSeconds();
        const stations = readStations(yard, villager);
        const changed = Object.entries(stations).filter(
            ([name, state]) => last[name] !== state,
        );
        if (changed.length > 0)
            changes.push({
                seconds,
                stations: Object.fromEntries(changed),
                at: formatPlace(villager),
            });
        last = stations;
        reader.read(seconds, countCrateGoods(crate) - held);
        if (!isWithin(seconds + tickSeconds, until))
            return { changes, landings: reader.landings };
        stepSeconds(yard.farm, tickSeconds);
    }
}

/** Seconds between two settles of the time away, so a landing of it reads
 *  up to this late. */
const settleEverySeconds = 0.5;

/** What `compareJobTimeline` takes: the start, opened fresh for each run,
 *  the seconds from it to record, and the seconds after it at which a
 *  player who left at once comes back and plays on. */
export interface CompareJobTimelineOptions extends OpenStartOptions {
    start: JobStart;
    seconds: number;
    returnsAtSeconds?: readonly number[];
}

/** A return played on: the second it arrived, within a step or two of the
 *  one asked for, and what came of it. */
export interface ReturnTimeline extends LiveTimeline {
    arrivedAtSeconds: number;
}

/** One start waited on, left, and come back to. Every second counts from
 *  the start, and every crate from what it held then. */
export interface JobTimelines {
    live: LiveTimeline;
    away: AwayTimeline;
    returns: ReturnTimeline[];
}

/** Opens a start fresh and leaves it at once for the other map: the yard
 *  there, and the units the start's crate held. */
async function leaveStart(
    scene: Scene,
    { start, ...openOptions }: OpenStartOptions & { start: JobStart },
) {
    const { map, job } = readStartJob(start);
    //  ponytail: the farm's and the village's jobs, each left by the road
    //  between the two. The harbour's and the mine's would name their road.
    const other = map === FarmMap.Farm ? FarmMap.Village : FarmMap.Farm;
    const yard = await openJobStart(scene, { start, ...openOptions });
    const { world } = yard.farm;
    const startedAt = readGameSeconds(world);
    const startHour = findTimeOfDay(world);
    if (startHour === undefined) throw new Error("no day clock");
    const held = countCrateGoods(findJobCrate(yard, job));
    const there = await travel(scene, yard, onRoad(map, other));
    const away = readAwaySeconds(world, map);
    if (away === null) throw new Error(`the ${map} was never left`);
    const leftAfter = readGameSeconds(world) - away - startedAt;
    return {
        there,
        held,
        leftAfter,
        homeRoad: onRoad(other, map),
        /** The seconds since the start, the time moved on by counted. */
        readSeconds: () => leftAfter + (readAwaySeconds(world, map) ?? 0),
        /** Moves the time away on to `at` seconds after the start. */
        passToSecond: (at: number) =>
            passAway(there, {
                map,
                awaySeconds: at - leftAfter,
                leftHour: startHour + leftAfter / readHoursSeconds(there, 1),
            }),
    };
}

/** A time away: each second its kept run was settled to, as the kept map
 *  itself says, and the landings those settles showed. */
export interface AwayTimeline {
    settledAtSeconds: number[];
    landings: Landing[];
}

/** What `recordAway` takes: the start, the span's end, and the landings of
 *  live play to settle just before. */
export interface RecordAwayOptions extends OpenStartOptions {
    start: JobStart;
    seconds: number;
    live: readonly Landing[];
}

/** Leaves a start at once, and settles its time away to the span's end. */
export async function recordAway(
    scene: Scene,
    { seconds, live, ...startOptions }: RecordAwayOptions,
): Promise<AwayTimeline> {
    const { map, job } = readStartJob(startOptions.start);
    const { there, held, leftAfter, readSeconds, passToSecond } =
        await leaveStart(scene, startOptions);
    const { world } = there.farm;
    const settledAtSeconds: number[] = [];
    const reader = createLandingReader(0);
    for (const at of listSettleSeconds({
        from: readSeconds(),
        until: seconds,
        every: settleEverySeconds,
        live,
    })) {
        passToSecond(at);
        settleFarmNow(there);
        const kept = readKeptMap(world, map);
        if (!kept) throw new Error(`the ${map} keeps no run`);
        const settledAt = leftAfter + kept.settledSeconds;
        if (!isWithin(settledAt, at) || !isWithin(at, settledAt))
            throw new Error(
                `the ${map} settled to ${settledAt} s, not the ${at} s asked for`,
            );
        const goods = readKeptLand(world, map).readCrateGoods(job) ?? {};
        settledAtSeconds.push(settledAt);
        reader.read(
            settledAt,
            Object.values(goods).reduce((sum, count) => sum + count, 0) - held,
        );
    }
    await there.farm.unmount();
    return { settledAtSeconds, landings: reader.landings };
}

/** Runs one start live, through a time away, and through each return, all
 *  to `seconds` after it. */
export async function compareJobTimeline(
    scene: Scene,
    {
        seconds,
        returnsAtSeconds = [],
        ...startOptions
    }: CompareJobTimelineOptions,
): Promise<JobTimelines> {
    const unfit = returnsAtSeconds.find((at) => !(at < seconds));
    if (unfit !== undefined)
        throw new Error(
            `a return at ${unfit} s does not fit: the span ends at ${seconds} s`,
        );
    const { job } = readStartJob(startOptions.start);

    const stayed = await openJobStart(scene, startOptions);
    const live = recordLive(stayed, {
        job,
        held: countCrateGoods(findJobCrate(stayed, job)),
        startedAtSeconds: readGameSeconds(stayed.farm.world),
        until: seconds,
    });
    await stayed.farm.unmount();

    const away = await recordAway(scene, {
        ...startOptions,
        seconds,
        live: live.landings,
    });

    const returns: ReturnTimeline[] = [];
    for (const returnAt of returnsAtSeconds) {
        const { there, held, homeRoad, readSeconds, passToSecond } =
            await leaveStart(scene, startOptions);
        const passedTo = returnAt - leavingSeconds;
        const soonest = readSeconds();
        if (!isWithin(soonest, passedTo))
            throw new Error(
                `a return at ${returnAt} s does not fit: the walk off the map and back takes ${(soonest + leavingSeconds).toFixed(2)} s`,
            );
        passToSecond(passedTo);
        const startedAtSeconds = readGameSeconds(there.farm.world) - passedTo;
        const back = await travel(scene, there, homeRoad);
        returns.push({
            arrivedAtSeconds:
                readGameSeconds(back.farm.world) - startedAtSeconds,
            ...recordLive(back, {
                job,
                held,
                startedAtSeconds,
                until: seconds,
            }),
        });
        await back.farm.unmount();
    }
    return { live, away, returns };
}

const formatChanges = (changes: readonly StationChange[]) =>
    changes.map(
        ({ seconds, stations, at }) =>
            `  ${seconds.toFixed(1)} s, at ${at}: ${Object.entries(stations)
                .map(([name, state]) => `${name} ${state}`)
                .join(", ")}`,
    );

/** What a line says of a landing's order beside live play's. */
const orderMarks: Record<LandingOrder, string> = {
    [LandingOrder.Sooner]: " SOONER",
    [LandingOrder.NotSooner]: "",
    [LandingOrder.Unsure]: " UNSURE, within a tick of live play's",
};

/** One line for each paired landing of a run named `name`. What stood in
 *  the crate at `arrivedAtSeconds` came by then, not at that second. */
function formatLandings(
    name: string,
    pairs: readonly PairedLanding[],
    arrivedAtSeconds = -Infinity,
) {
    const formatSecond = (landing: Landing | null) =>
        landing ? `${landing.seconds.toFixed(1)} s` : "never";
    return pairs.map(({ units, live, other, order }) => {
        const isHeld = !!other && other.seconds <= arrivedAtSeconds;
        const difference =
            live && other && !isHeld
                ? ` (${(other.seconds - live.seconds).toFixed(1)} s)`
                : "";
        return `  ${units} units: live ${formatSecond(live)}, ${name} ${isHeld ? "by " : ""}${formatSecond(other)}${difference}${orderMarks[order]}`;
    });
}

/** The timelines as text: live play's stations, the time away's landings
 *  against its, then each return's stations and landings. */
export const formatJobTimelines = ({ live, away, returns }: JobTimelines) =>
    [
        "Live play:",
        ...formatChanges(live.changes),
        "Landings, live play against the time away:",
        ...formatLandings("away", pairLandings(live.landings, away.landings)),
        ...returns.flatMap(({ arrivedAtSeconds, changes, landings }) => [
            `Back at ${arrivedAtSeconds.toFixed(1)} s, played on:`,
            ...formatChanges(changes),
            "Landings, live play against that return:",
            ...formatLandings(
                "back",
                pairLandings(live.landings, landings),
                arrivedAtSeconds,
            ),
        ]),
    ].join("\n");
