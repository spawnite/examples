// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    createGroundSurface,
    GroundTrait,
    type HeightfieldSurface,
    type MapGroundSample,
    type MapPixel,
} from "@spawnite/engine";
import { it as itInWorld } from "@spawnite/engine/testing";
import { terrainMap } from "@spawnite/schema";
import { bandStarts, Band } from "../../src/gathering/bands";
import { lineRadius, pinePosition } from "../../src/lantern/claims";
import { createCrownMask, drawCrown } from "../../src/map/mapCrowns";
import {
    colorValleyPixel,
    deepSwatches,
    mapBakeMark,
    mapPathReach,
    paintValleyPixel,
    readValleyHillshade,
    readValleyFeatures,
    resetValleyFeatures,
} from "../../src/map/mapGround";

//  The valley's colours: the bowl lifted pale, and each band of the Deep
//  darker than the one inside it, so the forest's edge reads at a glance.

/** A sample `metres` past the line on the road north, with `given`. */
function readSample(
    metres: number,
    given: Partial<MapGroundSample> = {},
): MapGroundSample {
    return {
        x: pinePosition.x,
        z: pinePosition.z - (lineRadius + metres),
        height: 0,
        slope: 0,
        material: "edge-grass",
        waterDepth: 0,
        pathDistance: Number.POSITIVE_INFINITY,
        canopy: 0,
        ...given,
    };
}

/** The pixel a sample recolours to, from the engine's grey. */
function readPixel(sample: MapGroundSample): MapPixel {
    const pixel: MapPixel = { r: 120, g: 120, b: 100, a: 255 };
    colorValleyPixel(sample, pixel);
    return pixel;
}

/** A pixel's CIE lightness, 0 to 100. */
function readLightness({ r, g, b }: MapPixel) {
    const linear = (channel: number) => {
        const share = channel / 255;
        return share <= 0.04045
            ? share / 12.92
            : ((share + 0.055) / 1.055) ** 2.4;
    };
    const luminance =
        0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    return luminance > 0.008856
        ? 116 * Math.cbrt(luminance) - 16
        : 903.3 * luminance;
}

/** A pixel's brightness, the sum of its channels. */
function readBrightness(metres: number, waterDepth = 0) {
    const pixel = readPixel(readSample(metres, { waterDepth }));
    return pixel.r + pixel.g + pixel.b;
}

//  The forest's crowns as the page's slot lists them, none unless a case
//  plants some.
const valleyCrowns = vi.hoisted(
    () => [] as { center: [number, number]; radius: number }[],
);
vi.mock("../../src/map/mapCrowns", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/map/mapCrowns")>()),
    readCrowns: () => valleyCrowns,
}));

