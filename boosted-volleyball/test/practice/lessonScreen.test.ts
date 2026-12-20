// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    LessonId,
    PracticePhase,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import {
    atStart,
    countMisses,
    noMisses,
    readLessonScreen,
    type MissedRep,
    TopKind,
    type LessonScreenInput,
} from "../../src/practice/lessonScreen";
import { readMissLine, stepWords } from "../../src/practice/lessonWords";

//  What the lesson's top plate and footer show for each moment of a step.

function input(change: Partial<LessonScreenInput> = {}): LessonScreenInput {
    return {
        lessonId: LessonId.Drive,
        phase: PracticePhase.Running,
        outcome: RepOutcome.None,
        reason: RepReason.None,
        attempt: 1,
        misses: 0,
        missReason: null,
        beat: 0,
        secondsInRep: 3,
        isAssisted: true,
        sight: atStart,
        ...change,
    };
}

describe("the top plate", () => {
    it("lights Boost as soon as lift fires, even before the wheels leave the sand", () => {
        const { top } = readLessonScreen(
            input({
                lessonId: LessonId.Lift,
                secondsInRep: 0.3,
                sight: { ...atStart, isLifting: true },
            }),
        );
        expect(top).toMatchObject({ kind: TopKind.Prompt, current: 1 });
    });

    it("lights the next action as soon as the car takes off at a step's start", () => {
        const { top } = readLessonScreen(
            input({
                lessonId: LessonId.Lift,
                secondsInRep: 0.3,
                sight: { ...atStart, isAirborne: true },
            }),
        );
        expect(top).toMatchObject({ kind: TopKind.Prompt, current: 1 });
    });

    it.each([
        { lessonId: LessonId.Flip, beat: 1 },
        { lessonId: LessonId.Lift, beat: 0 },
        { lessonId: LessonId.Smash, beat: 0 },
    ])(
        "stops coaching $lessonId after contact even when the car has landed",
        ({ lessonId, beat }) => {
            const rep = input({
                lessonId,
                beat,
                secondsInRep: 12,
                sight: { ...atStart, isBallReleased: true },
            });
            //  The same presses stay in place with none lit, so the plate
            //  neither swaps its words nor asks for a press after the shot.
            const before = readLessonScreen({ ...rep, sight: atStart }).top;
            if (before.kind !== TopKind.Prompt) throw new Error("No prompt.");
            expect(readLessonScreen(rep).top).toEqual({
                kind: TopKind.Prompt,
                steps: before.steps,
                current: null,
                hint: null,
            });
            expect(
                readLessonScreen({
                    ...rep,
                    phase: PracticePhase.Result,
                    outcome: RepOutcome.Miss,
                    reason: RepReason.Contact,
                }).top.kind,
            ).toBe(TopKind.Missed);
            expect(
                readLessonScreen({ ...rep, sight: atStart, attempt: 2 }).top
                    .kind,
            ).toBe(TopKind.Prompt);
        },
    );

    it.each(Object.values(LessonId))(
        "opens %s on its presses from the first frame",
        (lessonId) => {
            expect(
                readLessonScreen(input({ lessonId, secondsInRep: 0 })).top,
            ).toMatchObject({
                kind: TopKind.Prompt,
                steps: stepWords[lessonId].parts[0].steps,
            });
        },
    );

    //  A placed car settles on the sand, so it reads airborne for a moment
    //  and then grounded. The plate must hold its words through that.
    it("keeps a fresh step's presses up while the placed car settles", () => {
        const frames = [
            { secondsInRep: 0, sight: { ...atStart, isAirborne: true } },
            { secondsInRep: 0.2, sight: { ...atStart, isMoving: true } },
            { secondsInRep: 0.4, sight: atStart },
            { secondsInRep: 1, sight: atStart },
            { secondsInRep: 1.4, sight: atStart },
        ];
        for (const frame of frames)
            expect(
                readLessonScreen(input({ lessonId: LessonId.Boost, ...frame }))
                    .top,
            ).toMatchObject({
                kind: TopKind.Prompt,
                steps: stepWords[LessonId.Boost].parts[0].steps,
            });
    });

    it.each(Object.values(LessonId))(
        "shows every press of %s before the first, in one list",
        (lessonId) => {
            const { top } = readLessonScreen(input({ lessonId }));
            if (top.kind !== TopKind.Prompt) throw new Error("No prompt.");
            expect(top.steps).toEqual(stepWords[lessonId].parts[0].steps);
            expect(top.hint).toBeNull();
            expect(top.current).toBe(0);
        },
    );

    it("asks for the flip into the ball once the flip on open sand is done", () => {
        const { top } = readLessonScreen(
            input({ lessonId: LessonId.Flip, beat: 1, secondsInRep: 0.1 }),
        );
        expect(top).toMatchObject({
            kind: TopKind.Prompt,
            steps: stepWords[LessonId.Flip].parts[1]?.steps,
        });
    });

    it.each([
        { lessonId: LessonId.Drive, beat: 0, sight: {}, current: 0 },
        {
            lessonId: LessonId.Drive,
            beat: 0,
            sight: { isMoving: true },
            current: 1,
        },
        {
            lessonId: LessonId.Flip,
            beat: 0,
            sight: { isAirborne: true },
            current: 1,
        },
        {
            lessonId: LessonId.Flip,
            beat: 1,
            sight: { ballDistance: 12 },
            current: 0,
        },
        {
            lessonId: LessonId.Flip,
            beat: 1,
            sight: { ballDistance: 8 },
            current: 1,
        },
        {
            lessonId: LessonId.Flip,
            beat: 1,
            sight: { ballDistance: 6, isAirborne: true },
            current: 2,
        },
        {
            lessonId: LessonId.Set,
            beat: 0,
            sight: { ballDistance: 1 },
            current: 1,
        },
        //  The fly asks for the boost as the car lifts off.
        { lessonId: LessonId.Lift, beat: 0, sight: {}, current: 0 },
        {
            lessonId: LessonId.Lift,
            beat: 0,
            sight: { isAirborne: true },
            current: 1,
        },
        //  The smash asks for it once the car has risen a little, as a
        //  boost sooner carries the car into the ball before the ring.
        {
            lessonId: LessonId.Smash,
            beat: 0,
            sight: { isAirborne: true, height: 0.6 },
            current: 0,
        },
        {
            lessonId: LessonId.Smash,
            beat: 0,
            sight: { isAirborne: true, height: 2 },
            current: 1,
        },
        {
            lessonId: LessonId.Smash,
            beat: 0,
            sight: { isAirborne: true, isStrikeReady: true },
            current: 2,
        },
        //  The press made stays lit through the hit.
        {
            lessonId: LessonId.Smash,
            beat: 0,
            sight: { isAirborne: true, hasFlipped: true },
            current: 2,
        },
    ])(
        "lights press $current of $lessonId's part $beat at $sight",
        ({ lessonId, beat, sight, current }) => {
            const { top } = readLessonScreen(
                input({ lessonId, beat, sight: { ...atStart, ...sight } }),
            );
            expect(top).toMatchObject({ kind: TopKind.Prompt, current });
        },
    );

    it("asks for the smash's forward push where the flip is not Assisted, and lights no press it cannot promise", () => {
        const { top } = readLessonScreen(
            input({
                lessonId: LessonId.Smash,
                isAssisted: false,
                sight: { ...atStart, isAirborne: true, isStrikeReady: true },
            }),
        );
        expect(top).toMatchObject({
            steps: stepWords[LessonId.Smash].parts[0].unassistedSteps,
            current: 0,
        });
    });

    it("adds the help line once the player has waited for it", () => {
        expect(readLessonScreen(input({ secondsInRep: 21 })).top).toMatchObject(
            { hint: stepWords[LessonId.Drive].help?.line },
        );
    });

    it("keeps why the last try missed up through the next one, in place of the help", () => {
        const boost = {
            lessonId: LessonId.Boost,
            attempt: 2,
            misses: 1,
            secondsInRep: 30,
        };
        for (const reason of [RepReason.Crossed, RepReason.None]) {
            const { top } = readLessonScreen(
                input({ ...boost, missReason: reason }),
            );
            expect(top).toMatchObject({
                hint: readMissLine(LessonId.Boost, reason),
            });
        }
        expect(readMissLine(LessonId.Boost, RepReason.Crossed)).not.toEqual(
            readMissLine(LessonId.Boost, RepReason.None),
        );
    });

    it("gives a smash miss a line the player's own flip can follow", () => {
        const reasons = [
            RepReason.Press,
            RepReason.Contact,
            RepReason.Landed,
            RepReason.None,
        ];
        for (const reason of reasons) {
            const lines = [true, false].map((isAssisted) => {
                const { top } = readLessonScreen(
                    input({
                        lessonId: LessonId.Smash,
                        attempt: 2,
                        misses: 1,
                        missReason: reason,
                        isAssisted,
                    }),
                );
                return top.kind === TopKind.Prompt
                    ? JSON.stringify(top.hint)
                    : "";
            });
            //  Only the Assisted press has the ring, and no other mode is
            //  told to press jump with no push ahead.
            expect(lines[1]).not.toMatch(/ring/);
            if (lines[1].includes('"jump"'))
                expect(lines[1]).toContain('"forward"');
        }
    });

    it("coaches a flip on a bump without guessing when the player boosted", () => {
        const hint = JSON.stringify(
            readMissLine(LessonId.Smash, RepReason.Contact),
        );
        expect(hint).toContain('"jump"');
        expect(hint).toContain("green");
        expect(hint).not.toContain('"boost"');
    });

    it("never tells a smash it was early or late, and names the lift first after a wrong press", () => {
        for (const reason of Object.values(RepReason))
            for (const isAssisted of [true, false])
                expect(
                    JSON.stringify(
                        readMissLine(LessonId.Smash, reason, { isAssisted }),
                    ),
                ).not.toMatch(/early|late|soon/i);
        //  One line for a press before green, after it, and a jump off the
        //  sand.
        const line = JSON.stringify(
            readMissLine(LessonId.Smash, RepReason.Press),
        );
        expect(line.indexOf('"lift"')).toBeGreaterThan(0);
        expect(line.indexOf('"jump"')).toBeGreaterThan(line.indexOf('"lift"'));
    });

    it("tells a flip on open sand nothing of a ball", () => {
        for (const reason of [RepReason.None, RepReason.Press]) {
            const { top } = readLessonScreen(
                input({
                    lessonId: LessonId.Flip,
                    attempt: 2,
                    misses: 1,
                    missReason: reason,
                }),
            );
            expect(JSON.stringify(top)).not.toMatch(/ball/);
        }
    });

    it("clears the previous Smash miss on takeoff", () => {
        const retry = {
            lessonId: LessonId.Smash,
            attempt: 2,
            misses: 1,
            missReason: RepReason.Press,
        };
        const { top } = readLessonScreen(input(retry));
        expect(top).toMatchObject({
            kind: TopKind.Prompt,
            hint: readMissLine(LessonId.Smash, RepReason.Press),
        });
        for (const [sight, current] of [
            [{}, 0],
            [{ height: 2 }, 1],
            [{ isStrikeReady: true }, 2],
            [{ hasFlipped: true }, 2],
        ] as const) {
            const during = readLessonScreen(
                input({
                    ...retry,
                    sight: { ...atStart, isAirborne: true, ...sight },
                }),
            );
            expect(during.top).toMatchObject({
                kind: TopKind.Prompt,
                current,
                hint: null,
            });
        }
    });

    it("says nothing of an earlier miss while Kai smashes", () => {
        const { top } = readLessonScreen(
            input({
                lessonId: LessonId.Set,
                beat: 1,
                misses: 1,
                missReason: RepReason.Landed,
            }),
        );
        expect(top).toMatchObject({ hint: null });
    });

    it("celebrates the flip on open sand as a part done", () => {
        const { top } = readLessonScreen(
            input({
                lessonId: LessonId.Flip,
                phase: PracticePhase.Result,
                outcome: RepOutcome.Milestone,
            }),
        );
        expect(top).toEqual({
            kind: TopKind.Cleared,
            title: "Jump and flip",
            line: stepWords[LessonId.Flip].milestone,
        });
    });

    it.each([
        [RepReason.Handoff, stepWords[LessonId.Set].cleared],
        [RepReason.Set, stepWords[LessonId.Set].clearedShort],
    ])("credits Kai's smash only where Kai made one: %s", (reason, line) => {
        const { top } = readLessonScreen(
            input({
                lessonId: LessonId.Set,
                phase: PracticePhase.Result,
                outcome: RepOutcome.Clear,
                reason,
            }),
        );
        expect(top).toMatchObject({ line });
    });

    it("celebrates a clear with the step's name and its result", () => {
        const { top } = readLessonScreen(
            input({
                lessonId: LessonId.Flip,
                phase: PracticePhase.Result,
                outcome: RepOutcome.Clear,
                reason: RepReason.Crossed,
            }),
        );
        expect(top).toEqual({
            kind: TopKind.Cleared,
            title: "Jump and flip",
            line: "Over the net.",
        });
    });

    it("allows four seconds for at most ten words on every result", () => {
        for (const step of Object.values(stepWords)) {
            //  A key counts as a word.
            const missed = Object.values(step.missed).map((line) =>
                line
                    .map((part) => (typeof part === "string" ? part : "key"))
                    .join(""),
            );
            for (const line of [
                step.milestone,
                step.cleared,
                step.clearedShort,
                ...missed,
            ]) {
                if (line)
                    expect(
                        line.trim().split(/\s+/).length,
                        line,
                    ).toBeLessThanOrEqual(10);
            }
        }
    });

    it("says what a miss lacked", () => {
        const { top } = readLessonScreen(
            input({
                lessonId: LessonId.Smash,
                phase: PracticePhase.Result,
                outcome: RepOutcome.Miss,
                reason: RepReason.Contact,
            }),
        );
        expect(top).toEqual({
            kind: TopKind.Missed,
            line: stepWords[LessonId.Smash].missed[RepReason.Contact],
        });
    });
});

