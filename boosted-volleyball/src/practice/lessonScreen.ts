import { LessonId, PracticePhase, RepOutcome, RepReason } from "./activity";
import {
    readClearLine,
    readMissLine,
    stepWords,
    type LessonLine,
} from "./lessonWords";

/** The instructions stay in place until the room judges the shot. */
export enum TopKind {
    Prompt = "prompt",
    Cleared = "cleared",
    Missed = "missed",
}

export type LessonTop =
    | {
          kind: TopKind.Prompt;
          steps: readonly LessonLine[];
          /** The place in `steps` of the press to make now, or null once
           *  the player's shot is away and the room judges it. */
          current: number | null;
          hint: LessonLine | null;
      }
    | {
          kind: TopKind.Cleared;
          title: string;
          line: string;
      }
    | { kind: TopKind.Missed; line: LessonLine };

/** What the page sees of the player's car and the ball, which says which
 *  press comes next. */
export interface LessonSight {
    /** The held ball has left its mark. The room still judges the landing. */
    isBallReleased: boolean;
    isMoving: boolean;
    isAirborne: boolean;
    /** Lift can start while the wheels still touch the sand. */
    isLifting: boolean;
    /** Metres from the car to the ball on the sand. */
    ballDistance: number;
    /** Whether to light the strike, as `isCarStrikeCued` says. */
    isStrikeReady: boolean;
    /** Whether the car has spent a flip since it left the sand. */
    hasFlipped: boolean;
    /** Metres the car's centre stands over the sand. */
    height: number;
}

/** The sight of a car at rest, far from the ball. */
export const atStart: LessonSight = Object.freeze({
    isBallReleased: false,
    isMoving: false,
    isAirborne: false,
    isLifting: false,
    ballDistance: Infinity,
    isStrikeReady: false,
    hasFlipped: false,
    height: 0,
});

/** The step's state as the screen reads it, with the seconds its rep has
 *  run and the player's flip setting. */
export interface LessonScreenInput {
    lessonId: LessonId;
    phase: PracticePhase;
    outcome: RepOutcome;
    reason: RepReason;
    attempt: number;
    /** The step's misses so far, its result's included, as
     *  `countMisses` counts them: a restart the player pressed is none. */
    misses: number;
    /** Why the last of them missed, or null before one. */
    missReason: RepReason | null;
    beat: number;
    secondsInRep: number;
    /** Whether the player's flip is Assisted, which the smash's one press
     *  is true of. */
    isAssisted: boolean;
    sight: LessonSight;
}

export interface LessonScreen {
    top: LessonTop;
    isResetShown: boolean;
    /** Whether to offer the Skip shortcut. */
    isStuck: boolean;
}

/** Seconds in a rep before the footer shows Reset. */
const resetAfterSeconds = 10;
/** A player can miss repeatedly, or get stuck without ever touching the ball. */
const stuckAfterMisses = 4;
const stuckAfterSeconds = 40;
/** Metres from the flip's ball at which the jump comes, and from the set's
 *  at which the press does: a car still on the throttle sets it from 2.4 m
 *  before the ball to 0.8 m past it. */
const jumpDistance = 9;
const setDistance = 2.2;
/** Metres over the sand at which the smash's boost is asked for, about
 *  0.57 s up on the lift, so a press a moment after it comes within the
 *  0.6 s to 1.05 s up that score from the step's start, where most sooner
 *  ones carry the car into the ball before the ring
 *  (test/practice/lessonSmashSweep.extended.test.ts). The fly asks as soon as
 *  lift starts, before the wheels leave the sand
 *  (test/practice/lessonLiftReach.extended.test.ts). */
const smashBoostHeight = 1.6;

/** The place, in what `lessonId` asks, of the press to make now. */
export function readCurrentStep(
    lessonId: LessonId,
    beat: number,
    {
        isMoving,
        isAirborne,
        isLifting,
        ballDistance,
        isStrikeReady,
        hasFlipped,
        height,
    }: LessonSight,
) {
    switch (lessonId) {
        case LessonId.Drive:
            return isMoving || beat > 0 ? 1 : 0;
        case LessonId.Flip:
            if (beat === 0) return isAirborne ? 1 : 0;
            if (isAirborne) return 2;
            return ballDistance < jumpDistance ? 1 : 0;
        case LessonId.Set:
            return beat === 0 && ballDistance < setDistance ? 1 : 0;
        case LessonId.Lift:
            return isLifting || isAirborne ? 1 : 0;
        case LessonId.Smash:
            if (isStrikeReady || hasFlipped) return 2;
            return isAirborne && height >= smashBoostHeight ? 1 : 0;
        default:
            return 0;
    }
}

