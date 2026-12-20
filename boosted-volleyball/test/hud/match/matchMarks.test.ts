// @vitest-environment node
import { PerspectiveCamera } from "three";
import { describe, expect, it } from "vitest";
import {
    readNameOpacity,
    readRingRise,
    placeNames,
    readRingBox,
    MateMode,
    placeBallMark,
    placeEdgeArrow,
    readBoostSegments,
    readClosingSpeed,
    readCourtMarks,
    advanceFlashQueue,
    hearFlashTouch,
    isNewLockout,
    isOnScreen,
    isRallyLive,
    readScoringSide,
    readApproach,
    readTouchCue,
    type FlashQueue,
    readLockoutSince,
    readPipRow,
    readSetKey,
    readSetRimSeconds,
    SetKeyState,
    stepAlert,
    stepEscalation,
    type AlertState,
    type DistanceSample,
    type EscalationState,
} from "../../../src/hud/match/matchMarks";
import { readArenaNumbers } from "../../../src/arena/dimensions";
import { pinnedCourtTuning } from "../../arena/pinnedCourt";
import { RallyPhase } from "../../../src/ball/ball";
import { MatchPhase } from "../../../src/rules/matchState";
import { Side } from "../../../src/rules/sides";
import { TouchState, type TouchReading } from "../../../src/rules/touchState";
import { readScreenPoint } from "../../../src/views/camera/screenProjection";

//  The match HUD's marks from the touch state, one row a state: the pips
//  under the score, the mark at the ball, the teammate's pill, the set
//  key, where the ball's mark and the edge arrow stand, an opponent's
//  name, the escalation's trigger and the boost's segments.

it("fades a car's name before its roof passes the lens", () => {
    expect(readNameOpacity(1.25)).toBe(1);
    expect(readNameOpacity(0.875)).toBeCloseTo(0.5);
    expect(readNameOpacity(0.5)).toBe(0);
    expect(readNameOpacity(-0.2)).toBe(0);
});

const { Orange, Blue } = Side;
const [me, kai] = ["me", "kai"];

/** A reading for the orange car `me`, with Kai its teammate. */
function reading(
    state: TouchState,
    rest: Partial<TouchReading<string>> = {},
): TouchReading<string> {
    return {
        state,
        ballSide: Orange,
        touchesUsed: 0,
        touchesLeft: 3,
        touchesPerSide: 3,
        mayTouch: false,
        mustPlay: null,
        ...rest,
    };
}

describe("readPipRow", () => {
    it("marks no own touch while the whole side must let the ball cross, as after a serve, and keeps the serve's pip", () => {
        const row = readPipRow(
            reading(TouchState.MustCross, { touchesUsed: 1 }),
            Orange,
            { isOwnLast: true },
        );
        expect(row).toMatchObject({ used: 1 });
        expect(row?.ownAt).toBeUndefined();
    });

    it.each([
        ["one used, the local player's own", 1, Orange, true, 0],
        ["two used, the second the local player's own", 2, Orange, true, 1],
        ["two used, the teammate's last", 2, Orange, false, undefined],
        ["the ball crossed after the local touch", 0, Blue, true, undefined],
        [
            "every touch used, the last the local player's own",
            3,
            Orange,
            true,
            undefined,
        ],
    ] as const)("marks %s", (_, touchesUsed, ballSide, isOwnLast, ownAt) => {
        const row = readPipRow(
            reading(TouchState.Teammate, { touchesUsed, ballSide }),
            Orange,
            { isOwnLast },
        );
        expect(row?.ownAt).toBe(ownAt);
    });

    it.each([
        [
            "a fresh side, none lit",
            reading(TouchState.Fresh),
            [Orange, 0, false, false],
        ],
        [
            "one used",
            reading(TouchState.Yours, { touchesUsed: 1 }),
            [Orange, 1, false, false],
        ],
        [
            "two used: the third in gold",
            reading(TouchState.LastTouch, { touchesUsed: 2 }),
            [Orange, 2, true, false],
        ],
        [
            "two used and locked out: the gold stays",
            reading(TouchState.Teammate, { touchesUsed: 2, mustPlay: kai }),
            [Orange, 2, true, false],
        ],
        [
            "three used: full",
            reading(TouchState.MustCross, { touchesUsed: 3 }),
            [Orange, 3, false, true],
        ],
        [
            "their side: their pips, no gold",
            reading(TouchState.TheirSide, { ballSide: Blue, touchesUsed: 2 }),
            [Blue, 2, false, false],
        ],
    ] as const)("%s", (_, touch, [side, used, isLast, isFull]) => {
        expect(readPipRow(touch, Orange)).toEqual({
            side,
            used,
            total: 3,
            isLast,
            isFull,
        });
    });

    it("hides with the serve held, and with the touch limit off", () => {
        expect(readPipRow(reading(TouchState.Serve), Orange)).toBeNull();
        const unlimited = reading(TouchState.Yours, {
            touchesPerSide: null,
            touchesLeft: null,
        });
        expect(readPipRow(unlimited, Orange)).toBeNull();
    });
});

