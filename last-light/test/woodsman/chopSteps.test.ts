// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    easeFeetWeight,
    readStepLift,
    readStepShares,
} from "../../src/woodsman/chopSteps";

//  The steps' shapes; `chopWarpPose.test.tsx` reads the feet on the page.

describe("readStepShares", () => {
    it("keeps one foot near the ground as the other steps", () => {
        //  At the handoff both lifts are equal, the highest the lower
        //  foot gets even on a full backstep or the return to his stance.
        const lifts = readStepShares(0.5).map((step) =>
            readStepLift(step, 0.45),
        );
        expect(Math.min(...lifts)).toBeLessThan(0.02);
    });

    it("steps the first foot as the warp starts and the second as it arrives", () => {
        expect(readStepShares(0)).toEqual([0, 0]);
        expect(readStepShares(1)).toEqual([1, 1]);
        const [first, second] = readStepShares(0.3);
        expect(first).toBeGreaterThan(0);
        expect(second).toBe(0);
        const [firstLate, secondLate] = readStepShares(0.7);
        expect(firstLate).toBe(1);
        expect(secondLate).toBeGreaterThan(0);
        expect(secondLate).toBeLessThan(1);
    });
});

describe("readStepLift", () => {
    it("lifts a foot off the ground at a step's middle alone, lower on a short step", () => {
        expect(readStepLift(0, 0.5)).toBe(0);
        expect(readStepLift(1, 0.5)).toBeCloseTo(0, 9);
        expect(readStepLift(0.5, 0.5)).toBeCloseTo(0.07);
        expect(readStepLift(0.5, 0.1)).toBeCloseTo(0.04);
    });
});

describe("easeFeetWeight", () => {
    it.each([
        [
            "takes its first weight at once, as a warp starts",
            null,
            0.4,
            0.1,
            0.4,
        ],
        [
            "eases down to his legs' as he walks off, a fifth a 0.04 s frame",
            1,
            0.5,
            0.04,
            0.8,
        ],
        ["reaches his legs' weight where it is near", 0.55, 0.5, 0.04, 0.5],
        ["eases back up as he stands again", 0.5, 1, 0.02, 0.6],
        ["holds where no time passed", 0.7, 0, 0, 0.7],
    ] as const)("%s", (_, from, to, seconds, weight) => {
        expect(easeFeetWeight({ from, to, seconds })).toBeCloseTo(weight, 9);
    });
});
