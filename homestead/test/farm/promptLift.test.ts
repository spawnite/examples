import { describe, expect, it } from "vitest";
import {
    holdPlateLift,
    isMarkerOverCharacter,
    plateLiftHoldSeconds,
    readPlateLift,
} from "../../src/farm/prompt";

const face = { left: 100, right: 140, top: 200, bottom: 240 };

describe("readPlateLift", () => {
    it("lifts a plate over the face until its foot clears the head", () => {
        const plate = { left: 60, right: 180, top: 190, bottom: 220 };
        expect(readPlateLift(plate, face)).toBe(24);
    });

    it("leaves a plate that misses the face", () => {
        const beside = { left: 150, right: 260, top: 190, bottom: 220 };
        const above = { left: 60, right: 180, top: 150, bottom: 196 };
        expect(readPlateLift(beside, face)).toBe(0);
        expect(readPlateLift(above, face)).toBe(0);
    });
});

describe("holdPlateLift", () => {
    it("grows the lift at once, and keeps it while the plate still covers the face", () => {
        const lifted = holdPlateLift({ lift: 0, clearAt: null }, 24, 1);
        expect(lifted).toEqual({ lift: 24, clearAt: null });
        const grown = holdPlateLift(lifted, 40, 1.1);
        expect(grown).toEqual({ lift: 40, clearAt: null });
        expect(holdPlateLift(grown, 30, 1.2)).toEqual(grown);
    });

    it("drops the lift only once the face has been clear for the hold", () => {
        const lifted = { lift: 24, clearAt: null };
        const clearing = holdPlateLift(lifted, 0, 2);
        expect(clearing).toEqual({ lift: 24, clearAt: 2 });
        expect(holdPlateLift(clearing, 12, 2.1)).toEqual(lifted);
        expect(holdPlateLift(clearing, 0, 2 + plateLiftHoldSeconds)).toEqual({
            lift: 0,
            clearAt: null,
        });
    });
});

describe("isMarkerOverCharacter", () => {
    //  A road's arrival stands 2.3 m north of its foot in the workings, and
    //  the guide's picture floats 2.7 m over it.
    const height = 2.7;
    it.each([
        ["on the landing", { east: 0, south: 2.3 }, true],
        ["1.3 m north of the landing", { east: 0, south: 3.6 }, true],
        ["3 m north of the landing", { east: 0, south: 5.3 }, false],
        ["on the road's foot", { east: 0, south: 0 }, false],
        [
            "beside the road, level with the landing",
            { east: 2, south: 2.3 },
            false,
        ],
    ])("%s: covered %s", (_where, offset, isOver) => {
        expect(isMarkerOverCharacter(offset, height)).toBe(isOver);
    });
});
