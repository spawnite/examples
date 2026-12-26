import {
    addOrSetTrait,
    addTrait,
    createQuery,
    emitEvent,
    findEntity,
    findTimeOfDay,
    InteractedEvent,
    Not,
    readEach,
    readEvents,
    readGameSeconds,
    removeTrait,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { addItem, countItemSpace } from "@spawnite/engine/inventory";
import {
    defineOrder,
    endOrder,
    giveOrder,
    isWorkerIdle,
    OrderEndReason,
    OrderTrait,
} from "@spawnite/engine/orders";
import {
    FieldAct,
    GatherableMachine,
    GatherableTrait,
    isAtScheduledStop,
    measureFieldAct,
    findExit,
    readScheduledStop,
    readShifts,
    WorkshopMachine,
    WorkshopTrait,
    type Place,
    type Schedule,
} from "../kits/diorama-village";
import { holdVillager } from "../kits/diorama-village/townsfolk";
import { readBakeryVisits, readJobDayWhen } from "./customers";
import { jobPlaces } from "./days";
import { farmJob } from "./farmJob";
import { fieldsJob } from "./fieldsJob";
import { woodlotJob } from "./woodlotJob";
import { bakeryJob } from "./bakeryJob";
import { quayJob, stallJob } from "./harbourJobs";
import { mineJob } from "./mineJob";
import { findNodeStand } from "./mineInside";
import { TillTrait } from "./till";
import { BerthTrait, readNextShipHours, readQuayClockAt } from "./quay";
import { readFarmHours } from "./farmHours";
import { harbourPlaces } from "../maps/harbourPlaces";
import { LarderTrait } from "./larder";
import type { FarmItem } from "./items";
import {
    findWorkSecond,
    placeBatch,
    placePartsInOrder,
    readDaySeconds,
    type PlacedBatch,
    type WorkHours,
} from "./workHours";
import {
    copyRate,
    findBoxStand,
    findPlotStand,
    findStationPlace,
    findTreeStand,
    findWorkshopStand,
    GoodsTakenEvent,
    JobGivenEvent,
    minBagSlots,
    JobCrateTrait,
    JobHeldTrait,
    JobStage,
    JobTrait,
    measureWalkSeconds,
    VillagerJob,
    VillagerJobTrait,
    type JobAdvanceOptions,
    type JobKind,
    type StationWork,
    type CommittedBatch,
    type CrateVisits,
    type JobCursor,
    type JobRate,
    type UnderWayBatch,
} from "./jobs";
import { readStandingLand } from "./jobLand";
import { type JobLand } from "./jobs/land";
import { LeftMapTrait } from "./maps";
import { isActing, isPlanted, playFieldAct, PlotTrait } from "./plot";

//  The steps every standing job shares: the order that walks a villager
//  to the job's next station and works it, the step that gives it, the
//  handshake that gives or ends a job, the crate's press, and the run of
//  every job through a night or the time away. Each job's own rules are
//  its record below.

/** Every villager's job, by its name. */
export const villagerJobs: Record<VillagerJob, JobKind> = {
    [VillagerJob.Farm]: farmJob,
    [VillagerJob.Fields]: fieldsJob,
    [VillagerJob.Woodlot]: woodlotJob,
    [VillagerJob.Bakery]: bakeryJob,
    [VillagerJob.Quay]: quayJob,
    [VillagerJob.Stall]: stallJob,
    [VillagerJob.Mine]: mineJob,
};

/** The job `villager` takes. */
const readJobKind = (villager: Entity) =>
    villagerJobs[villager.get(VillagerJobTrait)?.job ?? VillagerJob.Farm];

/** One step of a job at a station: the villager walks there, does each
 *  act the job has there, one at a time, and the order ends once it has
 *  none. */
export const villagerJob = defineOrder("villager-job", {
    stages: JobStage,
    plan: ({ station }) => {
        if (!station) return null;
        if (station.has(PlotTrait)) {
            const stand = findPlotStand(station);
            return stand ? { stage: JobStage.Plot, station, stand } : null;
        }
        const nodeStand = findNodeStand(station);
        if (nodeStand)
            return { stage: JobStage.Seam, station, stand: nodeStand };
        if (station.has(GatherableTrait)) {
            const stand = findTreeStand(station);
            return stand ? { stage: JobStage.Tree, station, stand } : null;
        }
        if (station.has(JobCrateTrait) || station.has(LarderTrait)) {
            const stand = findBoxStand(station);
            const stage = station.has(JobCrateTrait)
                ? JobStage.Crate
                : JobStage.Larder;
            return stand ? { stage, station, stand } : null;
        }
        if (station.has(WorkshopTrait)) {
            const stand = findWorkshopStand(station);
            return stand ? { stage: JobStage.Workshop, station, stand } : null;
        }
        //  The till stands where its keeper sells, and the berth's
        //  press stands at the pier's head, where a carrier stands.
        if (station.has(TillTrait)) return { stage: JobStage.Till, station };
        if (station.has(BerthTrait))
            return {
                stage: JobStage.Berth,
                station,
                stand: [...harbourPlaces.berthSide],
            };
        return null;
    },
    //  The job's own step names the villager.
    chooseWorker: () => null,
    work: ({ step, worker, order, isArrived }) => {
        const station = order.station;
        const kind = readJobKind(worker);
        //  An outlet filled meanwhile, as a crate by a night slept or a
        //  ship by its hour, stops the job in the middle of a step too.
        if (
            !station ||
            !worker.has(JobTrait) ||
            kind.outlet.readRoom(readStandingLand(step.world)) === 0
        ) {
            endOrder(step, worker);
            return;
        }
        if (!isArrived || isActing(step.world, worker)) return;
        if (!kind.work(step, station, worker)) endOrder(step, worker);
    },
});

const workingVillagers = createQuery(VillagerJobTrait, JobTrait);
const heldStations = createQuery(JobHeldTrait);

/** Whether a marked station's crop, tree or batch is gone: a plot the
 *  player cut, a tree the player felled, which lies a stump or an empty
 *  spot, a mine source the player spent, or a workshop whose batch the
 *  player took, which stands idle. */
const isHeldGone = (station: Entity) =>
    station.has(PlotTrait)
        ? !isPlanted(station)
        : station.has(GatherableTrait)
          ? station.has(GatherableMachine.is.felled) ||
            station.has(GatherableMachine.is.empty) ||
            station.has(GatherableMachine.is.depleted)
          : station.has(WorkshopTrait) &&
            (station.has(WorkshopMachine.is.idle) ||
                station.has(WorkshopMachine.is.unbuilt));

/** Drops a job's mark from each station whose crop or batch the player
 *  took. */
function dropTakenMarks(step: AuthoritativeStep) {
    for (
        let taken = findEntity(step.world, heldStations, isHeldGone);
        taken;
        taken = findEntity(step.world, heldStations, isHeldGone)
    )
        removeTrait(step, taken, JobHeldTrait);
}

/** Whether `villager` keeps its job's place now, as Kynseed's and
 *  Stardew Valley's workers keep their hours. A job whose villager keeps
 *  no day runs at every hour. */
export function isAtJobPlace(villager: Entity, job: VillagerJob) {
    const place = jobPlaces[job];
    return !place || isAtScheduledStop(villager, place);
}

/** Gives each idle villager whose job stands the job's next step, and
 *  writes why a step waits. Away from its job's place a villager takes
 *  one walk to the crate as it first stands idle, so the goods it carries
 *  are stacked before it goes and nothing in hand is lost at a shift's
 *  end. A walk that fails, or a crate full or gone then, keeps the goods
 *  for its next shift and leaves the villager to its day. */
export function giveJobWork(step: AuthoritativeStep) {
    dropTakenMarks(step);
    readEach(step.world, workingVillagers, ([villager, job], entity) => {
        if (!isWorkerIdle(entity)) return;
        const isAtPlace = isAtJobPlace(entity, villager.job);
        if (isAtPlace && job.isClosingTried)
            setTrait(step, entity, JobTrait, { isClosingTried: false });
        const { station, blocked } = villagerJobs[villager.job].readWork(
            step.world,
            entity,
        );
        if (job.blocked !== blocked)
            setTrait(step, entity, JobTrait, { blocked });
        if (isAtPlace) {
            if (station)
                giveOrder(step, { kind: villagerJob, station, worker: entity });
            return;
        }
        if (job.isClosingTried) return;
        //  The first idle step away from the place is the one chance: a
        //  crate full or gone then keeps the goods for the next shift.
        setTrait(step, entity, JobTrait, { isClosingTried: true });
        if (station?.has(JobCrateTrait))
            giveOrder(step, { kind: villagerJob, station, worker: entity });
    });
}

/** Gives a villager the job with a handshake. */
function shakeOnJob(
    step: AuthoritativeStep,
    villager: Entity,
    presser: Entity,
) {
    const { seconds } = measureFieldAct(FieldAct.HandOver);
    if (villager.has(OrderTrait))
        endOrder(step, villager, { reason: OrderEndReason.Cancelled });
    addTrait(step, villager, JobTrait);
    const presserAt = presser.get(TransformTrait)?.position;
    //  The villager stops, wherever the work had them walking, and faces
    //  the farmer for the shake.
    if (presserAt) holdVillager(step, villager, { seconds, faceTo: presserAt });
    playFieldAct(step, presser, villager, FieldAct.HandOver);
    playFieldAct(step, villager, presser, FieldAct.HandOver);
    setTrait(step, villager, VillagerJobTrait, {
        shakeEndsAtSeconds: readGameSeconds(step.world) + seconds,
    });
    emitEvent(step, JobGivenEvent, { entity: villager });
}

//  A work act's hand-over, such as a loaf into the crate, plays the same
//  clip, so the shake keeps its own end rather than reading the clip.
/** Whether `villager`'s handshake still plays. */
const isShaking = (world: World, villager: Entity) =>
    readGameSeconds(world) <
    (villager.get(VillagerJobTrait)?.shakeEndsAtSeconds ?? 0);

/** Answers each press on a villager without a job with a handshake that
 *  gives it, once its workplace stands; nothing while the workplace is
 *  missing or a shake still plays. A press while the villager works an
 *  act stops the act for the shake, as the shake stops a walk. */
export function takeJobPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (
            !entity?.has(VillagerJobTrait) ||
            !presser ||
            isShaking(step.world, entity) ||
            isActing(step.world, presser) ||
            entity.has(JobTrait) ||
            !readJobKind(entity).isOpen(step.world)
        )
            continue;
        shakeOnJob(step, entity, presser);
    }
}