describe("readCourtMarks", () => {
    it.each([
        [
            "fresh: nothing, plain pill",
            reading(TouchState.Fresh, { mayTouch: true }),
            false,
            MateMode.Plain,
        ],
        [
            "yours: nothing, plain pill",
            reading(TouchState.Yours, { mayTouch: true, touchesUsed: 1 }),
            false,
            MateMode.Plain,
        ],
        [
            "yours after Kai's touch: his pill dim",
            reading(TouchState.Yours, {
                mayTouch: true,
                touchesUsed: 1,
                mustPlay: me,
            }),
            false,
            MateMode.Dim,
        ],
        [
            "teammate's: the mark, Kai must",
            reading(TouchState.Teammate, { touchesUsed: 1, mustPlay: kai }),
            true,
            MateMode.Must,
        ],
        [
            "last touch, yours: nothing",
            reading(TouchState.LastTouch, {
                mayTouch: true,
                touchesUsed: 2,
                mustPlay: me,
            }),
            false,
            MateMode.Dim,
        ],
        [
            "must cross: the mark, Kai dim",
            reading(TouchState.MustCross, { touchesUsed: 3 }),
            true,
            MateMode.Dim,
        ],
        [
            "their side: nothing",
            reading(TouchState.TheirSide, { ballSide: Blue }),
            false,
            MateMode.Plain,
        ],
        [
            "the serve: nothing",
            reading(TouchState.Serve, { mustPlay: me, mayTouch: true }),
            false,
            MateMode.Plain,
        ],
    ] as const)("%s", (_, touch, isBallMarked, mate) => {
        expect(readCourtMarks(touch, me)).toEqual({ isBallMarked, mate });
    });
});

describe("readSetKey", () => {
    const ready = {
        isSpent: false,
        secondsLeft: 0,
        cooldownSeconds: 2,
        isLockedOut: false,
    };
    it.each([
        ["ready, whatever the ball's range", ready, SetKeyState.Ready, 0],
        [
            "cooling, with the share to go",
            { ...ready, secondsLeft: 0.5 },
            SetKeyState.Cooling,
            0.25,
        ],
        [
            "spent for the side",
            { ...ready, isSpent: true },
            SetKeyState.Locked,
            0,
        ],
        [
            "locked out by the touch rule",
            { ...ready, isLockedOut: true },
            SetKeyState.Locked,
            0,
        ],
        [
            "locked out wins over cooling, its rim still filling",
            { ...ready, secondsLeft: 1, isLockedOut: true },
            SetKeyState.Locked,
            0.5,
        ],
        [
            "spent for the side from its own set, its rim filling from the press",
            { ...ready, secondsLeft: 2, isSpent: true },
            SetKeyState.Locked,
            1,
        ],
        [
            "spent for the side once its cooldown has run, with no rim and never ready",
            { ...ready, secondsLeft: -0.5, isSpent: true },
            SetKeyState.Locked,
            0,
        ],
    ] as const)("%s", (_, set, state, left) => {
        expect(readSetKey(set)).toEqual({ state, left });
    });
});

