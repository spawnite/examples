// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    countBeats,
    pickNearest,
    pickVariant,
    readStepVolume,
} from "../../src/sound/steps";

//  A footstep's sound: which of a set's files plays, never the one before,
//  how loud a step at a speed is, and, for the herd that plays no posed
//  body, how many of a stride's beats a frame crossed, from the nearest
//  few creatures alone.

describe("a step's file", () => {
    it("never plays the file the step before played", () => {
        const draws = [0, 0.3, 0.6, 0.99];
        for (let last = 0; last < 4; last++)
            for (const draw of draws)
                expect(pickVariant(last, 4, () => draw)).not.toBe(last);
    });

    it("reaches every other file of the set", () => {
        const picked = new Set(
            [0, 0.3, 0.6, 0.99].map((draw) => pickVariant(1, 4, () => draw)),
        );
        expect([...picked].sort((a, b) => a - b)).toEqual([0, 2, 3]);
    });

    it("plays the one file of a set of one, and any at the first step", () => {
        expect(pickVariant(0, 1, () => 0.7)).toBe(0);
        expect(pickVariant(-1, 3, () => 0.99)).toBe(2);
    });
});

describe("a step's volume", () => {
    it("is silent for a turn on the spot or a shuffle", () => {
        expect(readStepVolume(0)).toBe(0);
        expect(readStepVolume(0.5)).toBe(0);
    });

    it("is louder at a run than at a walk, and holds past a sprint", () => {
        const walk = readStepVolume(2);
        const run = readStepVolume(5);
        expect(walk).toBeGreaterThan(0);
        expect(run).toBeGreaterThan(walk);
        expect(readStepVolume(12)).toBe(run);
        expect(run).toBeLessThanOrEqual(1);
    });
});

describe("a stride's beats", () => {
    const even = [0, 0.25, 0.5, 0.75];

    it("counts the beats a frame crossed within one cycle", () => {
        expect(countBeats(0.1, 0.2, 1, even)).toBe(0);
        expect(countBeats(0.2, 0.3, 1, even)).toBe(1);
        expect(countBeats(0.2, 0.55, 1, even)).toBe(2);
    });

    it("counts a gait's own landings, uneven through its cycle", () => {
        //  The breaker's walk: 0.625 s, its forefeet at 0.15 and 0.65.
        const walk = [0, 0.15, 0.5, 0.65];
        expect(countBeats(0.09, 0.1, 0.625, walk)).toBe(1);
        expect(countBeats(0.4, 0.41, 0.625, walk)).toBe(1);
        expect(countBeats(0.1, 0.3, 0.625, walk)).toBe(0);
    });

    it("counts the beat at the loop's start as the clip wraps", () => {
        expect(countBeats(0.9, 0.05, 1, even)).toBe(1);
        expect(countBeats(0.7, 0.05, 1, [0, 0.5])).toBe(1);
        expect(countBeats(0.95, 0.05, 1, [0.1, 0.97])).toBe(1);
    });

    it("counts a beat at the clip's start from a time under 0", () => {
        expect(countBeats(-1, 0, 0.5, even)).toBe(1);
        expect(countBeats(-1, 0.2, 0.5, [0, 0.3])).toBe(2);
    });

    it("counts from a time under 0 only the landings at or after the start", () => {
        expect(countBeats(-1, 0, 1, [0.9999995])).toBe(0);
        expect(countBeats(-1, 0, 1, [0.0001])).toBe(0);
        expect(countBeats(-1, 0.5, 1, [0, 0.0001, 0.9999995])).toBe(2);
    });

    it("counts a time that runs past the cycle as the loop's time", () => {
        expect(countBeats(1.1, 1.3, 1, even)).toBe(1);
    });

    it("counts every landing of the whole cycles a long frame spans", () => {
        expect(countBeats(0.125, 1.125, 1, even)).toBe(4);
        expect(countBeats(0.1, 2.3, 1, even)).toBe(9);
        expect(countBeats(-1, 1.125, 1, even)).toBe(5);
    });

    it("counts a landing a frame ends on once, cycles past the clip's start", () => {
        //  0.71875 s is the walk's second cycle's first forefoot.
        const walk = [0, 0.15, 0.5, 0.65];
        expect(countBeats(0.7, 0.71875, 0.625, walk)).toBe(1);
        expect(countBeats(0.71875, 0.72, 0.625, walk)).toBe(0);
        expect(countBeats(0.7, 0.7187, 0.625, walk)).toBe(0);
        expect(countBeats(0.7187, 0.7188, 0.625, walk)).toBe(1);
        expect(countBeats(3.1, 3.53125, 0.625, walk)).toBe(4);
    });

    it("counts nothing for a frame that does not move", () => {
        expect(countBeats(0.25, 0.25, 1, even)).toBe(0);
    });
});

describe("the nearest few", () => {
    const at = (x: number) => ({ x });
    const distance = (item: { x: number }) => Math.abs(item.x);

    it("keeps the nearest within reach, nearest first, at most the count", () => {
        const items = [at(9), at(-2), at(30), at(5), at(1)];
        expect(pickNearest(items, distance, 3, 20)).toEqual([
            at(1),
            at(-2),
            at(5),
        ]);
    });

    it("keeps none past reach", () => {
        expect(pickNearest([at(21), at(-40)], distance, 3, 20)).toEqual([]);
    });
});
