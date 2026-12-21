// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isInValleyWedge } from "../../src/gathering/bands";
import {
    designMapValley,
    designValley,
    forestEdgeValley,
    type Valley,
} from "../../src/lantern/valley";
import { isLandmarkShown, isRoundMap } from "../../src/map/MapLayers";
import {
    placeBandNames,
    placeMapDepthNames,
    readPvpZoneShape,
} from "../../src/map/mapLabelLayout";
import {
    bandOneFort,
    burntCamps,
    heart,
    pvpCache,
    roadPosts,
    sulfurWorkings,
} from "../../src/landmarks/sites";

/** What the map's band names read of `valley`: its Pine, its line and
 *  where bands 2 to 4 start, at its own scale. */
function readRings(valley: Valley) {
    const line = designValley.lineRadius * valley.scale;
    const [second, third, fourth] = designValley.bandStarts.map(
        (start) => line + start * valley.scale,
    );
    return {
        pine: valley.pine,
        lineRadius: line,
        bandRadii: [second, third, fourth] as [number, number, number],
    };
}

describe("the band names on the map", () => {
    it.each([
        ["the valley", designMapValley],
        ["the forest edge, its Pine off the map's middle", forestEdgeValley],
    ] as const)(
        "stands each depth's name on %s just past its own edge, inside its own ring and the map",
        (_, valley) => {
            const picture = readRings(valley);
            const half = valley.halfSize;
            const names = placeBandNames({ picture, valley });
            expect(names).toHaveLength(4);
            const starts = [picture.lineRadius, ...picture.bandRadii];
            names.forEach((places, index) => {
                for (const place of places) {
                    const label = `depth ${index + 1}`;
                    expect(Math.abs(place.x), label).toBeLessThan(half);
                    expect(Math.abs(place.z), label).toBeLessThan(half);
                    const out = Math.hypot(
                        place.x - picture.pine.x,
                        place.z - picture.pine.z,
                    );
                    expect(out, label).toBeGreaterThan(starts[index]);
                    expect(out, label).toBeLessThan(
                        starts[index + 1] ?? Infinity,
                    );
                }
            });
        },
    );

    it("centres a depth label between its edges on every side of the valley", () => {
        const names = placeBandNames({
            picture: readRings(designMapValley),
            valley: designMapValley,
        });

        expect(names.map((places) => places.length)).toEqual([4, 4, 4, 4]);
        for (const [index, radius] of [675, 825, 975, 1125].entries()) {
            const [north, east, south, west] = names[index];
            expect(north.z).toBeCloseTo(-radius);
            expect(east.x).toBeCloseTo(radius);
            expect(south.z).toBeCloseTo(radius);
            expect(west.x).toBeCloseTo(-radius);
        }
    });

    it.each([-1, 1])(
        "keeps a partly visible depth 2 labelled on side %i",
        (side) => {
            const picture = readRings(designMapValley);
            const center = { x: 0, z: side * 700 };
            const labels = placeBandNames({
                picture,
                valley: designMapValley,
                bearings: [(side * Math.PI) / 2],
                space: {
                    center,
                    width: 1920,
                    height: 1080,
                    covers: [],
                    marks: [],
                },
                pixelsPerMetre: 4.5,
            });

            expect(labels[1]).toHaveLength(1);
            expect(side * labels[1][0].z).toBeGreaterThan(750);
            expect(side * labels[1][0].z).toBeLessThan(820);
        },
    );

    it.each([-1, 1])(
        "labels a depth seen only in a corner on side %i",
        (side) => {
            const picture = readRings(designMapValley);
            for (const covers of [
                [],
                [{ left: 2900, right: 3440, top: 0, bottom: 300 }],
            ]) {
                const labels = placeBandNames({
                    picture,
                    valley: designMapValley,
                    bearings: [(side * Math.PI) / 2],
                    space: {
                        center: { x: 0, z: side * 920 },
                        width: 3440,
                        height: 1440,
                        covers,
                        marks: [],
                    },
                    pixelsPerMetre: 6,
                });
                expect(labels[3]).toHaveLength(1);
                const [anchor] = labels[3];
                const radius = Math.hypot(anchor.x, anchor.z);
                expect(radius).toBeGreaterThan(1050);
                expect(radius).toBeLessThan(1200);
                const halfWidth = 28 / 6;
                const halfHeight = 9 / 6;
                const nearest = Math.hypot(
                    Math.max(0, Math.abs(anchor.x) - halfWidth),
                    Math.max(0, Math.abs(anchor.z) - halfHeight),
                );
                const farthest = Math.hypot(
                    Math.abs(anchor.x) + halfWidth,
                    Math.abs(anchor.z) + halfHeight,
                );
                expect(nearest).toBeGreaterThanOrEqual(1050);
                expect(farthest).toBeLessThanOrEqual(1200);
                expect(Math.abs(anchor.x) * 6).toBeLessThan(1720);
                expect(Math.abs(anchor.z - side * 920) * 6).toBeLessThan(720);
                if (side < 0 && covers.length)
                    expect(1720 + anchor.x * 6 + 44).toBeLessThan(2900);
            }
        },
    );

    it.each([
        [
            "whole valley with Depth 1's anchor inside PvP and its text over the setback",
            { x: 0, z: 0 },
            0.83,
            [0, 1, 2, 3],
        ],
        ["west district", { x: -900, z: 0 }, 2.6, [0, 1, 2, 3]],
        ["partly outside the view", { x: -1190, z: 0 }, 4.1, [1, 2, 3]],
    ] as const)(
        "mirrors the east midpoints in one west row at %s",
        (_, center, zoom, visible) => {
            const valley = designMapValley;
            const picture = readRings(valley);
            const east = placeBandNames({ picture, valley, bearings: [0] });
            const pixelsPerMetre = (1080 / 2400) * zoom;
            const markerX = 960 + (-825 - center.x) * pixelsPerMetre;
            const west = placeBandNames({
                picture,
                valley,
                bearings: [Math.PI],
                space: {
                    center,
                    width: 1920,
                    height: 1080,
                    covers: [
                        {
                            left: markerX - 15,
                            right: markerX + 15,
                            top: 526,
                            bottom: 554,
                        },
                    ],
                    marks: [],
                },
                pixelsPerMetre,
                labelHalfWidth: zoom >= 1.8 ? 28 : 24,
                westRow: true,
            });

            expect(
                west.flatMap((places, depth) => (places.length ? [depth] : [])),
            ).toEqual(visible);
            const heights = west.flat().map((point) => point.z);
            expect(new Set(heights).size).toBe(1);
            expect(heights[0] * pixelsPerMetre).toBeCloseTo(-27, 9);
            for (const depth of visible)
                expect(west[depth][0].x).toBeCloseTo(-east[depth][0].x, 9);
            if (zoom === 0.83) {
                const [point] = west[0];
                expect(isInValleyWedge(valley, point.x, point.z)).toBe(true);
                expect(
                    isInValleyWedge(
                        valley,
                        point.x + 24 / pixelsPerMetre,
                        point.z,
                    ),
                ).toBe(false);
            }
        },
    );

    it.each([
        ["on the west axis", { x: -900, z: 0 }, [0, 0, 0, 0], [1, 1, 1, 1]],
        [
            "inside PvP with the axis offscreen",
            { x: -1050, z: 420 },
            [0, 1, 1, 1],
            [0, 0, 0, 0],
        ],
    ] as const)(
        "names the visible depths once in the PvP district %s",
        (_, center, ordinary, mirrored) => {
            const valley = designMapValley;
            const picture = readRings(valley);
            const zoom = 4.4;
            const pixelsPerMetre = (1080 / 2400) * zoom;
            const labelSpace = {
                center,
                width: 1920,
                height: 1080,
                covers: [],
                marks: [],
            };
            const westNames = placeBandNames({
                picture,
                valley,
                space: labelSpace,
                pixelsPerMetre,
                westRow: true,
            });
            const { names } = placeMapDepthNames({
                picture,
                valley,
                labelSpace,
                zoom,
                pixelsPerMetre,
                westNames,
            });
            expect(westNames.map((places) => places.length)).toEqual(mirrored);
            const withinPvp = names.map(
                (places) =>
                    places.filter((point) =>
                        isInValleyWedge(valley, point.x, point.z),
                    ).length,
            );
            expect(withinPvp).toEqual(ordinary);
        },
    );

    it("keeps the depth name clear of the player icon and its caption", () => {
        const picture = readRings(designMapValley);
        const bearing = (120.75 * Math.PI) / 180;
        const center = {
            x: 1105 * Math.cos(bearing),
            z: 1105 * Math.sin(bearing),
        };
        const pixelsPerMetre = 3;
        const names = placeBandNames({
            picture,
            valley: designMapValley,
            bearings: [bearing],
            space: {
                center,
                width: 1920,
                height: 1080,
                covers: [],
                marks: [center],
            },
            pixelsPerMetre,
        });

        expect(names[3]).toHaveLength(1);
        const [label] = names[3];
        expect(Math.hypot(label.x, label.z)).toBeGreaterThan(1050);
        expect(Math.hypot(label.x, label.z)).toBeLessThan(1200);
        const x = (label.x - center.x) * pixelsPerMetre;
        const y = (label.z - center.z) * pixelsPerMetre;
        expect(Math.abs(x) > 74 || y < -42 || y > 62).toBe(true);
    });

    it("moves the anchor within the same depth when a site card covers its centre", () => {
        const picture = readRings(designMapValley);
        const labels = placeBandNames({
            picture,
            valley: designMapValley,
            bearings: [0],
            space: {
                center: { x: 750, z: 0 },
                width: 1920,
                height: 1080,
                covers: [{ left: 1210, right: 1540, top: 40, bottom: 600 }],
                marks: [],
            },
            pixelsPerMetre: 4.5,
        });
        expect(labels[1]).toHaveLength(1);
        const anchor = labels[1][0];
        expect(Math.hypot(anchor.x, anchor.z)).toBeGreaterThan(750);
        expect(Math.hypot(anchor.x, anchor.z)).toBeLessThan(900);
        expect(960 + (anchor.x - 750) * 4.5 + 44).toBeLessThan(1210);
    });
});