/** The ball has left its mark and the player can no longer change the shot. */
function isShotAway({ lessonId, beat, sight }: LessonScreenInput) {
    return (
        sight.isBallReleased &&
        ((lessonId === LessonId.Flip && beat > 0) ||
            lessonId === LessonId.Lift ||
            lessonId === LessonId.Smash)
    );
}

function readPrompt(input: LessonScreenInput): LessonTop {
    const { lessonId, beat, isAssisted, sight } = input;
    const isAway = isShotAway(input);
    const words = stepWords[lessonId];
    const part = words.parts[Math.min(beat, words.parts.length - 1)];
    const steps =
        (!isAssisted && part?.unassistedSteps) ||
        (part ?? words.parts[0]).steps;
    //  A previous miss can look like a verdict on the new shot. Clear
    //  it at takeoff and while the player watches Kai.
    const isHintShown =
        !isAway &&
        !(lessonId === LessonId.Set && beat > 0) &&
        !(
            lessonId === LessonId.Smash &&
            (sight.isAirborne || sight.hasFlipped)
        );
    const hint =
        input.missReason !== null
            ? readMissLine(lessonId, input.missReason, input)
            : words.help && input.secondsInRep >= words.help.afterSeconds
              ? words.help.line
              : null;
    return {
        kind: TopKind.Prompt,
        steps,
        //  Only Assisted shows a strike cue.
        current: isAway
            ? null
            : readCurrentStep(lessonId, beat, {
                  ...sight,
                  isStrikeReady: isAssisted && sight.isStrikeReady,
              }),
        hint: isHintShown ? hint : null,
    };
}

/** What the screen shows for `input`. */
export function readLessonScreen(input: LessonScreenInput): LessonScreen {
    const { lessonId, phase, outcome, reason, misses } = input;
    const words = stepWords[lessonId];
    const isResult = phase === PracticePhase.Result;
    let top: LessonTop;
    if (isResult && outcome === RepOutcome.Miss)
        top = {
            kind: TopKind.Missed,
            line: readMissLine(lessonId, reason, input),
        };
    else if (isResult && outcome !== RepOutcome.None)
        top = {
            kind: TopKind.Cleared,
            title: words.title,
            line: readClearLine(lessonId, outcome, reason),
        };
    else top = readPrompt(input);
    return {
        top,
        isResetShown: misses > 0 || input.secondsInRep >= resetAfterSeconds,
        isStuck:
            outcome !== RepOutcome.Clear &&
            (misses >= stuckAfterMisses ||
                input.secondsInRep >= stuckAfterSeconds),
    };
}

/** A rep as the miss count reads it. */
export interface MissedRep {
    activityId: number;
    lessonId: LessonId;
    repEpoch: number;
    phase: PracticePhase;
    outcome: RepOutcome;
    reason: RepReason;
}

/** The misses of the step under way, as the page has seen its reps. */
export interface MissCount {
    activityId: number;
    lessonId: LessonId | null;
    count: number;
    /** The rep whose miss the count holds last, so a result seen on many
     *  frames counts once. */
    countedEpoch: number;
    /** Why that rep missed, or null before a miss. */
    reason: RepReason | null;
}

export const noMisses: MissCount = Object.freeze({
    activityId: -1,
    lessonId: null,
    count: 0,
    countedEpoch: -1,
    reason: null,
});

/** The count after the page sees `rep`: a miss's result adds one, once,
 *  and a new step or a new entry starts again. A restart the player
 *  pressed raises the rep's attempt and is no miss. Gives `state` itself
 *  where nothing changed. */
export function countMisses(state: MissCount, rep: MissedRep): MissCount {
    const isSameStep =
        state.activityId === rep.activityId && state.lessonId === rep.lessonId;
    const base: MissCount = isSameStep
        ? state
        : {
              activityId: rep.activityId,
              lessonId: rep.lessonId,
              count: 0,
              countedEpoch: -1,
              reason: null,
          };
    const isMiss =
        rep.phase === PracticePhase.Result && rep.outcome === RepOutcome.Miss;
    if (!isMiss || base.countedEpoch === rep.repEpoch) return base;
    return {
        ...base,
        count: base.count + 1,
        countedEpoch: rep.repEpoch,
        reason: rep.reason,
    };
}