/** Takes a crate's goods into the presser's bag at each press, as many of
 *  each as the bag has room for. */
export function takeCratePresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        const crate = entity?.get(JobCrateTrait);
        if (!entity || !crate || !presser || isActing(step.world, presser))
            continue;
        const goods = { ...crate.goods };
        let isTaken = false;
        for (const [item, count] of Object.entries(goods) as [
            FarmItem,
            number,
        ][]) {
            const taken = Math.min(count, countItemSpace(presser, item));
            if (taken <= 0) continue;
            addItem(step, presser, { item, count: taken });
            goods[item] = count - taken;
            if (goods[item] === 0) delete goods[item];
            isTaken = true;
            emitEvent(
                step,
                GoodsTakenEvent,
                { item, count: taken, by: presser },
                { entity },
            );
        }
        if (!isTaken) continue;
        setTrait(step, entity, JobCrateTrait, { goods });
        playFieldAct(step, presser, entity, FieldAct.Stoop);
    }
}

const standingVillagers = createQuery(VillagerJobTrait, Not(LeftMapTrait));

/** The slots `job`'s villager's bag holds: one for each good the job
 *  carries between its steps, which the sack shows. */
export const readJobBagSlots = (job: VillagerJob) =>
    Math.max(
        minBagSlots,
        villagerJobs[job].goods.length +
            (villagerJobs[job].carries?.length ?? 0),
    );

/** Every job in the table's order, a job that feeds another first. */
export const jobOrder = Object.values(VillagerJob);

/** The villager of the map whose scene stands who takes `job`, or
 *  undefined. */
export const findStandingVillager = (world: World, job: VillagerJob) =>
    findEntity(
        world,
        standingVillagers,
        (villager) => villager.get(VillagerJobTrait)?.job === job,
    );

/** Runs every job of the map whose scene stands on through `seconds`
 *  skipped, as a night slept or the time away, on one timeline: each
 *  batch lands at its own second, each visit at its own, so a job that
 *  feeds another feeds it from the second its goods land. */
export function advanceJobs(
    step: AuthoritativeStep,
    options: JobAdvanceOptions,
) {
    const { world } = step;
    const land = readStandingLand(world);
    const daySeconds = readDaySeconds(world);
    //  The skipped seconds end now: the clock has moved through them.
    if (daySeconds)
        land.startClock({
            seconds: readGameSeconds(world) - options.seconds,
            hours: readFarmHours(world) - (options.seconds * 24) / daySeconds,
            daySeconds,
        });
    land.moveClock(options.fromSeconds ?? 0);
    land.setPinnedItems(options.pinned ?? null);
    land.setReadyAtStart(options.readyAtStart ?? null);
    land.setWaitsAfter(options.waitsAfterSeconds ?? 0);
    const visits = readBakeryVisits(step, land, options);
    const steppers: JobStepper[] = [];
    for (const job of jobOrder)
        if (land.readVillager(job)?.isWorking)
            steppers.push(
                createJobStepper(step, land, {
                    ...options,
                    job,
                    cursor: options.cursors?.[job],
                }),
            );
    runTimeline(step, steppers, { seconds: options.seconds, visits, land });
    land.moveClock(options.seconds);
    for (const stepper of steppers) stepper.finish({ isEnd: true });
    visits?.serveThrough(options.seconds);
    land.startClock(null);
    land.setPinnedItems(null);
    land.setReadyAtStart(null);
    land.setWaitsAfter(0);
}

/** What `readSpanStartHour` takes: the span's seconds, and the hour it
 *  ends at where the clock does not read it yet, such as a load's kept
 *  hour before the clock is put back. */
interface SpanStartOptions {
    seconds: number;
    endHour?: number;
}

/** The hour a span of `seconds` that ends now began, read back from the
 *  day clock: a slept night ends at the wake, the time away at the
 *  arrival. Null with no clock. */
export function readSpanStartHour(
    world: World,
    { seconds, endHour = findTimeOfDay(world) }: SpanStartOptions,
) {
    const daySeconds = readDaySeconds(world);
    if (endHour === undefined || !daySeconds) return null;
    return (((endHour - (seconds * 24) / daySeconds) % 24) + 24) % 24;
}

/** What `readWorkHours` takes: the job and the hour the skipped time
 *  began at. */
type WorkHoursOptions = Pick<AdvanceJobOptions, "job" | "fromHour">;

/** The hours `job`'s villager keeps its place through skipped time from
 *  `fromHour`, one day's shifts, so a run works only its hours, as live
 *  play does. Null, every second a working one, for a job whose villager
 *  keeps no day, and where the hour or the clock is not known. */
export function readWorkHours(
    land: JobLand,
    { job, fromHour }: WorkHoursOptions,
): WorkHours | null {
    const { world } = land;
    const villagerKey = land.readVillager(job)?.key;
    //  The customers keep a day of their own while Elsie bakes, which the
    //  run's land says, standing or kept.
    const schedule = readJobDayWhen(
        job,
        land.readVillager(VillagerJob.Bakery)?.isWorking ?? false,
    );
    const place = jobPlaces[job];
    const daySeconds = readDaySeconds(world);
    if (!schedule || !place || fromHour === null || !daySeconds || !villagerKey)
        return null;
    // ponytail: every day's seeded lateness read as the first's, a few
    // seconds a day; the crate's room bounds a long run first.
    const shifts = readShifts(schedule, place, {
        villager: villagerKey,
        fromHour,
        seconds: daySeconds,
        dayLengthSeconds: daySeconds,
    });
    const speed = land.readVillager(job)?.speed ?? 0;
    const walked = shifts.map((shift) => {
        //  A shift at the span's start is under way, so its walk is the
        //  rest the day's last shift below leaves.
        if (shift.startSeconds <= 0) return { ...shift };
        const walk = measureShiftWalkSeconds(schedule, place, {
            villager: villagerKey,
            hour: fromHour + (shift.startSeconds * 24) / daySeconds,
            speed,
        });
        return { ...shift, startSeconds: shift.startSeconds + walk };
    });
    //  The day repeats, so a shift under way at the span's start is the
    //  one its end cuts, and what that one's walk has left past the cut is
    //  walked first, the first day too: the span began as it walked. With
    //  none cut, the shift sets out as the span starts, its walk whole.
    const first = walked[0];
    const last = walked[walked.length - 1];
    if (first && first.startSeconds <= 0)
        first.startSeconds =
            last && last !== first && last.endSeconds >= daySeconds
                ? Math.max(first.startSeconds, last.startSeconds - daySeconds)
                : measureShiftWalkSeconds(schedule, place, {
                      villager: villagerKey,
                      hour: fromHour,
                      speed,
                  });
    const dayShifts = walked
        .map((shift) => ({
            ...shift,
            startSeconds: Math.min(shift.endSeconds, shift.startSeconds),
        }))
        //  A shift its walk fills has no labour, not one step at its end.
        .filter(({ startSeconds, endSeconds }) => startSeconds < endSeconds);
    return { dayShifts, daySeconds };
}

