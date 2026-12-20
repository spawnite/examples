// @vitest-environment node
import { expect, it } from "vitest";
import { pickSplashes } from "../../src/views/ShoreBurst";

//  The white water an upgrade throws stays a few splashes spread along
//  the new shore, however long that shore is.

it("throws nothing where the level grew no shore", () => {
    expect(pickSplashes([])).toEqual([]);
});

it("splashes every point of a short grown shore", () => {
    expect(pickSplashes([1, 2, 3])).toEqual([1, 2, 3]);
});

it("spreads at most fourteen splashes along a long shore", () => {
    for (const length of [15, 30, 39, 200]) {
        const shore = Array.from({ length }, (_, index) => index);
        const picked = pickSplashes(shore);
        expect(picked).toHaveLength(14);
        expect(new Set(picked).size).toBe(14);
        expect(picked[0]).toBe(0);
        expect(picked.at(-1)).toBeGreaterThan(length * 0.8);
    }
});
