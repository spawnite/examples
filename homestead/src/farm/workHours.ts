import { DayClockTrait, type World } from "@spawnite/engine/core";
import type { Shift } from "../kits/diorama-village";

/** The game seconds of a day on `world`'s day clock, or undefined with no
 *  clock. */
export const readDaySeconds = (world: World) =>
    world.queryFirst(DayClockTrait)?.get(DayClockTrait)?.dayLengthSeconds;

/** The hours a villager works through skipped time: one day's shifts, in
 *  seconds from the span's start, repeated every `daySeconds`. Null where
 *  the villager keeps no hours, when every second is a working one. */
export interface WorkHours {
    dayShifts: readonly Shift[];
    daySeconds: number;
}

/** What `placeBatch` takes, in seconds from the span's start: when the
 *  villager is free to start the batch's labour, when its station frees
 *  of the batch before it, the labour, which waits for a shift, and the
 *  growth or bake after it, which runs on elapsed time. */
export interface PlaceBatchOptions {
    labourFromSeconds: number;
    /** @defaultValue `0`, a station with no batch in it */
    stationFreeSeconds?: number;
    labourSeconds: number;
    readySeconds: number;
    /** The labour's longest single step, a walk and the act at its end:
     *  labour left within it at a shift's end finishes past the end, as
     *  live play finishes the act under way.
     *  @defaultValue `0`, labour that stops at a shift's end */
    longestStepSeconds?: number;
    /** The walk from the villager's post back to the work: a villager with
     *  nothing to do while its batch grows or bakes walks to its post, as
     *  live play's routine sends it, and walks back once the batch is
     *  ready, so a batch that waits lands up to this much later.
     *  @defaultValue `0`, a villager that waits at the work */
    returnSeconds?: number;
    /** The share of the labour before the batch goes into its station,
     *  for a batch started with none under way, such as the baker's fetch
     *  from the larder: its growth or bake starts from there, and its
     *  labour ends there, since the rest is the next batch's, gathered
     *  while this one bakes.
     *  @defaultValue the labour whole, a batch whose labour comes first */
    fillSeconds?: number;
    /** The labour from such a batch's ready to its landing, such as the
     *  baker's take-out and her carry to the crate.
     *  @defaultValue `0`, a batch that lands as it is ready */
    landingSeconds?: number;
}

/** Where `placeBatch` put a batch: the second its labour ends, when the
 *  villager is free for the next one, the second its goods are ready,
 *  and the second it lands in the crate, when its station frees. */
export interface PlacedBatch {
    labourEndSeconds: number;
    readyAtSeconds: number;
    landSeconds: number;
}

/** The first working second at or after `at`; Infinity with no shift.
 *  Each shift's start and end are read as absolute seconds, so a day's
 *  offset rounding a fractional end never reopens a shift that closed. */
export function findWorkSecond(hours: WorkHours | null, at: number) {
    if (!hours) return at;
    const { dayShifts, daySeconds } = hours;
    const first = dayShifts[0];
    if (!first) return Infinity;
    const dayStart = Math.floor(at / daySeconds) * daySeconds;
    for (const shift of dayShifts)
        if (at < dayStart + shift.endSeconds)
            return Math.max(at, dayStart + shift.startSeconds);
    return dayStart + daySeconds + first.startSeconds;
}

/** What `addWorkSeconds` takes: when the work starts, how long it runs,
 *  and the longest single step of it. */
interface AddWorkOptions {
    at: number;
    labourSeconds: number;
    longestStepSeconds: number;
}

/** The second `labourSeconds` of work started at `at` ends, paused
 *  outside the shifts, save labour left within one step at a shift's end,
 *  which finishes past it. */
function addWorkSeconds(
    hours: WorkHours | null,
    { at, labourSeconds, longestStepSeconds }: AddWorkOptions,
) {
    if (!hours) return at + labourSeconds;
    if (labourSeconds <= 0) return at;
    const { dayShifts, daySeconds } = hours;
    let shiftSecondsADay = 0;
    for (const { startSeconds, endSeconds } of dayShifts)
        shiftSecondsADay += endSeconds - startSeconds;
    if (shiftSecondsADay <= 0) return Infinity;
    let left = labourSeconds;
    let day = Math.floor(at / daySeconds);
    let local = at - day * daySeconds;
    for (;;) {
        for (const { startSeconds, endSeconds } of dayShifts) {
            if (local >= endSeconds) continue;
            const from = Math.max(local, startSeconds);
            if (left <= endSeconds - from + longestStepSeconds)
                return day * daySeconds + from + left;
            left -= endSeconds - from;
        }
        //  Whole days of labour skip at once, so a long run stays short,
        //  short of the day whose last shift its step can finish it past.
        const wholeDays = Math.max(
            0,
            Math.ceil((left - longestStepSeconds) / shiftSecondsADay) - 1,
        );
        day += 1 + wholeDays;
        left -= wholeDays * shiftSecondsADay;
        local = 0;
    }
}

/** Places one batch of a job's run through skipped time, as the design
 *  page's rule reads: its labour waits for the villager's shifts, its
 *  growth or bake runs on elapsed time once its station is free, a batch
 *  that waits lands after the villager's walk back from its post, and a
 *  batch ready outside every shift lands at the next one. The villager
 *  gathers the next batch while this one grows or bakes, so a run lands a
 *  batch as fast as the longer of the two allows. */
export function placeBatch(
    hours: WorkHours | null,
    {
        labourFromSeconds,
        stationFreeSeconds = 0,
        labourSeconds,
        readySeconds,
        longestStepSeconds = 0,
        returnSeconds = 0,
        fillSeconds = labourSeconds,
        landingSeconds = 0,
    }: PlaceBatchOptions,
): PlacedBatch {
    const isFilledEarly = fillSeconds < labourSeconds;
    const workedSeconds = addWorkSeconds(hours, {
        at: findWorkSecond(hours, labourFromSeconds),
        labourSeconds: isFilledEarly ? fillSeconds : labourSeconds,
        longestStepSeconds,
    });
    //  A batch from idle goes into its station after the fetch, which
    //  frees the villager to gather the next one, as live play's does. A
    //  fetch finished past a shift's end puts nothing in: the station takes
    //  the batch at the next shift, after the walk from the post.
    const putInSeconds = findWorkSecond(hours, workedSeconds);
    const labourEndSeconds =
        isFilledEarly && putInSeconds > workedSeconds
            ? putInSeconds + returnSeconds
            : workedSeconds;
    const ready = Math.max(labourEndSeconds, stationFreeSeconds) + readySeconds;
    //  A batch ready as its labour ends lands with that labour's last
    //  step, past a shift's end too. One that waits lands after the walk
    //  back from the post. Inside a shift the walk starts as the batch is
    //  ready, takes no longer than the wait the walk out had, and finishes
    //  past the shift's end, as live play finishes the order under way. A
    //  batch ready outside every shift waits for the next one's start,
    //  when the whole walk starts.
    // ponytail: the wait counts from this batch's labour's end, though the
    // villager gathers the next batch in it, so it errs late by that
    // labour where the walk outlasts the rest of the wait.
    const walkFromSeconds = findWorkSecond(hours, ready);
    const landSeconds =
        (ready === labourEndSeconds
            ? ready
            : walkFromSeconds +
              (walkFromSeconds === ready
                  ? Math.min(returnSeconds, ready - labourEndSeconds)
                  : returnSeconds)) + landingSeconds;
    return { labourEndSeconds, readyAtSeconds: ready, landSeconds };
}
