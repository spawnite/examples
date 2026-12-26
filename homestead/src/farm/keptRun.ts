import { Vector3 } from "three";
import {
    findPath,
    findTimeOfDay,
    measureLength,
    NavMeshTrait,
    readGameSeconds,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { countArrivalRun } from "./arrival";
import { readBakeryVisits } from "./customers";
import { readLandCoins, WelcomeBackTrait } from "./closedTime";
import type { FarmItem } from "./items";
import { readOrder } from "@spawnite/engine/orders";
import {
    findStationPlace,
    longestFieldActSeconds,
    measureWalkSeconds,
    readPlotActSeconds,
    type JobCursor,
    type VillagerJob,
    type WalkOptions,
} from "./jobs";
import { readKeptLand, readStandingLand } from "./jobLand";
import { readJobLayout } from "./jobLayouts";
import {
    copyReport,
    isLandRestoring,
    readKeptMap,
    SavedLandTrait,
    writeKeptMap,
} from "./keptLand";
import { findLandPlayer } from "./landPlayer";
import { FarmMap, FarmMapTrait } from "./maps";
import { readFarmHours } from "./farmHours";
import { readClockHeldSeconds } from "./sleep";
import {
    countUp,
    createEmptyNightRun,
    type ItemCounts,
    type NightRun,
} from "./tally";
import {
    createJobStepper,
    findStandingVillager,
    isAtJobPlace,
    jobOrder,
    readJobWalks,
    readReservedFreeSeconds,
    readSpanStartHour,
    readWorkHours,
    runTimeline,
    villagerJobs,
    type JobStepper,
} from "./villagerJobs";
import { findWorkSecond, readDaySeconds } from "./workHours";
import { jobPlaces } from "./days";

//  Anno's and The Settlers' chains run on wherever the camera stands, and
//  Stardew Valley's unseen farm runs at the day's end. A map the player
//  left stands still until something reads it: a cart's trip at either
//  end, a purchase that changes a rate, or the load. Each settles the
//  map's kept record to that second, from where the last settle stood,
//  with the rules a night runs, so a span settled in parts lands what one
//  settle would. The arrival runs the rest.

//  Written in place by each read.
const routeFrom = new Vector3();
const routeTo = new Vector3();

/** The seconds of a walk on the standing map's navmesh, where its route
 *  runs longer than `measureWalkSeconds` charges, as round a building
 *  from wherever a villager stands. */
function measureRouteSeconds(world: World, options: WalkOptions) {
    const { speed, from, to } = options;
    const charged = measureWalkSeconds(options);
    const handle = world.queryFirst(NavMeshTrait)?.get(NavMeshTrait)?.handle;
    if (!handle || speed <= 0) return charged;
    const { corners = [] } = findPath(handle, {
        from: routeFrom.set(...from),
        to: routeTo.set(...to),
    });
    let metres = 0;
    let before = corners[0];
    for (const corner of corners) {
        if (before)
            metres += measureLength(corner.x - before.x, corner.z - before.z);
        before = corner;
    }
    return Math.max(charged, metres / speed);
}

/** `job`'s run as the player leaves its map: its first walk, and the
 *  oven's batch under way, read once while its villager stands; or
 *  undefined where no villager holds it. With a batch of the villager's
 *  own on a station, or a first batch that starts at a station, its
 *  labour starts at the soonest it could reach it: the walk there from
 *  where it stands, by the station of the order it holds and that order's
 *  acts, and the act under way. */
// ponytail: a walk from where it stands is a straight line, a plot's
// every act for the order's and the longest act for the one under way,
// which a path round a building may outlast by a few seconds; the collection's labour counts the walk back
// from the crate as well, which live play stacks before, and that covers
// it. Measuring the walk on the map's paths makes it exact.
export function readLeavingCursor(
    world: World,
    job: VillagerJob,
): JobCursor | undefined {
    const land = readStandingLand(world);
    if (!land.readVillager(job)?.isWorking) return undefined;
    const kind = villagerJobs[job];
    const { firstWalkSeconds, returnSeconds } = readJobWalks(land, { job });
    //  Read before `readStartWalk`, which reads the batch it counts.
    const rate = kind.readRate(land);
    const villager = land.readVillager(job);
    const underWay = kind.readUnderWay?.(land);
    const startWalk = underWay ? null : kind.readStartWalk?.(land);
    const station = underWay?.place ?? startWalk?.to;
    const standing = findStandingVillager(world, job);
    const order = standing && readOrder(standing);
    const ordered = findStationPlace(order?.station ?? undefined);
    const speed = villager?.speed ?? 0;
    //  Away from its job's place, as on its noon stop, an idle villager
    //  takes no order until its shift opens and it reaches its post, as
    //  `giveJobWork` gives them, so its walk to the work starts there. An
    //  order it holds runs on from where it stands, as live play lets it.
    const place = jobPlaces[job];
    const isOffPlace =
        !!place && !!standing && !order && !isAtJobPlace(standing, job);
    const at = isOffPlace ? place.at : villager?.at;
    //  A shift ahead starts after the walk from the stop before it, where
    //  an idle villager waits, so the walk from where it stands counts only
    //  where it is longer, as from a stop it has not reached.
    //  A round's labour walks from the post with nothing to spare, so its
    //  walk there is the map's route.
    const roundPlace = startWalk ? null : kind.readRoundPlace?.(land);
    const walkToPost = isOffPlace &&
        villager?.at && { speed, from: villager.at, to: place.at };
    const postSeconds = walkToPost
        ? Math.max(
              findWorkSecond(
                  readWorkHours(land, {
                      job,
                      fromHour: findTimeOfDay(world) ?? null,
                  }),
                  0,
              ),
              roundPlace
                  ? measureRouteSeconds(world, walkToPost)
                  : measureWalkSeconds(walkToPost),
          )
        : 0;
    //  A round that starts farther off than the post, such as at the mill,
    //  starts later by what is left of its walk.
    const roundSeconds =
        at && place && roundPlace
            ? Math.max(
                  0,
                  measureRouteSeconds(world, {
                      speed,
                      from: at,
                      to: roundPlace,
                  }) -
                      measureWalkSeconds({
                          speed,
                          from: place.at,
                          to: roundPlace,
                      }),
              )
            : 0;
    //  A batch's own labour counts the acts at its first place.
    const isOrderedFirst =
        !!startWalk &&
        !!ordered &&
        measureWalkSeconds({ speed, from: ordered, to: startWalk.to }) <
            longestFieldActSeconds;
    const orderSeconds =
        at && station && ordered && !isOrderedFirst
            ? measureWalkSeconds({ speed, from: at, to: ordered }) +
              readPlotActSeconds(false) +
              measureWalkSeconds({ speed, from: ordered, to: station })
            : null;
    const reachSeconds =
        at && station
            ? (orderSeconds ??
                  measureRouteSeconds(world, {
                      speed,
                      from: at,
                      to: station,
                  })) + longestFieldActSeconds
            : roundSeconds;
    const startSeconds =
        postSeconds +
        (startWalk
            ? Math.max(
                  0,
                  reachSeconds - measureWalkSeconds({ speed, ...startWalk }),
              )
            : reachSeconds);
    return {
        labourFromSeconds: Math.max(firstWalkSeconds, startSeconds),
        //  A batch of the villager's own holds its station, such as the
        //  baker's in the oven: the next starts once it is out.
        stationFreeSeconds: readReservedFreeSeconds(land, kind, {
            rate,
            returnSeconds,
        }),
        landedUnits: 0,
        credited: {},
        batch: null,
        next: null,
        //  Beside a batch of the villager's own, the round after it starts
        //  as one with none does.
        claimAtSeconds: underWay
            ? Math.max(firstWalkSeconds, postSeconds + roundSeconds)
            : null,
    };
}

/** The game seconds from `map`'s leaving to now, as the day clock ran
 *  them, or null where the map was never left. */
export function readAwaySeconds(world: World, map: FarmMap) {
    const leftAtSeconds = readKeptMap(world, map)?.leftAtSeconds;
    if (leftAtSeconds == null) return null;
    return readGameSeconds(world) - leftAtSeconds - readClockHeldSeconds(world);
}

/** What `settleKeptMap` takes: the map, and the game second since its
 *  leaving to settle it to. */
export interface SettleKeptMapOptions {
    map: FarmMap;
    toSeconds: number;
}

/** What a settle ran: the run its card counts, and the coins it paid. */
export interface SettledRun {
    run: NightRun;
    coins: number;
}

/** Runs every job of `map`, a map the player left, over its kept record
 *  from where its last settle stood to `toSeconds` since its leaving: on
 *  one timeline, each batch part landing at its own second, its coins
 *  paid to the land's player. Keeps each job's run, the settled second
 *  and what ran in the map's report, which its arrival's card shows. A
 *  map with no record backing, the mine's, waits for its arrival. What it ran, or undefined where it ran nothing. */
export function settleKeptMap(
    step: AuthoritativeStep,
    { map, toSeconds }: SettleKeptMapOptions,
): SettledRun | undefined {
    const { world } = step;
    const part = readKeptMap(world, map);
    const toNow = readAwaySeconds(world, map);
    if (
        !part ||
        toNow === null ||
        !readJobLayout(map) ||
        world.get(FarmMapTrait)?.map === map
    )
        return;
    const fromSeconds = part.settledSeconds;
    if (toSeconds <= fromSeconds) return;
    const land = readKeptLand(world, map);
    const daySeconds = readDaySeconds(world);
    if (!daySeconds) return;
    //  The kept clock's origin is the leaving.
    land.startClock({
        seconds: readGameSeconds(world) - toNow,
        hours: readFarmHours(world) - (toNow * 24) / daySeconds,
        daySeconds,
    });
    land.moveClock(fromSeconds);
    const run = createEmptyNightRun();
    const coins = readLandCoins(world);
    const options = {
        seconds: toSeconds,
        fromSeconds,
        //  The span's origin is the leaving, whatever its end.
        fromHour: readSpanStartHour(world, {
            seconds: toNow,
            endHour: world.get(SavedLandTrait)?.hour ?? undefined,
        }),
        fromDay: part.leftOnDay,
        isMapStood: false,
        run,
        inParts: true,
    };
    const jobs: VillagerJob[] = [];
    const steppers: JobStepper[] = [];
    for (const job of jobOrder) {
        if (villagerJobs[job].map !== map || !land.readVillager(job)?.isWorking)
            continue;
        jobs.push(job);
        steppers.push(
            createJobStepper(step, land, {
                ...options,
                job,
                cursor: part.jobs[job]?.run,
            }),
        );
    }
    const visits = readBakeryVisits(step, land, options);
    runTimeline(step, steppers, { seconds: toSeconds, visits, land });
    land.moveClock(toSeconds);
    visits?.serveThrough(toSeconds);
    land.startClock(null);
    const settled = readKeptMap(world, map);
    if (!settled) return;
    const kept = { ...settled.jobs };
    steppers.forEach((stepper, index) => {
        const job = jobs[index];
        const record = job && kept[job];
        if (job && record)
            kept[job] = { ...record, run: stepper.finish({ isEnd: false }) };
    });
    const report = copyReport(settled.report);
    for (const [job, counts] of Object.entries(run.stacked) as [
        VillagerJob,
        ItemCounts,
    ][]) {
        const stacked = (report.stacked[job] ??= {});
        for (const [item, count] of Object.entries(counts) as [
            FarmItem,
            number,
        ][])
            countUp(stacked, item, count);
    }
    for (const [job, earned] of Object.entries(run.earned) as [
        VillagerJob,
        number,
    ][])
        countUp(report.earned, job, earned);
    const paid = readLandCoins(world) - coins;
    report.coins += paid;
    writeKeptMap(step, world, {
        map,
        part: { ...settled, jobs: kept, settledSeconds: toSeconds, report },
    });
    //  Every settle of a load, the cart's through the closed time among
    //  them, counts on the welcome-back card, each once.
    if (
        world.get(SavedLandTrait)?.isLoadSettling &&
        (world.get(WelcomeBackTrait)?.movedSeconds ?? 0) > 0
    )
        countArrivalRun(step, world, {
            place: `settled-${map}-${toSeconds}`,
            run,
            coins: paid,
            isLoad: true,
        });
    return { run, coins: paid };
}

/** What `settleKeptMapAt` takes: the map, and the farm hour, counted
 *  from the farm's first day, to settle it to. */
export interface SettleKeptMapAtOptions {
    map: FarmMap;
    atHours: number;
}

/** Settles `map` up to the farm hour `atHours`, as a cart's trip at that
 *  hour reads its crate or its larder. */
// ponytail: a devtools jump moves the clock and no game seconds, so a trip
// it passes reads what those seconds earned: fewer goods, never more.
export function settleKeptMapAt(
    step: AuthoritativeStep,
    { map, atHours }: SettleKeptMapAtOptions,
) {
    const toNow = readAwaySeconds(step.world, map);
    const daySeconds = readDaySeconds(step.world);
    if (toNow === null || !daySeconds) return;
    const sinceHour = readFarmHours(step.world) - atHours;
    settleKeptMap(step, {
        map,
        toSeconds: toNow - (sinceHour * daySeconds) / 24,
    });
}

/** Settles every map the player left to now, before something game-wide
 *  that a rate reads changes, such as an upgrade bought, so it speeds no
 *  work done before it. */
export function settleKeptMaps(step: AuthoritativeStep) {
    const at = step.world.get(SavedLandTrait);
    if (!at) return;
    for (const map of Object.values(FarmMap)) {
        const toSeconds = readAwaySeconds(step.world, map);
        if (toSeconds !== null) settleKeptMap(step, { map, toSeconds });
    }
}

/** Settles every map the player left through the time it stood
 *  unsettled, once at a load: after the map the load opened on has run
 *  its closed time and the cart's trips through it have, at the step the
 *  land's player stands, so the coins have a wallet to go to. What each
 *  ran joins the welcome-back card where the load moved the clock, and
 *  its map's report, which a walk there shows again. */
export function settleLoadedMaps(step: AuthoritativeStep) {
    const { world } = step;
    if (
        !world.get(SavedLandTrait)?.isLoadSettling ||
        isLandRestoring(world) ||
        world.get(FarmMapTrait)?.requested !== null ||
        !findLandPlayer(world)
    )
        return;
    for (const map of Object.values(FarmMap)) {
        const toSeconds = readAwaySeconds(world, map);
        if (toSeconds !== null) settleKeptMap(step, { map, toSeconds });
    }
    setTrait(step, world, SavedLandTrait, { isLoadSettling: false });
}
