// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Color } from "three";
import {
    findLookVolumeProblemForTest,
    readDayLookHoldForTest,
} from "@spawnite/engine/testing";
import {
    bandAirKeys,
    isInDeep,
    readBandAirKeys,
    stepBandAirs,
    readDeepFogFrame,
} from "../../src/deep/DeepAir";
import {
    bandAirSteps,
    deepReachWidth,
    homeFadeSeconds,
    readBandAirStep,
    readDeepFogCrossing,
    readDeepViewDepth,
    readHomeHold,
    stepHomePresence,
    woodsBackdropWidth,
} from "../../src/deep/deepFog";
import { arenaPastRim } from "../../src/night/table";
import { Band, bandStarts } from "../../src/gathering/bands";
import {
    ForestDark,
    paintedNight,
    readForestDayLooks,
} from "../../src/scenes/forestLooks";
import { lineRadius, pine } from "../../src/night/dark";
import {
    cycleSeconds,
    nightSeconds,
    readCycleSecond,
} from "../../src/night/clock";

//  The Deep's air round the player: a look volume a band past the line,
//  whose keys fit the forest's own looks at every hour, whose night stands
//  apart from the ordinary night's at every key, and which closes and
//  drains band by band, as the burn grows hotter.

const bands = [Band.First, Band.Second, Band.Third, Band.Fourth] as const;

describe("the Deep's closed fog", () => {
    it.each([
        [16 * 70, 85.25],
        [12 * 70, 95],
        [22 * 70, 80],
        [1200, 85.25],
        [275, 91.25],
    ])("uses a reach at cycle second %s of %s metres", (second, depth) => {
        expect(readDeepViewDepth(second)).toBeCloseTo(depth);
    });

    it.each([
        [-13, 0, 0],
        [-12, 0, 0],
        [-6, 0.5, 0],
        [0, 1, 0],
        [8, 1, 0.5],
        [16, 1, 1],
        [17, 1, 1],
    ])(
        "resolves the Woods ramps %s metres past the line",
        (depth, backdropShare, reachShare) => {
            expect(readDeepFogCrossing(depth)).toEqual({
                backdropShare,
                reachShare,
                fromBand: Band.First,
                toBand: Band.Second,
                bandShare: 0,
            });
        },
    );

    it.each([
        [-9, 0],
        [-8, 0],
        [-4, 0.15625],
        [0, 0.5],
        [4, 0.84375],
        [8, 1],
        [9, 1],
    ])("blends Depth 4 %s metres past its line", (depth, share) => {
        expect(readDeepFogCrossing(bandStarts[Band.Fourth] + depth)).toEqual({
            backdropShare: 1,
            reachShare: 1,
            fromBand: Band.Third,
            toBand: Band.Fourth,
            bandShare: share,
        });
    });

    it("gives the same backdrop and reach weights after a reversal", () => {
        const route = [-12, -7, -1, 1, 6, 10, 6, 1, -1, -7, -12];
        const crossings = route.map(readDeepFogCrossing);
        expect(crossings[5]).toMatchObject({
            backdropShare: 1,
            reachShare: 0.68359375,
        });
        expect(crossings.slice(6)).toEqual(crossings.slice(0, 5).reverse());
    });

    it.each([
        [-13, 0, 1000],
        [-6, 0.5, 1000],
        [0, 1, 1000],
        [8, 1, 547.5],
        [16, 1, 95],
    ])(
        "uses the same surface and camera reach %s metres past the Woods line",
        (depthPastLine, share, viewDepth) => {
            expect(
                readDeepFogFrame(
                    { depthPastLine, cycleSecond: 840, fullReach: 1000 },
                    new Color(),
                ),
            ).toEqual({ share, viewDepth });
        },
    );

    it.each([
        [840, 95, "48423c", "423a34"],
        [1540, 80, "463c34", "4a3e36"],
    ])(
        "keeps the cut fixed while the Depth 4 smoke changes at cycle second %s",
        (cycleSecond, viewDepth, thirdColor, fourthColor) => {
            const color = new Color();
            const line = bandStarts[Band.Fourth];
            const read = (offset: number) =>
                readDeepFogFrame(
                    {
                        depthPastLine: line + offset,
                        cycleSecond,
                        fullReach: 1000,
                    },
                    color,
                );

            expect(read(-8)).toEqual({ share: 1, viewDepth });
            expect(color.getHexString()).toBe(thirdColor);
            expect(read(0)).toEqual({ share: 1, viewDepth });
            expect(color.getHexString()).toBe(
                new Color(`#${thirdColor}`)
                    .lerp(new Color(`#${fourthColor}`), 0.5)
                    .getHexString(),
            );
            expect(read(8)).toEqual({ share: 1, viewDepth });
            expect(color.getHexString()).toBe(fourthColor);
        },
    );

    it("uses the ground-fog depth and green-grey smoke in the dedicated Deep look", () => {
        const color = new Color();
        expect(
            readDeepFogFrame(
                {
                    depthPastLine: -20,
                    cycleSecond: 1540,
                    fullReach: 1000,
                    dedicatedViewDepth: 82,
                },
                color,
            ),
        ).toEqual({ share: 1, viewDepth: 82 });
        expect(color.getHexString()).toBe("2b3b35");
    });
});