/** What `measureShiftWalkSeconds` takes: the villager, the hour its shift
 *  starts and its speed. */
interface ShiftWalkOptions {
    villager: string;
    hour: number;
    speed: number;
}

/** The seconds live play's villager walks from the stop before a shift
 *  starting at `hour` to `place`, as it does before its work starts: from
 *  a home's door step or another stop's post, or from `place`'s scene's
 *  exit to the stop's scene, where it comes in. */
// ponytail: the road between two scenes is not counted, only the walk
// from the exit; a road's length lifts it.
function measureShiftWalkSeconds(
    schedule: Schedule,
    place: Place,
    { villager, hour, speed }: ShiftWalkOptions,
) {
    const { index, place: stop } = readScheduledStop(schedule, hour, {
        villager,
    });
    const count = schedule.stops.length;
    //  An hour that rounds a hair short of the boundary reads the stop
    //  before.
    const before =
        stop === place
            ? schedule.stops[(index - 1 + count) % count]?.place
            : stop;
    if (!before || before === place || speed <= 0) return 0;
    const exit =
        before.scene !== place.scene && before.scene && place.scene
            ? findExit(place.scene, before.scene)
            : undefined;
    const from = exit ? exit.step : (before.door?.step ?? before.at);
    if (before.scene !== place.scene && !exit) return 0;
    return measureWalkSeconds({ speed, from, to: place.at });
}

/** What `readJobWalks` takes: the job. */
interface JobWalksOptions {
    job: VillagerJob;
}

/** The walks live play spends that a job's rate leaves out, as a run's
 *  `placeBatch` takes them: `firstWalkSeconds` from where `villager`
 *  stands to the station its job names next, before its first labour,
 *  and `returnSeconds` from its post back to its crate, where its work
 *  stands, or to that first station for a job that sells rather than
 *  stacks, after each wait. Its post is its job's place for a job with
 *  hours, and its home for one without. A job with hours starts its shift
 *  at its work, so its first batch has no walk to count; a job without
 *  hours starts wherever its villager stands. Where a villager with hours
 *  stands is no guide: a load stands it at the arrival hour's stop, not
 *  where the span began. */
//  The walks run along each map's measured routes, as every rate's legs
//  do. The walk to the job's place at each shift's start is
//  `readWorkHours`' to count, and a shift under way as the span begins
//  has none.
//  A kept map has no villager standing, so its run has no first walk.
export function readJobWalks(land: JobLand, { job }: JobWalksOptions) {
    const place = jobPlaces[job];
    const villager = land.readVillager(job);
    const speed = villager?.speed ?? 0;
    const at = place ? null : (villager?.at ?? null);
    const post = place?.at ?? villager?.home ?? null;
    const standing = land.isStanding
        ? findStandingVillager(land.world, job)
        : undefined;
    const first = standing
        ? findStationPlace(
              villagerJobs[job].readWork(land.world, standing).station ??
                  undefined,
          )
        : null;
    const work =
        land.findCratePlace(job) ??
        villagerJobs[job].findFirstStation?.(land) ??
        first;
    return {
        firstWalkSeconds:
            at && first
                ? measureWalkSeconds({ speed, from: at, to: first })
                : 0,
        returnSeconds:
            post && work
                ? measureWalkSeconds({ speed, from: post, to: work })
                : 0,
    };
}

/** What `advanceJob` takes: the job, the seconds, the run, the visits
 *  that take from the job's crate, and where the job's run stood as the
 *  span began. */
export interface AdvanceJobOptions extends Omit<JobAdvanceOptions, "cursors"> {
    job: VillagerJob;
    visits: CrateVisits | undefined;
    cursor: JobCursor | undefined;
}

/** What a stepper's `finish` takes: whether the run ends here, as a
 *  night or an arrival does, whose villagers take up live play, or a
 *  later settle goes on from where it stands, as a map the player left
 *  does. */
export interface FinishRunOptions {
    isEnd: boolean;
}

/** What `createJobStepper` takes: `advanceJob`'s options but the
 *  visits, which the map's timeline settles. */
type JobStepperOptions = Omit<AdvanceJobOptions, "visits">;

//  Unity's and Unreal's timers, and Anno's production, each fire at their
//  own second; a run through skipped time steps every job of a map on one
//  timeline of their batches' seconds, so what one job lands, another
//  reads from that second on, as live play does.
/** A job's run through skipped time as events on its map's timeline: a
 *  batch is committed as the job starts it, reading the land as it stands
 *  then and claiming its inputs, and lands later, whole or in its parts. */
export interface JobStepper {
    /** The second its batch under way lands next, or Infinity with none. */
    readNextSeconds(): number;
    /** Lands what of its batch is due at `seconds`, then starts the
     *  next. */
    landNext(seconds: number): void;
    /** After an event at `seconds` on its map, starts a batch where it
     *  stood with none, its outlet full or its pace none, and now can:
     *  its labour after the walk back from its post, as a visit's freed
     *  room starts it by day. */
    wake(seconds: number): void;
    /** Where its run stands at the span's end, its batch under way kept.
     *  A run that ends hands back the inputs that batch claimed, into its
     *  villager's bag, as live play's villager carries them, and keeps no
     *  batch. */
    finish(options: FinishRunOptions): JobCursor;
}

/** Whether `claimed` holds any of a batch's inputs: a farm's round from
 *  empty stations claims none. */
function isClaiming(claimed: Partial<Record<FarmItem, number>> | null) {
    for (const item in claimed)
        if ((claimed[item as FarmItem] ?? 0) > 0) return true;
    return false;
}

/** A batch under way: its pace, the inputs it claimed, the part to land
 *  next and where it is placed, and the units landed of it before. */
interface PendingBatch {
    rate: JobRate;
    claimed: Partial<Record<FarmItem, number>> | null;
    partIndex: number;
    /** The part's units, or null for the batch whole. */
    units: number | null;
    landSeconds: number;
    labourEndSeconds: number;
    /** The second its goods are ready, which its landing may wait past
     *  for the villager's next shift. */
    readyAtSeconds: number;
    /** Whether it started with none under way, so its station starts
     *  after the rate's `fillSeconds` of its labour. */
    isFromIdle: boolean;
    /** Each part of the batch, placed in order, each in its station once
     *  the one before landed, or none for a batch in one part. */
    parts?: PlacedBatch[];
}

/** What a stepper's `resume` takes: whether the batch starts with none
 *  under way. */
interface ResumeOptions {
    isFromIdle: boolean;
}

/** What `readReservedFreeSeconds` takes: the job's pace, whose whole wait
 *  stands in where the land cannot say, or null for none yet, and the
 *  walk back from its post. */
interface ReservedFreeOptions {
    rate: Readonly<JobRate> | null;
    returnSeconds: number;
}

/** The seconds from the run's start until a batch of `kind`'s villager's
 *  own that holds its station, such as the baker's in her oven, is out:
 *  the wait it had left, and the walk back from the post. None with no
 *  such batch, or where neither the land nor a pace can say, so a batch
 *  can start as soon as one comes. */