describe("the valley's map colours", () => {
    it("lifts the bowl, and steps each depth of the Deep clearly darker and colder than the one inside it", () => {
        const rings = [
            -200,
            bandStarts[Band.Second] / 2,
            (bandStarts[Band.Second] + bandStarts[Band.Third]) / 2,
            (bandStarts[Band.Third] + bandStarts[Band.Fourth]) / 2,
            bandStarts[Band.Fourth] + 100,
        ].map((metres) => readPixel(readSample(metres)));
        const lights = rings.map(readLightness);
        expect(lights[0]).toBeGreaterThan(55);
        expect(lights[1]).toBeLessThan(lights[0] - 20);
        //  Five steps of CIE lightness: two flat colours side by side read
        //  apart from about two (Stone, 2014, for large areas).
        for (let depth = 2; depth <= 4; depth++)
            expect(lights[depth], `depth ${depth}`).toBeLessThan(
                lights[depth - 1] - 5,
            );
        //  And colder: less red beside its blue.
        for (let depth = 1; depth <= 4; depth++)
            expect(
                rings[depth].r / rings[depth].b,
                `depth ${depth}`,
            ).toBeLessThan(rings[depth - 1].r / rings[depth - 1].b - 0.1);
    });

    it("gives the legend each depth's own colour, in step with the map's", () => {
        expect(deepSwatches).toHaveLength(4);
        const pixel = readPixel(readSample(bandStarts[Band.Second] / 2));
        expect(deepSwatches[0]).toBe(
            `rgb(${[pixel.r, pixel.g, pixel.b].map(Math.round).join(" ")})`,
        );
    });

    it("draws the water darker with depth, and a pale line at its shore", () => {
        const shore = readBrightness(-200, 0.1);
        const shallow = readBrightness(-200, 1.5);
        const deep = readBrightness(-200, 8);
        expect(deep).toBeLessThan(shallow);
        expect(shore).toBeGreaterThan(shallow + 60);
        const water = readPixel(readSample(-200, { waterDepth: 3 }));
        expect(water.b).toBeGreaterThan(water.r);
    });

    it("draws each kind of ground its own colour: grass, sand and rock", () => {
        const kinds = [
            "short-grass",
            "tall-grass",
            "lake-sand",
            "granite-face",
        ];
        const pixels = kinds.map((material) =>
            readPixel(readSample(-200, { material })),
        );
        const keys = new Set(
            pixels.map(({ r, g, b }) =>
                [r, g, b].map((channel) => Math.round(channel)).join(","),
            ),
        );
        expect(keys.size).toBe(kinds.length);
    });

    it("draws a road's surface and cut as meadow, and rock away from the road", () => {
        const cut = readPixel(
            readSample(-200, { material: "granite-face", pathDistance: 4 }),
        );
        const surface = readPixel(
            readSample(-200, { material: "dirt", pathDistance: 1 }),
        );
        const meadow = readPixel(readSample(-200, { material: "wild-grass" }));
        const rock = readPixel(readSample(-200, { material: "granite-face" }));
        expect(cut).toEqual(meadow);
        expect(surface).toEqual(meadow);
        expect(rock).not.toEqual(meadow);
    });

    it("reads a path's distance no farther than the bake searches it", () => {
        const far = readPixel(readSample(-200, { material: "granite-face" }));
        for (const pathDistance of [mapPathReach, mapPathReach + 0.5, 39])
            expect(
                readPixel(
                    readSample(-200, {
                        material: "granite-face",
                        pathDistance,
                    }),
                ),
            ).toEqual(far);
        for (const pathDistance of [mapPathReach, 39, Number.POSITIVE_INFINITY])
            expect(
                readValleyHillshade(readSample(-200, { pathDistance })),
            ).toBe(1);
        expect(
            readValleyHillshade(
                readSample(-200, { pathDistance: mapPathReach - 0.5 }),
            ),
        ).toBeLessThan(1);
    });

    it("colours a pixel of the whole map as it paints one without its landmarks", () => {
        for (const metres of [-300, -30, 0, 15, 140, 900])
            for (const given of [
                {},
                { waterDepth: 0.2 },
                { height: 10.1, slope: 0.4, canopy: 0.6 },
                { pathDistance: 3, material: "granite-face" },
            ]) {
                const sample = readSample(metres, given);
                const painted: MapPixel = { r: 120, g: 120, b: 100, a: 255 };
                paintValleyPixel(sample, painted);
                expect(readPixel(sample)).toEqual(painted);
            }
    });

    it("draws the bowl's woods one disc a crown, lit on its north-west, with open ground between, so a wood reads as trees and never as water", () => {
        //  The map's 2 m pixels over 100 m round the sample's place, one
        //  crown of 8 m at its middle.
        const middle = readSample(-200);
        const mask = createCrownMask({
            width: 50,
            height: 50,
            bounds: {
                minX: middle.x - 50,
                minZ: middle.z - 50,
                maxX: middle.x + 50,
                maxZ: middle.z + 50,
            },
        });
        drawCrown(mask, { center: [middle.x, middle.z], radius: 8 });
        const paint = (sample: MapGroundSample) => {
            const pixel: MapPixel = { r: 120, g: 120, b: 100, a: 255 };
            colorValleyPixel(sample, pixel, mask);
            return pixel;
        };
        //  The canopy's average no longer paints: a dense one between
        //  crowns stays open ground.
        const open = paint(readSample(-200, { canopy: 0.9, x: middle.x + 20 }));
        expect(open).toEqual(readPixel(readSample(-200)));
        const crown = paint(middle);
        expect(crown.r + crown.g + crown.b).toBeLessThan(
            open.r + open.g + open.b - 60,
        );
        expect(crown.g).toBeGreaterThan(crown.r);
        //  Its north-west side lit, its south-east shaded.
        const lit = paint({ ...middle, x: middle.x - 2, z: middle.z - 2 });
        const shaded = paint({ ...middle, x: middle.x + 2, z: middle.z + 2 });
        expect(lit.g).toBeGreaterThan(shaded.g);
    });

    it("draws a wood in the bowl as one darker green before the forest's crowns stand", () => {
        const open = readPixel(readSample(-200, { canopy: 0 }));
        const wood = readPixel(readSample(-200, { canopy: 0.8 }));
        expect(wood.r + wood.g + wood.b).toBeLessThan(
            open.r + open.g + open.b - 60,
        );
        expect(wood.g).toBeGreaterThan(wood.r);
    });

    it("draws a contour where a slope crosses each 5 m of height, and none on the flat", () => {
        const onLine = readBrightness(-200);
        const slopeAt = (height: number) => {
            const pixel = readPixel(readSample(-200, { height, slope: 0.4 }));
            return pixel.r + pixel.g + pixel.b;
        };
        expect(slopeAt(10.1)).toBeLessThan(slopeAt(12.5) - 15);
        const flat = readPixel(readSample(-200, { height: 10.1 }));
        expect(flat.r + flat.g + flat.b).toBe(onLine);
    });

    it("draws a contour in the Deep lighter than its ground, so dark land still shows its shape", () => {
        const at = (height: number) => {
            const pixel = readPixel(readSample(200, { height, slope: 0.4 }));
            return pixel.r + pixel.g + pixel.b;
        };
        expect(at(10.1)).toBeGreaterThan(at(12.5) + 6);
    });

    it("paints the home's ground without noting the lake again", () => {
        resetValleyFeatures();
        paintValleyPixel(
            { ...readSample(-200), waterDepth: 2 },
            { r: 0, g: 0, b: 0, a: 255 },
        );
        expect(readValleyFeatures().lake).toBeNull();
    });

    it("finds the lake's middle and the bowl's highest ground as it colours", () => {
        resetValleyFeatures();
        /** Colours a sample `x`, `z` metres from the Pine. */
        const colorAt = (
            x: number,
            z: number,
            given: Partial<MapGroundSample>,
        ) =>
            colorValleyPixel(
                {
                    ...readSample(0),
                    x: pinePosition.x + x,
                    z: pinePosition.z + z,
                    ...given,
                },
                { r: 0, g: 0, b: 0, a: 255 },
            );
        colorAt(-100, 20, { waterDepth: 2 });
        colorAt(-60, 60, { waterDepth: 2 });
        colorAt(80, -40, { height: 42 });
        colorAt(lineRadius + 200, 0, { height: 90 });
        expect(readValleyFeatures()).toEqual({
            lake: { x: pinePosition.x - 80, z: pinePosition.z + 40 },
            ridge: { x: pinePosition.x + 80, z: pinePosition.z - 40 },
        });
    });
});

