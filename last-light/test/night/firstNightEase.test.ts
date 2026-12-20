// @vitest-environment node
import { describe, expect, it } from "vitest";
import { NightDifficulty } from "../../src/night/difficulty";
import { readStreamPace, readStreamRelease } from "../../src/night/stream";
import {
    composeNight,
    firstNightLevel,
    startingKnobs,
} from "../../src/night/table";

//  A group's first night, the rise to level 2, is eased for a newcomer:
//  its first wave opens with one common and two more follow, a killed one
//  is replaced more slowly, and waves 2 and 3 keep their counts. A repeat
//  of level 2, once the group holds it, fights the level's row as it
//  stands.

const counts = (isFirstNight: boolean) =>
    composeNight(
        firstNightLevel,
        1,
        NightDifficulty.Standard,
        startingKnobs,
        isFirstNight,
    ).waves.map(({ shades, flameBiters }) => [shades, flameBiters]);

describe("the first night", () => {
    it("sends 3 commons in its first wave, then 6 and 8, the biters as before", () => {
        expect(counts(true)).toEqual([
            [3, 0],
            [6, 1],
            [8, 1],
        ]);
    });

    it("leaves a repeat of level 2 its row's 5, 6 and 8", () => {
        expect(counts(false)).toEqual([
            [5, 0],
            [6, 1],
            [8, 1],
        ]);
    });

    it("opens its first wave on one common and later waves on two", () => {
        const pace = (wave: number) =>
            readStreamPace(1, startingKnobs, firstNightLevel, {
                isFirstNight: true,
                wave,
            });
        expect(pace(1).opening).toBe(1);
        expect(pace(2).opening).toBe(2);
        expect(pace(3).opening).toBe(2);
    });

    it("replaces a killed common more slowly than a repeat of level 2 in its first wave, and as fast after", () => {
        const pace = (wave: number) =>
            readStreamPace(1, startingKnobs, firstNightLevel, {
                isFirstNight: true,
                wave,
            });
        const repeat = readStreamPace(1, startingKnobs, firstNightLevel);
        expect(pace(1).cadenceSeconds).toBe(12);
        expect(repeat.cadenceSeconds).toBe(8);
        expect(pace(2).cadenceSeconds).toBe(8);
        expect(pace(3).cadenceSeconds).toBe(8);
    });

    it("brings one common at the first wave's start and waits a cadence for the next", () => {
        const pace = readStreamPace(1, startingKnobs, firstNightLevel, {
            isFirstNight: true,
            wave: 1,
        });
        const wave = {
            huntersPlanned: 3,
            shadesLeft: 3,
            runnersPlanned: 0,
            runnersLeft: 0,
            bitersLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            threatsPlanned: 0,
            threatAtSeconds: -1,
            releaseAtSeconds: pace.cadenceSeconds,
            aliveCap: 3,
            eliteCap: 0,
            isCapHeld: false,
            lastAtSeconds: -1,
        };
        expect(readStreamRelease(wave, pace, 0, 0, 0)).toBe("opening");
        wave.shadesLeft = 2;
        expect(readStreamRelease(wave, pace, 1, 1, 0)).toBeUndefined();
        expect(readStreamRelease(wave, pace, 12, 1, 0)).toBe("hunter");
    });
});
