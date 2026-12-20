// @vitest-environment node
import { ashenStrain } from "@spawnite/assets/sounds";
import type { Entity } from "@spawnite/engine/core";
import { describe, expect, it, vi } from "vitest";

//  The runner's rising tone over its fuse, with the one-shot caught.

const { played } = vi.hoisted(() => ({
    played: [] as { url: string; options: Record<string, unknown> }[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    playSound: (url: string, options: Record<string, unknown>) => {
        played.push({ url, options });
        return { stop: () => undefined };
    },
    preloadSound: () => undefined,
}));

const { playSwellToneStep, readToneStep } =
    await import("../../src/creatures/runnerSwellTone");

/** The steps a fuse of `fuseSeconds` reaches, read every `every` seconds
 *  from `fromSeconds` into it, each once, as the herd plays them. */
function readSteps(fuseSeconds: number, every: number, fromSeconds = 0) {
    const reached: number[] = [];
    for (let into = fromSeconds; into < fuseSeconds + 0.5; into += every) {
        const step = readToneStep(into, fuseSeconds);
        if (step > (reached.at(-1) ?? -1)) reached.push(step);
    }
    return reached;
}

describe("the runner's swell tone", () => {
    it("rises in pitch and loudness through the fuse, from the runner, and stops with it", () => {
        played.length = 0;
        const runner = 42 as unknown as Entity;
        const steps = readSteps(1.5, 1 / 60);
        expect(steps.length).toBeGreaterThanOrEqual(4);
        for (const step of steps) playSwellToneStep(runner, step);
        const pitches = played.map(({ options }) => options.pitch as number);
        const volumes = played.map(({ options }) => options.volume as number);
        for (let each = 1; each < played.length; each++) {
            expect(pitches[each]).toBeGreaterThan(pitches[each - 1]);
            expect(volumes[each]).toBeGreaterThanOrEqual(volumes[each - 1]);
        }
        //  About an octave's rise.
        expect(pitches.at(-1)! / pitches[0]).toBeGreaterThanOrEqual(1.9);
        for (const { url, options } of played) {
            expect(url).toBe(ashenStrain);
            expect(options.entity).toBe(runner);
            expect(options.stopWithEntity).toBe(true);
        }
    });

    it("starts at the plant and fits its steps inside the fuse, a short one too", () => {
        expect(readToneStep(0, 1.5)).toBe(0);
        expect(readSteps(0.75, 1 / 60)).toEqual(readSteps(1.5, 1 / 60));
        expect(readToneStep(0.74, 0.75)).toBe(readSteps(0.75, 1 / 60).at(-1));
    });

    it("starts late at the step in force, and plays nothing before the plant or past the fuse", () => {
        //  0.9 s into a 1.5 s fuse: the step from 0.6 of it, the fourth.
        expect(readToneStep(0.9, 1.5)).toBe(3);
        expect(readSteps(1.5, 1 / 60, 0.9)).toEqual([3, 4]);
        expect(readToneStep(-1, 1.5)).toBe(-1);
        expect(readToneStep(1.5, 1.5)).toBe(-1);
    });
});
