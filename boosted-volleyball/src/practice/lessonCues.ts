import {
    LessonId,
    PracticePhase,
    RepOutcome,
    type LessonTrait,
} from "./activity";
import type { TraitRecord } from "@spawnite/engine/core";

//  What the page plays as a lesson moves on: a chime for each ring and for
//  the set on its way to Kai, a dull note for a ring or a gate missed, and
//  the step's chime once as a step, or a part of one with a start of its
//  own, is done. The room's record carries every change, so the page reads
//  them by comparing the record it drew last with the one it draws now. The
//  ball's burst follows its landing, not the verdict: `PointEffects` plays it.

/** One thing the page plays for a lesson's change. */
export enum LessonCue {
    RingPassed = "ring-passed",
    SetUp = "set-up",
    TargetMissed = "target-missed",
    StepCleared = "step-cleared",
}

/** A cue, with the ring it names for a ring passed. */
export type LessonCuePlay =
    | { cue: LessonCue.RingPassed; ring: number }
    | { cue: Exclude<LessonCue, LessonCue.RingPassed> };

/** The lesson's state as the page compares it from one frame to the next:
 *  its record, and the activity it runs in. */
export type LessonMoment = Pick<
    TraitRecord<typeof LessonTrait>,
    "lessonId" | "repEpoch" | "phase" | "outcome" | "reason" | "beat"
> & { activityId: number };

/** The steps that ask the player to drive at a target on the sand. */
const targetSteps: ReadonlySet<LessonId> = new Set([
    LessonId.Drive,
    LessonId.Boost,
]);

/** The cues to play for the change from `before` to `after`, in order;
 *  none where the two are different reps, or the page saw no `before`,
 *  so a page never plays what happened before it looked. */
export function readLessonCues(
    before: LessonMoment | null,
    after: LessonMoment,
): LessonCuePlay[] {
    if (
        !before ||
        before.activityId !== after.activityId ||
        before.repEpoch !== after.repEpoch ||
        before.lessonId !== after.lessonId
    )
        return [];
    const cues: LessonCuePlay[] = [];
    for (let beat = before.beat; beat < after.beat; beat++) {
        if (after.lessonId === LessonId.Drive)
            cues.push({ cue: LessonCue.RingPassed, ring: beat });
        else if (after.lessonId === LessonId.Set)
            cues.push({ cue: LessonCue.SetUp });
    }
    if (
        before.phase !== PracticePhase.Running ||
        after.phase !== PracticePhase.Result
    )
        return cues;
    if (after.outcome === RepOutcome.Miss) {
        if (targetSteps.has(after.lessonId))
            cues.push({ cue: LessonCue.TargetMissed });
        return cues;
    }
    cues.push({ cue: LessonCue.StepCleared });
    return cues;
}
