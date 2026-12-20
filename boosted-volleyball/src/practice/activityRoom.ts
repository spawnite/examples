import { readLobbyParty } from "../lobby/party";
import {
    advanceActivityCounter,
    CourtKind,
    CourtSwitch,
    setCourtKind,
    isInActiveCourt,
    readActiveCourt,
    readCourtPeople,
    readCourtsInUse,
    moveToSharedCourt,
    runInCourt,
    sharedCourt,
} from "../arena/courts";
import { findFreeCarSpot } from "../arena/arena";
import { CarTrait, facingBlueYaw, resetCar } from "../car/car";
import {
    createQuery,
    destroy,
    DevWorldTrait,
    emitEvent,
    findController,
    isPlayer,
    readControlled,
    readEach,
    removePredictedTarget,
    readFlight,
    readGameSeconds,
    readPlayerId,
    readTickIndex,
    readTickRate,
    readTrait,
    PlayerTrait,
    Role,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { findBall } from "../ball/ball";
import { readLiveHits } from "../ball/liveHits";
import { forgetTouchPlace, readTouchPlace } from "../ball/accepted";
import { clearBots, releaseBotsOverSeats } from "../bots/botDrivers";
import {
    findLobby,
    isKindOpen,
    isUnderLobbyMenu,
    LobbyTrait,
    LobbyView,
} from "../lobby/lobbyRecord";
import { isMatchActive } from "../rules/matchState";
import {
    endMatch,
    isSeatingArrivals,
    seatInLeavingSeat,
    seatOnFiller,
} from "../rules/rally";
import { findSideAt } from "../rules/sides";
import { readAppliedTuning, readTuningRevision } from "../tuning/tuning";
import {
    ActivityEndReason,
    CourseId,
    CourseAction,
    LessonAction,
    LessonId,
    lessonSequence,
    LessonTrait,
    FlightCourseTrait,
    PracticeActivity,
    PracticeActivityTrait,
    PrivateCourtLeftEvent,
    PracticePhase,
    PracticeRepResolvedEvent,
    PracticeSessionTrait,
    RepOutcome,
    RepReason,
    findPracticeActivity,
    readHighestRepEpoch,
    readPracticeActivity,
} from "./activity";
import { isStandingOnPad } from "./courseRun";
import {
    findCourse,
    findNextCourse,
    readCourseSpawn,
    type BuiltCourseId,
} from "./courses";
import { DrillKind } from "./drillKind";
import { readPackIndex, readPackShots } from "./drillShots";
import {
    DrillPace,
    DrillRefusal,
    DrillTrait,
    readDrill,
    resetDrill,
} from "./drills";
import { isPlacementDue } from "./ballSupport";
import { poseLesson, readLessonBallSupport } from "./lessons";
import { BallSupport } from "./ballSupport";
import {
    dismissOnboarding,
    keepLessonClear,
    keepCourseClear,
    Onboarding,
    writePracticeProgress,
} from "./progress";

/** What judges one kind's attempt on a tick: its referee, which reads the
 *  tick's finish, clear, landing or hit and records it. A plugin's setup
 *  gives it, which a room's continue runs again, so a checkpoint needs
 *  none of it. */
type AttemptJudge = (step: AuthoritativeStep, record: Entity) => void;
const judgesByWorld = new WeakMap<World, Map<PracticeActivity, AttemptJudge>>();

/** Gives `activity` on `world` its judge, which `judgeAttempt` alone runs.
 *  Answers what removes it. */
export function judgeAttemptsWith(
    world: World,
    activity: PracticeActivity,
    judge: AttemptJudge,
): () => void {
    let judges = judgesByWorld.get(world);
    if (!judges) judgesByWorld.set(world, (judges = new Map()));
    judges.set(activity, judge);
    return () => judges.delete(activity);
}

/** The attempts judged on a world's latest tick, by rep epoch. Off the
 *  world, since it means nothing past its tick. */
const judgedByWorld = new WeakMap<
    World,
    { tick: number; epochs: Set<number> }
>();

/** The attempts judged on `step`'s tick, empty at each new tick. */
function readJudged(step: AuthoritativeStep) {
    const tick = readTickIndex(step.tick);
    let judged = judgedByWorld.get(step.world);
    if (!judged || judged.tick !== tick) {
        judged = { tick, epochs: new Set() };
        judgedByWorld.set(step.world, judged);
    }
    return judged.epochs;
}

/** The attempt each practice record held when it was last judged or
 *  ended, by world: an attempt that rose past it by any way but
 *  `advanceRepEpoch` ended unjudged. */
const seenByWorld = new WeakMap<World, Map<Entity, number>>();
/** The worlds that logged an unjudged end, once each. */
const loggedUnjudged = new WeakSet<World>();

/** Notes `record`'s attempt as seen, and stops an attempt that ended past
 *  `advanceRepEpoch`, whose last tick no referee read: in development it
 *  throws, and a deployed room logs it once and goes on. */
function noteAttempt(step: AuthoritativeStep, record: Entity) {
    const activity = record.get(PracticeActivityTrait);
    if (!activity) return;
    let seen = seenByWorld.get(step.world);
    if (!seen) seenByWorld.set(step.world, (seen = new Map()));
    const last = seen.get(record);
    seen.set(record, activity.repEpoch);
    //  A new activity takes its first attempt through `advanceRepEpoch`
    //  too, so a rise with the activity's identity changed is no excuse.
    if (last === undefined || activity.repEpoch <= last) return;
    const message = `Practice attempt ${last} ended as attempt ${activity.repEpoch} began without advanceRepEpoch, so no referee read its last tick: end an attempt only through advanceRepEpoch, or leaveActivity for a close.`;
    if (step.world.has(DevWorldTrait)) throw new Error(message);
    if (loggedUnjudged.has(step.world)) return;
    loggedUnjudged.add(step.world);
    console.error(message);
}

/** Judges `record`'s attempt on this tick, once: its kind's referee reads
 *  the tick and records what it finds. Each referee's pass calls it, and so
 *  does `advanceRepEpoch`, the one end of every attempt, so whichever comes
 *  first in a tick judges and the rest find it judged. */
export function judgeAttempt(step: AuthoritativeStep, record: Entity) {
    noteAttempt(step, record);
    const activity = record.get(PracticeActivityTrait);
    if (!activity) return;
    const judged = readJudged(step);
    if (judged.has(activity.repEpoch)) return;
    //  Marked before the referee runs, since a referee's own restart ends
    //  the attempt it judges.
    judged.add(activity.repEpoch);
    judgesByWorld.get(step.world)?.get(activity.activity)?.(step, record);
}

/** Judges the active court's attempt on this tick, as `judgeAttempt`
 *  does: for a write that moves the ball or the car but keeps the attempt,
 *  such as a respawned ball. */
export function judgeActiveAttempt(step: AuthoritativeStep) {
    const record = findPracticeActivity(step.world);
    if (record) judgeAttempt(step, record);
}

/** Ends `record`'s attempt and starts the next, the one end of every
 *  attempt: a close, a replacement, a retry, a feed and a relaunch alike.
 *  The outgoing attempt is judged on this tick first, and the incoming one
 *  is judged from the next tick, as a Retry is. Answers the new
 *  generation, one monotonic count mirrored onto the page's views. */
export function advanceRepEpoch(
    step: AuthoritativeStep,
    record: Entity,
): number {
    judgeAttempt(step, record);
    // Event readers in later systems can still see the outgoing hit this tick.
    // Retire its stamp before installing the incoming rep.
    const ball = findBall(step.world);
    if (ball) forgetTouchPlace(step, ball);
    //  One count across the room's courts, so a command carrying an epoch
    //  from one court never matches another's.
    const repEpoch = readHighestRepEpoch(step.world) + 1;
    readJudged(step).add(repEpoch);
    //  The epoch installed here is the one a later write must not pass.
    let seen = seenByWorld.get(step.world);
    if (!seen) seenByWorld.set(step.world, (seen = new Map()));
    seen.set(record, repEpoch);
    setTrait(step, record, PracticeActivityTrait, { repEpoch });
    setTrait(step, record, DrillTrait, { repEpoch });
    setTrait(step, record, LessonTrait, { repEpoch });
    setTrait(step, record, FlightCourseTrait, { repEpoch });
    const session = record.get(PracticeSessionTrait);
    if (session)
        setTrait(step, record, PracticeSessionTrait, {
            ...session,
            terminalEpoch: -1,
            terminalOutcome: RepOutcome.None,
            heldShotEpoch: -1,
            milestoneReasons: [],
            hitSide: null,
            hitPlayerId: "",
            hitSpeed: null,
            tuningRevision: readTuningRevision(step.world).revision,
        });
    return repEpoch;
}

interface ActivityChange {
    activity: PracticeActivity;
    endReason: ActivityEndReason;
}

/** Sets `record`'s activity, with a fresh identity when its kind changes,
 *  so a command sent for the activity before is refused. */
export function setPracticeActivity(
    step: AuthoritativeStep,
    record: Entity,
    change: ActivityChange,
) {
    const before = record.get(PracticeActivityTrait)?.activity;
    setTrait(step, record, PracticeActivityTrait, change);
    if (before === change.activity) return;
    advanceActivityId(step, record);
    setCourtKind(step, readCourtKind(change.activity));
}

/** The kind of court an activity makes a private court. */
function readCourtKind(activity: PracticeActivity): CourtKind {
    switch (activity) {
        case PracticeActivity.Lesson:
            return CourtKind.Lesson;
        case PracticeActivity.FlightCourse:
            return CourtKind.FlightCourse;
        default:
            return CourtKind.Drill;
    }
}

/** Gives `record` the room's next activity id, so a command stamped with
 *  an earlier one is refused. */
export function advanceActivityId(step: AuthoritativeStep, record: Entity) {
    const activityId = advanceActivityCounter(step);
    setTrait(step, record, PracticeActivityTrait, { activityId });
    return activityId;
}

/** Readies a private court's record for a new occupant: the activity
 *  open on free play with nobody's session, under a fresh identity. */
export function readyCourtRecord(step: AuthoritativeStep, record: Entity) {
    setPracticeActivity(step, record, {
        activity: PracticeActivity.Open,
        endReason: ActivityEndReason.None,
    });
    writeSession(step, { record, change: { player: null } });
    //  The last occupant's notes go with them; the rep epoch stays, so a
    //  press from that occupant's visit stays stale.
    setTrait(step, record, DrillTrait, {
        drill: DrillKind.FreePlay,
        shotIndex: 0,
        isMirrored: false,
        hasOwnSpawn: false,
        pace: DrillPace.Easy,
        appliedFeedId: "",
        lastFeedBlock: null,
        resets: 0,
        resetBy: "",
        resetByName: "",
        resetAtSeconds: 0,
    });
    advanceActivityId(step, record);
}

/** The shot under way as a rep's `shotId`: its pack entry's id and the
 *  Dig's pace, such as "dig:wide:mirror:easy". */
export function readShotId(record: Entity) {
    const drill = record.get(DrillTrait);
    if (!drill) return "";
    const entry = readPackShots(drill.drill)[readPackIndex(drill.drill, drill)];
    return entry ? `${entry.id}:${drill.pace}` : "";
}

const lessonIds = lessonSequence;

/** Seconds a miss's line shows before the room puts the player back at the
 *  start: long enough to see the try end. The page keeps the line up
 *  through the next try, so nobody waits to read it. */
const missSeconds = 1;
/** Seconds a part of a step done shows before the step's next part. */
const milestoneSeconds = 1.6;

const practicePlayers = createQuery(PlayerTrait);

export function isSolo(world: World) {
    let people = 0;
    readEach(world, practicePlayers, ([player], entity) => {
        if (player.role !== Role.Bot && isInActiveCourt(world, entity))
            people++;
    });
    return people === 1;
}

export function readActivityOwner(record: Entity) {
    const player = record.get(PracticeSessionTrait)?.player;
    return isPlayer(player) ? player : null;
}

export function enterPractice(step: AuthoritativeStep) {
    //  A practice court of a player's own leaves the shared court's view.
    if (readActiveCourt(step.world) !== sharedCourt) return;
    const lobby = findLobby(step.world);
    if (lobby) setTrait(step, lobby, LobbyTrait, { view: LobbyView.Practice });
}

/** Takes the shared court's party from Practice back to the lobby's menu,
 *  where the Practice page stands, so a lesson or a course that ends never
 *  leaves its player in free play. The lobby parks the cars on its next
 *  step, since nothing is parked yet. */
function leavePractice(step: AuthoritativeStep) {
    if (readActiveCourt(step.world) !== sharedCourt) return;
    const lobby = findLobby(step.world);
    if (lobby?.get(LobbyTrait)?.view === LobbyView.Practice)
        setTrait(step, lobby, LobbyTrait, {
            view: LobbyView.Menu,
            parkedFor: "",
        });
}

interface ActivityExit {
    record: Entity;
    reason: ActivityEndReason;
}

/** Ends `record`'s activity for `reason`: the one function every close
 *  goes through, a found match, a private setup, a leave, a party change
 *  and a rebuild alike. Its attempt ends first, judged on this tick. A
 *  lesson or a course that ends by an Exit, its finish or a rebuild takes
 *  the party back to the menu, and one a friend's arrival or a search ends
 *  leaves them on the court. */
export function leaveActivity(
    step: AuthoritativeStep,
    { record, reason }: ActivityExit,
) {
    advanceRepEpoch(step, record);
    const activity = record.get(PracticeActivityTrait)?.activity;
    const owner = readActivityOwner(record);
    if (activity === PracticeActivity.Lesson) {
        endMatch(step);
        if (owner) dismissOnboarding(step, owner);
    }
    clearBots(step);
    setPracticeActivity(step, record, {
        activity: PracticeActivity.Open,
        endReason: reason,
    });
    //  A drill's forced end keeps the activity open, so its identity rises
    //  here: a press sent for the drill never lands on what replaced it.
    if (activity === PracticeActivity.Open) advanceActivityId(step, record);
    writeSession(step, { record, change: { player: null } });
    //  The course flies outside the cage: its car is back on the court in
    //  the same tick, before the court's walls hold a car outside them.
    if (activity === PracticeActivity.FlightCourse && owner)
        placeOnCourt(step, owner);
    if (reason !== ActivityEndReason.Exit)
        setTrait(step, record, DrillTrait, {
            drill: DrillKind.FreePlay,
            shotIndex: 0,
            isMirrored: false,
        });
    if (reason === ActivityEndReason.Exit && activity !== PracticeActivity.Open)
        leavePractice(step);
    // The course removed the ball; keepBall restores it on the next tick.
    if (findBall(step.world)) resetDrill(step, record);
    else {
        advanceRepEpoch(step, record);
        setTrait(step, record, DrillTrait, { arenaVersion: -1 });
    }
}

/** Ends the active court's attempt for `reason` where its people stay, as
 *  the menu and a private setup do on the shared court: a lesson's or a
 *  course's with its activity, an open drill's rep alone. Either is judged
 *  on this tick first. */
export function endActiveAttempt(
    step: AuthoritativeStep,
    reason: ActivityEndReason,
) {
    const record = findPracticeActivity(step.world);
    if (!record) return;
    if (record.get(PracticeActivityTrait)?.activity === PracticeActivity.Open)
        advanceRepEpoch(step, record);
    else leaveActivity(step, { record, reason });
}

/** How a private court closes: `leaving` names a player leaving the
 *  room, whose car goes with them rather than to the shared court. */
interface CourtClosing {
    leaving?: Entity;
}

/** Takes every person on the active practice court back to the shared
 *  court, on the room, each car set down free of the others there, and
 *  sends the court's bots home. The court's own entities go at the end of
 *  the tick, as no player is on it. */
export function returnToSharedCourt(
    step: AuthoritativeStep,
    reason = ActivityEndReason.Exit,
    { leaving }: CourtClosing = {},
) {
    if (readActiveCourt(step.world) === sharedCourt) return;
    //  The court's attempt ends, judged on this tick, before its ball and
    //  its cars go: an open drill's landing on the tick counts.
    const record = findPracticeActivity(step.world);
    if (record) advanceRepEpoch(step, record);
    //  A lesson's referee on this court lets its cars go, and the court's
    //  ball goes, so nothing of it steps while nobody is on it.
    endMatch(step);
    clearBots(step);
    const ball = findBall(step.world);
    if (ball) {
        for (const player of readCourtPeople(step.world)) {
            const [car] = readControlled(step.world, player, CarTrait);
            if (car) removePredictedTarget(step, ball, { source: car });
        }
        destroy(step, ball);
    }
    const tuning = readAppliedTuning(step.world);
    for (const player of readCourtPeople(step.world)) {
        //  A player leaving the room takes their car with them.
        if (player === leaving) continue;
        const [car] = readControlled(step.world, player, CarTrait);
        moveToSharedCourt(step, { player, car });
        emitEvent(
            step,
            PrivateCourtLeftEvent,
            { reason },
            { entity: player, to: player },
        );
        if (!car) continue;
        runInCourt(step.world, sharedCourt, () => {
            //  A match there seats the returning person on a filler's car,
            //  as it seats a joiner, so the court's cars stay its seats.
            if (isSeatingArrivals(step.world) && seatOnFiller(step, player))
                return;
            //  The bot on the highest seat gives the returning person its
            //  place, and in a match its seat in the same step, before the
            //  match's refill reads the seats. The car then stands where
            //  that bot's car stood, on its seat's half.
            const ignoring = releaseBotsOverSeats(step);
            const from = seatInLeavingSeat(step, player, ignoring)?.get(
                TransformTrait,
            )?.position;
            const spot = findFreeCarSpot(
                step.world,
                from
                    ? { x: from.x, z: from.z }
                    : { x: tuning.practiceSpawnX, z: tuning.practiceSpawnZ },
                { moving: car, ignoring },
            );
            resetCar(step, car, {
                ...spot,
                yaw: spot.x < 0 ? facingBlueYaw : -facingBlueYaw,
            });
        });
    }
    //  The menu parks its cars again, the returned one among them.
    const lobby = findLobby(step.world);
    if (lobby) setTrait(step, lobby, LobbyTrait, { parkedFor: "" });
}

/** Ends every practice court's activity for `reason` and takes its people
 *  back to the shared court: a private match or a found match needs the
 *  whole party there. */
export function endPracticeCourts(
    step: AuthoritativeStep,
    reason: ActivityEndReason,
) {
    for (const court of readCourtsInUse(step.world))
        if (court !== sharedCourt)
            runInCourt(step.world, court, () => endPracticeCourt(step, reason));
}

/** Ends the active practice court's activity for `reason` and takes its
 *  people back to the shared court. Twice in a tick is once. */
export function endPracticeCourt(
    step: AuthoritativeStep,
    reason: ActivityEndReason,
    closing: CourtClosing = {},
) {
    if (readActiveCourt(step.world) === sharedCourt) return;
    const record = findPracticeActivity(step.world);
    if (
        record &&
        record.get(PracticeActivityTrait)?.activity !== PracticeActivity.Open
    )
        leaveActivity(step, { record, reason });
    returnToSharedCourt(step, reason, closing);
}

/** Puts `player`'s car at rest on the drill's spawn. */
function placeOnCourt(step: AuthoritativeStep, player: PlayerEntity) {
    const [car] = readControlled(step.world, player, CarTrait);
    if (!car) return;
    const { spawnX: x, spawnZ: z, spawnYaw: yaw } = readDrill(step.world);
    resetCar(step, car, { x, z, yaw });
}

interface LessonEntry {
    record: Entity;
    player: PlayerEntity;
    lessonId: LessonId;
}

export function startLesson(
    step: AuthoritativeStep,
    { record, player, lessonId }: LessonEntry,
) {
    //  The attempt the lesson replaces is judged as what it was, before
    //  the lesson takes the court's record.
    judgeActiveAttempt(step);
    clearBots(step);
    enterPractice(step);
    setPracticeActivity(step, record, {
        activity: PracticeActivity.Lesson,
        endReason: ActivityEndReason.None,
    });
    const entryEpoch = beginLessonRep(step, {
        record,
        player,
        lessonId,
        attempt: 1,
    });
    writeSession(step, { record, change: { player, entryEpoch } });
}

/** Keep the entry across steps so an Exit sent before the move still leaves. */
export function switchLesson(
    step: AuthoritativeStep,
    { record, lessonId }: { record: Entity; lessonId: LessonId },
) {
    beginLessonRep(step, {
        record,
        player: readActivityOwner(record),
        lessonId,
        attempt: 1,
    });
}

interface LessonRepStart {
    record: Entity;
    player: PlayerEntity | null;
    lessonId: LessonId;
    attempt: number;
    /** The step's parts done already, 0 by default: a drive's rings taken,
     *  or the flip on open sand. */
    beat?: number;
}

/** Starts a running rep of `lessonId`: the car and the ball on their
 *  start, and the rep judged from this tick. Nothing waits on a card, so
 *  the car is never held between reps. Gives the rep's epoch. */
function beginLessonRep(
    step: AuthoritativeStep,
    { record, player, lessonId, attempt, beat = 0 }: LessonRepStart,
) {
    //  Kai plays the set alone: a move to another step sends it home, and
    //  a retry keeps it.
    const isPartnerLeft =
        record.get(LessonTrait)?.lessonId === LessonId.Set &&
        lessonId !== LessonId.Set;
    if (endMatch(step) || isPartnerLeft) clearBots(step);
    readLessonResults(step.world).delete(record);
    const repEpoch = advanceRepEpoch(step, record);
    poseLesson(step, { player, lessonId, repEpoch, beat });
    setTrait(step, record, DrillTrait, {
        appliedFeedId: `lesson:${lessonId}:${attempt}`,
    });
    setTrait(step, record, LessonTrait, {
        lessonId,
        phase: PracticePhase.Running,
        attempt,
        repEpoch,
        outcome: RepOutcome.None,
        reason: RepReason.None,
        beat,
        endsAtTick: null,
    });
    return repEpoch;
}

interface CourseEntry {
    record: Entity;
    player: PlayerEntity;
    /** A built circuit: the room refuses any other before it gets here. */
    courseId: BuiltCourseId;
    /** Whether the circuit runs on from the one before as the same visit,
     *  as the next circuit after a result does, so a Leave pressed on that
     *  result still leaves. */
    isRunOn?: boolean;
}

export function startFlightCourse(
    step: AuthoritativeStep,
    { record, player, courseId, isRunOn = false }: CourseEntry,
) {
    clearBots(step);
    enterPractice(step);
    //  The attempt before ends first, while its ball still flies.
    const repEpoch = advanceRepEpoch(step, record);
    const ball = findBall(step.world);
    if (ball) destroy(step, ball);
    setPracticeActivity(step, record, {
        activity: PracticeActivity.FlightCourse,
        endReason: ActivityEndReason.None,
    });
    if (!isRunOn)
        writeSession(step, {
            record,
            change: { player, entryEpoch: repEpoch },
        });
    setTrait(step, record, DrillTrait, { appliedFeedId: "" });
    //  It runs at once, its clock waiting for the first input.
    setTrait(step, record, FlightCourseTrait, {
        courseId,
        phase: PracticePhase.Running,
        repEpoch,
        gateIndex: 0,
        startTick: null,
        finishTick: null,
        retries: 0,
    });
    placeCourseCar(step, { player, courseId, isKeptOnPad: true });
}

/** The most a car may still move on a pad and start from where it stands,
 *  metres a second. */
const settledSpeed = 1;

interface CourseCarPlacement {
    player: PlayerEntity;
    courseId: CourseId;
    /** Whether a car already settled on the start pad stays where it is,
     *  as a circuit begun from where the last one landed does. */
    isKeptOnPad: boolean;
}

/** Puts `player`'s car at rest on the circuit's start pad, the bars full,
 *  unless it already stands settled there and may stay. */
function placeCourseCar(
    step: AuthoritativeStep,
    { player, courseId, isKeptOnPad }: CourseCarPlacement,
) {
    const layout = findCourse(courseId);
    const [car] = readControlled(step.world, player, CarTrait);
    const state = car?.get(CarTrait);
    if (!layout || !car || !state) return;
    if (
        isKeptOnPad &&
        state.isGrounded &&
        state.velocity.length() < settledSpeed &&
        isStandingOnPad(layout.startPad, state.centre)
    )
        return;
    resetCar(step, car, readCourseSpawn(layout));
}

/** Starts the running circuit again from its start pad: the car at rest
 *  there with the bars full, no ring passed, and the clock waiting for the
 *  first input. A Retry and the sand's restart both count a retry. */
export function restartFlightCourse(step: AuthoritativeStep, record: Entity) {
    const course = record.get(FlightCourseTrait);
    const owner = readActivityOwner(record);
    if (!course) return;
    const repEpoch = advanceRepEpoch(step, record);
    setTrait(step, record, FlightCourseTrait, {
        phase: PracticePhase.Running,
        repEpoch,
        gateIndex: 0,
        startTick: null,
        finishTick: null,
        retries: course.retries + 1,
    });
    if (owner)
        placeCourseCar(step, {
            player: owner,
            courseId: course.courseId,
            isKeptOnPad: false,
        });
}

/** Sets the car down on the circuit's start pad again, the circuit's phase
 *  and count kept: a rebuilt arena set it down facing the net. */
export function placeCourseCarAgain(step: AuthoritativeStep, record: Entity) {
    const course = record.get(FlightCourseTrait);
    const owner = readActivityOwner(record);
    if (!course || !owner) return;
    placeCourseCar(step, {
        player: owner,
        courseId: course.courseId,
        isKeptOnPad: false,
    });
}

/** Sets the car down on the finished circuit's end deck again, where a
 *  rebuilt arena set it down on the court: where the next circuit starts,
 *  or the deck's middle after the last, facing as the circuit began. */
export function placeCourseCarOnEnd(step: AuthoritativeStep, record: Entity) {
    const course = record.get(FlightCourseTrait);
    const owner = readActivityOwner(record);
    const layout = course ? findCourse(course.courseId) : null;
    const [car] = owner ? readControlled(step.world, owner, CarTrait) : [];
    if (!course || !layout || !car) return;
    const next = findNextCourse(course.courseId);
    const nextLayout = next ? findCourse(next) : null;
    const [x, y, z] = layout.endPad.center;
    resetCar(
        step,
        car,
        nextLayout
            ? readCourseSpawn(nextLayout)
            : { x, y, z, yaw: layout.startPad.yaw },
    );
}

type SessionChange = Partial<TraitRecord<typeof PracticeSessionTrait>>;

interface SessionWrite {
    record: Entity;
    change: SessionChange;
}

/** Writes `change` into `record`'s session, the authority's own. */
export function writeSession(
    step: AuthoritativeStep,
    { record, change }: SessionWrite,
) {
    const session = record.get(PracticeSessionTrait);
    if (session)
        setTrait(step, record, PracticeSessionTrait, {
            ...session,
            ...change,
            milestoneReasons: [
                ...(change.milestoneReasons ?? session.milestoneReasons),
            ],
        });
}

interface LessonPress {
    record: Entity;
    action: LessonAction;
}

export function takeLessonAction(
    step: AuthoritativeStep,
    { record, action }: LessonPress,
): DrillRefusal | null {
    const lesson = record.get(LessonTrait);
    if (
        !lesson ||
        record.get(PracticeActivityTrait)?.activity !== PracticeActivity.Lesson
    )
        return DrillRefusal.NotOpen;
    if (action === LessonAction.Exit) {
        leaveActivity(step, { record, reason: ActivityEndReason.Exit });
        return null;
    }
    if (lesson.endsAtTick !== null) return DrillRefusal.NotOpen;
    if (action === LessonAction.Retry) {
        //  A court reaches no lesson its switch keeps off.
        if (!isKindOpen(step.world, CourtSwitch.Lesson))
            return DrillRefusal.NotOpen;
        beginLessonRep(step, {
            record,
            player: readActivityOwner(record),
            lessonId: lesson.lessonId,
            attempt: lesson.attempt + 1,
            beat: readKeptBeat(lesson),
        });
        return null;
    }
    const next = lessonIds[lessonIds.indexOf(lesson.lessonId) + 1];
    if (next && !isKindOpen(step.world, CourtSwitch.Lesson))
        return DrillRefusal.NotOpen;
    moveOnFromLesson(step, { record, lessonId: lesson.lessonId });
    return null;
}

/** The parts of `lesson`'s step a retry keeps: the rings taken and the
 *  flip on open sand. A set is made again from its start. */
function readKeptBeat({
    lessonId,
    beat,
}: Pick<TraitRecord<typeof LessonTrait>, "lessonId" | "beat">) {
    return lessonId === LessonId.Set ? 0 : beat;
}

/** After the last step, hold the court for the player's next choice. */
function moveOnFromLesson(
    step: AuthoritativeStep,
    { record, lessonId }: { record: Entity; lessonId: LessonId },
) {
    const next = lessonIds.indexOf(lessonId) + 1;
    if (next >= lessonIds.length) {
        const owner = readActivityOwner(record);
        if (owner)
            writePracticeProgress(step, {
                player: owner,
                change: { onboarding: Onboarding.Done },
            });
        setTrait(step, record, LessonTrait, {
            phase: PracticePhase.Result,
            endsAtTick: readTickIndex(step.tick),
        });
        return;
    }
    beginLessonRep(step, {
        record,
        player: readActivityOwner(record),
        lessonId: lessonIds[next],
        attempt: 1,
    });
}

/** When each court's lesson rep showed its result, by the court's
 *  record, kept beside the world since the lesson's records froze before
 *  the timer.
 *  ponytail: a room restored from its checkpoint during a result starts
 *  the beat again from the restore. */
const lessonResults = new WeakMap<World, Map<Entity, number>>();

function readLessonResults(world: World) {
    let shown = lessonResults.get(world);
    if (!shown) lessonResults.set(world, (shown = new Map()));
    return shown;
}

/** After a rep's result has shown for its beat, the room moves on by
 *  itself: the next exercise after a clear, the step's next part after a
 *  part done, the same start after a miss, and the finish card after the
 *  last clear. A court whose switch keeps the next lesson off ends the
 *  lesson there. */
export function advanceLessonResult(step: AuthoritativeStep, record: Entity) {
    const lesson = record.get(LessonTrait);
    if (
        lesson?.phase !== PracticePhase.Result ||
        lesson.endsAtTick !== null ||
        record.get(PracticeActivityTrait)?.activity !== PracticeActivity.Lesson
    )
        return;
    const now = readGameSeconds(step);
    const shown = readLessonResults(step.world);
    const shownAt = shown.get(record) ?? now;
    shown.set(record, shownAt);
    //  On every tick of the result, as it watches the ball.
    const support = readLessonBallSupport(step);
    const tuning = readAppliedTuning(step.world);
    const isClear = lesson.outcome === RepOutcome.Clear;
    const isLast = lessonIds.indexOf(lesson.lessonId) === lessonIds.length - 1;
    const isMilestone = lesson.outcome === RepOutcome.Milestone;
    const isMiss = lesson.outcome === RepOutcome.Miss;
    const beat = isMilestone
        ? milestoneSeconds
        : isMiss
          ? missSeconds
          : isLast
            ? tuning.lessonFinishSeconds
            : tuning.lessonResultSeconds;
    //  The placement moves the ball, so a ball still in the air, such as a
    //  clean set's or one the player hit again, comes down first. A miss is
    //  over: a ball bumped after it holds nobody up.
    if (
        !isPlacementDue({
            isResult: true,
            shownSeconds: now - shownAt,
            beatSeconds: beat,
            tickSeconds: 1 / readTickRate(step.world),
            support: isMiss ? BallSupport.Held : support,
        })
    )
        return;
    if (isMilestone) {
        beginLessonRep(step, {
            record,
            player: readActivityOwner(record),
            lessonId: lesson.lessonId,
            attempt: 1,
            beat: lesson.beat + 1,
        });
        return;
    }
    const action = isClear ? LessonAction.Skip : LessonAction.Retry;
    if (takeLessonAction(step, { record, action }) === DrillRefusal.NotOpen)
        takeLessonAction(step, { record, action: LessonAction.Exit });
}

interface CoursePress {
    record: Entity;
    action: CourseAction;
}

export function takeCourseAction(
    step: AuthoritativeStep,
    { record, action }: CoursePress,
): DrillRefusal | null {
    const course = record.get(FlightCourseTrait);
    if (
        !course ||
        record.get(PracticeActivityTrait)?.activity !==
            PracticeActivity.FlightCourse
    )
        return DrillRefusal.NotOpen;
    if (action === CourseAction.Exit) {
        leaveActivity(step, { record, reason: ActivityEndReason.Exit });
        return null;
    }
    restartFlightCourse(step, record);
    return null;
}

export interface RepResolution {
    expectedEpoch: number;
    outcome: RepOutcome;
    reason: RepReason;
}

/** Emits the result for the room's current rep. Terminal results are
 * idempotent even if the landed ball keeps moving. */
interface PracticeResult {
    record: Entity;
    resolution: RepResolution;
    playerId: string;
}

function emitPracticeResult(
    step: AuthoritativeStep,
    { record, resolution, playerId }: PracticeResult,
) {
    const activity = record.get(PracticeActivityTrait);
    const drill = record.get(DrillTrait);
    const session = record.get(PracticeSessionTrait);
    if (
        !activity ||
        !drill ||
        !session ||
        activity.repEpoch !== resolution.expectedEpoch ||
        session.terminalEpoch === activity.repEpoch ||
        resolution.outcome === RepOutcome.None
    )
        return false;
    const { hitSpeed, tuningRevision } = session;
    const isTerminal = resolution.outcome !== RepOutcome.Milestone;
    if (isTerminal)
        writeSession(step, {
            record,
            change: {
                terminalEpoch: activity.repEpoch,
                terminalOutcome: resolution.outcome,
            },
        });
    else {
        if (session.milestoneReasons.includes(resolution.reason)) return false;
        writeSession(step, {
            record,
            change: {
                milestoneReasons: [
                    ...session.milestoneReasons,
                    resolution.reason,
                ],
            },
        });
    }
    const isLesson = activity.activity === PracticeActivity.Lesson;
    emitEvent(
        step,
        PracticeRepResolvedEvent,
        {
            repEpoch: activity.repEpoch,
            drillId: isLesson ? null : drill.drill,
            lessonId: isLesson
                ? (record.get(LessonTrait)?.lessonId ?? null)
                : null,
            playerId,
            outcome: resolution.outcome,
            reason: resolution.reason,
            isTerminal,
            hitSpeed,
            tuningRevision,
            shotId: drill.appliedFeedId,
        },
        { entity: record },
    );
    return true;
}

/** Only an authority-side exercise can mark the current lesson clear.
 * The exercise's real referee or success test calls this seam. There is
 * deliberately no player command that reports a clear. */
export function resolveLessonRep(
    step: AuthoritativeStep,
    resolution: RepResolution,
): boolean {
    const record = findPracticeActivity(step.world);
    const lesson = record?.get(LessonTrait);
    if (
        !record ||
        !lesson ||
        lesson.phase !== PracticePhase.Running ||
        readPracticeActivity(step.world).activity !== PracticeActivity.Lesson
    )
        return false;
    const player = readActivityOwner(record);
    if (
        !player ||
        !emitPracticeResult(step, {
            record,
            resolution,
            playerId: readPlayerId(player),
        })
    )
        return false;
    if (endMatch(step)) clearBots(step);
    setTrait(step, record, LessonTrait, {
        phase: PracticePhase.Result,
        outcome: resolution.outcome,
        reason: resolution.reason,
    });
    if (resolution.outcome === RepOutcome.Clear) {
        keepLessonClear(step, { player, id: lesson.lessonId });
        if (lesson.lessonId === lessonIds.at(-1))
            writePracticeProgress(step, {
                player,
                change: { onboarding: Onboarding.Done },
            });
    }
    return true;
}

function readPracticeRepPlayer(world: World): string {
    //  The leader speaks for the shared court alone: a private court's
    //  rep is its occupant's.
    const leader = findLobby(world) ? readLobbyParty(world).leader : null;
    if (isPlayer(leader) && isInActiveCourt(world, leader))
        return readPlayerId(leader);
    let playerId = "";
    readEach(world, practicePlayers, ([player], entity) => {
        if (
            !playerId &&
            player.role !== Role.Bot &&
            isPlayer(entity) &&
            isInActiveCourt(world, entity)
        )
            playerId = readPlayerId(entity);
    });
    return playerId;
}

/** The open drill's current terminal landing and real human touches; the
 * drill builder can add its exercise-specific milestone through this seam. */
export function resolveDrillRep(
    step: AuthoritativeStep,
    resolution: RepResolution,
): boolean {
    const record = findPracticeActivity(step.world);
    if (
        !record ||
        readPracticeActivity(step.world).activity !== PracticeActivity.Open
    )
        return false;
    const session = record.get(PracticeSessionTrait);
    const playerId = session?.hitPlayerId || readPracticeRepPlayer(step.world);
    return emitPracticeResult(step, { record, resolution, playerId });
}

export function resolveOpenRep(step: AuthoritativeStep, record: Entity) {
    if (
        readPracticeActivity(step.world).activity !== PracticeActivity.Open ||
        isUnderLobbyMenu(step.world) ||
        isMatchActive(step.world)
    )
        return;
    const drill = record.get(DrillTrait);
    const session = record.get(PracticeSessionTrait);
    const ball = findBall(step.world);
    if (!drill || !session || !ball || session.terminalEpoch === drill.repEpoch)
        return;
    for (const hit of readLiveHits(step, ball)) {
        if (!hit.car) continue;
        const touchX = readTouchPlace(ball, hit.launch);
        if (touchX === null) continue;
        const player = findController(step.world, hit.car);
        if (
            !isPlayer(player) ||
            readTrait(player, PlayerTrait)?.role === Role.Bot
        )
            continue;
        writeSession(step, {
            record,
            change: {
                hitPlayerId: readPlayerId(player),
                hitSpeed: hit.speed,
                hitSide: findSideAt(touchX),
                tuningRevision: hit.tuningRevision,
            },
        });
    }
    const flown = readFlight(step, ball);
    if (!flown || flown.landedAtSeconds === null) return;
    const current = record.get(PracticeSessionTrait);
    if (drill.appliedFeedId === "lit-ball" && !current?.hitPlayerId) return;
    const landing = readFlight(step.world, ball, {
        atSeconds: flown.landedAtSeconds,
    });
    const isReturn =
        !!current?.hitPlayerId &&
        !!landing &&
        current.hitSide !== findSideAt(landing.position.x);
    resolveDrillRep(step, {
        expectedEpoch: drill.repEpoch,
        outcome: isReturn ? RepOutcome.Clear : RepOutcome.Miss,
        reason: RepReason.Landed,
    });
}

/** Marks the course clock on the first real input. Gates and finish
 * validation belong to the course. */
export function beginFlightCourseRun(
    step: AuthoritativeStep,
    expectedEpoch: number,
): boolean {
    const record = findPracticeActivity(step.world);
    const course = record?.get(FlightCourseTrait);
    if (
        !record ||
        !course ||
        course.repEpoch !== expectedEpoch ||
        readPracticeActivity(step.world).activity !==
            PracticeActivity.FlightCourse ||
        course.phase !== PracticePhase.Running ||
        course.startTick !== null
    )
        return false;
    setTrait(step, record, FlightCourseTrait, {
        startTick: readTickIndex(step.tick),
    });
    return true;
}

/** Called by the course's authority only after its final gate and landing. */
export function resolveFlightCourse(
    step: AuthoritativeStep,
    expectedEpoch: number,
): boolean {
    const record = findPracticeActivity(step.world);
    const course = record?.get(FlightCourseTrait);
    if (
        !record ||
        !course ||
        course.repEpoch !== expectedEpoch ||
        readPracticeActivity(step.world).activity !==
            PracticeActivity.FlightCourse ||
        course.phase !== PracticePhase.Running ||
        course.startTick === null
    )
        return false;
    const owner = readActivityOwner(record);
    if (!owner) return false;
    const finishTick = readTickIndex(step.tick);
    setTrait(step, record, FlightCourseTrait, {
        phase: PracticePhase.Result,
        finishTick,
    });
    keepCourseClear(step, {
        player: owner,
        courseId: course.courseId,
        // oxlint-disable-next-line engine/tick-count -- the course contract saves simulated ticks at the fixed 60 Hz rate
        ticks: finishTick - course.startTick,
    });
    return true;
}

/** A new open-practice feed or hold has its own generation. */
export function beginPracticeBallFeed(
    step: AuthoritativeStep,
    feedId?: string,
) {
    const record = findPracticeActivity(step.world);
    if (
        record &&
        readPracticeActivity(step.world).activity === PracticeActivity.Open &&
        !isMatchActive(step.world)
    ) {
        advanceRepEpoch(step, record);
        setTrait(step, record, DrillTrait, {
            appliedFeedId: feedId ?? readShotId(record),
        });
    }
}
