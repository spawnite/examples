// @vitest-environment node
import { expect, it } from "vitest";
import {
    bakeFramesPerSecond,
    readBakedFrame,
} from "../../src/creatures/shadeBake";

//  The frame of a baked clip the herd draws at a time into it.

it("loops a clip's frames on the clip's own length, so its time and its pose wrap together", () => {
    //  A walk of 0.625 s, baked to 20 frames, 19 between them.
    const walk = { firstRow: 0, frames: 20, seconds: 0.625 };
    for (const loops of [1, 7, 20])
        expect(readBakedFrame(walk, true, loops * 0.625)).toBeCloseTo(
            loops * 19,
            6,
        );
    expect(readBakedFrame(walk, true, 0.65 * 0.625)).toBeCloseTo(0.65 * 19, 6);
});

it("plays a clip that plays once at the bake's own rate", () => {
    const lunge = { firstRow: 0, frames: 26, seconds: 0.84 };
    expect(readBakedFrame(lunge, false, 0.5)).toBeCloseTo(
        0.5 * bakeFramesPerSecond,
        6,
    );
});
