// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    activityWindowSeconds,
    hasWave,
    isFullPay,
    markWave,
    maskWaves,
    readActivityWindow,
} from "../../src/night/activity";
import { nightTable } from "../../src/night/table";

const maskOf = (...waves: number[]) =>
    waves.reduce((mask, wave) => markWave(mask, wave), 0);

describe("a fight's activity", () => {
    it("cuts a fight into 30 s windows from its start", () => {
        expect(activityWindowSeconds).toBe(30);
        expect(readActivityWindow(100, 99)).toBe(-1);
        expect(readActivityWindow(100, 100)).toBe(0);
        expect(readActivityWindow(100, 129.9)).toBe(0);
        expect(readActivityWindow(100, 130)).toBe(1);
    });

    it("marks each wave once, and nothing outside the mask", () => {
        const mask = maskOf(1, 3, 3);
        expect([1, 2, 3].map((wave) => hasWave(mask, wave))).toEqual([
            true,
            false,
            true,
        ]);
        expect(markWave(mask, 0)).toBe(mask);
        expect(markWave(mask, maskWaves + 1)).toBe(mask);
    });

    it("holds every wave of every night the table plans", () => {
        for (const row of nightTable)
            expect(row.waves.length).toBeLessThanOrEqual(maskWaves);
        //  The saved record's integer keeps every bit as a positive int.
        expect(maskOf(maskWaves)).toBeGreaterThan(0);
        expect(Number.isSafeInteger(maskOf(maskWaves))).toBe(true);
    });

    it("pays in full for half the waves fought, rounded up, one of the last two among them", () => {
        //  Five waves fought: three needed, one of waves 4 and 5.
        expect(isFullPay(maskOf(1, 2, 4), 5)).toBe(true);
        expect(isFullPay(maskOf(3, 4, 5), 5)).toBe(true);
        expect(isFullPay(maskOf(1, 2, 3), 5)).toBe(false);
        expect(isFullPay(maskOf(4, 5), 5)).toBe(false);
        //  Three waves: two, one of waves 2 and 3.
        expect(isFullPay(maskOf(1, 2), 3)).toBe(true);
        expect(isFullPay(maskOf(3), 3)).toBe(false);
        //  One wave: that one.
        expect(isFullPay(maskOf(1), 1)).toBe(true);
        expect(isFullPay(0, 1)).toBe(false);
        expect(isFullPay(maskOf(1), 0)).toBe(false);
    });

    it("counts a late helper's waves from the first wave the helper counts in", () => {
        //  From wave 2 of 5: two of waves 2 to 5, one of 4 and 5.
        expect(isFullPay(maskOf(2, 5), 5, 2)).toBe(true);
        expect(isFullPay(maskOf(5), 5, 2)).toBe(false);
        //  A wave before the first counted one counts for nothing.
        expect(isFullPay(maskOf(1, 5), 5, 2)).toBe(false);
    });
});
