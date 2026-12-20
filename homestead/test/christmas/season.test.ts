// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isChristmasSeason,
    readAddressSeason,
} from "../../src/christmas/calendar";

//  The season runs from the first of December to Twelfth Night, the
//  sixth of January, by the player's own calendar.

/** Midday or one minute either side of midnight, by the local clock. */
const on = (year: number, month: number, day: number, hour = 12, minute = 0) =>
    new Date(year, month - 1, day, hour, minute);

describe("isChristmasSeason", () => {
    it("starts on the first of December", () => {
        expect(isChristmasSeason(on(2026, 11, 30, 23, 59))).toBe(false);
        expect(isChristmasSeason(on(2026, 12, 1, 0, 0))).toBe(true);
    });

    it("ends after the sixth of January", () => {
        expect(isChristmasSeason(on(2027, 1, 6, 23, 59))).toBe(true);
        expect(isChristmasSeason(on(2027, 1, 7, 0, 0))).toBe(false);
    });

    it("runs on across the new year", () => {
        expect(isChristmasSeason(on(2026, 12, 31, 23, 59))).toBe(true);
        expect(isChristmasSeason(on(2027, 1, 1, 0, 0))).toBe(true);
    });

    it("is off for the rest of the year", () => {
        for (const month of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
            expect(isChristmasSeason(on(2026, month, 15))).toBe(false);
        expect(isChristmasSeason(on(2026, 12, 19))).toBe(true);
    });
});

describe("readAddressSeason", () => {
    it("holds the season either way on a dev build, or leaves it to the date", () => {
        expect(readAddressSeason("?scene=village&christmas=on", true)).toBe(
            true,
        );
        expect(readAddressSeason("?christmas=off", true)).toBe(false);
        expect(readAddressSeason("?scene=village", true)).toBeNull();
    });

    it("reads the term on a built page only where the page is profiled", () => {
        expect(readAddressSeason("?profile&christmas=on", false)).toBe(true);
        expect(readAddressSeason("?christmas=on", false)).toBeNull();
    });
});