describe("placeBallMark", () => {
    const badge = 28;
    /** A round outline's reach, the same every way. */
    const round = (radius: number) => ({
        right: radius,
        left: radius,
        upRight: radius,
        upLeft: radius,
    });
    it("stands 9 px off the ball's upper right", () => {
        const { x, y } = placeBallMark({
            x: 960,
            y: 400,
            extents: round(50),
            unit: 1,
            badge,
            width: 1920,
            height: 1080,
            peakScale: 1.3,
        });
        expect(Math.hypot(x - 960, y - 400)).toBeCloseTo(50 + 9 + badge / 2);
        expect(x - 960).toBeCloseTo(400 - y);
    });

    //  At 1366 by 768 the unit is 0.71 px and the mark's 22 px floor is
    //  larger than 28 units, so a reach in units would put it on the ball.
    it.each([
        ["1366 by 768", 768 / 1080, 22],
        ["1920 by 1080", 1, 28],
        ["3440 by 1440", 1440 / 1080, 28 * (1440 / 1080)],
    ])("keeps its gap off the ball at %s", (_, unit, size) => {
        const { x, y } = placeBallMark({
            x: 700,
            y: 500,
            extents: round(180),
            unit,
            badge: size,
            width: 1920,
            height: 1080,
            peakScale: 1.3,
        });
        expect(Math.hypot(x - 700, y - 500) - 180 - size / 2).toBeCloseTo(9);
    });

    it("moves beside a high ball, 9 px off its edge, under the score band", () => {
        const placed = placeBallMark({
            x: 960,
            y: 120,
            extents: round(50),
            unit: 1,
            badge,
            width: 1920,
            height: 1080,
            peakScale: 1.3,
        });
        expect(placed).toEqual({ x: 960 + 50 + 9 + badge / 2, y: 150 });
    });

    it("keeps a low ball beside it at its own height", () => {
        const placed = placeBallMark({
            x: 960,
            y: 170,
            extents: round(60),
            unit: 1,
            badge,
            width: 1920,
            height: 1080,
            peakScale: 1.3,
        });
        expect(placed).toEqual({ x: 960 + 60 + 9 + badge / 2, y: 170 });
    });

    //  Where the mark stands at a scale-2 peak beside a 50 px ball: it
    //  keeps its whole peak and its 5.4 px alert ring on the screen.
    it.each([
        [
            "on the right with room",
            960,
            400,
            960 + 73 * Math.SQRT1_2,
            400 - 73 * Math.SQRT1_2,
        ],
        [
            "on the left at the right edge",
            1880,
            400,
            1880 - 73 * Math.SQRT1_2,
            400 - 73 * Math.SQRT1_2,
        ],
        [
            "beside a high ball on its left near the right edge",
            1818,
            120,
            1818 - 50 - 9 - 14,
            150,
        ],
        [
            "on the left where its scaled ring would pass the right edge",
            1813,
            120,
            1813 - 50 - 9 - 14,
            150,
        ],
        [
            "beside a high ball on its right near the left edge",
            102,
            120,
            102 + 50 + 9 + 14,
            150,
        ],
    ] as const)("stands %s", (_, x, y, placedX, placedY) => {
        const placed = placeBallMark({
            x,
            y,
            extents: round(50),
            unit: 1,
            badge,
            width: 1920,
            height: 1080,
            peakScale: 2,
        });
        expect(placed.x).toBeCloseTo(placedX);
        expect(placed.y).toBeCloseTo(placedY);
    });

    //  A near ball at the right edge: its outline stretches 400 px right
    //  and only 60 px left, so the mark on its left stands off the short
    //  side and stays on the screen.
    it("measures each side of a stretched outline on its own", () => {
        const placed = placeBallMark({
            x: 1700,
            y: 600,
            extents: { right: 400, left: 60, upRight: 300, upLeft: 70 },
            unit: 1,
            badge,
            width: 1920,
            height: 1080,
            peakScale: 1.3,
        });
        const reach = (70 + 9 + badge / 2) * Math.SQRT1_2;
        expect(placed.x).toBeCloseTo(1700 - reach);
        expect(placed.y).toBeCloseTo(600 - reach);
    });

    //  A near ball whose centre projects past the screen's edge: its
    //  diagonal places fall off the screen, so the mark stands level with
    //  it, 9 px off the outline's visible side.
    it.each([
        [
            "past the right edge",
            2592,
            { right: 900, left: 752, upRight: 800, upLeft: 657 },
            2592 - 752 - 9 - badge / 2,
        ],
        [
            "past the left edge",
            1920 - 2592,
            { right: 752, left: 900, upRight: 657, upLeft: 800 },
            1920 - 2592 + 752 + 9 + badge / 2,
        ],
    ])("stands level with a ball %s", (_, x, extents, placedX) => {
        const placed = placeBallMark({
            x,
            y: 732,
            extents,
            unit: 1,
            badge,
            width: 1920,
            height: 1080,
            peakScale: 1.3,
        });
        expect(placed.x).toBeCloseTo(placedX);
        expect(placed.y).toBe(732);
    });

    //  A near ball low at the bottom right of an ultrawide: its centre
    //  projects under the screen, so its upper right place still stands
    //  under the bottom edge, and the mark takes the upper left.
    it("gives way to the next place where the first passes the bottom edge", () => {
        const placed = placeBallMark({
            x: 2807,
            y: 1560,
            extents: { right: 300, left: 150, upRight: 103, upLeft: 196 },
            unit: 1440 / 1080,
            badge,
            width: 3440,
            height: 1440,
            peakScale: 1.3,
        });
        const reach = (196 + 9 + badge / 2) * Math.SQRT1_2;
        expect(placed.x).toBeCloseTo(2807 - reach);
        expect(placed.y).toBeCloseTo(1560 - reach);
    });

    it("stands beside a stretched high ball off its own side's edge", () => {
        const placed = placeBallMark({
            x: 1700,
            y: 120,
            extents: { right: 400, left: 60, upRight: 300, upLeft: 70 },
            unit: 1,
            badge,
            width: 1920,
            height: 1080,
            peakScale: 1.3,
        });
        expect(placed).toEqual({ x: 1700 - 60 - 9 - badge / 2, y: 150 });
    });
});

describe("readTouchCue", () => {
    const touch = (isFinal: boolean, side = Orange) => ({
        side,
        isFinal,
        atSeconds: 10,
    });
    const full = (side: Side) => ({
        side,
        used: 3,
        total: 3,
        isLast: false,
        isFull: true,
        flashAt: 10,
    });
    it.each([
        ["a side's final touch, fresh", touch(true), 0.1, full(Orange)],
        ["the other side's, as its own", touch(true, Blue), 0, full(Blue)],
        ["a touch that is not the final one", touch(false), 0, null],
        ["a final touch at the age limit", touch(true), 0.5, full(Orange)],
        ["a final touch past the age limit", touch(true), 0.51, null],
        [
            "a final touch 30 ticks old, read from game seconds",
            touch(true),
            482 / 60 - 452 / 60,
            full(Orange),
        ],
    ] as const)("%s", (_, record, ageSeconds, row) => {
        expect(readTouchCue(record, { ageSeconds, touchesPerSide: 3 })).toEqual(
            row,
        );
    });
});

