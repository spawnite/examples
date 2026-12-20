// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readRunnerCandela, readSwell } from "../../src/creatures/runnerSwell";

//  The room's own moment: the room sets the runner's `burstAtSeconds` as
//  it plants, and every page reads its swell from the seconds until it on
//  the room's clock, so the heat and the tone keep time with the burst, a
//  stream's delay or not.
describe("a runner's swell from the room's burst", () => {
    it("is out while the runner runs", () => {
        expect(readSwell(-1, 1.5)).toEqual({ swell: -1, heat: 0 });
    });

    it("starts at the plant, and reads its heat from the seconds until it bursts", () => {
        expect(readSwell(1.5, 1.5)).toEqual({ swell: 0, heat: 0 });
        const half = readSwell(0.75, 1.5);
        expect(half.swell).toBeCloseTo(0.75, 6);
        expect(half.heat).toBeCloseTo(0.5, 6);
    });

    it("starts part way on a page that sees the plant late, and holds full heat at the moment", () => {
        const late = readSwell(0.9, 1.5);
        expect(late.swell).toBeCloseTo(0.6, 6);
        expect(readSwell(0, 1.5).heat).toBe(1);
    });
});

describe("the runner's light on the ground", () => {
    it("lights the approach, then rises faster toward the burst", () => {
        expect(readRunnerCandela(-1, 1.5)).toBe(8);
        expect(readRunnerCandela(0, 1.5)).toBe(8);
        expect(readRunnerCandela(0.75, 1.5)).toBe(10.5);
        expect(readRunnerCandela(1.5, 1.5)).toBe(18);
    });
});
