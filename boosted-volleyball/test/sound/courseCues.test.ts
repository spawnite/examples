// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CourseId } from "../../src/practice/activity";
import {
    CourseCue,
    readCourseCues,
    emptyCueQueue,
    queueCourseCues,
    takeCourseCue,
    type CourseSound,
    type CueQueue,
    type CourseMoment,
} from "../../src/sound/courseCues";

//  The flight course as a page hears it: a ring's chime as each ring is
//  passed, and the finish's sound as the circuit is cleared, never for a
//  circuit started over or one the page first sees under way.

function moment(overrides: Partial<CourseMoment> = {}): CourseMoment {
    return {
        courseId: CourseId.BayFirstFlight,
        repEpoch: 4,
        gateIndex: 0,
        isFinished: false,
        ...overrides,
    };
}

const ring = (ringIndex: number) => ({ cue: CourseCue.Ring, ringIndex });
const finish = { cue: CourseCue.Finish, ringIndex: null };

describe("readCourseCues", () => {
    it("chimes for the ring just passed", () => {
        expect(
            readCourseCues(moment({ gateIndex: 1 }), moment({ gateIndex: 2 })),
        ).toEqual([ring(1)]);
    });

    it("chimes for each ring passed between frames, in order", () => {
        expect(
            readCourseCues(moment({ gateIndex: 0 }), moment({ gateIndex: 2 })),
        ).toEqual([ring(0), ring(1)]);
    });

    it("sounds the finish as the circuit is cleared", () => {
        expect(
            readCourseCues(
                moment({ gateIndex: 3 }),
                moment({ gateIndex: 3, isFinished: true }),
            ),
        ).toEqual([finish]);
    });

    it("chimes the last ring before the finish when both come between frames", () => {
        expect(
            readCourseCues(
                moment({ gateIndex: 2 }),
                moment({ gateIndex: 3, isFinished: true }),
            ),
        ).toEqual([ring(2), finish]);
    });

    it.each([
        {
            case: "the same frame again",
            before: moment({ gateIndex: 2 }),
            after: moment({ gateIndex: 2 }),
        },
        {
            case: "a circuit started over",
            before: moment({ gateIndex: 2 }),
            after: moment({ gateIndex: 0, repEpoch: 5 }),
        },
        {
            case: "another circuit started from a cleared one",
            before: moment({ gateIndex: 3, isFinished: true }),
            after: moment({ courseId: CourseId.BaySteps, repEpoch: 5 }),
        },
        {
            case: "a retry that a ring passed in its first step",
            before: moment({ gateIndex: 2 }),
            after: moment({ gateIndex: 1, repEpoch: 5 }),
        },
        {
            case: "a circuit the page first sees",
            before: null,
            after: moment({ gateIndex: 2 }),
        },
        {
            case: "a cleared circuit the page first sees",
            before: null,
            after: moment({ gateIndex: 3, isFinished: true }),
        },
        {
            case: "the course left",
            before: moment({ gateIndex: 2 }),
            after: null,
        },
        {
            case: "a cleared circuit that stays cleared",
            before: moment({ gateIndex: 3, isFinished: true }),
            after: moment({ gateIndex: 3, isFinished: true }),
        },
    ])("is silent for $case", ({ before, after }) => {
        expect(readCourseCues(before, after)).toEqual([]);
    });
});

describe("the cue queue", () => {
    const gap = 0.09;
    const ring = (ringIndex: number) => ({ cue: CourseCue.Ring, ringIndex });
    const finish = { cue: CourseCue.Finish, ringIndex: null };

    /** Starts every cue `queue` holds, a timer waking it at each wait,
     *  and gives each with when it started. */
    function drainAll(queue: CueQueue, clock: number) {
        const started: { cue: CourseSound; at: number }[] = [];
        let at = clock;
        let current = queue;
        for (;;) {
            const take = takeCourseCue(current, at, gap);
            current = take.queue;
            if (take.cue) started.push({ cue: take.cue, at });
            else if (take.waitSeconds === null) return { started, current };
            else at += take.waitSeconds;
        }
    }

    it.each([1, 3, 6])(
        "plays the last %i rings and the finish one page update shows, in order, a gap apart",
        (count) => {
            //  The room passes one ring a step. A page update can show
            //  several steps at once: here First flight's last rings and its
            //  finish.
            const queue = queueCourseCues(
                emptyCueQueue,
                moment({ gateIndex: 6 - count }),
                moment({ gateIndex: 6, isFinished: true }),
            );
            const { started } = drainAll(queue, 2);
            expect(started.map(({ cue }) => cue)).toEqual([
                ...Array.from({ length: count }, (_, index) =>
                    ring(6 - count + index),
                ),
                finish,
            ]);
            for (const [index, { at }] of started.entries())
                expect(at).toBeCloseTo(2 + index * gap);
        },
    );

    it("plays a finish the frame after two rings once both have started", () => {
        let queue = queueCourseCues(
            emptyCueQueue,
            moment({ gateIndex: 1 }),
            moment({ gateIndex: 3 }),
        );
        //  The first ring starts on its frame, and the second waits.
        const first = takeCourseCue(queue, 0, gap);
        expect(first.cue).toEqual(ring(1));
        queue = queueCourseCues(
            first.queue,
            moment({ gateIndex: 3 }),
            moment({ gateIndex: 3, isFinished: true }),
        );
        const { started } = drainAll(queue, 0.016);
        expect(started.map(({ cue }) => cue)).toEqual([ring(2), finish]);
        expect(started[0].at).toBeCloseTo(gap);
        expect(started[1].at).toBeCloseTo(2 * gap);
    });

    it("waits a gap after a cue that started late, never less", () => {
        //  A timer that wakes late: the next still waits a full gap.
        const queue = { waiting: [finish], lastStartAt: 1.2 };
        expect(takeCourseCue(queue, 1.25, gap)).toMatchObject({ cue: null });
        expect(takeCourseCue(queue, 1.2 + gap, gap).cue).toEqual(finish);
    });

    it("plays every cue observed, through any number of ways out", () => {
        //  First flight's last two rings and its finish, then Next, then a
        //  retry of Steps before the finish has played.
        let queue = queueCourseCues(
            emptyCueQueue,
            moment({ gateIndex: 1 }),
            moment({ gateIndex: 3, isFinished: true }),
        );
        const first = takeCourseCue(queue, 0, gap);
        queue = queueCourseCues(
            first.queue,
            moment({ gateIndex: 3, isFinished: true }),
            moment({ courseId: CourseId.BaySteps, repEpoch: 5 }),
        );
        queue = queueCourseCues(
            queue,
            moment({ courseId: CourseId.BaySteps, repEpoch: 5 }),
            moment({ courseId: CourseId.BaySteps, repEpoch: 6 }),
        );
        expect(first.cue).toEqual(ring(1));
        expect(drainAll(queue, 0.15).started.map(({ cue }) => cue)).toEqual([
            ring(2),
            finish,
        ]);
    });

    it.each([
        { case: "a retry", now: moment({ gateIndex: 0, repEpoch: 5 }) },
        {
            case: "a switch",
            now: moment({ courseId: CourseId.BaySteps, repEpoch: 5 }),
        },
        { case: "leaving", now: null },
    ])(
        "plays an unfinished attempt's passed rings out through $case",
        ({ now }) => {
            const waiting = { waiting: [ring(2)], lastStartAt: 0 };
            expect(
                queueCourseCues(waiting, moment({ gateIndex: 3 }), now).waiting,
            ).toEqual([ring(2)]);
        },
    );
});
