// @vitest-environment node
import { describe, expect, it } from "vitest";
import { placeSpots } from "../../src/lantern/spotSlots";

describe("the window's spot slots", () => {
    it.each([
        [
            "opens in the window's order",
            [],
            ["ada", "ben", "cal"],
            ["ada", "ben", "cal"],
        ],
        [
            "keeps a spot that steps out where it stood",
            ["ada", "ben", "cal"],
            ["ada", "cal", "ben"],
            ["ada", "ben", "cal"],
        ],
        [
            "leaves a gap for one who leaves",
            ["ada", "ben", "cal"],
            ["ada", "cal"],
            ["ada", null, "cal"],
        ],
        [
            "fills the first gap with one who joins",
            ["ada", null, "cal"],
            ["ada", "cal", "dee"],
            ["ada", "dee", "cal"],
        ],
        [
            "adds a join after the last spot",
            ["ada", "ben"],
            ["ada", "ben", "cal"],
            ["ada", "ben", "cal"],
        ],
        [
            "keeps the gaps at the end while the window is open",
            ["ada", "ben", "cal"],
            ["ada"],
            ["ada", null, null],
        ],
        [
            "keeps a ninth slot's gap when the ninth spot goes",
            ["a", "b", "c", "d", "e", "f", "g", "h", "i"],
            ["a", "b", "c", "d", "e", "f", "g", "h"],
            ["a", "b", "c", "d", "e", "f", "g", "h", null],
        ],
        [
            "gives a ninth spot a slot of its own",
            ["a", "b", "c", "d", "e", "f", "g", "h"],
            ["a", "b", "c", "d", "e", "f", "g", "h", "i"],
            ["a", "b", "c", "d", "e", "f", "g", "h", "i"],
        ],
    ] as const)("%s", (_, previous, accounts, slots) => {
        expect(placeSpots(previous, accounts)).toEqual(slots);
    });
});
