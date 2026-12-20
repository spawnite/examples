// @vitest-environment node
import {
    createGameWorld,
    createQuery,
    mountHeadlessScene,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine";
import { afterEach, expect, it, vi } from "vitest";
import {
    NightPhase,
    readCycleHour,
    readNightClock,
} from "../../src/night/clock";
import { NightTrait } from "../../src/night/night.plugin";
import {
    game,
    HundredBench,
    readBenchSpawn,
} from "../../src/scenes/HundredBench";

afterEach(() => {
    vi.unstubAllEnvs();
});

it("runs the night's rules through the cycle, its phase following the hour", async () => {
    const world = createGameWorld(game);
    const mounted = await mountHeadlessScene(HundredBench, world);
    const readPhase = () =>
        world.query(createQuery(NightTrait))[0]?.get(NightTrait)?.phase;
    try {
        for (const [second, phase] of [
            [592.5, NightPhase.Day],
            [1177.5, NightPhase.Dusk],
            [1230, NightPhase.Night],
        ] as const) {
            setTimeOfDay(requireAuthority(world), readCycleHour(second));
            stepSeconds(mounted, 1);
            expect(readNightClock(world)?.phase).toBe(phase);
            //  The night's own step writes the phase it stood in.
            expect(readPhase()).toBe(phase);
        }
    } finally {
        await mounted.unmount();
        world.destroy();
    }
}, 120_000);

it("stands the spawn where BENCH_SPAWN names, and refuses a point it cannot read", () => {
    vi.stubEnv("BENCH_SPAWN", "-137.3,16.9,-123.9");
    expect(readBenchSpawn()?.position).toEqual([-137.3, 16.9, -123.9]);
    vi.stubEnv("BENCH_SPAWN", "0,-2.5,0");
    expect(readBenchSpawn()?.position).toEqual([0, -2.5, 0]);
    for (const text of ["home", ",,", "1, ,3", "1,2", "1,2,3,4"]) {
        vi.stubEnv("BENCH_SPAWN", text);
        expect(() => readBenchSpawn(), text).toThrow(/give x,y,z/);
    }
});
