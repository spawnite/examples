// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AuthoritativeStep } from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { readNightKnobs, setNightKnobs } from "../../src/night/knobs";
import { requireNightKnobs, startingKnobs } from "../../src/night/table";
import { openNight } from "./scene";

//  The night's knobs on the room's world: the table's starts until the
//  bench writes a case's own, each checked inside its range.

/** Runs `write` in one authoritative step of `night`. */
async function writeInStep(write: (step: AuthoritativeStep) => void) {
    const night = await openNight({ second: 10 });
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        write,
    );
    return night;
}

describe("the night's knobs", () => {
    it.each([
        [{ deepBodyBound: 99 }, /Deep.*body/],
        [{ deepBodyBound: 260.5 }, /Deep.*body/],
        [{ deepBodyBound: 175.5 }, /whole number/],
        [{ deepSleepReach: 79 }, /Deep.*range/],
        [{ deepSleepReach: 91 }, /Deep.*range/],
    ] as const)("refuses an invalid Deep setting %j", (knobs, message) => {
        expect(() => requireNightKnobs(knobs)).toThrow(message);
    });

    it("keeps a home wave's time limit by default, which a bench room turns off", () => {
        expect(startingKnobs.isWaveLimit).toBe(true);
        expect(requireNightKnobs({ isWaveLimit: false }).isWaveLimit).toBe(
            false,
        );
    });

    it("reads the table's starts where nothing was written", async () => {
        const night = await openNight({ second: 10 });
        expect(readNightKnobs(night.world)).toEqual(startingKnobs);
    });

    it("reads a case's knobs once written, over the table's starts", async () => {
        const night = await writeInStep((step) =>
            setNightKnobs(step, { soloAlive: 9 }),
        );
        expect(readNightKnobs(night.world)).toEqual({
            ...startingKnobs,
            soloAlive: 9,
        });
    });

    it("refuses a knob outside its range, naming it, and keeps what stood", async () => {
        const night = await openNight({ second: 10 });
        expect(() =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => setNightKnobs(step, { aliveBound: 90 }),
            ),
        ).toThrow(/room's bound/);
        expect(readNightKnobs(night.world)).toEqual(startingKnobs);
    });
});