describe("readLockoutSince", () => {
    //  The last lockout's start, whether the player is locked out, the
    //  newest counted touch that starts one, and now.
    it.each([
        ["starts with the lockout", null, true, -Infinity, 10, 10],
        ["holds while no touch starts another", 10, true, 10, 10.25, 10],
        [
            "starts anew at the player's own touch inside it, a frame missed",
            10,
            true,
            10.84,
            10.86,
            10.84,
        ],
        [
            "starts anew at the side's final touch, where a stall merged the free moment",
            10,
            true,
            10.5,
            10.86,
            10.5,
        ],
        ["ends with the lockout", 10, false, 10, 11, null],
    ] as const)("%s", (_, since, isLockedOut, ownTouchAt, now, expected) => {
        expect(readLockoutSince(since, isLockedOut, ownTouchAt, now)).toBe(
            expected,
        );
    });
});

describe("readClosingSpeed", () => {
    it("reads a steady 3 m/s at 60 Hz as 3 once the window fills", () => {
        const samples: DistanceSample[] = [];
        let speed = 0;
        for (let frame = 0; frame <= 30; frame++)
            speed = readClosingSpeed(
                samples,
                frame / 60,
                10 - (3 * frame) / 60,
            );
        expect(speed).toBeCloseTo(3, 6);
        expect(samples.length).toBeLessThanOrEqual(8);
    });

    it("reads 3.5 m/s at 30 Hz three frames after the closing starts", () => {
        //  The distance at the window's start lies between two frames, so
        //  it is interpolated there rather than read a frame early.
        const samples: DistanceSample[] = [];
        let speed = 0;
        for (let frame = 990; frame <= 1003; frame++)
            speed = readClosingSpeed(
                samples,
                frame / 30,
                8.3 - (3.5 * Math.max(0, frame - 1000)) / 30,
            );
        expect(speed).toBeCloseTo(3.5, 6);
    });

    it("reads nothing from one sample", () => {
        expect(readClosingSpeed([], 0, 10)).toBe(0);
    });
});

describe("placeEdgeArrow", () => {
    const screen = { width: 1920, height: 1080, unit: 1 };
    const ultrawide = { width: 3440, height: 1440, unit: 1440 / 1080 };
    const square = { width: 1440, height: 1080, unit: 1 };
    it("hides while the teammate is on the screen", () => {
        expect(
            placeEdgeArrow({ ...screen, x: 600, y: 500, isBehind: false }),
        ).toBeNull();
    });

    //  The arrow's tip stands 22 units in from the screen's own edge at
    //  every aspect, and its height stays in the middle band, 30% to 62%
    //  of the screen's height, where an eye on the ball catches it.
    it.each([
        ["16:9, off the left", screen, -200, 500, false, "left", 22, 500],
        ["16:9, off the right", screen, 2300, 400, false, "right", 1898, 400],
        [
            "16:9, off the left high: held at the band's top",
            screen,
            -50,
            20,
            false,
            "left",
            22,
            1080 * 0.3,
        ],
        [
            "16:9, off the right low: held at the band's foot",
            screen,
            2000,
            1070,
            false,
            "right",
            1898,
            1080 * 0.62,
        ],
        [
            "16:9, behind the camera on the left: the arrow points right",
            screen,
            600,
            500,
            true,
            "right",
            1898,
            500,
        ],
        [
            "21:9, off the right: at the screen's edge, not the 16:9 column",
            ultrawide,
            3600,
            700,
            false,
            "right",
            3440 - 22 * (1440 / 1080),
            700,
        ],
        [
            "21:9, off the left low",
            ultrawide,
            -300,
            1400,
            false,
            "left",
            22 * (1440 / 1080),
            1440 * 0.62,
        ],
        ["4:3, off the left", square, -40, 600, false, "left", 22, 600],
        [
            "4:3, off the right high",
            square,
            1500,
            100,
            false,
            "right",
            1418,
            1080 * 0.3,
        ],
    ] as const)("%s", (_, size, x, y, isBehind, side, placedX, placedY) => {
        const placed = placeEdgeArrow({ ...size, x, y, isBehind });
        expect(placed?.side).toBe(side);
        expect(placed?.x).toBeCloseTo(placedX);
        expect(placed?.y).toBeCloseTo(placedY);
    });
});

