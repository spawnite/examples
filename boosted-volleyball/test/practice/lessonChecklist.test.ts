// @vitest-environment node
import { describe, expect, it } from "vitest";
import { LessonId } from "../../src/practice/activity";
import {
    ControlItem,
    emptyChecklist,
    listShownItems,
    markDone,
    measureTurn,
    noTurn,
    sampleChecklist,
    type CarSample,
    type ChecklistState,
} from "../../src/practice/lessonChecklist";

//  The controls checklist: which rows show on each step, and when the
//  page ticks each from its own car.

const still: CarSample = {
    seconds: 1 / 60,
    isGrounded: true,
    speed: 0,
    headingRate: 0,
    isBoosting: false,
    isLifting: false,
    flipsSpent: 0,
    isJumped: false,
};

/** The checklist after `frames` frames of `sample`. */
function hold(
    sample: Partial<CarSample>,
    frames: number,
    from: ChecklistState = emptyChecklist,
) {
    let state = from;
    for (let frame = 0; frame < frames; frame++)
        state = sampleChecklist(state, { ...still, ...sample });
    return state;
}

describe("the checklist's ticks", () => {
    it.each([
        {
            name: "drive after driving forward a moment",
            sample: { speed: 5 },
            frames: 30,
            item: ControlItem.Drive,
        },
        {
            name: "steer after turning while moving",
            sample: { speed: 5, headingRate: 0.8 },
            frames: 24,
            item: ControlItem.Steer,
        },
        {
            name: "boost after half a second of it",
            sample: { isBoosting: true, speed: 10 },
            frames: 30,
            item: ControlItem.Boost,
        },
        {
            name: "jump as the car jumps off the ground",
            sample: { isGrounded: false, isJumped: true },
            frames: 1,
            item: ControlItem.Jump,
        },
        {
            name: "flip on the first flip",
            sample: { isGrounded: false, flipsSpent: 1 },
            frames: 1,
            item: ControlItem.Flip,
        },
        {
            name: "smash on its flip",
            sample: { isGrounded: false, flipsSpent: 1 },
            frames: 1,
            item: ControlItem.Smash,
        },
        {
            name: "lift after half a second of it in the air",
            sample: { isGrounded: false, isLifting: true },
            frames: 30,
            item: ControlItem.Lift,
        },
    ])("ticks $name", ({ sample, frames, item }) => {
        expect(hold(sample, frames - 1).done).not.toContain(item);
        expect(hold(sample, frames).done).toContain(item);
    });

    it("never counts a car off the ground with no jump, such as off a wall, as a jump", () => {
        const state = hold({ isGrounded: false, speed: 12 }, 60);
        expect(state.done).not.toContain(ControlItem.Jump);
    });

    it("never counts a turn at rest, or a lift on the ground", () => {
        const state = hold({ headingRate: 2, isLifting: true }, 120);
        expect(state.done).toEqual([]);
    });

    it("starts a held count again when the action stops", () => {
        const half = hold({ isBoosting: true }, 20);
        const paused = hold({}, 1, half);
        expect(hold({ isBoosting: true }, 20, paused).done).not.toContain(
            ControlItem.Boost,
        );
    });

    it("keeps a tick, and marks the set on a clear", () => {
        const set = markDone(emptyChecklist, ControlItem.Set);
        expect(markDone(set, ControlItem.Set)).toBe(set);
        expect(hold({}, 10, set).done).toEqual([ControlItem.Set]);
    });
});

describe("the turn the page reads off its own car", () => {
    /** The checklist after `seconds` of a car at 5 m/s whose path turns
     *  at `rate` radians a second on the room's 60 ticks a second, drawn
     *  at `fps` frames a second. */
    function turnAt(fps: number, seconds: number, rate: number) {
        let mark = noTurn;
        let state = emptyChecklist;
        for (let frame = 1; frame <= Math.round(seconds * fps); frame++) {
            const heading = (Math.floor((frame / fps) * 60) / 60) * rate;
            mark = measureTurn(
                mark,
                { x: 5 * Math.cos(heading), z: 5 * Math.sin(heading) },
                1 / fps,
            );
            state = sampleChecklist(state, {
                ...still,
                seconds: 1 / fps,
                speed: 5,
                headingRate: mark.rate,
            });
        }
        return { mark, state };
    }

    it.each([15, 60, 144, 240])(
        "ticks steer at %i frames a second, though the car moves only on the room's ticks",
        (fps) => {
            expect(turnAt(fps, 0.5, 0.8).state.done).toContain(
                ControlItem.Steer,
            );
        },
    );

    it("lets a turn go once the car's state stops moving, as a held world's does", () => {
        let { mark } = turnAt(144, 0.2, 0.8);
        for (let frame = 0; frame < 30; frame++)
            mark = measureTurn(mark, { x: 1, z: 1 }, 1 / 144);
        let state = emptyChecklist;
        for (let frame = 0; frame < 144; frame++) {
            mark = measureTurn(mark, { x: 1, z: 1 }, 1 / 144);
            state = sampleChecklist(state, {
                ...still,
                seconds: 1 / 144,
                speed: 5,
                headingRate: mark.rate,
            });
        }
        expect(mark.rate).toBe(0);
        expect(state.done).not.toContain(ControlItem.Steer);
    });
});

it.each([
    { step: LessonId.Drive, rows: [ControlItem.Drive, ControlItem.Steer] },
    { step: LessonId.Boost, rows: [ControlItem.Boost] },
    { step: LessonId.Flip, rows: [ControlItem.Jump, ControlItem.Flip] },
    { step: LessonId.Lift, rows: [ControlItem.Lift, ControlItem.Boost] },
    { step: LessonId.Set, rows: [ControlItem.Drive, ControlItem.Set] },
    {
        step: LessonId.Smash,
        rows: [ControlItem.Lift, ControlItem.Boost, ControlItem.Smash],
    },
    { step: LessonId.Rally, rows: [] },
])("shows only the controls used for $step", ({ step, rows }) => {
    expect(listShownItems(step)).toEqual(rows);
});

it("counts brief turns toward Steer across a straight stretch", () => {
    const right = hold({ speed: 5, headingRate: 0.8 }, 12);
    const straight = hold({ speed: 5, headingRate: 0 }, 48, right);
    expect(straight.done).not.toContain(ControlItem.Steer);
    const left = hold({ speed: 5, headingRate: -0.8 }, 12, straight);
    expect(left.done).toContain(ControlItem.Steer);
});