export function readReservedFreeSeconds(
    land: JobLand,
    kind: JobKind,
    { rate, returnSeconds }: ReservedFreeOptions,
) {
    if ((kind.readReservedRoom?.(land) ?? 0) <= 0) return 0;
    const wait = kind.readReservedSeconds?.(land) ?? rate?.readySeconds;
    return wait === undefined ? 0 : wait + returnSeconds;
}

//  The whole units a batch lands, what fits of them and what landed,
//  written in place by each landing.
const due: Partial<Record<FarmItem, number>> = {};
const fits: Partial<Record<FarmItem, number>> = {};
const landed: Partial<Record<FarmItem, number>> = {};

/** The units `rate`'s batch works its stations for: what the rate says,
 *  or every unit of `goods` it lands. */
function countStationUnits(
    rate: Readonly<JobRate>,
    goods: readonly FarmItem[],
) {
    if (rate.stationUnits !== undefined) return rate.stationUnits;
    let units = 0;
    for (const item of goods) units += rate.batchGoods[item] ?? 0;
    return units;
}

/** `rate` as a cursor keeps it, its station units written out, so a
 *  batch resumed from a save never reads its work from its goods, and
 *  its start from idle left out, since a resumed batch is placed as one
 *  started batch on batch. */
function keepRate(rate: Readonly<JobRate>, goods: readonly FarmItem[]) {
    const kept = {
        ...copyRate(rate),
        stationUnits: countStationUnits(rate, goods),
    };
    delete kept.fillSeconds;
    delete kept.landingSeconds;
    return kept;
}

/** The rate of `batch`, under way at a settle's cut, as a cursor keeps
 *  it: a batch started from idle keeps its placement as one started
 *  batch on batch, its fetch alone as its labour and its take-out and
 *  carry inside its wait, so the next settle lands it at the same second
 *  with the saved rate's own fields. */
// ponytail: near a shift change, a cut batch from idle can land earlier
// or later than an uncut one by more than its carry, since the folded
// rate cannot say where the shift parts its fetch from its bake. In a
// 400 s day with a break from 100 s to 150 s, a batch from 99 s lands at
// 188 s uncut and 153 s cut, and one from 64 s at 103 s uncut and 153 s
// cut. Keeping the start in the save lifts it.
function keepBatchRate(batch: PendingBatch, goods: readonly FarmItem[]) {
    const kept = keepRate(batch.rate, goods);
    if (!batch.isFromIdle) return kept;
    const { fillSeconds, landingSeconds = 0 } = batch.rate;
    if (fillSeconds !== undefined)
        kept.labourSeconds = Math.min(kept.labourSeconds, fillSeconds);
    kept.readySeconds += landingSeconds;
    return kept;
}

/** A kept batch's `rate` as its run resumes it. A save written before a
 *  kept batch named its station units holds none, and the batch works no
 *  station: they stand as their timers leave them, as before. */
function resumeRate(rate: Readonly<JobRate>) {
    return { ...copyRate(rate), stationUnits: rate.stationUnits ?? 0 };
}

/** The stepper of `job`'s run on `land` through `seconds` by its rate:
 *  what its villager carries of the outlet's goods lands first, once
 *  its walk there ends for a villager without hours, then
 *  each batch the timeline lands, its labour inside its villager's hours
 *  and its growth or bake on elapsed time, good by good while the outlet
 *  has room, and `run` counts them. It writes the crate and the
 *  villager's bag, and what a batch spends of the goods the job draws on,
 *  such as the baker's larder. The land the job holds runs on by its own
 *  timers, but for the stations a run that ends on the standing scene
 *  leaves worked, as `JobKind.leaveStations` says. */
