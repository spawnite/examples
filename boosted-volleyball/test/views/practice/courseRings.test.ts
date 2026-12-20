// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CourseId } from "../../../src/practice/activity";
import { courseLayouts } from "../../../src/practice/courses";
import {
    isBeaconShown,
    isOutlineShown,
    createRingGuide,
    ringStrength,
    readMarkStrength,
    readPointerGoal,
    readRingStrength,
} from "../../../src/views/practice/courseRings";

describe("the rings by their place in the order", () => {
    it("draws the ring to take strong, the next lighter, and the rest not at all", () => {
        const strengths = [3, 4, 5, 6, 9].map((index) =>
            readRingStrength(index, 3),
        );
        expect(strengths[0]).toBe(1);
        expect(strengths[1]).toBeGreaterThan(0.05);
        expect(strengths[1]).toBeLessThan(strengths[0]);
        //  The one after shows only as its thin outline, the rest nothing.
        expect(strengths.slice(2)).toEqual([0, 0, 0]);
    });

    it.each([
        { ahead: 0, isGoalBehind: false, shown: "full" },
        { ahead: 1, isGoalBehind: false, shown: "faint" },
        { ahead: 2, isGoalBehind: false, shown: "none" },
        { ahead: 6, isGoalBehind: false, shown: "none" },
        { ahead: -1, isGoalBehind: false, shown: "none" },
        { ahead: 0, isGoalBehind: true, shown: "full" },
        { ahead: 1, isGoalBehind: true, shown: "none" },
        { ahead: 2, isGoalBehind: true, shown: "none" },
    ])(
        "draws a ring $ahead past the one to take, the goal behind $isGoalBehind: $shown",
        ({ ahead, isGoalBehind, shown }) => {
            const strength = readRingStrength(3 + ahead, 3, isGoalBehind);
            if (shown === "full") expect(strength).toBe(1);
            else if (shown === "none") expect(strength).toBe(0);
            else {
                expect(strength).toBeGreaterThan(0.05);
                expect(strength).toBeLessThan(0.5);
            }
        },
    );

    it.each([
        { gate: 3, isGoalBehind: false, isShown: true },
        { gate: 3, isGoalBehind: true, isShown: false },
        { gate: 8, isGoalBehind: false, isShown: false },
        { gate: 9, isGoalBehind: false, isShown: false },
    ])(
        "outlines the ring after the next for ring $gate of 10, the goal behind $isGoalBehind: $isShown",
        ({ gate, isGoalBehind, isShown }) => {
            expect(isOutlineShown(gate, 10, isGoalBehind)).toBe(isShown);
        },
    );

    it.each([
        { ahead: 0, isGoalBehind: false, strength: 1 },
        { ahead: 1, isGoalBehind: false, strength: 0.45 },
        { ahead: 0, isGoalBehind: true, strength: 1 },
        { ahead: 1, isGoalBehind: true, strength: 0 },
    ])(
        "marks under a ring $ahead past the one to take, the goal behind $isGoalBehind, at $strength",
        ({ ahead, isGoalBehind, strength }) => {
            expect(readMarkStrength(3 + ahead, 3, isGoalBehind)).toBe(strength);
        },
    );

    it("marks the sea or sand under the ring to take and the next only", () => {
        expect(
            [2, 3, 4, 5, 8].map((index) => readMarkStrength(index, 3)),
        ).toEqual([0, 1, 0.45, 0, 0]);
    });
});

describe("the pointer and the beacon", () => {
    const lap = courseLayouts[CourseId.BayGrandLap];
    const rings = lap.gates.length;

    it("points at the ring to take, then at the landing deck after the last", () => {
        expect(readPointerGoal(lap, 0)).toEqual(lap.gates[0].center);
        expect(readPointerGoal(lap, rings - 1)).toEqual(
            lap.gates[rings - 1].center,
        );
        expect(readPointerGoal(lap, rings)).toEqual(lap.endPad.center);
    });

    it("points nowhere once the result shows", () => {
        expect(readPointerGoal(lap, rings, true)).toBeNull();
        expect(readPointerGoal(lap, 0, true)).toBeNull();
    });

    it("lights the landing deck's beacon once the landing is the one to take", () => {
        expect(isBeaconShown(lap, rings - 1)).toBe(false);
        expect(isBeaconShown(lap, rings)).toBe(true);
    });
});

describe("waiting for a ring crossing", () => {
    const behind = {
        gateIndex: 1,
        repEpoch: 3,
        isBehind: true,
        nowSeconds: 0,
        roundTripMilliseconds: 40,
        jitterMilliseconds: 5,
    };
    it("keeps the next ring visible through a slow round trip without flashing the pointer", () => {
        const guide = createRingGuide();
        const slow = {
            ...behind,
            roundTripMilliseconds: 420,
            jitterMilliseconds: 25,
        };
        guide(slow);
        const waiting = guide({ ...slow, nowSeconds: 0.39 });
        expect(waiting.isPointerHidden).toBe(true);
        expect(readRingStrength(2, 1, waiting.isTurnBack)).toBe(
            ringStrength.next,
        );
        const confirmed = guide({
            ...slow,
            gateIndex: 2,
            nowSeconds: 0.44,
            isBehind: false,
        });
        expect(confirmed.isPointerHidden).toBe(false);
        expect(readRingStrength(2, 2, confirmed.isTurnBack)).toBe(
            ringStrength.target,
        );
    });

    it.each([{ gateIndex: 2 }, { repEpoch: 4 }])(
        "starts a fresh wait after %o",
        (change) => {
            const guide = createRingGuide();
            guide(behind);
            expect(
                guide({ ...behind, nowSeconds: 0.279 }).isPointerHidden,
            ).toBe(true);
            expect(guide({ ...behind, nowSeconds: 0.28 }).isTurnBack).toBe(
                true,
            );
            expect(
                guide({ ...behind, ...change, nowSeconds: 0.3 })
                    .isPointerHidden,
            ).toBe(true);
        },
    );

    it("restores missed-ring guidance even with a stale ping", () => {
        const guide = createRingGuide();
        guide({ ...behind, roundTripMilliseconds: 4000 });
        const missed = guide({ ...behind, nowSeconds: 1 });
        expect(missed.isPointerHidden).toBe(false);
        expect(missed.isTurnBack).toBe(true);
        expect(
            guide({ ...behind, nowSeconds: 1.1, isBehind: false }).isTurnBack,
        ).toBe(false);
    });
});
