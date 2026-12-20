// @vitest-environment node
import {
    isBandAccepted,
    type HidingSweepFault,
    type HidingSweepReading,
    type HidingSweepResult,
} from "@spawnite/testing/e2e";
import { expect, it } from "vitest";
import {
    expectedHidingLevels,
    expectedHidingRenderScales,
    findMissingReadings,
    findUncheckedHeadBands,
    lastLightBandAccepted,
} from "./hidingBandCheck";

const playerKey = "239948609";

function makeReading(
    level: string,
    renderScale: number,
    covered = 120,
): HidingSweepReading {
    return {
        level,
        renderScale,
        targets: [
            {
                key: playerKey,
                visible: 600,
                meanVisible: 600,
                inView: 600,
                contrast: {
                    contrast: 20,
                    signed: 15,
                    beyond: 5,
                    shown: 40,
                    behind: 25,
                    bands: [
                        {
                            contrast: 22,
                            signed: 20,
                            shown: 40,
                            behind: 20,
                            covered,
                        },
                    ],
                },
            },
        ],
    };
}

function makeSweep(
    overrides: Partial<HidingSweepResult> = {},
): HidingSweepResult {
    const readings = expectedHidingRenderScales.flatMap((renderScale) =>
        expectedHidingLevels.map((level) => makeReading(level, renderScale)),
    );
    return {
        scenario: "night-edge",
        readings,
        faults: [],
        seconds: 40,
        ...overrides,
    };
}

it("accepts a sweep whose player head band is covered and compared at every expected level and render scale", () => {
    expect(findUncheckedHeadBands(makeSweep())).toEqual([]);
});

it("rejects a sweep missing a quality level or render scale reading", () => {
    const base = makeSweep();
    const missingHighHalf = makeSweep({
        readings: base.readings.filter(
            (reading) =>
                !(reading.level === "3" && reading.renderScale === 0.5),
        ),
    });
    expect(findUncheckedHeadBands(missingHighHalf)).not.toEqual([]);
});

it("rejects a sweep where the player target has no contrast reading", () => {
    const sweep = makeSweep();
    const highFull = sweep.readings.find(
        (reading) => reading.level === "3" && reading.renderScale === 1,
    );
    if (highFull) highFull.targets[0].contrast = null;
    expect(findUncheckedHeadBands(sweep)).not.toEqual([]);
});

it("rejects a sweep whose band-0 mask drops under the 50-pixel comparison floor", () => {
    const sweep = makeSweep();
    const highHalf = sweep.readings.find(
        (reading) => reading.level === "3" && reading.renderScale === 0.5,
    );
    if (highHalf?.targets[0].contrast?.bands?.[0])
        highHalf.targets[0].contrast.bands[0].covered = 49;
    expect(findUncheckedHeadBands(sweep)).not.toEqual([]);
});

it("rejects a sweep whose CLI uncomparedBands lists band-0 signed contrast at either scale", () => {
    const sweep = makeSweep({
        uncomparedBands: [
            {
                key: playerKey,
                renderScale: 0.5,
                measure: "band-signed-contrast",
                bands: [0],
            },
        ],
    });
    expect(findUncheckedHeadBands(sweep)).not.toEqual([]);
});

it("rejects a sweep whose head band reading has no finite covered pixel count", () => {
    const sweep = makeSweep();
    const highHalf = sweep.readings.find(
        (reading) => reading.level === "3" && reading.renderScale === 0.5,
    );
    const headBand = highHalf?.targets[0].contrast?.bands?.[0] as
        { covered?: number } | undefined;
    if (headBand) delete headBand.covered;
    expect(findUncheckedHeadBands(sweep)).not.toEqual([]);
});

it("rejects a sweep whose head band reading has no signed contrast value", () => {
    const sweep = makeSweep();
    const highHalf = sweep.readings.find(
        (reading) => reading.level === "3" && reading.renderScale === 0.5,
    );
    const headBand = highHalf?.targets[0].contrast?.bands?.[0] as
        { signed?: number } | undefined;
    if (headBand) delete headBand.signed;
    expect(findUncheckedHeadBands(sweep)).not.toEqual([]);
});

