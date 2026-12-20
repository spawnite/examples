// @vitest-environment node
import { describe, expect } from "vitest";
import {
    closedRules,
    farmDaySeconds,
    formatAwayTime,
    readClosedMove,
    readClosedSeconds,
} from "../../src/farm/closedTime";
import { weatherRules } from "../../src/farm/weather";
import { it } from "./farmyard";

const hourSeconds = 60 * 60;

const savedAtSeconds = 1_800_000_000;

//  A farm day is 1,200 real seconds, so a game hour is 50 of them.
const gameHour = farmDaySeconds / 24;

describe("readClosedSeconds", () => {
    it("counts every second the game stood closed, past the cap too", () => {
        expect(
            readClosedSeconds(
                savedAtSeconds,
                savedAtSeconds + 30 * hourSeconds,
            ),
        ).toBe(30 * hourSeconds);
    });

    it.for([
        ["a save that kept no time", null, savedAtSeconds],
        ["a clock set back", savedAtSeconds, savedAtSeconds - hourSeconds],
        [
            "a load seconds after the save",
            savedAtSeconds,
            savedAtSeconds + closedRules.leastSeconds - 1,
        ],
    ] as const)("counts nothing for %s", ([, saved, now]) => {
        expect(readClosedSeconds(saved, now)).toBe(0);
    });
});

describe("readClosedMove", () => {
    it.for([
        [
            "a span inside the day",
            { seconds: 6 * gameHour, hour: 9, day: 5 },
            { hour: 15, day: 5, seconds: 6 * gameHour, isCapped: false },
        ],
        [
            "a whole day",
            { seconds: 24 * gameHour, hour: 9, day: 5 },
            { hour: 9, day: 6, seconds: 24 * gameHour, isCapped: false },
        ],
        [
            "a landing in the night, run on to the wake",
            { seconds: 6 * gameHour, hour: 14, day: 5 },
            { hour: 6.5, day: 6, seconds: 16.5 * gameHour, isCapped: false },
        ],
        [
            "a span past the cap",
            { seconds: 5 * hourSeconds, hour: 9, day: 5 },
            {
                hour: 9,
                day: 8,
                seconds: closedRules.mostSeconds,
                isCapped: true,
            },
        ],
        [
            "a farm before its first rain, which ends at that day's wake",
            { seconds: hourSeconds, hour: 9, day: 0 },
            {
                hour: 6.5,
                day: weatherRules.firstRainDay,
                seconds: 45.5 * gameHour,
                isCapped: false,
            },
        ],
        //  From 17:30 on the day before, the wake is 13 hours on.
        [
            "a span that would land later on the first rain day",
            {
                seconds: 24 * gameHour,
                hour: 17.5,
                day: weatherRules.firstRainDay - 1,
            },
            {
                hour: 6.5,
                day: weatherRules.firstRainDay,
                seconds: 13 * gameHour,
                isCapped: false,
            },
        ],
        [
            "a span that lands at the first rain day's wake",
            {
                seconds: 13 * gameHour,
                hour: 17.5,
                day: weatherRules.firstRainDay - 1,
            },
            {
                hour: 6.5,
                day: weatherRules.firstRainDay,
                seconds: 13 * gameHour,
                isCapped: false,
            },
        ],
    ] as const)("moves the clock through %s", ([, options, move]) => {
        const read = readClosedMove(options);
        expect(read).toMatchObject({ day: move.day, isCapped: move.isCapped });
        expect(read.hour).toBeCloseTo(move.hour);
        expect(read.seconds).toBeCloseTo(move.seconds);
    });

    it.for([
        ["no span", { seconds: 0, hour: 9, day: 5 }],
        [
            "a save that kept no hour",
            { seconds: hourSeconds, hour: null, day: 5 },
        ],
    ] as const)("moves nothing for %s", ([, options]) => {
        expect(readClosedMove(options)).toEqual({
            seconds: 0,
            hour: options.hour,
            day: 5,
            isCapped: false,
        });
    });
});

describe("formatAwayTime", () => {
    it.for([
        [90 * 60, "1 h 30 min"],
        [45 * 60, "45 min"],
        [3 * hourSeconds, "3 h"],
        [50 * hourSeconds, "2 days"],
    ] as const)("says %s seconds as %s", ([seconds, words]) => {
        expect(formatAwayTime(seconds)).toBe(words);
    });
});