describe("the map's landmarks layer", () => {
    const none = { discoveredSiteIds: [], isCacheMarked: false };

    it("shows each camp, fort or working only once the reader visits it", () => {
        for (const site of [burntCamps[0], bandOneFort, sulfurWorkings[0]]) {
            expect(isLandmarkShown(site, none)).toBe(false);
            expect(
                isLandmarkShown(site, {
                    ...none,
                    discoveredSiteIds: [site.id],
                }),
            ).toBe(true);
        }
    });

    it("shows the Heart, road posts and a timed cache on a fresh map", () => {
        expect(isLandmarkShown(heart, none)).toBe(true);
        expect(isLandmarkShown(roadPosts[0], none)).toBe(true);
        expect(isLandmarkShown(pvpCache, none)).toBe(false);
        expect(
            isLandmarkShown(pvpCache, { ...none, isCacheMarked: true }),
        ).toBe(true);
    });
});

describe("the map's own shape", () => {
    /** Whether `x`, `z` lies inside `clip`, or anywhere with none. */
    const isInside = (
        clip: ReturnType<typeof readPvpZoneShape>["clip"],
        x: number,
        z: number,
    ) =>
        !clip ||
        (x >= clip.minX && x <= clip.maxX && z >= clip.minZ && z <= clip.maxZ);

    it("rounds the valley's ground and its PvP zone to its circle", () => {
        expect(isRoundMap(designMapValley)).toBe(true);
        const shape = readPvpZoneShape(
            readRings(designMapValley),
            designMapValley,
        );
        expect(shape.clip).toBeNull();
        expect(shape.outer).toBe(designMapValley.radius);
    });

    it("keeps the forest edge's square whole, and its PvP zone inside it", () => {
        const valley = forestEdgeValley;
        //  No round mask hides a corner of the square, such as -250, -250.
        expect(isRoundMap(valley)).toBe(false);
        const shape = readPvpZoneShape(readRings(valley), valley);
        expect(shape.clip).toEqual({
            minX: -300,
            minZ: -300,
            maxX: 300,
            maxZ: 300,
        });
        expect(isInside(shape.clip, -250, -250)).toBe(true);
        //  Past the square's west side, where the wedge's arc runs on.
        expect(isInside(shape.clip, -350, 100)).toBe(false);
        //  The arc reaches the square's farthest corner from the Pine.
        expect(shape.outer).toBeGreaterThanOrEqual(
            Math.hypot(300 + valley.pine.x, 300 + valley.pine.z),
        );
    });
});
