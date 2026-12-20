// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readCutCaps } from "../../src/night/admission";

//  The cut as the Pine's first wave opens: each running home night's alive
//  cap times one common factor, the room left beside the Pine over the
//  homes' places, rounded down and never under one. A pure count.

describe("the cut of running home nights as the Pine opens", () => {
    it("cuts nothing where the homes fit beside the Pine", () => {
        expect(readCutCaps([26, 20, 8], 93)).toBeNull();
        expect(readCutCaps([26, 26, 26, 15], 93)).toBeNull();
    });

    it("cuts every home by one factor, rounded down", () => {
        // Bound 125 less the Pine's 32 leaves 93 for homes holding 125:
        // 0.744 of each, so a four-defender night keeps 19 of its 26.
        expect(readCutCaps([26, 26, 26, 26, 21], 93)).toEqual([
            19, 19, 19, 19, 15,
        ]);
    });

    it("cuts a solo at its cap of 8 to 5", () => {
        expect(readCutCaps([8, 26, 26, 26, 26, 13], 93)).toEqual([
            5, 19, 19, 19, 19, 9,
        ]);
    });

    it("keeps the homes' sum within the room left", () => {
        for (const room of [68, 93, 118]) {
            const places = [44, 32, 26, 20, 14, 8, 5, 3];
            const cut = readCutCaps(places, room) ?? places;
            expect(cut.reduce((sum, cap) => sum + cap, 0)).toBeLessThanOrEqual(
                room,
            );
        }
    });

    it("cuts nothing where no home night runs, even with no room left", () => {
        expect(readCutCaps([], 0)).toBeNull();
        expect(readCutCaps([], -10)).toBeNull();
    });

    it("passes the room left by the floor where it holds under one place a home", () => {
        // Two places for three homes: each keeps one, a place over.
        const cut = readCutCaps([8, 8, 8], 2);
        expect(cut).toEqual([1, 1, 1]);
        expect(cut?.reduce((sum, cap) => sum + cap, 0)).toBe(3);
    });

    it("leaves every night at least one place, even with no room left", () => {
        expect(readCutCaps([3, 8, 26], 0)).toEqual([1, 1, 1]);
        expect(readCutCaps([3, 8, 26], -10)).toEqual([1, 1, 1]);
    });
});