/** A key's fog and grade, which every band's air sets. */
const readAir = (look: unknown) =>
    look as {
        fog: { color: string; far: number };
        grading: { saturation: number };
    };

describe("the Deep's look volumes", () => {
    it("fit the forest's looks, so the rig mixes every key of every band", () => {
        for (const band of bands)
            expect(
                findLookVolumeProblemForTest(
                    { dayLooks: readBandAirKeys(band) },
                    { dayLooks: readForestDayLooks(ForestDark.Ordinary) },
                ),
                `band ${band}`,
            ).toBeUndefined();
    });

    it("draw every value of the wood's and the Deep's days on their curves, never held back by more than a rounding", () => {
        //  The engine's day track holds each value between its span's
        //  keys; no look this game keys by hour passes them today.
        const ordinary = { dayLooks: readForestDayLooks(ForestDark.Ordinary) };
        expect(readDayLookHoldForTest(ordinary)).toBeLessThan(1e-9);
        expect(
            readDayLookHoldForTest({
                dayLooks: readForestDayLooks(ForestDark.Deep),
            }),
        ).toBeLessThan(1e-9);
        for (const band of bands)
            expect(
                readDayLookHoldForTest(ordinary, {
                    dayLooks: readBandAirKeys(band),
                }),
                `band ${band}`,
            ).toBeLessThan(1e-9);
    });

    it("drain the colour band by band, by day and by night", () => {
        for (const at of [2, 5]) {
            //  The noon's key and the night's.
            const airs = bands.map((band) =>
                readAir(readBandAirKeys(band)[at].look),
            );
            for (let index = 1; index < airs.length; index++) {
                expect(airs[index].grading.saturation).toBeLessThan(
                    airs[index - 1].grading.saturation,
                );
            }
        }
    });

    it("hold what burns out of the night's drain, and nothing by day", () => {
        const readProtection = (look: unknown) =>
            (look as { grading: { vividProtection: number } }).grading
                .vividProtection;
        for (const band of bands) {
            const keys = bandAirKeys[band];
            //  The noon's key and the night's.
            expect(readProtection(keys[2].look), `band ${band}`).toBe(0);
            expect(readProtection(keys[5].look), `band ${band}`).toBe(0.8);
            for (const { look } of keys) {
                expect(readProtection(look)).toBeGreaterThanOrEqual(0);
                expect(readProtection(look)).toBeLessThanOrEqual(0.8);
            }
        }
    });

    it("lay a warm smoke by day, never the valley's blue or the old Deep's green", () => {
        for (const band of bands) {
            const fog = new Color(
                readAir(readBandAirKeys(band)[2].look).fog.color,
            );
            expect(fog.r, `band ${band}`).toBeGreaterThan(fog.g);
            expect(fog.g, `band ${band}`).toBeGreaterThan(fog.b);
        }
    });

    it("darken the day's smoke band by band, so the deeper a player goes the darker the noon", () => {
        const lights = bands.map((band) => {
            const fog = new Color(
                readAir(readBandAirKeys(band)[2].look).fog.color,
            );
            return 0.2126 * fog.r + 0.7152 * fog.g + 0.0722 * fog.b;
        });
        for (let index = 1; index < lights.length; index++)
            expect(lights[index], `band ${bands[index]}`).toBeLessThan(
                lights[index - 1],
            );
    });

    it("lift the noon's darks band by band, never past -0.15, and keep the moonlit night's grade", () => {
        const readContrast = (look: unknown) =>
            (look as { grading: { contrast: number } }).grading.contrast;
        const noons = bands.map((band) =>
            readContrast(readBandAirKeys(band)[2].look),
        );
        noons.forEach((contrast, index) => {
            expect(contrast, `band ${bands[index]}`).toBeLessThan(0);
            expect(contrast, `band ${bands[index]}`).toBeGreaterThanOrEqual(
                -0.15,
            );
            if (index > 0)
                expect(contrast, `band ${bands[index]}`).toBeLessThan(
                    noons[index - 1],
                );
        });
        for (const band of bands)
            expect(
                readContrast(readBandAirKeys(band)[5].look),
                `band ${band}`,
            ).toBe(paintedNight.grading.contrast);
    });

    it("holds the Deep past the line and the bowl inside it", () => {
        const away = Math.hypot(pine.x, pine.z);
        const at = (metres: number) => ({
            x: pine.x - (pine.x / away) * metres,
            y: 0,
            z: pine.z - (pine.z / away) * metres,
        });
        expect(isInDeep(at(lineRadius - 2))).toBe(false);
        expect(isInDeep(at(lineRadius + 2))).toBe(true);
    });

    it("keep each band's night apart from the ordinary night's at every second of it: a closer fog, a grey-brown smoke where the night is blue", () => {
        //  The keys from the night's start to the cycle's end, and the
        //  first key past it, which bound every curve through the night:
        //  a key's monotone cubic never passes its keys.
        const nightStart = cycleSeconds - nightSeconds;
        const readNight = <Key extends { hour: number }>(
            keys: readonly Key[],
        ) => {
            const ordered = [...keys].sort(
                (first, second) => first.hour - second.hour,
            );
            const inside = ordered.filter(
                ({ hour }) => readCycleSecond(hour) >= nightStart,
            );
            return [...inside, ordered[0]];
        };
        const readFog = (look: unknown) =>
            (look as { fog: { color: string; far: number } }).fog;
        const ordinary = readNight(
            readForestDayLooks(ForestDark.Ordinary).filter(
                (key) => key.look !== undefined,
            ),
        ).map(({ look }) => readFog(look));
        for (const band of bands) {
            const keys = readBandAirKeys(band);
            const deep = readNight(keys).map(({ look }) => readFog(look));
            expect(deep.length).toBeGreaterThanOrEqual(3);
            expect(Math.max(...deep.map(({ far }) => far))).toBeLessThan(
                Math.min(...ordinary.map(({ far }) => far)) * 0.6,
            );
            //  Warm over blue at every key that bounds the band's night,
            //  its dusk's and its dawn's among them.
            for (const { color } of deep) {
                const deepColor = new Color(color);
                expect(deepColor.r, color).toBeGreaterThan(deepColor.b);
            }
            expect(readCycleSecond(keys[0].hour)).toBeLessThan(nightStart);
        }
        const ordinaryNight = new Color(readFog(paintedNight).color);
        expect(ordinaryNight.b).toBeGreaterThan(ordinaryNight.g);
    });
});