describe("stepEscalation", () => {
    const calm: EscalationState = { key: null, hasFired: false };
    const near = { metres: 6, closingSpeed: 4, secondsSinceOwnTouch: 1 };

    it.each([
        ["not locked out", { ...near, lockoutKey: null }, false],
        ["locked out, close and closing", { ...near, lockoutKey: 1 }, true],
        ["too far", { ...near, lockoutKey: 1, metres: 8.5 }, false],
        [
            "closing too slowly",
            { ...near, lockoutKey: 1, closingSpeed: 2.9 },
            false,
        ],
        [
            "too soon after the player's own touch",
            { ...near, lockoutKey: 1, secondsSinceOwnTouch: 0.5 },
            false,
        ],
        [
            "on the tick the quiet ends, read from game seconds",
            {
                ...near,
                lockoutKey: 1,
                secondsSinceOwnTouch: 6036 / 60 - 6000 / 60,
            },
            true,
        ],
    ] as const)("%s", (_, input, fire) => {
        expect(stepEscalation(calm, input).fire).toBe(fire);
    });

    it("fires at 8 m for a steady 3 m/s from rest at 60 Hz", () => {
        const samples: DistanceSample[] = [];
        let state = calm;
        let firedAt: number | null = null;
        for (let frame = 0; frame <= 60 && firedAt === null; frame++) {
            const seconds = 1 + frame / 60;
            const metres = 9 - 3 * Math.max(0, seconds - 1.1);
            const step = stepEscalation(state, {
                lockoutKey: 1,
                metres,
                closingSpeed: readClosingSpeed(samples, seconds, metres),
                secondsSinceOwnTouch: Infinity,
            });
            state = step.state;
            if (step.fire) firedAt = metres;
        }
        expect(firedAt).not.toBeNull();
        expect(firedAt).toBeGreaterThan(7.94);
    });

    it("fires on the one eligible frame at 30 Hz, closing at 3.5 m/s", () => {
        const samples: DistanceSample[] = [];
        let state = calm;
        let fired: number | null = null;
        for (let frame = 990; frame <= 1003; frame++) {
            const metres = 8.3 - (3.5 * Math.max(0, frame - 1000)) / 30;
            const step = stepEscalation(state, {
                lockoutKey: 1,
                metres,
                closingSpeed: readClosingSpeed(samples, frame / 30, metres),
                secondsSinceOwnTouch: Infinity,
            });
            state = step.state;
            if (step.fire) fired = frame;
        }
        expect(fired).toBe(1003);
    });

    it("fires once a lockout, and again in the next", () => {
        const first = stepEscalation(calm, { ...near, lockoutKey: 1 });
        const again = stepEscalation(first.state, { ...near, lockoutKey: 1 });
        const next = stepEscalation(again.state, { ...near, lockoutKey: 2 });
        expect([first.fire, again.fire, next.fire]).toEqual([
            true,
            false,
            true,
        ]);
    });
});

describe("readBoostSegments", () => {
    it.each([
        [0, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
        [1, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]],
        [0.25, [1, 1, 0.5, 0, 0, 0, 0, 0, 0, 0]],
        [0.62, [1, 1, 1, 1, 1, 1, 0.2, 0, 0, 0]],
    ])("%s of the bar", (share, fills) => {
        const segments = readBoostSegments(share, 10);
        segments.forEach((fill, index) =>
            expect(fill).toBeCloseTo(fills[index] ?? -1),
        );
    });
});

describe("stepAlert", () => {
    //  A pulse fired at 10 s in the lockout that began at 9 s, lasting
    //  0.35 s; each row is the next frame.
    const firing: AlertState = { key: 9, until: 10.35, isPending: false };
    const calm: AlertState = { key: null, until: -Infinity, isPending: false };
    const frame = {
        key: 9,
        isShown: true,
        fire: false,
        isEligible: true,
        now: 10.1,
    };
    it.each([
        ["holds through its time", frame, true],
        ["ends at its time", { ...frame, now: 10.4 }, false],
        ["ends when the badge hides", { ...frame, isShown: false }, false],
        ["ends when the lockout ends", { ...frame, key: null }, false],
        [
            "ends when a new lockout follows in the same update",
            { ...frame, key: 10.05 },
            false,
        ],
    ] as const)("%s", (_, next, isAlert) => {
        const state = stepAlert(firing, next, 0.35);
        expect(next.now < state.until).toBe(isAlert);
    });

    it("starts when the escalation fires", () => {
        expect(
            stepAlert(calm, { ...frame, key: 9, fire: true, now: 10 }, 0.35),
        ).toEqual({ key: 9, until: 10.35, isPending: false });
    });

    it("does not come back with the badge in the next lockout", () => {
        const hidden = stepAlert(firing, { ...frame, isShown: false }, 0.35);
        const shown = stepAlert(hidden, { ...frame, now: 10.15 }, 0.35);
        expect(10.15 < shown.until).toBe(false);
    });

    it("waits for the badge where it fires off camera, then pulses on the first eligible frame it shows", () => {
        const hidden = { ...frame, isShown: false };
        let state = stepAlert(calm, { ...hidden, fire: true, now: 10 }, 0.35);
        expect(state.isPending).toBe(true);
        state = stepAlert(state, { ...hidden, now: 10.033 }, 0.35);
        state = stepAlert(
            state,
            { ...frame, isEligible: false, now: 10.067 },
            0.35,
        );
        expect(10.067 < state.until).toBe(false);
        state = stepAlert(state, { ...frame, now: 10.1 }, 0.35);
        expect(state).toEqual({ key: 9, until: 10.45, isPending: false });
    });

    it("drops a waiting pulse when its lockout ends before the badge returns", () => {
        const hidden = { ...frame, isShown: false };
        let state = stepAlert(calm, { ...hidden, fire: true, now: 10 }, 0.35);
        state = stepAlert(state, { ...hidden, key: null, now: 10.033 }, 0.35);
        state = stepAlert(state, { ...frame, key: 11, now: 10.067 }, 0.35);
        expect(state.isPending).toBe(false);
        expect(10.067 < state.until).toBe(false);
    });
});