describe("the footer's reset", () => {
    it.each([
        { name: "a fresh step", change: {}, shown: false },
        { name: "ten seconds in", change: { secondsInRep: 10 }, shown: true },
        {
            name: "a retry after a miss",
            change: { attempt: 2, misses: 1 },
            shown: true,
        },
        {
            name: "a restart the player pressed, with no miss",
            change: { attempt: 3, misses: 0 },
            shown: false,
        },
        {
            name: "a miss",
            change: {
                phase: PracticePhase.Result,
                outcome: RepOutcome.Miss,
                misses: 1,
            },
            shown: true,
        },
    ])("shows after $name: $shown", ({ change, shown }) => {
        expect(readLessonScreen(input(change)).isResetShown).toBe(shown);
    });
});

describe("the skip hint", () => {
    it("offers a way out of an untimed step without needing a miss", () => {
        expect(readLessonScreen(input({ secondsInRep: 40 })).isStuck).toBe(
            true,
        );
    });
    it("points to it after four misses, and never for restarts alone", () => {
        expect(readLessonScreen(input({ attempt: 5, misses: 3 })).isStuck).toBe(
            false,
        );
        expect(readLessonScreen(input({ attempt: 5, misses: 4 })).isStuck).toBe(
            true,
        );
        expect(readLessonScreen(input({ attempt: 9, misses: 0 })).isStuck).toBe(
            false,
        );
    });
});