//  A home's hold on the Deep's fog comes and goes with its siege over a
//  second, and while it stands it follows the eye at once.
describe("a home's hold on the Deep's fog", () => {
    //  A home 20 m inside the Woods line with a 20 m light, on the +x axis.
    const home = { x: lineRadius - 20, z: 0, radius: 20, presence: 1 };
    const heldAt = (depth: number) =>
        Math.max(
            0,
            depth -
                (lineRadius +
                    depth -
                    home.x -
                    home.radius -
                    arenaPastRim -
                    woodsBackdropWidth),
        );

    it("takes a siege's presence whole on the view's first frame", () => {
        expect(stepHomePresence(undefined, true, 1 / 60)).toBe(1);
        expect(stepHomePresence(undefined, false, 1 / 60)).toBe(0);
    });

    it("eases a siege's start and end over its seconds at a held eye", () => {
        const eye = { x: lineRadius + 25, z: 0 };
        for (const running of [true, false]) {
            let presence = running ? 0 : 1;
            const holds: number[] = [];
            for (let frame = 0; frame < 120; frame++) {
                presence = stepHomePresence(presence, running, 1 / 60);
                holds.push(readHomeHold(25, [{ ...home, presence }], eye));
            }
            const settled = running ? heldAt(25) : 0;
            const frames = holds.findIndex((hold) => hold === settled) + 1;
            expect(frames / 60).toBeCloseTo(homeFadeSeconds, 1);
            for (let frame = 1; frame < holds.length; frame++)
                expect(
                    Math.abs(holds[frame] - holds[frame - 1]),
                ).toBeLessThanOrEqual(
                    heldAt(25) / (60 * homeFadeSeconds) + 1e-9,
                );
        }
    });

    it("follows a sprinting eye at once while the siege stands", () => {
        for (const step of [6.25 / 60, -6.25 / 60])
            for (
                let depth = step > 0 ? 0 : 60;
                depth >= 0 && depth <= 60;
                depth += step
            )
                expect(
                    readHomeHold(depth, [home], {
                        x: lineRadius + depth,
                        z: 0,
                    }),
                ).toBeCloseTo(heldAt(depth), 9);
    });
});

