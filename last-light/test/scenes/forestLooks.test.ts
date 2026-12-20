// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    calculateDaylight,
    daylightSettings,
    type LookPick,
} from "@spawnite/engine";
import {
    cycleSeconds,
    dawnSeconds,
    daySeconds,
    nightSeconds,
    readCycleSecond,
    twilightSeconds,
} from "../../src/night/clock";
import {
    farMountains,
    farMountainsDawn,
    farMountainsDusk,
    farMountainsNight,
    ForestDark,
    forestMoonPaths,
    noonHour,
    paintedNight,
    paintedNoon,
    readBarkRimShare,
    readForestDayLooks,
    readForestSky,
    readLakeMoonShare,
} from "../../src/scenes/forestLooks";

const nightStart = cycleSeconds - nightSeconds;
const duskStart = dawnSeconds + daySeconds;
const darks = [ForestDark.Ordinary, ForestDark.Deep];

/** The day keys that carry a look, by their cycle second. */
const readLookKeys = (dark: ForestDark) =>
    readForestDayLooks(dark).flatMap(({ hour, look }) =>
        look ? [{ second: readCycleSecond(hour), look: look as LookPick }] : [],
    );

/** The day keys that carry a sky, by their cycle second. */
const skyKeys = readForestDayLooks(ForestDark.Ordinary)
    .flatMap(({ hour, sky }) =>
        sky ? [{ second: readCycleSecond(hour), sky }] : [],
    )
    .sort((first, second) => first.second - second.second);

describe("the forest edge's day keys", () => {
    it("stand each key once on the day clock", () => {
        for (const dark of darks) {
            const hours = readForestDayLooks(dark).map(({ hour }) => hour);
            for (const hour of hours) {
                expect(hour).toBeGreaterThanOrEqual(0);
                expect(hour).toBeLessThan(24);
            }
            expect(new Set(hours).size).toBe(hours.length);
        }
    });

    it("share what no hour may switch: the wind, the gradient, the sun's turn and the look's own hour, with no clamp on the key light", () => {
        for (const dark of darks) {
            const [first, ...rest] = readLookKeys(dark);
            for (const { second, look } of rest) {
                const where = `${dark} at second ${second}`;
                expect(look.wind, where).toEqual(first.look.wind);
                expect(look.sky, where).toEqual(first.look.sky);
                expect(look.hour, where).toBe(first.look.hour);
                expect(look.northOffsetRadians, where).toBe(
                    first.look.northOffsetRadians,
                );
            }
            for (const { look } of readLookKeys(dark)) {
                expect(look.minSunElevationRadians).toBeUndefined();
                expect(look.maxSunElevationRadians).toBeUndefined();
            }
        }
    });

    it("hold the night's look from the twilight's end until the dawn's twilight starts", () => {
        for (const dark of darks) {
            const keys = readLookKeys(dark);
            const night = keys.filter(({ second }) =>
                [nightStart + twilightSeconds, cycleSeconds - 120].some(
                    (at) => Math.abs(second - at) < 1e-6,
                ),
            );
            expect(night).toHaveLength(2);
            expect(night[0].look.sun).toBe(night[1].look.sun);
            expect(night[0].look.fill).toBe(night[1].look.fill);
        }
        expect(
            readLookKeys(ForestDark.Ordinary).some(
                ({ look }) => look.sun === paintedNight.sun,
            ),
        ).toBe(true);
    });

    it("stand the noon's look whole through the day's long middle", () => {
        const noons = readLookKeys(ForestDark.Ordinary).filter(
            ({ look }) => look.sun === paintedNoon.sun,
        );
        expect(noons).toHaveLength(2);
        expect(noons[1].second - noons[0].second).toBeGreaterThan(300);
    });

    it("light characters from beside the camera by day alone, under the coat-loud 0.5 on the screen, none from the dusk's look until the dawn's", () => {
        /** The fill's strength on the screen at the noon's hour, as the rig
         *  lays a look's character light: by the sky's light now over the
         *  sky's at the look's own hour. Only a key's own `false` or its own
         *  intensity counts: a key that leaves either out takes its base
         *  look's light, which no key here may lean on. */
        const readNoonStrength = (look: LookPick) => {
            const light = look.characterLight;
            if (light === false) return 0;
            if (light?.intensity === undefined)
                throw new Error(
                    "A forest key leaves its character light's strength to its base look.",
                );
            return (
                light.intensity *
                (calculateDaylight(noonHour).skyIntensity /
                    calculateDaylight(look.hour ?? noonHour).skyIntensity)
            );
        };
        const golden = duskStart - 235;
        const morning = dawnSeconds + 282;
        for (const dark of darks) {
            for (const { second, look } of readLookKeys(dark)) {
                const strength = readNoonStrength(look);
                if (second >= morning - 1e-6 && second <= golden + 1e-6) {
                    expect(strength, `second ${second}`).toBeGreaterThan(0);
                    //  Four of seven cold reads found the coat louder at 0.5.
                    expect(strength, `second ${second}`).toBeLessThan(0.5);
                } else expect(strength, `second ${second}`).toBe(0);
            }
        }
    });
});