export function createJobStepper(
    step: AuthoritativeStep,
    land: JobLand,
    {
        job,
        seconds: skipped,
        fromSeconds = 0,
        fromHour,
        fromDay,
        run,
        isMapStood,
        cursor,
        inParts = false,
    }: JobStepperOptions,
): JobStepper {
    const kind = villagerJobs[job];
    //  A job runs only over its own map's land: another map's hooks would
    //  write the standing map's stations, such as the quay's ship.
    if (kind.map !== land.map)
        throw new Error(
            `The ${job} job runs on the ${kind.map}, not over the ${land.map}'s land: pass readStandingLand while the ${kind.map} stands, or readKeptLand(world, "${kind.map}").`,
        );
    const runStart = { seconds: skipped, fromDay, fromHour, run, isMapStood };
    //  What happens once a run, at its origin: a later settle goes on
    //  from where the last one stood.
    const isOrigin = fromSeconds <= 0;
    if (isOrigin) kind.startRun?.(step, land, runStart);
    const reserved = kind.readReservedRoom?.(land) ?? 0;
    /** The room its outlet has as the land stands now, less what a batch
     *  under way as the span began will fill. */
    const readRoom = () => Math.max(0, kind.outlet.readRoom(land) - reserved);
    /** The room its outlet gives a batch it started, less the same. */
    const readLandingRoom = () =>
        kind.outlet.readLandingRoom
            ? Math.max(0, kind.outlet.readLandingRoom(land) - reserved)
            : readRoom();
    /** Lands what fits of `units` of `item`; the count landed. */
    const stack = (item: FarmItem, units: number) => {
        const count = Math.min(units, readLandingRoom());
        if (count <= 0) return 0;
        return kind.outlet.land(step, land, { item, count, run, isMapStood });
    };
    /** The second its villager reaches the outlet with what it carries,
     *  from which `landCarried` lands it. */
    let carriedFromSeconds = fromSeconds;
    /** Lands what fits of `units` of `item` into the room the run kept
     *  for the batch a station held as the span began; the count landed. */
    const stackReserved = (item: FarmItem, units: number) => {
        const room =
            kind.outlet.readLandingRoom?.(land) ?? kind.outlet.readRoom(land);
        const count = Math.min(units, room);
        if (count <= 0) return 0;
        return kind.outlet.land(step, land, { item, count, run, isMapStood });
    };
    /** Lands what it carries of its goods whatever its hours, as it
     *  would have taken the crate's stage before it went home, unless each
     *  unit takes its own act there: once it reaches the outlet, and as
     *  room frees where the outlet had none. */
    const landCarried = (seconds: number) => {
        if (kind.isCarriedByRate || seconds < carriedFromSeconds) return;
        for (const item of kind.goods) {
            const stacked = stack(item, land.countBag(job, item));
            if (stacked > 0)
                land.removeBagGoods(step, job, { item, count: stacked });
        }
    };
    /** Lands what fits of each good's `due` units into `landed`: the
     *  batch whole where the outlet pays a load at once, as live play
     *  hands it over. */
    const stackBatch = () => {
        if (!kind.outlet.landBatch) {
            for (const item of kind.goods)
                landed[item] = stack(item, due[item] ?? 0);
            return;
        }
        let left = readLandingRoom();
        for (const item of kind.goods) {
            fits[item] = Math.min(due[item] ?? 0, left);
            left -= fits[item];
        }
        const paid = kind.outlet.landBatch(step, land, {
            goods: fits,
            run,
            isMapStood,
        });
        for (const item of kind.goods) landed[item] = paid[item] ?? 0;
    };
    const hours = readWorkHours(land, { job, fromHour });
    //  Each good's running sum through the run, a share of a unit
    //  included.
    const credited: Partial<Record<FarmItem, number>> = {};
    for (const item of kind.goods) credited[item] = cursor?.credited[item] ?? 0;
    let landedUnits = cursor?.landedUnits ?? 0;
    let pending: PendingBatch | null = null;
    /** The next batch a claiming job started as its labour began while
     *  the one under way still waits at its station, such as the baker's
     *  gathered while her last bakes: it is placed once that one is out. */
    let next: CommittedBatch | null = cursor?.next
        ? {
              rate: resumeRate(cursor.next.rate),
              claimed: { ...cursor.next.claimed },
          }
        : null;
    /** The run's last landing that worked its stations, a settle's
     *  before this span's included, or null where none has. */
    let worked: StationWork | null = cursor?.worked
        ? { ...cursor.worked }
        : null;
    /** Whether `batch` works its stations: a round of them, not a bake of
     *  goods in hand. */
    const isWorking = (batch: CommittedBatch | PendingBatch | null) =>
        !!batch && countStationUnits(batch.rate, kind.goods) > 0;
    /** Whether the next round is the run's first over its stations, which
     *  starts from what they held as the run began: none has landed, and
     *  none is under way or claimed. The cursor keeps all three, so a span
     *  settled in parts seeds the round its first settle does. */
    const isSeeding = () => !worked && !isWorking(pending) && !isWorking(next);
    /** The second the batch of its villager's own that a station held as
     *  the span began lands, or null for none or one no outlet has room
     *  for. */
    let underWaySeconds: number | null = null;
    /** The seconds from the next batch's labour's start until the batch it
     *  runs beside lands: one of goods in hand under way, or its villager's
     *  own; or undefined with neither, or at night, which runs none
     *  beside another. */
    const readLandsInSeconds = () => {
        if (!inParts) return undefined;
        if (pending) {
            if (isWorking(pending)) return undefined;
            const { rate, landSeconds, labourEndSeconds } = pending;
            //  A landing that waits for a shift counts the wait's own
            //  seconds, and the walk back twice, once before the shift.
            return Math.min(
                landSeconds - findWorkSecond(hours, labourEndSeconds),
                rate.readySeconds + 2 * readReturnSeconds(),
            );
        }
        return underWaySeconds !== null && labourFromSeconds < underWaySeconds
            ? underWaySeconds - labourFromSeconds
            : undefined;
    };
    /** The job's pace, read from the land as it stands. */
    const readRate = () => {
        const landsInSeconds = readLandsInSeconds();
        return kind.readRate(land, {
            seeded: isSeeding(),
            isInParts: inParts,
            ...(landsInSeconds !== undefined && { landsInSeconds }),
        });
    };
    /** The land clock's second the run's seconds count from. */
    const clockOriginSeconds = land.readNowSeconds() - fromSeconds;
    let labourFromSeconds =
        cursor?.labourFromSeconds ??
        readJobWalks(land, { job }).firstWalkSeconds;
    //  A villager walks what it carries to the crate first, its next
    //  station, which its first labour waits on: one with hours stands at
    //  its work, so its walk is none, and a settle's cursor keeps the end
    //  of a walk a wake started.
    carriedFromSeconds = Math.max(fromSeconds, labourFromSeconds);
    /** Whether the walk with what it carries is still ahead, an event on
     *  the timeline. Its rate walks what a rate's job carries, so that
     *  walk is no event of its own. */
    const isBagHolding = () =>
        !kind.isCarriedByRate &&
        kind.goods.some((item) => land.countBag(job, item) > 0);
    let isCarrying = carriedFromSeconds > fromSeconds && isBagHolding();
    landCarried(fromSeconds);
    /** The walk back from the post, read from the land as it stands, since
     *  where a round starts can follow what the villager carries. */
    const readReturnSeconds = () => readJobWalks(land, { job }).returnSeconds;
    let stationFreeSeconds =
        cursor?.stationFreeSeconds ??
        readReservedFreeSeconds(land, kind, {
            rate: readRate(),
            returnSeconds: readReturnSeconds(),
        });
    /** Places the part of `batch` to land next, skipping those a cart's
     *  trips landed already; false once none is left. */
    /** `placed`, landing no sooner than its station's wait after the last
     *  landing allows, at a second of the villager's hours. Its villager
     *  works at the station until it lands, so its labour ends there too,
     *  and the next batch claims nothing sooner. */
    const holdStationWait = (placed: PlacedBatch) => {
        if (kind.stationWaitSeconds === undefined) return placed;
        const freeSeconds = findWorkSecond(
            hours,
            stationFreeSeconds + kind.stationWaitSeconds,
        );
        placed.labourEndSeconds = Math.max(
            placed.labourEndSeconds,
            freeSeconds,
        );
        placed.readyAtSeconds = Math.max(placed.readyAtSeconds, freeSeconds);
        placed.landSeconds = Math.max(placed.landSeconds, freeSeconds);
        return placed;
    };
    const placePart = (batch: PendingBatch) => {
        const { rate } = batch;
        //  A start bound joins the run's own, which its cursor keeps, so
        //  a save before the batch lands keeps it too, and the batch's own
        //  copy of it, a second on the land's clock, goes.
        labourFromSeconds = Math.max(
            labourFromSeconds,
            (rate.startsAtSeconds ?? -Infinity) - clockOriginSeconds,
        );
        delete rate.startsAtSeconds;
        const options = {
            labourFromSeconds:
                kind.stationWaitSeconds === undefined
                    ? labourFromSeconds
                    : Math.max(labourFromSeconds, stationFreeSeconds),
            stationFreeSeconds,
            labourSeconds: rate.labourSeconds,
            readySeconds: rate.readySeconds,
            longestStepSeconds: rate.longestStepSeconds,
            returnSeconds: readReturnSeconds(),
        };
        //  Each part goes in once the one before it landed. The batch is
        //  ready and lands with its last part, and a settle lands each
        //  part at its own placement, so every landing, the end's own and
        //  a return in its last part read one clock. Placed once a batch,
        //  as later parts of a settle keep the placement the first had.
        batch.parts ??=
            rate.landings &&
            placePartsInOrder(hours, {
                parts: rate.landings,
                returnSeconds: options.returnSeconds,
                stationSeconds: kind.partStationSeconds,
                longestStepSeconds: options.longestStepSeconds,
                placePart: (landing, { delaySeconds, chainSeconds }) =>
                    holdStationWait(
                        placeBatch(hours, {
                            ...options,
                            ...kind.readPartCollection?.(land, chainSeconds),
                            readySeconds:
                                rate.readySeconds -
                                landing.earlierSeconds +
                                delaySeconds,
                        }),
                    ),
            });
        const landings = inParts ? rate.landings : undefined;
        if (!landings) {
            const placed = holdStationWait(
                placeBatch(hours, {
                    ...options,
                    ...(batch.isFromIdle && {
                        fillSeconds: rate.fillSeconds,
                        landingSeconds: rate.landingSeconds,
                    }),
                }),
            );
            batch.units = null;
            batch.labourEndSeconds = placed.labourEndSeconds;
            const last = batch.parts?.at(-1) ?? placed;
            batch.landSeconds = last.landSeconds;
            batch.readyAtSeconds = last.readyAtSeconds;
            return true;
        }
        let units = 0;
        for (let index = 0; index < batch.partIndex; index++)
            units += landings[index]?.units ?? 0;
        for (; batch.partIndex < landings.length; batch.partIndex++) {
            const landing = landings[batch.partIndex];
            if (!landing) break;
            units += landing.units;
            if (units <= landedUnits) continue;
            const placed = batch.parts?.[batch.partIndex];
            if (!placed) break;
            batch.units = landing.units;
            batch.landSeconds = placed.landSeconds;
            batch.labourEndSeconds = placed.labourEndSeconds;
            batch.readyAtSeconds = placed.readyAtSeconds;
            return true;
        }
        return false;
    };
    /** The second a claiming job's next batch starts at, past the event
     *  that read it, or null with none waiting. */
    let claimAtSeconds: number | null = null;
    /** Whether the claim of the next batch, made while the one under way
     *  waited, found no pace or no room. */
    let isNextIdle = false;
    /** Hands what `batch` claimed back into its villager's bag, which the
     *  next claim takes from first. */
    const handBack = (batch: CommittedBatch | PendingBatch | null) => {
        for (const [item, count] of Object.entries(batch?.claimed ?? {}) as [
            FarmItem,
            number,
        ][])
            if (count > 0) land.addBagGoods(step, job, { item, count });
    };
    /** The second a batch of `rate` made of goods in hand finds them there,
     *  such as the flour of a grind still at the mill, or -Infinity. It
     *  claims nothing sooner, so a span that ends first leaves them. */
    const readGoodsSeconds = (rate: Readonly<JobRate>) =>
        countStationUnits(rate, kind.goods) > 0
            ? -Infinity
            : (rate.startsAtSeconds ?? -Infinity) - clockOriginSeconds;
    /** Starts its next batch from the land as it stands at `atSeconds`,
     *  claiming its inputs; none while its outlet is full or it has no
     *  pace. A job that claims takes its inputs as its labour starts, so
     *  a shift or a walk still ahead waits on the timeline, and a later
     *  job or a ship's reserve meets the stock as it then stands. */
    const commit = (atSeconds: number) => {
        const rate = readRate();
        if (!rate || readRoom() <= 0) return;
        const startSeconds = findWorkSecond(
            hours,
            Math.max(labourFromSeconds, readGoodsSeconds(rate)),
        );
        if (kind.claimBatch && startSeconds > atSeconds) {
            claimAtSeconds = startSeconds;
            return;
        }
        const claimed = kind.claimBatch?.(step, land);
        resume(rate, claimed, { isFromIdle: true });
    };
    /** Puts the batch of `rate` that claimed `claimed` under way. */
    const resume = (
        rate: Readonly<JobRate>,
        claimed: Readonly<Partial<Record<FarmItem, number>>> | undefined,
        { isFromIdle }: ResumeOptions = { isFromIdle: false },
    ) => {
        const batch: PendingBatch = {
            rate: copyRate(rate),
            claimed: claimed ? { ...claimed } : null,
            partIndex: 0,
            units: null,
            landSeconds: Infinity,
            labourEndSeconds: Infinity,
            readyAtSeconds: Infinity,
            isFromIdle,
        };
        if (!placePart(batch)) return;
        pending = batch;
        //  The next batch's labour starts as this one's ends, and a job that
        //  claims takes its inputs then, as live play's villager gathers
        //  them while the station works, not at this batch's landing.
        if (!kind.claimBatch || next || kind.isClaimedAtLanding) return;
        const startSeconds = findWorkSecond(hours, batch.labourEndSeconds);
        if (startSeconds < batch.landSeconds) claimAtSeconds = startSeconds;
    };
    /** Whether the goods of the next batch, at `rate`, come after `batch`'s
     *  labour ends: the commit at its landing claims them, no sooner than
     *  they are there. */
    const isNextWaiting = (
        batch: PendingBatch,
        rate: Readonly<JobRate> | null,
    ) => !!rate && readGoodsSeconds(rate) > batch.labourEndSeconds;
    /** Claims the next batch from the land as it stands while `batch`
     *  waits at its station, where its outlet has room past that batch's
     *  goods, as a commit at its landing would. */
    const claimNext = (batch: PendingBatch) => {
        let units = -landedUnits;
        for (const item of kind.goods)
            units += batch.rate.batchGoods[item] ?? 0;
        const rate = readRate();
        if (isNextWaiting(batch, rate)) return;
        if (!rate || readRoom() - Math.ceil(units) <= 0) {
            isNextIdle = true;
            return;
        }
        const claimed = kind.claimBatch?.(step, land);
        next = { rate: copyRate(rate), claimed: { ...claimed } };
        //  Its goods were there by the second its labour starts.
        if (next.rate.stationUnits === 0) delete next.rate.startsAtSeconds;
    };
    /** After an event at `seconds`, starts a batch where none is under
     *  way and the land now gives room and a pace. */
    const wake = (seconds: number) => {
        if (pending || claimAtSeconds !== null || readRoom() <= 0) return;
        //  It waited at its post while its outlet was full, so what it
        //  still carries goes after the walk back, from its next working
        //  second: room that frees after its work ends waits for its shift.
        if (!isCarrying && isBagHolding()) {
            carriedFromSeconds =
                findWorkSecond(hours, seconds) + readReturnSeconds();
            isCarrying = carriedFromSeconds > seconds;
            //  Her labour waits on the walk, and a settle's cursor keeps
            //  the walk's end in it, pace or none.
            labourFromSeconds = Math.max(labourFromSeconds, carriedFromSeconds);
        }
        landCarried(seconds);
        if (!readRate() || readRoom() <= 0) return;
        //  A walk with what it carries still ahead ends at the outlet,
        //  where the labour starts, so it keeps that walk's second.
        labourFromSeconds = Math.max(
            labourFromSeconds,
            isCarrying ? carriedFromSeconds : seconds + readReturnSeconds(),
        );
        stationFreeSeconds = Math.max(stationFreeSeconds, seconds);
        commit(seconds);
    };
    /** Leaves its stations as that landing left them, as a span that
     *  hands its villager back to live play ends. A settle on the way
     *  writes none, so a span settled in parts reads its stations as one
     *  settle does, and a settle on a kept map never ends a run. */
    const leaveStations = () => {
        if (!worked || !land.isStanding) return;
        kind.leaveStations?.(step, land, {
            atSeconds: clockOriginSeconds + worked.atSeconds,
            units: worked.units,
        });
    };
    /** Keeps `batch`'s landing as the run's last that worked stations,
     *  where it worked any. A round's first part counts, since the
     *  round's harvest is done by its first bake. */
    const markWorked = (batch: PendingBatch) => {
        const units = countStationUnits(batch.rate, kind.goods);
        if (units > 0) worked = { atSeconds: batch.landSeconds, units };
    };
    /** Ends the batch under way whose last part has landed, and starts
     *  the next where its outlet has room. */
    const endBatch = (batch: PendingBatch) => {
        markWorked(batch);
        pending = null;
        landedUnits = 0;
        claimAtSeconds = null;
        labourFromSeconds = batch.labourEndSeconds;
        stationFreeSeconds = batch.landSeconds;
        const committed = next;
        next = null;
        if (committed && readRoom() > 0)
            return resume(committed.rate, committed.claimed);
        //  A batch of goods in hand left the ones after it to its landing.
        if (!isWorking(batch))
            labourFromSeconds = Math.max(labourFromSeconds, batch.landSeconds);
        //  An outlet the landing filled waits for room, as a commit there
        //  would.
        handBack(committed);
        // ponytail: a claim that found nothing while the batch waited starts
        // the next labour after this landing and the walk back, so inputs
        // landing in the wait start it late: fewer goods than live play,
        // never more. Claim again at each event in the wait to make it exact.
        if (isNextIdle)
            labourFromSeconds = Math.max(
                labourFromSeconds,
                batch.landSeconds + readReturnSeconds(),
            );
        isNextIdle = false;
        commit(batch.landSeconds);
    };
    //  The batch of its villager's own that a station holds lands as live
    //  play's villager collects it: once it is ready and she could reach
    //  it, where the leaving's cursor or her shift starts her labour, and
    //  the next round's labour and station wait for it. A later settle
    //  lands one an earlier one did not reach at the second its station
    //  frees, and one a full crate held after her collection's labour from
    //  the first settle's start with room, as live play's villager waits
    //  for room first.
    //  A leaving's cursor says when the round after it could have started,
    //  so that round runs beside the wait, held up by the collection.
    // ponytail: a batch of goods in hand after it waits for that landing,
    // though live play grinds them beside the bake, so it lands late by up
    // to a grind. Its labour beside the wait would make it exact.
    const underWay = kind.readUnderWay?.(land);
    const underWayUnits = underWay?.units ?? 0;
    const trip = (inParts && underWay?.trip) || null;
    const setOffSeconds = trip && findWorkSecond(hours, trip.fromSeconds);
    /** The second its villager sets off on its trip, in their hours, or null
     *  where the batch is ready by then, which they collect first. */
    const tripFromSeconds =
        underWay &&
        setOffSeconds !== null &&
        setOffSeconds < underWay.readySeconds
            ? setOffSeconds
            : null;
    /** Places `collection`, its labour from `atSeconds`. */
    const placeCollection = (
        collection: Readonly<UnderWayBatch>,
        atSeconds: number,
    ) =>
        placeBatch(hours, {
            labourFromSeconds: atSeconds,
            //  A collection outside her hours waits for her shift, and her
            //  walk from her post.
            labourSeconds:
                collection.labourSeconds +
                (findWorkSecond(hours, atSeconds) > atSeconds
                    ? readReturnSeconds()
                    : 0),
            readySeconds: 0,
            longestStepSeconds: collection.longestStepSeconds,
        });
    //  A collection starts only where the outlet has room, as live play's
    //  villager waits at a full crate, and its landing is kept as the
    //  second its station frees, so a span cut anywhere lands it at one
    //  second.
    if (underWay && readLandingRoom() > 0) {
        if (isOrigin || stationFreeSeconds <= fromSeconds) {
            const collectSeconds = Math.max(
                labourFromSeconds,
                underWay.readySeconds,
                trip && tripFromSeconds !== null
                    ? tripFromSeconds + trip.seconds
                    : 0,
                isOrigin ? 0 : fromSeconds,
            );
            const placed = placeCollection(underWay, collectSeconds);
            underWaySeconds = placed.landSeconds;
            const besideSeconds =
                isOrigin && inParts ? cursor?.claimAtSeconds : null;
            labourFromSeconds = Math.max(
                labourFromSeconds,
                placed.labourEndSeconds,
            );
            //  A collection that waits for a shift holds the round too.
            const isInShift =
                findWorkSecond(hours, collectSeconds) === collectSeconds;
            if (besideSeconds != null && isInShift) {
                const collectedSeconds = labourFromSeconds;
                labourFromSeconds = Math.min(besideSeconds, collectedSeconds);
                if (!readRate())
                    labourFromSeconds = Math.max(
                        collectedSeconds,
                        underWay.nextFromSeconds,
                    );
            }
            stationFreeSeconds = Math.max(
                stationFreeSeconds,
                placed.landSeconds,
            );
        } else underWaySeconds = stationFreeSeconds;
    }
    /** Lands the batch of its villager's own, its station emptied, what
     *  its outlet has no room for carried in its villager's bag, as live
     *  play's villager stacks what fits. An outlet with no room leaves it
     *  on its station for a later settle or live play. */
    const landUnderWay = () => {
        underWaySeconds = null;
        const item = kind.goods[0];
        if (!item || readLandingRoom() <= 0) return;
        kind.takeUnderWay?.(step, land, {
            isTripTaken: tripFromSeconds !== null,
        });
        const rest = underWayUnits - stack(item, underWayUnits);
        if (rest > 0) land.addBagGoods(step, job, { item, count: rest });
        //  An outlet the batch fills stops the round under way, which
        //  starts whole again once room frees, as live play's villager
        //  serves her crate first.
        if (readRoom() > 0 || !pending) return;
        pending = null;
        landedUnits = 0;
        claimAtSeconds = null;
        isNextIdle = false;
        handBack(next);
        next = null;
    };
    /** Leaves `batch` in its station where the part it waits on is in by
     *  the span's end, as `JobKind.leaveUnderWay` writes it, and lands the
     *  parts before it less what landed already, as live play stacks each
     *  bake of a round in turn. A batch landed whole waits on its last
     *  part. Whether it left it. */
    const leaveWaitedPart = (batch: PendingBatch) => {
        const landings = batch.rate.landings ?? [];
        if (!land.isStanding) return false;
        const partIndex =
            batch.units === null ? landings.length - 1 : batch.partIndex;
        const item = kind.goods[0];
        if (!item) return false;
        //  The parts before it that have yet to land: each by the span's
        //  end, and with room left after it, since a part that fills the
        //  outlet stops the round, as a run in parts stops it.
        let earlier = -landedUnits;
        for (let index = 0; index < partIndex; index++) {
            earlier += landings[index]?.units ?? 0;
            if (earlier <= 0) continue;
            if ((batch.parts?.[index]?.landSeconds ?? Infinity) > skipped)
                return false;
            if (readRoom() - earlier <= 0) return false;
        }
        const placed = batch.parts?.[partIndex] ?? batch;
        const isLeft = kind.leaveUnderWay?.(step, land, {
            claimed: batch.claimed ?? {},
            units:
                landings[partIndex]?.units ?? batch.rate.batchGoods[item] ?? 0,
            readyInSeconds: placed.readyAtSeconds - skipped,
            landInSeconds: placed.landSeconds - skipped,
            putInSeconds:
                placed.readyAtSeconds - batch.rate.readySeconds - skipped,
            isInParts: inParts,
            stack: stackReserved,
        });
        if (!isLeft) return false;
        const rest = earlier - stack(item, Math.max(0, earlier));
        if (rest > 0) land.addBagGoods(step, job, { item, count: rest });
        landedUnits = 0;
        //  The round's harvest is done by its first part, as `markWorked`
        //  counts it, so its plots stand worked from the span's end.
        const units = countStationUnits(batch.rate, kind.goods);
        if (units > 0) worked = { atSeconds: skipped, units };
        return true;
    };
    /** Leaves the goods of `batch`'s parts from `partIndex` on where live
     *  play takes the round up, as `JobKind.leaveRoundGoods` leaves them:
     *  a round claims nothing, so handing its claim back would start it
     *  again. Only a run in parts does, as a return ends: a night lands a
     *  round whole. A round with no part in yet leaves none until a round
     *  before it has worked the stations, since its crop may stand on them
     *  as the player left it. */
    const leaveRoundGoods = (batch: PendingBatch, partIndex: number) => {
        const { landings } = batch.rate;
        const placed = batch.parts?.[partIndex];
        if (!inParts || !land.isStanding || !landings || !placed) return;
        if (partIndex === 0 && !worked) return;
        kind.leaveRoundGoods?.(step, land, {
            landings,
            partIndex,
            readyInSeconds: placed.readyAtSeconds - skipped,
        });
    };
    //  The batch a settle before left under way goes on; a run from its
    //  origin starts one; a later settle wakes a job that stood idle or
    //  full where what happened since gives it room or a pace.
    if (cursor?.batch) {
        resume(resumeRate(cursor.batch.rate), cursor.batch.claimed);
        //  A claim due by the settle before ran then: one that kept no
        //  batch found none.
        if (claimAtSeconds !== null && claimAtSeconds <= fromSeconds) {
            claimAtSeconds = null;
            isNextIdle = !pending || !isNextWaiting(pending, readRate());
        }
    } else if (isOrigin) commit(fromSeconds);
    //  A start the settle before scheduled keeps its second: a wake now
    //  would walk again from the cut.
    else if (cursor && cursor.claimAtSeconds !== null)
        claimAtSeconds = cursor.claimAtSeconds;
    else wake(fromSeconds);
    const stepper: JobStepper = {
        readNextSeconds: () =>
            Math.min(
                pending?.landSeconds ?? Infinity,
                claimAtSeconds ?? Infinity,
                underWaySeconds ?? Infinity,
                isCarrying ? carriedFromSeconds : Infinity,
            ),
        landNext: (seconds) => {
            if (isCarrying && carriedFromSeconds <= seconds) {
                isCarrying = false;
                return landCarried(seconds);
            }
            if (underWaySeconds !== null && underWaySeconds <= seconds)
                return landUnderWay();
            const batch = pending;
            if (!batch || batch.landSeconds > seconds) {
                if (claimAtSeconds === null || seconds < claimAtSeconds) return;
                claimAtSeconds = null;
                return batch ? claimNext(batch) : commit(seconds);
            }
            const { rate } = batch;
            if (batch.units !== null) {
                //  Each part lands at its own second, the first ready
                //  first, and the batch moves on once its last has; one
                //  the outlet fills at stops it.
                // ponytail: what the outlet has no room for counts none,
                // where live play's villager carries it: fewer goods,
                // never more.
                const item = kind.goods[0];
                if (item) stack(item, batch.units);
                markWorked(batch);
                let units = 0;
                for (let index = 0; index <= batch.partIndex; index++)
                    units += rate.landings?.[index]?.units ?? 0;
                landedUnits = units;
                const last =
                    batch.partIndex + 1 >= (rate.landings?.length ?? 0);
                if (last) return endBatch(batch);
                //  A part the outlet fills at stops the round, which starts
                //  whole again once room frees: the parts it had no room
                //  for count none.
                if (readRoom() <= 0) {
                    pending = null;
                    landedUnits = 0;
                    claimAtSeconds = null;
                    isNextIdle = false;
                    handBack(next);
                    next = null;
                    return;
                }
                batch.partIndex++;
                if (!placePart(batch)) endBatch(batch);
                return;
            }
            for (const item of kind.goods) {
                const before = credited[item] ?? 0;
                const after = before + (rate.batchGoods[item] ?? 0);
                credited[item] = after;
                //  What a cart's trips landed of the first batch is in
                //  already.
                const units = Math.floor(after) - Math.floor(before);
                const alreadyLanded = Math.min(units, landedUnits);
                landedUnits -= alreadyLanded;
                due[item] = units - alreadyLanded;
            }
            stackBatch();
            //  A batch that spent goods, such as the baker's, keeps what
            //  the crate has no room for in the villager's bag, as live
            //  play does, so the run loses nothing it spent.
            const isSpent = isClaiming(batch.claimed);
            for (const item of kind.goods) {
                const rest = (due[item] ?? 0) - (landed[item] ?? 0);
                if (isSpent && rest > 0)
                    land.addBagGoods(step, job, { item, count: rest });
            }
            endBatch(batch);
        },
        wake,
        finish: ({ isEnd }) => {
            if (!isEnd)
                return {
                    labourFromSeconds,
                    stationFreeSeconds,
                    landedUnits,
                    credited: { ...credited },
                    batch: pending && {
                        rate: keepBatchRate(pending, kind.goods),
                        claimed: { ...pending.claimed },
                    },
                    next: next && {
                        rate: keepRate(next.rate, kind.goods),
                        claimed: { ...next.claimed },
                    },
                    claimAtSeconds: pending ? null : claimAtSeconds,
                    //  A save refuses a key that holds undefined.
                    ...(worked && { worked: { ...worked } }),
                };
            //  Her own batch ready in its station by the span's end, such
            //  as Hazel's bake done in the night, is taken out at the end,
            //  as she would first thing: a player who sleeps past her hours
            //  wakes to its loaves rather than to an empty crate. A return
            //  before she would have come back to it leaves it there.
            const isHeld =
                trip &&
                land.isStanding &&
                underWaySeconds !== null &&
                kind.holdUnderWay?.(step, land, {
                    endSeconds: skipped,
                    isOffHours: findWorkSecond(hours, skipped) > skipped,
                    landSeconds: underWaySeconds,
                    tripFromSeconds,
                });
            if (
                !isHeld &&
                kind.isStackedByLabour &&
                underWay &&
                underWaySeconds !== null &&
                underWay.readySeconds <= skipped
            )
                landUnderWay();
            //  A whole batch ready by the span's end whose landing waits only
            //  for the villager's next shift, such as Hazel's round whose
            //  grind and bake end past 21:00, lands at the end: the night
            //  made it, and handing it back would leave nothing of it, since
            //  its stations are the round's sums, not the land's.
            // ponytail: lands at the end, though live play stacks it before
            // the shift's end or at the next one; writing the round's last
            // bake back into the oven would make it exact.
            if (
                kind.isStackedByLabour &&
                pending?.units === null &&
                isWorking(pending) &&
                pending.readyAtSeconds <= skipped
            ) {
                pending.landSeconds = skipped;
                stepper.landNext(skipped);
            }
            //  A batch in its station by now stays there with what it has
            //  left, as live play's villager left it, rather than handing
            //  its claim back to be started again.
            const last = pending;
            if (last?.claimed) {
                const isLeft = leaveWaitedPart(last);
                const nextPart = last.partIndex + (isLeft ? 1 : 0);
                leaveRoundGoods(last, nextPart);
                if (isLeft) pending = null;
                //  The round after goes on too, its labour under way since
                //  the last round's first part went in.
                const committed = next;
                if (
                    isLeft &&
                    inParts &&
                    committed?.rate.landings &&
                    !last.parts?.[nextPart]
                ) {
                    labourFromSeconds = last.labourEndSeconds;
                    stationFreeSeconds = last.landSeconds;
                    next = null;
                    resume(committed.rate, committed.claimed);
                    if (pending) leaveRoundGoods(pending, 0);
                }
            }
            //  After the end's own landing and a round left in its
            //  station, which work its stations too.
            leaveStations();
            handBack(pending);
            handBack(next);
            kind.endRun?.(step, land);
            //  An outlet full at the span's end, with a pace or none,
            //  stops the job until then, and its batch starts whole again
            //  after the walk back: fewer goods than live play, which
            //  takes up the parts it stopped at, never more.
            if (readRoom() <= 0) {
                landedUnits = 0;
                labourFromSeconds = Math.max(
                    labourFromSeconds,
                    skipped + readReturnSeconds(),
                );
                stationFreeSeconds = Math.max(stationFreeSeconds, skipped);
            }
            return {
                labourFromSeconds,
                stationFreeSeconds,
                landedUnits,
                credited: { ...credited },
                batch: null,
                next: null,
                claimAtSeconds: null,
            };
        },
    };
    return stepper;
}