describe("isNewLockout", () => {
    //  The side's counted touch before a teammate's final touch, and the
    //  final touch's count.
    it.each([
        [
            "after the player's own touch just before it",
            { isOwn: true, count: 2 },
            3,
            false,
        ],
        [
            "after the teammate's touch and a block",
            { isOwn: false, count: 2 },
            3,
            true,
        ],
        [
            "after the player's touch of an earlier run",
            { isOwn: true, count: 1 },
            3,
            true,
        ],
        ["with no touch of the side before it", null, 3, true],
    ] as const)("%s", (_, previous, count, isNew) => {
        expect(isNewLockout(previous, { count })).toBe(isNew);
    });
});

describe("the flash queue", () => {
    const final = (flashAt: number) => ({
        side: Orange,
        used: 3,
        total: 3,
        isLast: false,
        isFull: true,
        flashAt,
    });
    const empty: FlashQueue = {
        cues: [],
        startedAt: null,
        lastTouchAt: -Infinity,
        isInterrupted: false,
    };
    /** The head's flash time at each frame from `from`, a frame each
     *  1/30 s, after `queue`. */
    function heads(queue: FlashQueue, from: number, frames: number) {
        const shown: (number | null)[] = [];
        for (let frame = 0; frame < frames; frame++) {
            queue = advanceFlashQueue(queue, from + frame / 30);
            shown.push(queue.cues[0]?.row.flashAt ?? null);
        }
        return shown;
    }

    it("shows one final touch for its 0.4 s", () => {
        const queue = hearFlashTouch(empty, { atSeconds: 10 }, final(10));
        const shown = heads(queue, 10.1, 14);
        expect(shown.filter((at) => at === 10).length).toBeGreaterThanOrEqual(
            12,
        );
        expect(shown.at(-1)).toBeNull();
    });

    it("shows two final touches of one side that one frame brings, each in turn", () => {
        let queue = hearFlashTouch(empty, { atSeconds: 10 }, final(10));
        queue = hearFlashTouch(queue, { atSeconds: 10.267 }, final(10.267));
        const shown = heads(queue, 10.3, 20);
        expect(shown.slice(0, 2)).toEqual([10, 10]);
        expect(shown).toContain(10.267);
        expect(shown.indexOf(10.267)).toBeLessThan(7);
    });

    it("ends a shown flash at once when the side touches again, for the live count", () => {
        let queue = advanceFlashQueue(
            hearFlashTouch(empty, { atSeconds: 10 }, final(10)),
            10.1,
        );
        queue = hearFlashTouch(queue, { atSeconds: 10.13 }, null);
        expect(heads(queue, 10.15, 3)).toEqual([null, null, null]);
    });

    it("plays a flash's animation where the side's next touch came in the same update", () => {
        let queue = hearFlashTouch(empty, { atSeconds: 10 }, final(10));
        queue = hearFlashTouch(queue, { atSeconds: 10.13 }, null);
        expect(heads(queue, 10.15, 7)).toEqual([10, 10, 10, 10, 10, 10, null]);
    });

    it("ends a shown flash at once when the side's next final touch arrives on its own", () => {
        let queue = advanceFlashQueue(
            hearFlashTouch(empty, { atSeconds: 10 }, final(10)),
            10.1,
        );
        queue = hearFlashTouch(queue, { atSeconds: 10.267 }, final(10.267));
        expect(heads(queue, 10.15, 2)).toEqual([10.267, 10.267]);
    });

    it("keeps each cue's sound with its own flash", () => {
        let queue = hearFlashTouch(empty, { atSeconds: 10 }, final(10), true);
        queue = hearFlashTouch(
            queue,
            { atSeconds: 10.267 },
            final(10.267),
            false,
        );
        expect(queue.cues.map((cue) => cue.isLocal)).toEqual([true, false]);
    });
});