describe("the step's misses", () => {
    const rep = (change: Partial<MissedRep> = {}): MissedRep => ({
        activityId: 2,
        lessonId: LessonId.Flip,
        repEpoch: 10,
        phase: PracticePhase.Running,
        outcome: RepOutcome.None,
        reason: RepReason.None,
        ...change,
    });
    const missed = (repEpoch: number, change: Partial<MissedRep> = {}) =>
        rep({
            repEpoch,
            phase: PracticePhase.Result,
            outcome: RepOutcome.Miss,
            ...change,
        });
    /** The count after the page saw each of `reps` in turn. */
    const count = (...reps: MissedRep[]) =>
        reps.reduce(countMisses, noMisses).count;

    it.each([
        { name: "a fresh step", reps: [rep()], misses: 0 },
        {
            name: "restarts the player pressed before 10 s",
            reps: [rep(), rep({ repEpoch: 11 }), rep({ repEpoch: 12 })],
            misses: 0,
        },
        {
            name: "a miss, seen on several frames",
            reps: [rep(), missed(10), missed(10), missed(10)],
            misses: 1,
        },
        {
            name: "the automatic retry after a miss",
            reps: [missed(10), rep({ repEpoch: 11 })],
            misses: 1,
        },
        {
            name: "two misses",
            reps: [missed(10), rep({ repEpoch: 11 }), missed(11)],
            misses: 2,
        },
        {
            name: "a clear",
            reps: [
                rep({
                    phase: PracticePhase.Result,
                    outcome: RepOutcome.Clear,
                }),
            ],
            misses: 0,
        },
        {
            name: "a switch to another step",
            reps: [missed(10), rep({ repEpoch: 11, lessonId: LessonId.Lift })],
            misses: 0,
        },
        {
            name: "a new entry into the tutorial",
            reps: [missed(10), rep({ repEpoch: 11, activityId: 3 })],
            misses: 0,
        },
    ])("counts $misses after $name", ({ reps, misses }) => {
        expect(count(...reps)).toBe(misses);
    });

    it("keeps why the last one missed, until the next step", () => {
        const landed = missed(10, { reason: RepReason.Landed });
        const after = [landed, rep({ repEpoch: 11 })].reduce(
            countMisses,
            noMisses,
        );
        expect(after.reason).toBe(RepReason.Landed);
        expect(
            countMisses(after, rep({ repEpoch: 12, lessonId: LessonId.Lift }))
                .reason,
        ).toBeNull();
    });

    it("keeps its record where nothing changed", () => {
        const once = countMisses(noMisses, missed(10));
        expect(countMisses(once, missed(10))).toBe(once);
    });
});