describe("the moon's paths", () => {
    it("stand the ordinary night's light well over the ground, and the Deep's at the painted disc's 5 degrees", () => {
        const degrees = (radians: number) => (radians * 180) / Math.PI;
        expect(
            degrees(forestMoonPaths[ForestDark.Ordinary].peakElevationRadians),
        ).toBeGreaterThan(18);
        const deep = degrees(
            forestMoonPaths[ForestDark.Deep].peakElevationRadians,
        );
        expect(deep).toBeGreaterThan(5);
        expect(deep).toBeLessThan(6);
    });

    it("light the night by a moon well under the noon's sun on the screen", () => {
        //  The most the moon can lay, its light whole, under the night's
        //  look and exposure, against the noon's sun at the noon look's
        //  height (the moon once stood at half the noon's sun).
        const { moonIntensity, sunIntensity, dayCycle } = daylightSettings;
        const nightExposure =
            paintedNight.daylight.nightExposure * paintedNight.exposure;
        const moon = moonIntensity * paintedNight.sun * nightExposure;
        const noonElevation =
            dayCycle.peakElevation *
            Math.sin((Math.PI * noonHour) / dayCycle.daylightHours);
        const noon =
            sunIntensity *
            (Math.sin(noonElevation) / Math.sin(dayCycle.peakElevation)) *
            paintedNoon.sun *
            paintedNoon.exposure;
        expect(moon).toBeLessThan(0.15 * noon);
    });
});

describe("the painted skies through the day", () => {
    it("blend each swap over 90 s or more, each from the sky the last one ended on", () => {
        expect(skyKeys).toHaveLength(8);
        //  The first swap starts from the night's sky the cycle ends on.
        const swaps = [];
        for (let index = 0; index < skyKeys.length; index += 2)
            swaps.push([skyKeys[index], skyKeys[index + 1]]);
        for (const [from, to] of swaps) {
            expect(from.sky).not.toBe(to.sky);
            expect(to.second - from.second).toBeGreaterThanOrEqual(90);
        }
        for (let index = 1; index < swaps.length; index++)
            expect(swaps[index][0].sky).toBe(swaps[index - 1][1].sky);
        expect(swaps[0][0].sky).toBe(swaps[swaps.length - 1][1].sky);
    });

    it("turn the night into the dawn over the two minutes before sunrise, and the dusk into the night round the twilight's end", () => {
        const dawn = skyKeys.findIndex(({ sky }) => sky === farMountainsDawn);
        expect(skyKeys[dawn - 1].sky).toBe(farMountainsNight);
        expect(skyKeys[dawn].second).toBeLessThanOrEqual(dawnSeconds);
        expect(skyKeys[dawn].second - skyKeys[dawn - 1].second).toBeCloseTo(
            120,
            6,
        );
        const night = skyKeys.findIndex(
            ({ sky }, index) =>
                sky === farMountainsNight &&
                skyKeys[index - 1]?.sky === farMountainsDusk,
        );
        expect(
            (skyKeys[night].second + skyKeys[night - 1].second) / 2,
        ).toBeCloseTo(nightStart + twilightSeconds, 6);
    });

    it("preload the sky a page meets first", () => {
        expect(readForestSky(600)).toBe(farMountains);
        expect(readForestSky(1400)).toBe(farMountainsNight);
        expect(readForestSky(30)).toBe(farMountainsNight);
        expect(readForestSky(1000)).toBe(farMountainsDusk);
    });

    it("key each sky at its second of the cycle, across midnight", () => {
        //  Each key's second and sky, read from its hour: a sky keyed at
        //  the wrong hour moves its second here.
        expect(
            skyKeys.map(({ second, sky }) => [Math.round(second), sky]),
        ).toEqual([
            [50, farMountainsNight],
            [170, farMountainsDawn],
            [247, farMountainsDawn],
            [337, farMountains],
            [895, farMountains],
            [985, farMountainsDusk],
            [1260, farMountainsDusk],
            [1380, farMountainsNight],
        ]);
    });
});

describe("the lake's moon", () => {
    it("is none by day and whole at night, with no step through the cycle and across its wrap", () => {
        expect(readLakeMoonShare(600)).toBe(0);
        expect(readLakeMoonShare(1450)).toBe(1);
        expect(readLakeMoonShare(dawnSeconds)).toBe(0);
        let last = readLakeMoonShare(-0.5);
        for (let second = 0; second <= 2 * cycleSeconds; second += 0.5) {
            const share = readLakeMoonShare(second);
            expect(Math.abs(share - last), `second ${second}`).toBeLessThan(
                0.01,
            );
            last = share;
        }
    });
});

describe("the bark's rim", () => {
    it("draws by day and none under the moon, with no step", () => {
        expect(readBarkRimShare(900, ForestDark.Ordinary)).toBe(1);
        expect(readBarkRimShare(dawnSeconds, ForestDark.Ordinary)).toBe(1);
        for (const second of [(22 / 24) * cycleSeconds, 0, dawnSeconds - 61])
            expect(readBarkRimShare(second, ForestDark.Ordinary)).toBe(0);
        //  The Deep's look keeps its trunks' rims as the route.
        expect(
            readBarkRimShare((22 / 24) * cycleSeconds, ForestDark.Deep),
        ).toBe(1);
        let last = readBarkRimShare(0, ForestDark.Ordinary);
        for (let second = 1; second <= cycleSeconds; second++) {
            const share = readBarkRimShare(second, ForestDark.Ordinary);
            expect(Math.abs(share - last), `second ${second}`).toBeLessThan(
                0.03,
            );
            last = share;
        }
    });
});