/** What `runTimeline` takes: the span's seconds, the visits that take
 *  from a crate through it, and the map's land, whose clock the run moves
 *  to each event and whose quay's ships are events of their own. */
interface TimelineOptions {
    seconds: number;
    visits: CrateVisits | undefined;
    land: JobLand;
}

/** The seconds from the run's origin of `land`'s quay's next change after
 *  its clock, and its farm hour, or Infinity for none. */
function readNextShip(land: JobLand) {
    const quay = land.readQuay();
    if (!quay) return { seconds: Infinity, hours: Infinity };
    const hours = readNextShipHours(
        quay,
        readQuayClockAt(land.world, land.readNowHours()),
    );
    return { seconds: land.readRunSeconds(hours), hours };
}

/** Steps `steppers`, `visits` and the quay's ships through `seconds` in
 *  time order: the earliest event first, and at one second a landing,
 *  then a visit, then a ship, with jobs in the table's order, as the loop
 *  says. A load landing at a ship's sail hour still meets the ship's own
 *  check of that hour before it is taken. The land's clock stands at each
 *  event. After each event every job with nothing under way tries to
 *  start. */
export function runTimeline(
    step: AuthoritativeStep,
    steppers: readonly JobStepper[],
    { seconds, visits, land }: TimelineOptions,
) {
    for (;;) {
        let next: JobStepper | undefined;
        let landSeconds = Infinity;
        for (const stepper of steppers) {
            const at = stepper.readNextSeconds();
            if (at < landSeconds) {
                next = stepper;
                landSeconds = at;
            }
        }
        const visitSeconds = visits?.readNextSeconds() ?? Infinity;
        const ship = readNextShip(land);
        const at = Math.min(landSeconds, visitSeconds, ship.seconds);
        if (at > seconds) return;
        //  At a tie a landing runs first, a feeder's before the jobs it
        //  feeds by the table's order, then a visit, then a ship, so a
        //  wake reads the goods that land at its second.
        if (landSeconds <= at) {
            land.moveClock(at);
            next?.landNext(at);
        } else if (visits && visitSeconds <= at) {
            land.moveClock(at);
            visits.serveThrough(at);
        } else {
            land.moveClock(at, ship.hours);
            land.settleShip(step);
        }
        for (const stepper of steppers) stepper.wake(at);
    }
}

