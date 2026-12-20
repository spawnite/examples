import {
    createQuery,
    defineEvent,
    defineTrait,
    Reach,
    readEach,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import type { DrillKind } from "./drillKind";
import { Side } from "../rules/sides";
import { findInActiveCourt } from "../arena/courts";

export enum PracticeActivity {
    Open = "open",
    Lesson = "lesson",
    FlightCourse = "flight-course",
    PrivateMatch = "private-match",
}

export enum LessonId {
    Serve = "serve",
    Receive = "receive",
    Set = "set",
    Flip = "flip",
    Lift = "lift",
    Rally = "rally",
    Drive = "drive",
    Boost = "boost",
    Smash = "smash",
}

/** The steps Learn to play runs, in order: the controls on an open court,
 *  then the ball, and a point to finish on. An id outside it, a step of an
 *  earlier tutorial kept so a save that names it still reads, is refused. */
export const lessonSequence: readonly [LessonId, ...LessonId[]] = [
    LessonId.Drive,
    LessonId.Boost,
    LessonId.Flip,
    LessonId.Lift,
    LessonId.Set,
    LessonId.Smash,
];

/** Whether `lessonId` is one of the steps Learn to play runs. */
export function isLessonInSequence(lessonId: LessonId) {
    return lessonSequence.includes(lessonId);
}

/** What the player asks of a running lesson. A step starts by itself and
 *  moves on by itself after a clear, so nothing readies or advances it. */
export enum LessonAction {
    Retry = "retry",
    Skip = "skip",
    Exit = "exit",
}

export enum CourseAction {
    Retry = "retry",
    Exit = "exit",
}

export enum PracticeBallKind {
    HoldAhead = "hold-ahead",
    FeedToMe = "feed-to-me",
    TossUp = "toss-up",
}

export enum PracticePhase {
    Running = "running",
    Result = "result",
}

export enum RepOutcome {
    None = "none",
    Clear = "clear",
    Miss = "miss",
    Milestone = "milestone",
}

export enum RepReason {
    None = "none",
    Contact = "contact",
    Crossed = "crossed",
    Landed = "landed",
    Set = "set",
    Handoff = "handoff",
    Timeout = "timeout",
    FeedBlocked = "feed-blocked",
    /** A press spent the flip without one that could meet the ball: off the
     *  mark, without the push ahead a flip needs, or a jump off the sand
     *  where the lift should have taken off. */
    Press = "press",
}

export enum ActivityEndReason {
    None = "none",
    Exit = "exit",
    PartyChanged = "party-changed",
    MatchFound = "match-found",
    Searching = "searching",
    /** A private match opened and pulled the player back to the party. */
    PrivateMatch = "private-match",
}

export const PracticeActivityTrait = defineTrait(
    "courtPracticeActivity",
    {
        activity: PracticeActivity.Open,
        /** The activity's identity, which rises when its kind changes. A
         *  practice command stamped with another is refused. */
        activityId: 0,
        repEpoch: 0,
        endReason: ActivityEndReason.None,
    },
    { reach: Reach.Everyone },
);

export const LessonTrait = defineTrait(
    "courtLesson",
    {
        lessonId: LessonId.Drive,
        phase: PracticePhase.Running,
        attempt: 0,
        repEpoch: 0,
        outcome: RepOutcome.None,
        reason: RepReason.None,
        /** How many of the step's parts are done, such as the rings passed,
         *  the flip on open sand or the set before Kai's smash, so the page
         *  shows the next one. */
        beat: 0,
        /** When the last step ended. The page waits for a choice from then on. */
        endsAtTick: null as number | null,
    },
    { reach: Reach.Everyone },
);

/** A circuit's id, which its saved best and stars are kept under. A
 *  route of its own takes an id of its own, so a best is never read on
 *  another route. */
export enum CourseId {
    BayFirstFlight = "bay-first-flight",
    BaySteps = "bay-steps",
    BayLongReach = "bay-long-reach",
    /** Reserved for the whole route, not built. */
    FullFlight = "full-flight",
    /** Round the pier from the wheel's deck, not built yet. */
    BayPierRun = "bay-pier-run",
    /** Along the shore and over the court, not built yet. */
    BayShoreline = "bay-shoreline",
    /** A lap round the map from the beach's deck, not built yet. */
    BayGrandLap = "bay-grand-lap",
}

export interface CourseGate {
    center: readonly [number, number, number];
    normal: readonly [number, number, number];
    /** Clear diameter of the gate opening, in meters. */
    aperture: number;
}

export interface CoursePad {
    center: readonly [number, number, number];
    size: readonly [number, number];
}

export interface CourseStartPad extends CoursePad {
    /** Spawn yaw in radians. */
    yaw: number;
}

export interface FlightCourse {
    id: CourseId;
    startPad: CourseStartPad;
    endPad: CoursePad;
    gates: readonly CourseGate[];
}

/** The decks a circuit stands: the two it runs between, and the next
 *  circuit's end deck, which stands from the start so the player sees
 *  where the course goes on, or null after the last circuit. */
export interface CourseDecks extends Pick<FlightCourse, "startPad" | "endPad"> {
    nextPad?: CoursePad | null;
}

/** A circuit as its referee reads it: its decks and its rings. */
export type CircuitLayout = CourseDecks & Pick<FlightCourse, "gates">;

/** A circuit runs from its start, its clock waiting for the first input,
 *  to its result. */
export type CoursePhase = PracticePhase.Running | PracticePhase.Result;

/** The circuit under way, as `FlightCourseTrait` holds it. */
//  A type, not an interface: a trait's record takes an index signature.
type CourseRecord = {
    courseId: CourseId;
    phase: CoursePhase;
    repEpoch: number;
    gateIndex: number;
    startTick: number | null;
    finishTick: number | null;
    retries: number;
};

const startingCourse: CourseRecord = {
    courseId: CourseId.BayFirstFlight,
    phase: PracticePhase.Running,
    repEpoch: 0,
    gateIndex: 0,
    startTick: null,
    finishTick: null,
    retries: 0,
};

export const FlightCourseTrait = defineTrait(
    "courtFlightCourse",
    startingCourse,
    { reach: Reach.Everyone },
);

const activityRecords = createQuery(PracticeActivityTrait);

export function findPracticeActivity(world: World) {
    return findInActiveCourt(world, activityRecords);
}

const emptyActivity = Object.freeze({
    activity: PracticeActivity.Open,
    activityId: 0,
    repEpoch: 0,
    endReason: ActivityEndReason.None,
});

/** The highest epoch any practice record in the room holds, every court's:
 *  the next rep on any court takes one past it. */
export function readHighestRepEpoch(world: World): number {
    let highest = 0;
    readEach(world, activityRecords, ([record]) => {
        highest = Math.max(highest, record.repEpoch);
    });
    return highest;
}

/** Whether the lesson keeps the court's ball for Kai, the set the player
 *  made on its way to Kai's smash: no hit of the player's own car takes it
 *  back. The room and the player's page read the same record. */
export function isBallKais(world: World) {
    const record = findPracticeActivity(world);
    const lesson = record?.get(LessonTrait);
    return (
        lesson?.lessonId === LessonId.Set &&
        lesson.beat > 0 &&
        lesson.phase === PracticePhase.Running &&
        record?.get(PracticeActivityTrait)?.activity === PracticeActivity.Lesson
    );
}

/** Whether the lesson's ball still waits for the player's own set. A press
 *  too far from it then costs no wait, so the press under the ball that
 *  follows is never lost. The room and the player's page read the same
 *  record. */
export function isLessonSetWaiting(world: World) {
    const record = findPracticeActivity(world);
    const lesson = record?.get(LessonTrait);
    return (
        lesson?.lessonId === LessonId.Set &&
        lesson.beat === 0 &&
        lesson.phase === PracticePhase.Running &&
        record?.get(PracticeActivityTrait)?.activity === PracticeActivity.Lesson
    );
}

export function readPracticeActivity(world: World) {
    return (
        findPracticeActivity(world)?.get(PracticeActivityTrait) ?? emptyActivity
    );
}

/** The stamp a fenced practice command carries: the activity the page
 *  holds. */
export function readActivityStamp(world: World) {
    return { expectedActivityId: readPracticeActivity(world).activityId };
}

// The authority's launch identity and the player who owns a solo activity.
export const PracticeSessionTrait = defineTrait(
    "courtPracticeSession",
    () => ({
        player: null as Entity | null,
        terminalEpoch: -1,
        /** The terminal rep's outcome: a made shot moves a pack on. */
        terminalOutcome: RepOutcome.None,
        /** The epoch whose shot waits, its ball still, for the first
         *  input, or -1. */
        heldShotEpoch: -1,
        /** The epoch the circuit under way was entered or switched to at:
         *  a course's exit sent since then leaves, whatever restarts came
         *  between. */
        entryEpoch: -1,
        milestoneReasons: [] as RepReason[],
        hitSide: null as Side | null,
        hitPlayerId: "",
        hitSpeed: null as number | null,
        tuningRevision: 0,
    }),
    { reach: Reach.Authority, entities: ["player"] },
);

/** A player's practice on their own court ended and returned them to the
 *  shared court, and why: sent to that player alone, on the player's
 *  entity, so the page can say why after the court's own record is out of
 *  its view. */
export const PrivateCourtLeftEvent = defineEvent("courtPrivateCourtLeft", {
    reason: ActivityEndReason.None,
});

/** The room's one practice event stream. A terminal result is emitted at
 * most once for a rep; milestones do not end the rep. */

export const PracticeRepResolvedEvent = defineEvent(
    "courtPracticeRepResolved",
    {
        repEpoch: 0,
        drillId: null as DrillKind | null,
        lessonId: null as LessonId | null,
        playerId: "",
        outcome: RepOutcome.None,
        reason: RepReason.None,
        isTerminal: false,
        hitSpeed: null as number | null,
        tuningRevision: 0,
        shotId: "",
    },
);
