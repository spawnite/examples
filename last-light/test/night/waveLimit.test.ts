// @vitest-environment node
import { describe, expect, it } from "vitest";
import { NightDifficulty } from "../../src/night/difficulty";
import { readWaveLimitSeconds } from "../../src/night/stream";
import {
    composeNight,
    nightTable,
    startingKnobs,
    waveLimit,
} from "../../src/night/table";

//  A home wave's time limit: hidden for the longer of 4 minutes and its
//  planned stream plus 2, then shown for 2. The planned stream is its
//  creatures past the opening at the wave's pace, and the gap the stream
//  keeps after each flame-biter. A pure count over the night's plan.

const limitOf = (
    level: number,
    defenders: number,
    wave: number,
    difficulty = NightDifficulty.Standard,
    isFirstNight = false,
) =>
    readWaveLimitSeconds(
        composeNight(level, defenders, difficulty, startingKnobs, isFirstNight),
        wave,
        startingKnobs,
        isFirstNight,
    );

describe("a home wave's time limit", () => {
    it("hides 4 minutes where the stream is short, then shows 2", () => {
        expect(waveLimit).toEqual({
            leastHiddenSeconds: 240,
            pastStreamSeconds: 120,
            shownSeconds: 120,
            urgentSeconds: 30,
            graceSeconds: 0.5,
        });
        expect(limitOf(8, 4, 4)).toEqual({ hiddenSeconds: 240, seconds: 360 });
    });

    it("hides the planned stream plus 2 minutes where that is longer", () => {
        // Extreme night 4 for a solo: 37 creatures past an opening of 2 at
        // 4 s, and two flame-biters' 14 s gaps, a 168 s stream.
        expect(limitOf(4, 1, 3, NightDifficulty.Extreme)).toEqual({
            hiddenSeconds: 288,
            seconds: 408,
        });
    });

    it("reads the first night's own eased pace", () => {
        // Its first wave: 3 creatures past an opening of 1 at 12 s.
        expect(
            limitOf(2, 1, 1, NightDifficulty.Standard, true).hiddenSeconds,
        ).toBe(240);
    });

    it("hides 4 to 5 minutes on every night of the table", () => {
        for (const { level } of nightTable)
            for (let defenders = 1; defenders <= 8; defenders++)
                for (const difficulty of Object.values(NightDifficulty)) {
                    const plan = composeNight(level, defenders, difficulty);
                    for (const wave of plan.waves.keys()) {
                        const { hiddenSeconds } = limitOf(
                            level,
                            defenders,
                            wave + 1,
                            difficulty,
                        );
                        expect(hiddenSeconds).toBeGreaterThanOrEqual(240);
                        expect(hiddenSeconds).toBeLessThanOrEqual(300);
                    }
                }
    });
});