/** Runs `job` on `land` from `fromSeconds` through `seconds` by its
 *  rate, alone on its map's timeline with `visits`, as `createJobStepper`
 *  says. Returns where the run stands at the span's end, its batch under
 *  way kept, which a later settle goes on from. Undefined for no span. */
export function advanceJob(
    step: AuthoritativeStep,
    land: JobLand,
    { visits, ...options }: AdvanceJobOptions,
): JobCursor | undefined {
    if (options.seconds <= (options.fromSeconds ?? 0)) {
        //  The map check holds for no span too.
        if (villagerJobs[options.job].map !== land.map)
            createJobStepper(step, land, options);
        return undefined;
    }
    const stepper = createJobStepper(step, land, options);
    runTimeline(step, [stepper], { seconds: options.seconds, visits, land });
    return stepper.finish({ isEnd: false });
}

/** What `resumeJob` takes: whether the job stood, and the goods the
 *  villager carried. */
export interface ResumeJobOptions {
    working: boolean;
    carried: Partial<Record<FarmItem, number>>;
}

/** Gives a villager back the job a save kept, with the goods they
 *  carried. */
export function resumeJob(
    step: AuthoritativeStep,
    villager: Entity,
    { working, carried }: ResumeJobOptions,
) {
    if (working)
        addOrSetTrait(step, villager, JobTrait, {
            blocked: null,
            isClosingTried: false,
        });
    for (const [item, count] of Object.entries(carried))
        if (count && count > 0) addItem(step, villager, { item, count });
}