it("rejects a sweep whose head band signed contrast is null with a valid pixel count", () => {
    const sweep = makeSweep();
    const highHalf = sweep.readings.find(
        (reading) => reading.level === "3" && reading.renderScale === 0.5,
    );
    const headBand = highHalf?.targets[0].contrast?.bands?.[0] as
        { signed?: number | null; covered: number } | undefined;
    if (headBand) {
        headBand.covered = 120;
        headBand.signed = null;
    }
    expect(findUncheckedHeadBands(sweep)).not.toEqual([]);
});

it("rejects a Deep sweep missing its High half-scale reading", () => {
    const base = makeSweep({ scenario: "deep-night" });
    const missingHighHalf = makeSweep({
        scenario: "deep-night",
        readings: base.readings.filter(
            (reading) =>
                !(reading.level === "3" && reading.renderScale === 0.5),
        ),
    });
    expect(findMissingReadings(missingHighHalf)).not.toEqual([]);
});

it("refuses a Low-to-High half-scale band-0 fault whose character brightness rose by 2.9 while accepting Minimum's raster blend", () => {
    const accepted = lastLightBandAccepted.map((each) => ({
        ...each,
        key: playerKey,
    }));
    const lowHighFault: HidingSweepFault = {
        key: playerKey,
        measure: "band-signed-contrast",
        band: 0,
        levels: ["1", "3"],
        renderScale: 0.5,
        value: 20,
        tolerance: 8,
        signed: [32, 12],
        shown: [39.6, 42.5],
        behind: [18.7, 33.7],
    };
    expect(isBandAccepted("night-edge", lowHighFault, accepted)).toBe(false);
    expect(isBandAccepted("twilight-edge", lowHighFault, accepted)).toBe(false);

    const minHighFault: HidingSweepFault = {
        ...lowHighFault,
        levels: ["0", "3"],
        signed: [34, 13],
        shown: [37.56, 39.87],
        behind: [16.93, 29.1],
    };
    expect(isBandAccepted("night-edge", minHighFault, accepted)).toBe(true);
    expect(isBandAccepted("twilight-edge", minHighFault, accepted)).toBe(true);

    //  Pins the half-scale 3.0 allowance above the 2.5 default so dropping
    //  Minimum's held back to 2.5 fails here.
    const minHighAboveDefault: HidingSweepFault = {
        ...minHighFault,
        shown: [37.5, 40.2],
    };
    expect(isBandAccepted("night-edge", minHighAboveDefault, accepted)).toBe(
        true,
    );
    expect(isBandAccepted("twilight-edge", minHighAboveDefault, accepted)).toBe(
        true,
    );
});

it("accepts the night edge's Minimum against High head fault at render scale 1 the Mac mini reads, and refuses one past its bound or on a Medium pair", () => {
    const accepted = lastLightBandAccepted.map((each) => ({
        ...each,
        key: playerKey,
    }));
    //  The Mac mini's reading on 2026-11-27.
    const macMini: HidingSweepFault = {
        key: playerKey,
        measure: "band-signed-contrast",
        band: 0,
        levels: ["0", "3"],
        renderScale: 1,
        value: 26.5,
        tolerance: 8,
        signed: [37.68, 11.18],
        shown: [39.54, 41.08],
        behind: [16.68, 31.5],
    };
    expect(isBandAccepted("night-edge", macMini, accepted)).toBe(true);
    const pastBound: HidingSweepFault = {
        ...macMini,
        value: 28.1,
        signed: [39.28, 11.18],
    };
    expect(isBandAccepted("night-edge", pastBound, accepted)).toBe(false);
    //  Medium's pairs keep 25.5, which their readings stay under.
    const minMedium: HidingSweepFault = { ...macMini, levels: ["0", "2"] };
    expect(isBandAccepted("night-edge", minMedium, accepted)).toBe(false);
});