describe("readApproach", () => {
    it("samples while the player may still touch, so the first locked-out frame reads the approach", () => {
        const samples: DistanceSample[] = [];
        let speed: number | null = null;
        for (let frame = 297; frame <= 300; frame++)
            speed = readApproach(samples, {
                isDrawn: true,
                seconds: frame / 30,
                metres: 8.25 - (3.5 * (frame - 297)) / 30,
            });
        expect(speed).toBeCloseTo(3.5, 6);
    });

    it("starts afresh after a gap in the poses", () => {
        const samples: DistanceSample[] = [];
        readApproach(samples, { isDrawn: true, seconds: 10, metres: 9 });
        expect(
            readApproach(samples, {
                isDrawn: false,
                seconds: 10.05,
                metres: 0,
            }),
        ).toBeNull();
        expect(
            readApproach(samples, { isDrawn: true, seconds: 10.1, metres: 5 }),
        ).toBe(0);
    });
});

describe("isOnScreen", () => {
    const size = { width: 1920, height: 1080 };
    it.each([
        ["the middle", { x: 960, y: 540 }, true],
        [
            "past the left edge, in front of the camera",
            { x: -74.75, y: 480 },
            false,
        ],
        ["past the bottom", { x: 960, y: 1100 }, false],
        ["no place", null, false],
    ] as const)("%s", (_, point, isShown) => {
        expect(isOnScreen(point, size)).toBe(isShown);
    });
});

describe("readScoringSide", () => {
    //  The scoring side's digit takes its team's colour for the point's
    //  beat, and no other phase lights one.
    it.each([
        ["a point to orange", MatchPhase.Point, Orange, Orange],
        ["a point to blue", MatchPhase.Point, Blue, Blue],
        ["the countdown after it", MatchPhase.Countdown, Orange, null],
        ["the rally", MatchPhase.Playing, Blue, null],
        ["the match's end", MatchPhase.Over, Orange, null],
        ["a point with no side yet", MatchPhase.Point, null, null],
    ] as const)("%s", (_, phase, pointSide, scoring) => {
        expect(readScoringSide({ phase, pointSide })).toBe(scoring);
    });
});

describe("isRallyLive", () => {
    it.each([
        ["the ball in play", MatchPhase.Playing, RallyPhase.Rally, true],
        ["the serve held", MatchPhase.Playing, RallyPhase.Serving, false],
        ["the countdown", MatchPhase.Countdown, RallyPhase.Serving, false],
        ["the point's beat", MatchPhase.Point, RallyPhase.Dead, false],
        ["free practice", MatchPhase.Off, RallyPhase.Free, false],
        ["no ball", MatchPhase.Playing, null, false],
        ["no match", null, RallyPhase.Rally, false],
    ] as const)("%s", (_, matchPhase, rallyPhase, isLive) => {
        expect(isRallyLive({ matchPhase, rallyPhase })).toBe(isLive);
    });
});

describe("readSetRimSeconds", () => {
    const tuning = { setCooldownSeconds: 8, setWhiffSeconds: 2 };

    it.each([
        ["a set's cooldown, first seen at once", 8, 8],
        ["a set's cooldown, first seen a step late", 7.95, 8],
        ["a whiff's, first seen at once", 2, 2],
        ["a whiff's, first seen a step late", 1.95, 2],
        ["a whiff's, the predicted press a step ahead of the clock", 2.05, 2],
        ["a set's, the predicted press a step ahead of the clock", 8.05, 8],
    ])("fills over %s", (_, firstLeft, seconds) => {
        expect(readSetRimSeconds(firstLeft, tuning)).toBe(seconds);
    });

    it("starts a whiff's rim empty, not three quarters full", () => {
        const seconds = readSetRimSeconds(2, tuning);
        expect(1 - 2 / seconds).toBe(0);
    });

    it("fills over the seconds it found where a tuning change left no span that fits", () => {
        expect(readSetRimSeconds(12, tuning)).toBe(12);
    });
});

