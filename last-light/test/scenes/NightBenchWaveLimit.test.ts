// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";

//  The forest-edge bench scene reads `BENCH_WAVE_LIMIT` as the valley's
//  bench does: the home waves' time limit off by default, kept with 1.

afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
});

/** The night knobs the scene hands its bench, read at the scene's load. */
async function readSceneKnobs() {
    vi.resetModules();
    const { game } = await import("../../src/scenes/NightBench");
    const bench = game.plugins?.find((plugin) => plugin.name === "night-bench");
    return (bench?.options as { nightKnobs?: object } | undefined)?.nightKnobs;
}

it("keeps the forest-edge bench's wave limit off by default, on with BENCH_WAVE_LIMIT=1, and refuses another value", async () => {
    expect(await readSceneKnobs()).toEqual({ isWaveLimit: false });
    vi.stubEnv("BENCH_WAVE_LIMIT", "1");
    expect(await readSceneKnobs()).toEqual({ isWaveLimit: true });
    vi.stubEnv("BENCH_WAVE_LIMIT", "yes");
    await expect(readSceneKnobs()).rejects.toThrow(/BENCH_WAVE_LIMIT=1/);
});
