import { describe, expect, it } from "vitest";
import {
    cycleSeconds,
    nightSeconds,
    readNextNightfallSeconds,
    readWallCycleSecond,
} from "../../src/night/clock";
import {
    readNextNightLine,
    readNextRepeatLine,
    readRiseWaitSeconds,
} from "../../src/night/nextNight";
import { isEarlyNight, readDayFreeAtSeconds } from "../../src/night/ringing";

//  A home holds one night each world day from the night to level 4, and
//  the day ends at the world's nightfall, so the lantern and the tracker
//  say why the next waits and for how long, in plain words, never as a
//  cooldown after the night the player held.

/** The second of the cycle its night starts at. */
const nightStart = cycleSeconds - nightSeconds;
/** A cycle's start on the wall clock, far from the epoch. */
const cycleStart = 1_071_428 * cycleSeconds;

describe("readNextRepeatLine", () => {
    it("names the repeat, not every night, and nightfall, with no clock to watch", () => {
        expect(readNextRepeatLine()).toBe(
            "One repeat a day: the next can start at nightfall",
        );
    });
});

describe("readNextNightLine", () => {
    it("says when the bell answers next and why, with no clock to watch", () => {
        expect(readNextNightLine()).toBe(
            "The bell answers again at nightfall: one night a day from level 4",
        );
        expect(readNextNightLine()).not.toMatch(/\d:\d\d/);
    });

    it("never reads as a cooldown or a rise", () => {
        expect(readNextNightLine()).not.toMatch(/rise|held again|dusk/i);
    });
});

describe("the world's nightfall", () => {
    it("is the first start of the cycle's night after a moment", () => {
        expect(readWallCycleSecond(cycleStart)).toBe(0);
        expect(readNextNightfallSeconds(cycleStart)).toBe(
            cycleStart + nightStart,
        );
        expect(readNextNightfallSeconds(cycleStart + nightStart - 1)).toBe(
            cycleStart + nightStart,
        );
        //  A moment at nightfall itself waits for the next one.
        expect(readNextNightfallSeconds(cycleStart + nightStart)).toBe(
            cycleStart + cycleSeconds + nightStart,
        );
        expect(readNextNightfallSeconds(cycleStart + nightStart + 300)).toBe(
            cycleStart + cycleSeconds + nightStart,
        );
    });
});

describe("the day's allowance", () => {
    it("frees a hold at the next nightfall, whenever in the day it was held, and none never held", () => {
        const nightfall = cycleStart + nightStart;
        expect(readDayFreeAtSeconds(-1, cycleStart + 500)).toBeNull();
        //  Held in the morning or an hour before dark: the same nightfall.
        for (const heldAt of [cycleStart + 200, nightfall - 60]) {
            expect(readDayFreeAtSeconds(heldAt, nightfall - 1)).toBe(nightfall);
            expect(readDayFreeAtSeconds(heldAt, nightfall)).toBeNull();
        }
        //  Held in the night: free at the next night's fall, never after a
        //  fixed wait from the hold.
        const nextNightfall = nightfall + cycleSeconds;
        expect(readDayFreeAtSeconds(nightfall + 30, nextNightfall - 1)).toBe(
            nextNightfall,
        );
        expect(readDayFreeAtSeconds(nightfall + 30, nextNightfall)).toBeNull();
    });

    it("counts both holds from the night to level 4, and below it waits no rise", () => {
        expect([1, 2, 3, 4, 5, 12].map(isEarlyNight)).toEqual([
            true,
            true,
            true,
            false,
            false,
            false,
        ]);
    });

    it("waits the tracker's rise as long as the bell refuses it, after a rise or a replay alike", () => {
        const heldAt = cycleStart + 100;
        const nightfall = cycleStart + nightStart;
        const none = { riseHeldAtSeconds: -1, replayHeldAtSeconds: -1 };
        for (const held of [
            { ...none, riseHeldAtSeconds: heldAt },
            { ...none, replayHeldAtSeconds: heldAt },
        ]) {
            const group = { level: 3 as const, ...held };
            expect(readRiseWaitSeconds(group, nightfall - 30)).toBe(30);
            expect(readRiseWaitSeconds(group, nightfall)).toBe(0);
        }
        expect(readRiseWaitSeconds({ level: 3 as const, ...none }, 500)).toBe(
            0,
        );
        //  The rises to levels 2 and 3 never wait, whatever either holds.
        for (const level of [1, 2] as const)
            expect(
                readRiseWaitSeconds(
                    {
                        level,
                        riseHeldAtSeconds: heldAt,
                        replayHeldAtSeconds: heldAt,
                    },
                    heldAt + 10,
                ),
            ).toBe(0);
    });
});
