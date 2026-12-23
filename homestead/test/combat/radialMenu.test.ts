import { holdTestTempo } from "./tempo";
import { describe, expect, it } from "vitest";
import {
    moveWheel,
    openWheel,
    pickSlot,
    placeSlot,
    PadStep,
    pressPadWheel,
    pressWheel,
    readPadStep,
    readPointerSpeed,
    releaseWheel,
    steerWheel,
    WheelEnd,
    WheelPointer,
    WheelStep,
    wheelTuning,
} from "../../src/combat/radialMenu";

holdTestTempo();

const { deadZonePixels, dragPixels, dragWindowSeconds, stillPixelsPerSecond } =
    wheelTuning;
const at = { x: 400, y: 300 };
const offset = (dx: number, dy: number) => ({ x: at.x + dx, y: at.y + dy });

describe("pickSlot", () => {
    it("puts the first slot at the top and walks clockwise", () => {
        expect(pickSlot(0, -60, 6, deadZonePixels)).toBe(0);
        expect(pickSlot(60, -35, 6, deadZonePixels)).toBe(1);
        expect(pickSlot(0, 60, 6, deadZonePixels)).toBe(3);
        expect(pickSlot(-60, -35, 6, deadZonePixels)).toBe(5);
    });

    it("snaps to the nearest slot by angle alone", () => {
        //  Just past half way from slot 0 to slot 1 of six (30 degrees).
        const angle = (31 * Math.PI) / 180;
        const near = [Math.sin(angle), -Math.cos(angle)];
        expect(pickSlot(near[0] * 90, near[1] * 90, 6, 21)).toBe(1);
        expect(pickSlot(near[0] * 25, near[1] * 25, 6, 21)).toBe(1);
    });

    it("picks nothing inside the dead zone", () => {
        expect(pickSlot(0, 0, 6, deadZonePixels)).toBeUndefined();
        expect(pickSlot(12, -12, 6, deadZonePixels)).toBeUndefined();
    });

    it("picks nothing from an empty wheel", () => {
        expect(pickSlot(0, -60, 0, deadZonePixels)).toBeUndefined();
    });
});

describe("placeSlot", () => {
    it("lays the slots round the ring from the top, clockwise", () => {
        const top = placeSlot(0, 4, 70);
        const right = placeSlot(1, 4, 70);
        expect(top.x).toBeCloseTo(0);
        expect(top.y).toBeCloseTo(-70);
        expect(right.x).toBeCloseTo(70);
        expect(right.y).toBeCloseTo(0);
    });
});

describe("readPointerSpeed", () => {
    it("reads a still pointer as 0", () => {
        expect(readPointerSpeed([], at, 1)).toBe(0);
        expect(readPointerSpeed([{ ...at, seconds: 0.95 }], at, 1)).toBe(0);
    });

    it("reads the pixels a second over the samples just before", () => {
        const samples = [
            { x: 300, y: 300, seconds: 0.9 },
            { x: 350, y: 300, seconds: 0.95 },
        ];
        expect(readPointerSpeed(samples, at, 1)).toBeCloseTo(1000);
    });

    it("forgets samples older than its span", () => {
        const samples = [{ x: 0, y: 300, seconds: 0.2 }];
        expect(readPointerSpeed(samples, at, 1)).toBe(0);
    });
});

/** A mouse press at `at`, at 10 s, the pointer `speed` pixels a second
 *  as it went down. */
const pressMouse = (speed = 0) => pressWheel(WheelPointer.Mouse, at, 10, speed);