/** A 100 m ground with a road across it, made to answer each path query
 *  point by point, as a ground the bake did not make does, and the reaches
 *  those queries asked for. */
function createRecordingGround() {
    const surface = createGroundSurface({
        ...terrainMap,
        paths: {
            road: {
                halfWidth: 2,
                fade: 1,
                points: [
                    [-40, 3],
                    [40, -3],
                ],
            },
        },
    });
    const reaches = new Set<number>();
    const recording: HeightfieldSurface = {
        ...surface,
        getPathDistanceAt(position, maxDistance) {
            reaches.add(maxDistance ?? Number.POSITIVE_INFINITY);
            return surface.getPathDistanceAt(position, maxDistance);
        },
    };
    return { surface: recording, reaches };
}

/** A fresh copy of the map's module, its kept images empty. The query
 *  makes it a module of its own, while the engine it imports stays the one
 *  the test's world runs on. */
let copies = 0;
async function importFreshMapGround() {
    copies++;
    const path = `../../src/map/mapGround.ts?copy=${copies}`;
    return (await import(
        /* @vite-ignore */ path
    )) as typeof import("../../src/map/mapGround");
}

describe("the valley's bakes", () => {
    afterEach(() => {
        valleyCrowns.length = 0;
        performance.clearMarks(mapBakeMark);
        performance.clearMeasures(mapBakeMark);
    });

    itInWorld(
        "bakes the whole map once, its paths searched no farther than its colours read them, marked as it starts and lands",
        async ({ createTestWorld }) => {
            const { world } = createTestWorld();
            const { surface, reaches } = createRecordingGround();
            world.spawn(GroundTrait({ surface }));
            const { bakeValleyMap } = await importFreshMapGround();
            const image = bakeValleyMap(world);
            expect(bakeValleyMap(world)).toBe(image);
            expect(reaches).toEqual(new Set([mapPathReach]));
            expect(
                performance
                    .getEntriesByName(mapBakeMark, "mark")
                    .map((entry) => (entry as PerformanceMark).detail),
            ).toEqual(["started", "landed"]);
            expect(
                performance.getEntriesByName(mapBakeMark, "measure"),
            ).toHaveLength(1);
        },
    );

    itInWorld(
        "bakes the whole map again once the forest's crowns stand, after a bake that went without them, and keeps that one",
        async ({ createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(
                GroundTrait({ surface: createRecordingGround().surface }),
            );
            const fresh = await importFreshMapGround();
            const bare = fresh.bakeValleyMap(world);
            expect(fresh.isValleyMapStale()).toBe(false);
            valleyCrowns.push({ center: [-20, 10], radius: 6 });
            expect(fresh.isValleyMapStale()).toBe(true);
            const crowned = fresh.bakeValleyMap(world);
            expect(crowned).not.toBe(bare);
            expect(crowned.data).not.toEqual(bare.data);
            expect(fresh.isValleyMapStale()).toBe(false);
            expect(fresh.bakeValleyMap(world)).toBe(crowned);
        },
    );
});
