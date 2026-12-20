// @vitest-environment node
import { describe, expect, it } from "vitest";
import { stepBowlLight } from "../../src/pine/bowlLight";

/** Steps a light from `start` through each frame's distances, 0.1 s a
 *  frame, and returns where it stands after each. */
function walk(
    start: { at: number; fade: number },
    frames: readonly (readonly number[])[],
) {
    const place = { ...start };
    return frames.map((distances) => {
        stepBowlLight(place, distances, 0.1);
        return { at: place.at, fade: Number(place.fade.toFixed(2)) };
    });
}

describe("the fort's fire light between bowls", () => {
    it.each([
        {
            case: "stands lit at the nearest bowl on its first frame",
            start: { at: -1, fade: 0 },
            frames: [[9, 4, 12, 20]],
            after: [{ at: 1, fade: 1 }],
        },
        {
            case: "stays while another bowl is less than 3 m nearer",
            start: { at: 0, fade: 1 },
            frames: [
                [6, 3.5],
                [6, 3.5],
            ],
            after: [
                { at: 0, fade: 1 },
                { at: 0, fade: 1 },
            ],
        },
        {
            case: "fades out, moves and fades in once another bowl is 3 m nearer",
            start: { at: 0, fade: 1 },
            frames: [
                [12, 4],
                [12, 4],
                [12, 4],
                [12, 4],
                [12, 4],
            ],
            after: [
                { at: 0, fade: 0.6 },
                { at: 0, fade: 0.2 },
                { at: 1, fade: 0 },
                { at: 1, fade: 0.4 },
                { at: 1, fade: 0.8 },
            ],
        },
        {
            case: "comes back up where it stands when the view turns back mid-fade",
            start: { at: 0, fade: 1 },
            frames: [
                [12, 4],
                [7.5, 8.4],
                [7.5, 8.4],
                [7.5, 8.4],
            ],
            after: [
                { at: 0, fade: 0.6 },
                { at: 0, fade: 1 },
                { at: 0, fade: 1 },
                { at: 0, fade: 1 },
            ],
        },
        {
            case: "lands at a third bowl the view turns to mid-fade",
            start: { at: 0, fade: 1 },
            frames: [
                [12, 4, 14],
                [12, 14, 4],
                [12, 14, 4],
                [12, 14, 4],
            ],
            after: [
                { at: 0, fade: 0.6 },
                { at: 0, fade: 0.2 },
                { at: 2, fade: 0 },
                { at: 2, fade: 0.4 },
            ],
        },
    ])("$case", ({ start, frames, after }) => {
        expect(walk(start, frames)).toEqual(after);
    });
});
