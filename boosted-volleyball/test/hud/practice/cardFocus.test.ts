import { describe, expect, it } from "vitest";
import { readFocusStep } from "../../../src/hud/practice/cardFocus";

//  Where an arrow takes the focus on a practice card: to the nearest
//  press that way, as a console menu's d-pad does.

/** A box `width` by `height` at `left`, `top`. */
const box = (left: number, top: number, width = 100, height = 50) => ({
    left,
    top,
    width,
    height,
});

//  The training menu's shape: three wide tiles, a row of six packs under
//  them, and one press in the foot.
const tiles = [
    box(0, 0, 300),
    box(310, 0, 300),
    box(620, 0, 300),
    ...[0, 1, 2, 3, 4, 5].map((at) => box(at * 155, 60, 145)),
    box(0, 120, 200),
];

describe("an arrow on a practice card", () => {
    it.each([
        { name: "Right along the first row", at: 0, key: "ArrowRight", to: 1 },
        { name: "Right off the row's end", at: 2, key: "ArrowRight", to: 2 },
        { name: "Left along the packs", at: 4, key: "ArrowLeft", to: 3 },
        {
            name: "Down to the pack under the tile",
            at: 1,
            key: "ArrowDown",
            to: 5,
        },
        {
            name: "Down from the packs to the foot",
            at: 8,
            key: "ArrowDown",
            to: 9,
        },
        {
            name: "Up from the foot to the first pack",
            at: 9,
            key: "ArrowUp",
            to: 3,
        },
        {
            name: "Up from the last pack to the last tile",
            at: 8,
            key: "ArrowUp",
            to: 2,
        },
        { name: "Up off the top", at: 0, key: "ArrowUp", to: 0 },
    ])("moves $name", ({ at, key, to }) => {
        expect(readFocusStep(tiles, at, key)).toBe(to);
    });

    it("walks the presses in order where the page lays none out", () => {
        const flat = [box(0, 0, 0, 0), box(0, 0, 0, 0), box(0, 0, 0, 0)];
        expect(readFocusStep(flat, 0, "ArrowDown")).toBe(1);
        expect(readFocusStep(flat, 0, "ArrowUp")).toBe(2);
        expect(readFocusStep(flat, 2, "ArrowRight")).toBe(0);
    });

    it("takes the first press on an arrow with none focused, and ignores other keys", () => {
        expect(readFocusStep(tiles, -1, "ArrowDown")).toBe(0);
        expect(readFocusStep(tiles, 0, "Enter")).toBeNull();
    });
});