describe("placeNames", () => {
    const tag = { x: 200, y: 120, width: 60, height: 20 };
    const ball = { x: 200, y: 110, width: 20, height: 20 };
    const ring = { x: 200, y: 240, width: 80, height: 12 };
    const play = { protectedBoxes: [ball, ring], gap: 3 };

    it("keeps a clear name over its car at full strength", () => {
        const foe = { ...tag, x: 300, metres: 65 };
        expect(
            placeNames({ ...play, mate: null, foes: [foe] }).foes[0],
        ).toEqual({ x: 300, y: 120, isDim: false, layer: 1 });
    });
    it.each([
        ["ball", ball],
        ["ring", ring],
    ] as const)(
        "keeps either name on its car over the %s, dimmed",
        (_, mark) => {
            const name = { ...tag, x: mark.x + 10, y: mark.y };
            const placed = placeNames({
                ...play,
                mate: name,
                foes: [{ ...name, metres: 50 }],
            });
            expect(placed.mate).toEqual({ ...name, isDim: true });
            expect(placed.foes[0]).toMatchObject({
                x: name.x,
                y: name.y,
                isDim: true,
            });
        },
    );
    it("dims a name in place over the crossed ball at its peak", () => {
        const mate = { ...tag, x: 260, width: 120, height: 52 };
        const placed = placeNames({
            ...play,
            protectedBoxes: [],
            mate,
            badge: { x: 228, y: 91, diameter: 28, peakScale: 1.3 },
            foes: [],
        });
        expect(placed.mate).toEqual({ ...mate, isDim: true });
    });
    it("keeps names that overlap on their cars, the nearer drawn over the farther", () => {
        const mate = { ...tag, x: 100, y: 300 };
        const far = { ...tag, x: 110, y: 300, metres: 40 };
        const near = { ...tag, x: 100, y: 302, metres: 30 };
        const placed = placeNames({
            ...play,
            protectedBoxes: [],
            mate,
            foes: [far, near],
        });
        expect(placed.mate).toEqual({ ...mate, isDim: false });
        expect(placed.foes.map(({ x, y }) => ({ x, y }))).toEqual([
            { x: 110, y: 300 },
            { x: 100, y: 302 },
        ]);
        expect(placed.foes.map(({ layer }) => layer)).toEqual([1, 2]);
    });
    it("slides the off-screen cue vertically and keeps it on its edge", () => {
        const edge = { ...tag, x: 35, y: 510 };
        const mark = { ...ball, x: 35, y: 505 };
        const placed = placeNames({
            ...play,
            protectedBoxes: [mark],
            mate: edge,
            edgeHeight: 1080,
            foes: [],
        });
        expect(placed.mate).toEqual({ ...edge, y: 528, isDim: false });
    });
    it("takes the farther way around a mark when the nearer one leaves the arrow band", () => {
        const edge = { ...tag, x: 35, y: 340 };
        const mark = { ...ball, x: 35, y: 345 };
        // Moving up puts the center at 312, above the band at 324.
        const placed = placeNames({
            ...play,
            protectedBoxes: [mark],
            mate: edge,
            edgeHeight: 1080,
            foes: [],
        });
        expect(placed.mate).toEqual({ ...edge, y: 368, isDim: false });
    });
});

describe("readRingRise", () => {
    const arena = {
        ...readArenaNumbers(pinnedCourtTuning),
        length: 76,
        width: 50,
        cornerCut: 6,
        curveRadius: 2.56,
    };
    it.each([
        ["flat sand", 0, 0, 0],
        ["side", 0, -22, 0.208],
        ["end", 35, 0, 0.208],
        ["diagonal", 31, 26 - 3 * Math.SQRT2, 0.208],
        ["wall", 38, 0, 2.56],
    ] as const)("follows the actual climb at the %s", (_, x, z, rise) => {
        expect(readRingRise({ arena, x, z, radius: 1.45 })).toBeCloseTo(
            rise,
            2,
        );
    });
});

describe("readRingBox", () => {
    const size = { width: 1920, height: 1080 };
    const camera = new PerspectiveCamera(
        60,
        size.width / size.height,
        0.1,
        200,
    );
    camera.position.set(0, 2, 0);
    camera.updateMatrixWorld();

    it("protects the rim at a grazing angle, including the minimum height", () => {
        const centre = { x: 0, y: 0, z: -60 };
        const box = readRingBox({ centre, radius: 1.5, camera, size });
        const rim = readScreenPoint({ ...centre, x: 1.5 }, camera, size);
        expect(box).not.toBeNull();
        if (!box) return;
        expect(box.height).toBeGreaterThanOrEqual(14);
        expect(box.x + box.width / 2).toBeGreaterThan(rim.x);
        expect(box.y).toBeGreaterThan(rim.y);
        expect(box.y - box.height).toBeLessThan(rim.y);
    });

    it("protects the part of the ring that runs up the curved boards", () => {
        const centre = { x: 0, y: 0, z: -30 };
        const box = readRingBox({ centre, radius: 1.5, camera, size, rise: 2 });
        const rim = readScreenPoint({ ...centre, y: 1.2 }, camera, size);
        expect(box).not.toBeNull();
        if (box) expect(box.y - box.height).toBeLessThan(rim.y);
    });

    it("keeps the name just above a ring three metres from the side wall", () => {
        const arena = {
            ...readArenaNumbers(pinnedCourtTuning),
            width: 50,
            curveRadius: 2.56,
        };
        const centre = { x: 0, y: 0, z: -22 };
        const radius = 1.45;
        const rise = readRingRise({ arena, ...centre, radius });
        const box = readRingBox({ centre, radius, camera, size, rise });
        expect(box).not.toBeNull();
        if (!box) return;
        const mate = { x: 960, y: 595, width: 80, height: 52 };
        expect(
            placeNames({
                mate,
                foes: [],
                protectedBoxes: [box],
                gap: 3,
            }).mate,
        ).toEqual({ ...mate, isDim: false });
    });

    it("does not reserve space for a ring behind the camera", () => {
        expect(
            readRingBox({
                centre: { x: 0, y: 0, z: 5 },
                radius: 1.5,
                camera,
                size,
            }),
        ).toBeNull();
    });
});
