import {
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    findEntity,
    Not,
    readEach,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { addFarmCoins } from "./areaCoins";
import {
    isAtScheduledStop,
    readShifts,
    setVillagerSchedule,
    VillagerTrait,
    type Schedule,
    type Shift,
} from "../kits/diorama-village";
import { isBakerWorking, pastryItems } from "./bakeryJob";
import { bakeryCounter, customerDays, jobDays } from "./days";
import { FarmItem, itemPrices } from "./items";
import type { JobLand, LandVillager } from "./jobs/land";
import { findLandPlayer } from "./landPlayer";
import {
    JobCrateTrait,
    measureWalkSeconds,
    VillagerJob,
    VillagerJobTrait,
    type CrateVisits,
    type JobAdvanceOptions,
} from "./jobs";
import { FarmMap, LeftMapTrait } from "./maps";
import { FarmCalendarTrait } from "./weather";
import {
    countUp,
    DayTallyTrait,
    isBeforeDayTally,
    type BakeryVisits,
} from "./tally";
import { readDaySeconds } from "./workHours";

//  The village bakery's customers, the farm's rules and not the kit's:
//  each villager who lives on the village keeps a visit to the bakery's
//  crate in their day, takes a pastry from Elsie's crate and pays its
//  stall price into the player's wallet, with no press. Littlewood's market sells the stalls' goods to
//  visitors on its own, and Hay Day's visitors each ask for a good or
//  two, so a visit takes one pastry. The numbers were chosen by the
//  dispatcher for the maintainer to tune after playing.

/** One customer's rules: the pastry they take where the crate holds
 *  one. */
export interface CustomerRules {
    favourite: FarmItem;
}

/** The bakery's customers, by the job of the villager who visits. A
 *  visit's hour is a stop of the villager's day, in `days.ts`. */
export const bakeryCustomers: Partial<Record<VillagerJob, CustomerRules>> = {
    [VillagerJob.Fields]: { favourite: FarmItem.CornMuffin },
    [VillagerJob.Woodlot]: { favourite: FarmItem.CarrotCake },
};

/** The pastries a visit takes. */
export const pastriesPerVisit = 1;

/** Why a customer left the bakery with nothing. */
export enum BakeryMiss {
    /** The crate held no pastry as the customer reached it. */
    CrateEmpty = "crate-empty",
    /** The customer set out for the crate and its stop there ended before
     *  they reached it, held up on the way or kept indoors. */
    Late = "late",
}

/** What the bakery's card and the night card say of each miss, in a
 *  player's words. */
export const bakeryMissLines: Record<BakeryMiss, string> = {
    [BakeryMiss.CrateEmpty]: "the crate was empty",
    [BakeryMiss.Late]: "did not make it in time",
};

/** A customer's visit at the crate, on the customer: the pastry they
 *  took and the coins it paid, or why they took none. */
export const BakeryVisitedEvent = defineEvent("bakeryVisited", () => ({
    job: VillagerJob.Fields as VillagerJob,
    item: null as FarmItem | null,
    coins: 0,
    missed: null as BakeryMiss | null,
}));

/** A visit to the crate the day's schedule names: the farm's day and the
 *  index of the stop at the crate in the customer's day. */
export interface VisitedStop {
    day: number;
    stopIndex: number;
}

/** On the world: each customer's last settled visit, bought or missed,
 *  by their job, live or through skipped time, so a visit settles once
 *  whatever loads, returns or dawns pass while its stop stands. The land
 *  save keeps it. */
export const BakeryCustomersTrait = defineTrait("bakeryCustomers", {
    lastVisits: (): Partial<Record<VillagerJob, VisitedStop>> => ({}),
    /** The visit each customer's stop at the crate last stood for, so the
     *  stop's end without an arrival counts a miss. Room state: a save
     *  keeps none, and a visit a load catches on the way sets out again. */
    setOut: (): Partial<Record<VillagerJob, VisitedStop>> => ({}),
});

/** Whether two visits are the same one. */
const isSameVisit = (one: VisitedStop | undefined, other: VisitedStop) =>
    one?.day === other.day && one.stopIndex === other.stopIndex;

/** Whether `job`'s customer's last settled visit is `visit`. */
const isVisitSettled = (world: World, job: VillagerJob, visit: VisitedStop) =>
    isSameVisit(world.get(BakeryCustomersTrait)?.lastVisits[job], visit);

/** Keeps `visit` as `job`'s customer's last settled visit. */
function settleVisit(
    step: AuthoritativeStep,
    job: VillagerJob,
    visit: VisitedStop,
) {
    const lastVisits = step.world.get(BakeryCustomersTrait)?.lastVisits;
    if (!lastVisits) return;
    setTrait(step, step.world, BakeryCustomersTrait, {
        lastVisits: { ...lastVisits, [job]: { ...visit } },
    });
}

/** The index of the stop at the crate in `schedule`, or -1. */
export const findCounterStop = (schedule: Schedule) =>
    schedule.stops.findIndex(({ place }) => place === bakeryCounter);

const standingCrates = createQuery(JobCrateTrait, Not(LeftMapTrait));
const villagers = createQuery(
    VillagerJobTrait,
    VillagerTrait,
    Not(LeftMapTrait),
);

/** The bakery's crate on the map whose scene stands, or undefined. */
const findBakeryCrate = (world: World) =>
    findEntity(
        world,
        standingCrates,
        (crate) => crate.get(JobCrateTrait)?.job === VillagerJob.Bakery,
    );

/** The pastry `favourite` names where the crate holds one, else the
 *  dearest it holds, or null for an empty crate. */
export function choosePastry(
    goods: Readonly<Partial<Record<FarmItem, number>>>,
    favourite: FarmItem,
): FarmItem | null {
    if ((goods[favourite] ?? 0) > 0) return favourite;
    let chosen: FarmItem | null = null;
    for (const item of pastryItems)
        if (
            (goods[item] ?? 0) > 0 &&
            (chosen === null ||
                (itemPrices[item] ?? 0) > (itemPrices[chosen] ?? 0))
        )
            chosen = item;
    return chosen;
}

/** What `tallyVisit` takes: what a visit came to, and how many alike.
 *  @defaultValue `visits` 1 */
interface TallyVisitOptions extends VisitResult {
    visits?: number;
}

/** Adds `visits` alike to the day's tally under `job`. */
function tallyVisit(
    step: AuthoritativeStep,
    job: VillagerJob,
    { item, coins, missed, visits: count = 1 }: TallyVisitOptions,
) {
    const tally = step.world.get(DayTallyTrait);
    if (!tally) return;
    const before = tally.bakery[job];
    const visits: BakeryVisits = {
        bought: { ...before?.bought },
        coins: (before?.coins ?? 0) + coins * count,
        missed: { ...before?.missed },
    };
    const goodsCoins = { ...tally.goodsCoins };
    if (item) {
        countUp(visits.bought, item, pastriesPerVisit * count);
        countUp(goodsCoins, item, coins * count);
    }
    if (missed) countUp(visits.missed, missed, count);
    setTrait(step, step.world, DayTallyTrait, {
        bakery: { ...tally.bakery, [job]: visits },
        goodsCoins,
    });
}

/** What a visit came to. */
interface VisitResult {
    item: FarmItem | null;
    coins: number;
    missed: BakeryMiss | null;
}

/** `job`'s customer's visit at `crate`: takes the pastry they choose,
 *  pays its stall price into the player's wallet and counts it in the
 *  day's tally, or counts why they took none. */
function serveVisit(
    step: AuthoritativeStep,
    crate: Entity,
    job: VillagerJob,
): VisitResult {
    const rules = bakeryCustomers[job];
    const goods = crate.get(JobCrateTrait)?.goods ?? {};
    const item = rules ? choosePastry(goods, rules.favourite) : null;
    if (!item) {
        const missed = { item: null, coins: 0, missed: BakeryMiss.CrateEmpty };
        tallyVisit(step, job, missed);
        return missed;
    }
    const next = { ...goods };
    next[item] = (next[item] ?? 0) - pastriesPerVisit;
    if (next[item] === 0) delete next[item];
    setTrait(step, crate, JobCrateTrait, { goods: next });
    const coins = (itemPrices[item] ?? 0) * pastriesPerVisit;
    const player = findLandPlayer(step.world);
    if (player) addFarmCoins(step, player, coins, FarmMap.Village);
    const bought = { item, coins, missed: null };
    tallyVisit(step, job, bought);
    return bought;
}

/** The day `job`'s villager keeps now: a customer's with its visit
 *  while the bakery serves, with Elsie at her job, else the job's own.
 *  The live step and the jobs' run through skipped time both read it,
 *  so the two work the same hours. */
export const readJobDay = (world: World, job: VillagerJob) =>
    readJobDayWhen(job, isBakerWorking(world));

/** The day `job`'s villager keeps where Elsie holds her job or not, as
 *  `readJobDay` reads it, for a run whose land says which. */
export const readJobDayWhen = (job: VillagerJob, isBaking: boolean) =>
    (isBaking ? customerDays[job] : undefined) ?? jobDays[job];

/** Gives each customer the day the bakery's state calls for, and serves
 *  them as they reach the bakery's crate at their visit's stop, once a
 *  visit: a visit already settled, live or by the run through skipped
 *  time, is not served again. A customer kept indoors, or still on the
 *  way as the stop ends, takes nothing and counts why. A load sets the
 *  day again, since the villager mounts with their own. */
export function serveBakeryCustomers(step: AuthoritativeStep) {
    const { world } = step;
    const day = world.get(FarmCalendarTrait)?.day;
    const customers = world.get(BakeryCustomersTrait);
    readEach(world, villagers, (_, villager) => {
        const job = villager.get(VillagerJobTrait)?.job;
        const schedule = job && readJobDay(world, job);
        if (!job || !schedule || !bakeryCustomers[job]) return;
        setVillagerSchedule(step, villager, schedule);
        const record = villager.get(VillagerTrait);
        const customerDay = customerDays[job];
        if (
            day === undefined ||
            !customers ||
            !customerDay ||
            !record ||
            record.schedule !== customerDay.name ||
            record.stopIndex < 0
        )
            return;
        const visit = { day, stopIndex: findCounterStop(customerDay) };
        if (isVisitSettled(world, job, visit)) return;
        const isSetOut = isSameVisit(customers.setOut[job], visit);
        let result: VisitResult;
        if (record.stopIndex === visit.stopIndex) {
            const setOut = world.get(BakeryCustomersTrait)?.setOut;
            if (!isSetOut && setOut)
                setTrait(step, world, BakeryCustomersTrait, {
                    setOut: { ...setOut, [job]: visit },
                });
            const crate = findBakeryCrate(world);
            if (!crate || !isAtScheduledStop(villager, bakeryCounter)) return;
            result = serveVisit(step, crate, job);
        } else if (isSetOut) {
            result = { item: null, coins: 0, missed: BakeryMiss.Late };
            tallyVisit(step, job, result);
        } else return;
        settleVisit(step, job, visit);
        emitEvent(
            step,
            BakeryVisitedEvent,
            { job, ...result },
            { entity: villager },
        );
    });
}

/** One customer's visits through a span: the next one's arrival at the
 *  crate along the map's route, in seconds from the span's start, when it
 *  chooses from the crate and pays, or its stop's end for a late miss,
 *  the seconds between them, how many the span plans, and whether the
 *  last one's stop still stands as the span ends, so the live step takes
 *  it as settled. */
export interface VisitSeries {
    job: VillagerJob;
    arrivalSeconds: number;
    everySeconds: number;
    left: number;
    isLastCurrent: boolean;
    /** The visit under way as the span began cannot reach the crate
     *  within its stop, so it misses late at the stop's end. */
    isLate: boolean;
}

/** The walk of the visit under way as a span begins: from when, in
 *  seconds from the span's start, and how long. */
export interface InFlightWalk {
    fromSeconds: number;
    walkSeconds: number;
}

/** What `planVisits` takes: the shifts at the crate from the span's
 *  start, as `readShifts` reads them, each whole, the seconds of a day,
 *  of the span and of the walk to the crate from the stop before, the
 *  walk of the visit under way as the span began, and whether that visit
 *  was already settled. */
export interface PlanVisitsOptions {
    job: VillagerJob;
    shifts: readonly Shift[];
    daySeconds: number;
    seconds: number;
    walkSeconds: number;
    inFlightWalk: InFlightWalk;
    isSettledAtStart: boolean;
}

/** The visits `job`'s customer makes through a span of `seconds`. Each
 *  chooses its pastry and pays as its walk along the map's route reaches
 *  the crate, the second live play's walk reaches it, so it sees the
 *  batches live play's crate holds then. A stop that begins inside the
 *  span repeats a day
 *  apart, since the kit seeds a stop's lateness by the villager and the
 *  stop. A visit under way as the span began and not yet settled walks
 *  from `inFlightWalk`, or misses late at its stop's end where that walk
 *  does not fit. A visit whose walk outlasts its stop, or that is still on
 *  the way as the span ends, is left to live play. */
export function planVisits({
    job,
    shifts,
    daySeconds,
    seconds,
    walkSeconds,
    inFlightWalk,
    isSettledAtStart,
}: PlanVisitsOptions): VisitSeries[] {
    const series: VisitSeries[] = [];
    for (const { startSeconds, endSeconds } of shifts) {
        if (startSeconds <= 0) {
            if (isSettledAtStart) continue;
            const { fromSeconds, walkSeconds: walk } = inFlightWalk;
            const isLate = fromSeconds + walk >= endSeconds;
            const arrivalSeconds = isLate
                ? endSeconds
                : Math.max(0, fromSeconds + walk);
            if (arrivalSeconds <= seconds)
                series.push({
                    job,
                    arrivalSeconds,
                    everySeconds: daySeconds,
                    left: 1,
                    isLastCurrent: endSeconds > seconds,
                    isLate,
                });
            continue;
        }
        const stopSeconds = endSeconds - startSeconds;
        if (walkSeconds >= stopSeconds) continue;
        const arrivalSeconds = startSeconds + walkSeconds;
        if (arrivalSeconds > seconds) continue;
        const left = Math.floor((seconds - arrivalSeconds) / daySeconds) + 1;
        const lastStartSeconds = startSeconds + (left - 1) * daySeconds;
        series.push({
            job,
            arrivalSeconds,
            everySeconds: daySeconds,
            left,
            isLastCurrent: lastStartSeconds + stopSeconds > seconds,
            isLate: false,
        });
    }
    return series;
}

/** What `settleVisits` takes: the crate's goods, the visits still to
 *  come, and the second through which they are settled. */
export interface SettleVisitsOptions {
    goods: Readonly<Partial<Record<FarmItem, number>>>;
    series: readonly VisitSeries[];
    throughSeconds: number;
}

/** `count` visits alike that `settleVisits` settled, and whether the
 *  last of them is the one whose stop stands as the span ends. */
export interface SettledVisit extends VisitResult {
    job: VillagerJob;
    count: number;
    isCurrentAtEnd: boolean;
}

/** What `settleVisits` returns: the crate's goods after, the visits
 *  still to come, and those it settled. */
export interface SettleVisitsResult {
    goods: Partial<Record<FarmItem, number>>;
    series: VisitSeries[];
    visits: SettledVisit[];
}

/** Settles, in the order they arrive, the visits of `series` that arrive
 *  by `throughSeconds` against `goods`, each taking the pastry it chooses,
 *  as waiting would. The jobs' run calls it before each batch lands, so a
 *  visit sees the batches that landed before it and none after. Once the
 *  crate is empty, every visit left by `throughSeconds` misses alike,
 *  counted at once however long the span, since no batch lands before. */
export function settleVisits({
    goods,
    series,
    throughSeconds,
}: SettleVisitsOptions): SettleVisitsResult {
    const crate = { ...goods };
    const left = series.map((one) => ({ ...one }));
    const visits: SettledVisit[] = [];
    for (const one of left)
        if (
            one.isLate &&
            one.left > 0 &&
            one.arrivalSeconds <= throughSeconds
        ) {
            one.left = 0;
            visits.push({
                job: one.job,
                item: null,
                coins: 0,
                missed: BakeryMiss.Late,
                count: 1,
                isCurrentAtEnd: one.isLastCurrent,
            });
        }
    for (;;) {
        let next: VisitSeries | null = null;
        for (const one of left)
            if (
                one.left > 0 &&
                one.arrivalSeconds <= throughSeconds &&
                (!next || one.arrivalSeconds < next.arrivalSeconds)
            )
                next = one;
        if (!next) break;
        const rules = bakeryCustomers[next.job];
        const item = rules ? choosePastry(crate, rules.favourite) : null;
        if (!item) {
            for (const one of left) {
                if (one.left <= 0 || one.arrivalSeconds > throughSeconds)
                    continue;
                const count = Math.min(
                    one.left,
                    Math.floor(
                        (throughSeconds - one.arrivalSeconds) /
                            one.everySeconds,
                    ) + 1,
                );
                one.left -= count;
                one.arrivalSeconds += count * one.everySeconds;
                visits.push({
                    job: one.job,
                    item: null,
                    coins: 0,
                    missed: BakeryMiss.CrateEmpty,
                    count,
                    isCurrentAtEnd: one.left === 0 && one.isLastCurrent,
                });
            }
            break;
        }
        crate[item] = (crate[item] ?? 0) - pastriesPerVisit;
        if (crate[item] === 0) delete crate[item];
        next.left -= 1;
        next.arrivalSeconds += next.everySeconds;
        visits.push({
            job: next.job,
            item,
            coins: (itemPrices[item] ?? 0) * pastriesPerVisit,
            missed: null,
            count: 1,
            isCurrentAtEnd: next.left === 0 && next.isLastCurrent,
        });
    }
    return { goods: crate, series: left, visits };
}

/** What `readVisitSeries` takes. */
interface VisitSeriesOptions extends ReadBakeryVisitsOptions {
    job: VillagerJob;
}

/** What `readBakeryVisits` takes: the span. */
export type ReadBakeryVisitsOptions = Omit<JobAdvanceOptions, "run">;

/** Moves each of `series` past the visits that arrive by `seconds`, which
 *  an earlier settle of the same span, a kept map's, served at their
 *  arrival. */
export function skipServedVisits(series: VisitSeries[], seconds: number) {
    //  From the origin no settle has served any.
    if (seconds <= 0) return;
    for (const one of series) {
        if (one.left <= 0 || one.arrivalSeconds > seconds) continue;
        const count = one.isLate
            ? one.left
            : Math.min(
                  one.left,
                  Math.floor(
                      (seconds - one.arrivalSeconds) / one.everySeconds,
                  ) + 1,
              );
        one.left -= count;
        one.arrivalSeconds += count * one.everySeconds;
    }
}

/** The visits `villager`'s day makes to the crate through a span of
 *  `seconds` from `fromHour`, by the same resolver the jobs' run reads
 *  their hours from, and the walk from the stop before. The shifts are
 *  read over two days and kept where they begin inside the first, so
 *  each holds its seeded end. The visit under way walks from where the
 *  customer stands only where their map stood mounted through the span;
 *  a map that mounts again places them anew, so the walk is the planned
 *  one from their stop's seeded start, a day before the next one. */
function readVisitSeries(
    world: World,
    { key, speed, at }: Readonly<LandVillager>,
    { seconds, fromHour, fromDay, isMapStood, job }: VisitSeriesOptions,
): VisitSeries[] {
    const schedule = customerDays[job];
    const daySeconds = readDaySeconds(world);
    const stopIndex = schedule ? findCounterStop(schedule) : -1;
    if (!schedule || !key || !daySeconds || fromHour === null || stopIndex < 0)
        return [];
    const { stops } = schedule;
    const stop = stops[stopIndex];
    const before = stops[(stopIndex + stops.length - 1) % stops.length];
    if (!stop || !before) return [];
    const shifts = readShifts(schedule, bakeryCounter, {
        villager: key,
        fromHour,
        seconds: 2 * daySeconds,
        dayLengthSeconds: daySeconds,
    });
    const walkSeconds = measureWalkSeconds({
        speed,
        from: before.place.at,
        to: stop.place.at,
    });
    const nextStart = shifts.find(({ startSeconds }) => startSeconds > 0);
    const inFlightWalk: InFlightWalk =
        isMapStood && at
            ? {
                  fromSeconds: 0,
                  walkSeconds: measureWalkSeconds({
                      speed,
                      from: at,
                      to: stop.place.at,
                  }),
              }
            : {
                  fromSeconds: (nextStart?.startSeconds ?? 0) - daySeconds,
                  walkSeconds,
              };
    return planVisits({
        job,
        shifts: shifts.filter(({ startSeconds }) => startSeconds < daySeconds),
        daySeconds,
        seconds,
        walkSeconds,
        inFlightWalk,
        isSettledAtStart: isVisitSettled(world, job, {
            day: fromDay,
            stopIndex,
        }),
    });
}

/** Pays `visit`, which `job`'s customer made, `count` alike, into the
 *  land's player's wallet, and counts it in the day's tally unless it
 *  came before the tally began at `hours`. */
function payVisit(
    step: AuthoritativeStep,
    job: VillagerJob,
    { hours, count, ...visit }: PayVisitOptions,
) {
    const player = findLandPlayer(step.world);
    if (player && visit.coins > 0)
        addFarmCoins(step, player, visit.coins * count, FarmMap.Village);
    if (!isBeforeDayTally(step.world, hours))
        tallyVisit(step, job, { ...visit, visits: count });
}

/** What `payVisit` takes: what the visit came to, how many alike, and
 *  the farm hour it pays at. */
interface PayVisitOptions extends VisitResult {
    count: number;
    hours: number;
}

/** The bakery's customers' visits through a span skipped, a slept night
 *  or the time away, while Elsie holds her job: the jobs' run settles them
 *  in time order with the batches the bakery's job lands, so the run pays
 *  what waiting pays. A span an earlier settle ran part of serves only
 *  the visits after it. Undefined where no visit can come. */
export function readBakeryVisits(
    step: AuthoritativeStep,
    land: JobLand,
    options: ReadBakeryVisitsOptions,
): CrateVisits | undefined {
    const { world } = step;
    const day = world.get(FarmCalendarTrait)?.day;
    if (!land.readCrateGoods(VillagerJob.Bakery) || options.seconds <= 0)
        return undefined;
    let series: VisitSeries[] = [];
    if (land.readVillager(VillagerJob.Bakery)?.isWorking && day !== undefined)
        for (const job of Object.keys(bakeryCustomers) as VillagerJob[]) {
            const villager = land.readVillager(job);
            if (villager)
                series.push(
                    ...readVisitSeries(world, villager, { ...options, job }),
                );
        }
    skipServedVisits(series, options.fromSeconds ?? 0);
    if (series.every((one) => one.left <= 0)) return undefined;
    return {
        job: VillagerJob.Bakery,
        readNextSeconds: () =>
            Math.min(
                ...series
                    .filter((one) => one.left > 0)
                    .map((one) => one.arrivalSeconds),
            ),
        serveThrough: (seconds) => {
            const throughSeconds = Math.min(seconds, options.seconds);
            const goods = land.readCrateGoods(VillagerJob.Bakery) ?? {};
            const result = settleVisits({ goods, series, throughSeconds });
            series = result.series;
            if (result.visits.length === 0) return 0;
            for (const [item, count] of Object.entries(goods) as [
                FarmItem,
                number,
            ][]) {
                const sold = count - (result.goods[item] ?? 0);
                if (sold > 0)
                    land.takeCrateGoods(step, VillagerJob.Bakery, {
                        item,
                        count: sold,
                    });
            }
            //  The visits' hour by the run's clock, which a settle up to a
            //  cart's hour stands before now at: a visit before the day's
            //  tally began, a wake's or the day a load turned to, pays on
            //  the card, as the cart's unload does, and its stop is its
            //  own day's.
            const hours = land.readNowHours();
            const visitDay = Math.floor(hours / 24);
            const settledJobs = new Set<VillagerJob>();
            let taken = 0;
            for (const {
                job,
                count,
                isCurrentAtEnd,
                ...visit
            } of result.visits) {
                if (visit.item) taken += pastriesPerVisit * count;
                payVisit(step, job, { ...visit, count, hours });
                settledJobs.add(job);
                const schedule = customerDays[job];
                if (isCurrentAtEnd && schedule)
                    settleVisit(step, job, {
                        day: visitDay,
                        stopIndex: findCounterStop(schedule),
                    });
            }
            //  A visit the run settled is no longer on its way, so the
            //  live step counts no late miss for the one it set out on.
            const setOut = world.get(BakeryCustomersTrait)?.setOut;
            if (setOut && [...settledJobs].some((job) => setOut[job])) {
                const kept: Partial<Record<VillagerJob, VisitedStop>> = {};
                for (const job of Object.values(VillagerJob))
                    if (setOut[job] && !settledJobs.has(job))
                        kept[job] = setOut[job];
                setTrait(step, world, BakeryCustomersTrait, { setOut: kept });
            }
            return taken;
        },
    };
}