describe("the wheel's drag", () => {
    it("reads a click let go in place as a tap", () => {
        const gesture = pressMouse();
        expect(moveWheel(gesture, offset(3, 2), 10.08)).toBe(WheelStep.None);
        expect(releaseWheel(gesture, offset(3, 2), () => false)).toEqual({
            end: WheelEnd.Tap,
        });
    });

    it("opens once a drag from a still press passes the threshold", () => {
        const gesture = pressMouse();
        expect(moveWheel(gesture, offset(0, -dragPixels + 1), 10.05)).toBe(
            WheelStep.None,
        );
        expect(moveWheel(gesture, offset(0, -dragPixels - 1), 10.08)).toBe(
            WheelStep.Open,
        );
    });

    it("never opens on a held press the pointer sweeps after the window", () => {
        //  The staff's held stream: held still, then the aim sweeps the
        //  screen.
        const gesture = pressMouse();
        const late = 10 + dragWindowSeconds + 0.02;
        expect(moveWheel(gesture, offset(2, 0), late)).toBe(WheelStep.None);
        for (let x = 0; x < 900; x += 15)
            expect(moveWheel(gesture, offset(x, 0), late + x / 900)).toBe(
                WheelStep.None,
            );
        expect(releaseWheel(gesture, offset(900, 0), () => false)).toEqual({
            end: WheelEnd.Tap,
        });
    });

    it("never opens on a press the pointer was already sweeping through", () => {
        const gesture = pressMouse(stillPixelsPerSecond + 50);
        expect(moveWheel(gesture, offset(40, 0), 10.03)).toBe(WheelStep.None);
        expect(moveWheel(gesture, offset(200, 0), 10.1)).toBe(WheelStep.None);
    });

    it("opens on a finger's drag at any time, with no window", () => {
        const gesture = pressWheel(WheelPointer.Touch, at, 10, 0);
        expect(moveWheel(gesture, offset(0, -dragPixels - 1), 12)).toBe(
            WheelStep.Open,
        );
    });

    it("casts the slot a release lands on", () => {
        const gesture = pressMouse();
        openWheel(gesture, at, 6);
        moveWheel(gesture, offset(60, 35), 10.2);
        expect(gesture.selected).toBe(2);
        expect(releaseWheel(gesture, offset(60, 35), () => false)).toEqual({
            end: WheelEnd.Pick,
            slot: 2,
        });
    });

    it("casts nothing on a release in the centre", () => {
        const gesture = pressMouse();
        openWheel(gesture, at, 6);
        moveWheel(gesture, offset(0, -60), 10.2);
        moveWheel(gesture, offset(2, 2), 10.3);
        expect(gesture.selected).toBeUndefined();
        expect(releaseWheel(gesture, offset(2, 2), () => false)).toEqual({
            end: WheelEnd.Cancel,
        });
    });

    it("refuses a slot that cools down", () => {
        const gesture = pressMouse();
        openWheel(gesture, at, 6);
        moveWheel(gesture, offset(0, 60), 10.2);
        expect(
            releaseWheel(gesture, offset(0, 60), (slot) => slot === 3),
        ).toEqual({ end: WheelEnd.Refused, slot: 3 });
    });

    it("measures the slot from the wheel's centre, kept on screen", () => {
        const gesture = pressWheel(WheelPointer.Mouse, { x: 5, y: 300 }, 10, 0);
        //  Pressed at the screen's edge, the wheel stands further in: up
        //  from its centre, though up and right from the press.
        openWheel(gesture, { x: 110, y: 300 }, 4);
        moveWheel(gesture, { x: 110, y: 230 }, 10.2);
        expect(gesture.selected).toBe(0);
    });
});

describe("the wheel on a pad", () => {
    const { padDeadZone } = wheelTuning;
    const pressPad = () => pressPadWheel(at, 4, 10);
    const release = (
        gesture: ReturnType<typeof pressPad>,
        isRefused = (_slot: number) => false,
    ) => releaseWheel(gesture, gesture.at, isRefused);

    it("opens at once on the press, with nothing picked", () => {
        const gesture = pressPad();
        expect(gesture.center).toEqual(at);
        expect(gesture.selected).toBeUndefined();
    });

    it("picks the slot the stick points at, up and right positive", () => {
        const gesture = pressPad();
        steerWheel(gesture, { x: 1, y: 0 });
        expect(gesture.selected).toBe(1);
        steerWheel(gesture, { x: 0, y: -1 });
        expect(gesture.selected).toBe(2);
    });

    it("picks nothing while the stick stays inside its dead zone", () => {
        const gesture = pressPad();
        steerWheel(gesture, { x: padDeadZone * 0.9, y: 0 });
        expect(gesture.selected).toBeUndefined();
        expect(release(gesture)).toEqual({ end: WheelEnd.Cancel });
    });

    it("keeps the pick as the stick springs back, and casts it on the release", () => {
        const gesture = pressPad();
        steerWheel(gesture, { x: -1, y: 0 });
        steerWheel(gesture, { x: 0, y: 0 });
        expect(gesture.selected).toBe(3);
        expect(release(gesture)).toEqual({ end: WheelEnd.Pick, slot: 3 });
    });

    it("refuses a slot that cools down", () => {
        const gesture = pressPad();
        steerWheel(gesture, { x: 0, y: 1 });
        expect(release(gesture, (slot) => slot === 0)).toEqual({
            end: WheelEnd.Refused,
            slot: 0,
        });
    });
});

describe("a frame of the pad's hold", () => {
    const held = { isHeld: true, stick: { x: 0, y: 0 } };
    const up = { isHeld: false, stick: { x: 0, y: 0 } };

    it("opens the wheel on a press of the pad's button", () => {
        expect(readPadStep(held, undefined, true)).toBe(PadStep.Open);
    });

    it("opens nothing for a button held since before, until it is let go", () => {
        expect(readPadStep(held, undefined, false)).toBe(PadStep.None);
    });

    it("opens nothing while a pointer holds the wheel", () => {
        const gesture = pressWheel(WheelPointer.Mouse, at, 10, 0);
        expect(readPadStep(held, gesture, true)).toBe(PadStep.None);
    });

    it("steers while the button is held, and releases once it is let go", () => {
        const gesture = pressPadWheel(at, 4, 10);
        expect(readPadStep(held, gesture, false)).toBe(PadStep.Steer);
        expect(readPadStep(up, gesture, false)).toBe(PadStep.Release);
    });
});