describe("the Deep's grade at the camera", () => {
    //  The grade turns as the fog does, by the camera's depth past the
    //  line, so nothing turns at once as the region's banner shows.
    const weight = (band: Exclude<Band, Band.Woods>, depth: number) =>
        readBandAirStep(band, depth) / bandAirSteps;

    it("turns band 1's grade over the fog's reach past the line", () => {
        expect(weight(Band.First, -20)).toBe(0);
        expect(weight(Band.First, 0)).toBe(0);
        expect(weight(Band.First, deepReachWidth / 2)).toBeCloseTo(0.5, 1);
        expect(weight(Band.First, deepReachWidth)).toBe(1);
        expect(weight(Band.First, 500)).toBe(1);
    });

    it.each([Band.Second, Band.Third, Band.Fourth] as const)(
        "turns band %s's grade as its fog colour turns",
        (band) => {
            const start = bandStarts[band];
            for (const depth of [
                start - 12,
                start - 4,
                start,
                start + 5,
                start + 20,
            ]) {
                expect(weight(band, depth)).toBeCloseTo(
                    readDeepFogCrossing(depth).toBand === band
                        ? readDeepFogCrossing(depth).bandShare
                        : depth > start
                          ? 1
                          : 0,
                    1,
                );
            }
        },
    );

    it.each([
        [Band.First, 0, deepReachWidth],
        ...([Band.Second, Band.Third, Band.Fourth] as const).map(
            (band) =>
                [band, bandStarts[band] - 8, bandStarts[band] + 8] as const,
        ),
    ] as const)(
        "turns band %s's grade one step at a time over its whole ramp, a quarter metre apart",
        (band, from, to) => {
            expect(readBandAirStep(band, from - 10)).toBe(0);
            let last = readBandAirStep(band, from - 10);
            for (let depth = from - 10; depth <= to + 10; depth += 0.25) {
                const step = readBandAirStep(band, depth);
                expect(step).toBeGreaterThanOrEqual(last);
                expect(step - last).toBeLessThanOrEqual(1);
                last = step;
            }
            expect(last).toBe(bandAirSteps);
        },
    );

    it("keeps the same steps while no band's step changes, and makes new ones when one does", () => {
        const outside = stepBandAirs([0, 0, 0, 0], -40);
        expect(stepBandAirs(outside, -40)).toBe(outside);
        expect(stepBandAirs(outside, -10)).toBe(outside);
        const inside = stepBandAirs(outside, deepReachWidth / 2);
        expect(inside).not.toBe(outside);
        expect(inside[0]).toBe(readBandAirStep(Band.First, deepReachWidth / 2));
        expect(stepBandAirs(inside, deepReachWidth / 2)).toBe(inside);
    });
});
