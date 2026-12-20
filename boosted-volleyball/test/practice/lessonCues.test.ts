// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    LessonId,
    PracticePhase,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import {
    LessonCue,
    readLessonCues,
    type LessonMoment,
} from "../../src/practice/lessonCues";

//  What the page plays as a lesson's state moves: one row per change.

function moment(change: Partial<LessonMoment> = {}): LessonMoment {
    return {
        activityId: 1,
        lessonId: LessonId.Drive,
        repEpoch: 4,
        phase: PracticePhase.Running,
        outcome: RepOutcome.None,
        reason: RepReason.None,
        beat: 0,
        ...change,
    };
}

const clear = (reason: RepReason, change: Partial<LessonMoment> = {}) =>
    moment({
        phase: PracticePhase.Result,
        outcome: RepOutcome.Clear,
        reason,
        ...change,
    });

describe("the cues a lesson's change plays", () => {
    it.each([
        {
            name: "nothing when nothing changed",
            before: moment(),
            after: moment(),
            cues: [],
        },
        {
            name: "the first ring's chime",
            before: moment(),
            after: moment({ beat: 1 }),
            cues: [{ cue: LessonCue.RingPassed, ring: 0 }],
        },
        {
            name: "the last ring's chime, then the step's",
            before: moment({ beat: 2 }),
            after: clear(RepReason.Crossed, { beat: 3 }),
            cues: [
                { cue: LessonCue.RingPassed, ring: 2 },
                { cue: LessonCue.StepCleared },
            ],
        },
        {
            name: "a pass through the boost's gate without it: the dull note",
            before: moment({ lessonId: LessonId.Boost }),
            after: clear(RepReason.Crossed, {
                lessonId: LessonId.Boost,
                outcome: RepOutcome.Miss,
            }),
            cues: [{ cue: LessonCue.TargetMissed }],
        },
        {
            name: "the gate on the boost: the step's chime alone",
            before: moment({ lessonId: LessonId.Boost }),
            after: clear(RepReason.Crossed, { lessonId: LessonId.Boost }),
            cues: [{ cue: LessonCue.StepCleared }],
        },
        {
            name: "the flip on open sand: the step's chime",
            before: moment({ lessonId: LessonId.Flip }),
            after: clear(RepReason.None, {
                lessonId: LessonId.Flip,
                outcome: RepOutcome.Milestone,
            }),
            cues: [{ cue: LessonCue.StepCleared }],
        },
        {
            name: "a set on its way to Kai",
            before: moment({ lessonId: LessonId.Set }),
            after: moment({ lessonId: LessonId.Set, beat: 1 }),
            cues: [{ cue: LessonCue.SetUp }],
        },
        {
            name: "Kai's smash over the net: the step",
            before: moment({ lessonId: LessonId.Set, beat: 1 }),
            after: clear(RepReason.Handoff, {
                lessonId: LessonId.Set,
                beat: 1,
            }),
            cues: [{ cue: LessonCue.StepCleared }],
        },
        {
            name: "a set Kai never sent over: the step alone",
            before: moment({ lessonId: LessonId.Set, beat: 1 }),
            after: clear(RepReason.Set, { lessonId: LessonId.Set, beat: 1 }),
            cues: [{ cue: LessonCue.StepCleared }],
        },
        {
            name: "a flip that lands over the net: the step",
            before: moment({ lessonId: LessonId.Flip, beat: 1 }),
            after: clear(RepReason.Crossed, {
                lessonId: LessonId.Flip,
                beat: 1,
            }),
            cues: [{ cue: LessonCue.StepCleared }],
        },
        {
            name: "a flip that stays on the player's side: the step alone",
            before: moment({ lessonId: LessonId.Flip, beat: 1 }),
            after: clear(RepReason.Contact, {
                lessonId: LessonId.Flip,
                beat: 1,
            }),
            cues: [{ cue: LessonCue.StepCleared }],
        },
        {
            name: "a smash over the net: the step",
            before: moment({ lessonId: LessonId.Smash }),
            after: clear(RepReason.Crossed, { lessonId: LessonId.Smash }),
            cues: [{ cue: LessonCue.StepCleared }],
        },
        {
            name: "a miss: no chime",
            before: moment({ lessonId: LessonId.Set }),
            after: moment({
                lessonId: LessonId.Set,
                phase: PracticePhase.Result,
                outcome: RepOutcome.Miss,
                reason: RepReason.Landed,
            }),
            cues: [],
        },
        {
            name: "the next step's start: nothing",
            before: clear(RepReason.Crossed, { beat: 3 }),
            after: moment({ lessonId: LessonId.Boost, repEpoch: 5 }),
            cues: [],
        },
        {
            name: "a page that joins on a cleared step: nothing it did not see",
            before: null,
            after: clear(RepReason.Crossed, { beat: 3 }),
            cues: [],
        },
        {
            name: "a lesson entered again on a later rep: no ring from the last",
            before: moment({ beat: 2 }),
            after: moment({ activityId: 2, repEpoch: 9, beat: 0 }),
            cues: [],
        },
    ])("plays $name", ({ before, after, cues }) => {
        expect(readLessonCues(before, after)).toEqual(cues);
    });
});
