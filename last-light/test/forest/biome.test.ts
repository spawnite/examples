// @vitest-environment node
import {
    createGroundSurface,
    createSeededRandom,
    measureLength,
} from "@spawnite/engine/core";
import { heightfieldMapSchema } from "@spawnite/schema";
import { describe, expect, it } from "vitest";
import {
    createBiome,
    floorByLight,
    StandKind,
    Substrate,
    track,
    walkFeatures,
    WalkFeature,
} from "../../src/forest/biome";
import { createCanopy, createFloorLight } from "../../src/forest/floorLight";
import map from "../../src/maps/forest-edge.json";
import models from "../../src/models.json";
import { forestEdge, forestEdgeBiome } from "../../src/maps/forestEdgeBiome";

//  The floor by light: the canopy decides where grass may grow, and the
//  walk's glades stand open. A flat ground keeps the rules' own reads.
const flat = { readHeight: () => 0, readSlope: () => 0, half: 300 };

describe("the floor's light", () => {
    it("is dark under a crown and full in the open", () => {
        const light = createFloorLight(
            createCanopy([{ x: 0, z: 0, radius: 4 }], 50),
            50,
        );
        expect(light(0, 0)).toBe(0);
        expect(light(40, 40)).toBe(1);
    });

    it("lights a gap's heart more than its edge in a ring of crowns", () => {
        const ring = Array.from({ length: 16 }, (_, index) => {
            const angle = (index / 16) * Math.PI * 2;
            return {
                x: 20 * Math.cos(angle),
                z: 20 * Math.sin(angle),
                radius: 4,
            };
        });
        const light = createFloorLight(createCanopy(ring, 50), 50);
        expect(light(0, 0)).toBeGreaterThan(0.5);
        expect(light(0, 0)).toBeGreaterThan(light(13, 0));
    });
});

describe("the floor by light", () => {
    //  A mature stand's ground, off the glades and the track.
    const grove = (() => {
        for (let x = -280; x < 280; x += 7)
            for (let z = -280; z < 280; z += 7)
                if (
                    forestEdge.isForestGround(x, z, 0) &&
                    forestEdge.readGlade(x, z) === 0 &&
                    forestEdge.readStand(x, z, 0).kind === StandKind.Mature &&
                    forestEdge.readTrackDistance(x, z) > 5
                )
                    return [x, z] as const;
        throw new Error("no grove ground on the map");
    })();

    it("grows no grass under a crown", () => {
        const mix = forestEdge.readFloor(...grove, 0, 0.9, 0.05);
        expect(mix.substrate).toBe(Substrate.Duff);
        expect(mix.grass).toBe(0);
    });

    it("grows no grass in a grove's shade between its crowns", () => {
        const mix = forestEdge.readFloor(
            ...grove,
            0,
            0,
            floorByLight.duffBelow + 0.05,
        );
        expect(mix.substrate).toBe(Substrate.ForestGround);
        expect(mix.grass).toBe(0);
    });

    it("grows grass where the sun lands in a grove", () => {
        const mix = forestEdge.readFloor(...grove, 0, 0, 1);
        expect(mix.grass).toBeGreaterThan(0.9);
    });
});

describe("the closed views", () => {
    //  The Deep's far slope, which the spawn and the far-stand view look
    //  across: bearings right of the spawn view and metres from
    //  the spot, fixed here apart from the sectors that close it.
    const farSlope = { left: 45, right: 90, from: 180, to: 280 };
    const bowl = { from: 60, to: 140 };
    const isOnBearings = (x: number, z: number) => {
        const [right, ahead] = forestEdge.toView(x, z);
        const angle = (Math.atan2(right, ahead) * 180) / Math.PI;
        return angle > farSlope.left && angle < farSlope.right;
    };

    it("opens no meadow on the Deep's far slope", () => {
        let points = 0;
        for (let angle = farSlope.left; angle <= farSlope.right; angle += 3)
            for (
                let distance = farSlope.from;
                distance <= farSlope.to;
                distance += 7
            ) {
                const radians = (angle * Math.PI) / 180;
                const [x, z] = forestEdge.fromView(
                    distance * Math.sin(radians),
                    distance * Math.cos(radians),
                );
                expect(forestEdge.readOpen(x, z, 0)).toBe(0);
                points++;
            }
        expect(points).toBeGreaterThan(200);
    });

    it("stands the far slope denser than the bowl before it", () => {
        //  Trees a hectare between two distances on the far slope's
        //  bearings.
        const stand = forestEdge.listStand(flat, 300, () => true);
        const readDensity = (from: number, to: number) => {
            const trees = stand.filter((tree) => {
                const distance = Math.hypot(
                    ...forestEdge.toView(tree.x, tree.z),
                );
                return (
                    isOnBearings(tree.x, tree.z) &&
                    distance > from &&
                    distance < to
                );
            }).length;
            const sweep = ((farSlope.right - farSlope.left) * Math.PI) / 180;
            return trees / ((sweep * (to * to - from * from)) / 2 / 10000);
        };
        expect(readDensity(farSlope.from, farSlope.to)).toBeGreaterThan(
            1.3 * readDensity(bowl.from, bowl.to),
        );
    });

    it("closes the far slope's crowns over its floor", () => {
        //  Seen across the valley, the floor shows between crowns that do
        //  not meet: most of the far slope's trees stand nearer
        //  their nearest neighbour than their two crowns' radii.
        const stand = forestEdge.listStand(flat, 300, () => true);
        const slope = stand.filter((tree) => {
            const distance = Math.hypot(...forestEdge.toView(tree.x, tree.z));
            return (
                isOnBearings(tree.x, tree.z) &&
                distance > farSlope.from &&
                distance < farSlope.to
            );
        });
        expect(slope.length).toBeGreaterThan(100);
        const radius = (tree: (typeof stand)[number]) =>
            forestEdge.readCrownRadius(tree.height, tree.age);
        const meeting = slope.filter((tree) =>
            stand.some(
                (other) =>
                    other !== tree &&
                    Math.hypot(other.x - tree.x, other.z - tree.z) <
                        radius(tree) + radius(other),
            ),
        );
        expect(meeting.length / slope.length).toBeGreaterThan(0.6);
    });
});

describe("the walk's features", () => {
    const features = forestEdge.listWalkFeatures();

    it("grows the open's grass at a glade's heart, whatever the stand", () => {
        for (const glade of features.filter(
            (feature) => feature.kind === WalkFeature.Glade,
        )) {
            const mix = forestEdge.readFloor(glade.x, glade.z, 0, 0, 0);
            expect(forestEdge.readStand(glade.x, glade.z, 0).kind).toBe(
                StandKind.Clearing,
            );
            expect(mix.stand).toBe(StandKind.Clearing);
            expect(mix.grass).toBeGreaterThan(0.9);
        }
    });

    it("meets every kind", () => {
        for (const kind of Object.values(WalkFeature))
            expect(features.some((feature) => feature.kind === kind)).toBe(
                true,
            );
    });

    it("stands no tree of the stand or its regrowth inside a glade", () => {
        const stand = forestEdge.listStand(flat, 300, () => true);
        const crowns = createCanopy(forestEdge.listCrowns(stand), 300);
        const young = forestEdge.listRegeneration(flat, crowns);
        const glades = features.filter(
            (feature) => feature.kind === WalkFeature.Glade,
        );
        expect(glades.length).toBeGreaterThan(0);
        for (const glade of glades)
            for (const tree of [...stand, ...young])
                expect(
                    Math.hypot(tree.x - glade.x, tree.z - glade.z),
                ).toBeGreaterThan(glade.radius - walkFeatures.glade.ragged - 2);
    });
});

describe("the granite", () => {
    it("stands no boulder or ledge within its own reach of the track", () => {
        //  The forest edge's own ground: its steep faces spread a cluster
        //  widest.
        const surface = createGroundSurface(heightfieldMapSchema.parse(map));
        const readHeight = (x: number, z: number) =>
            surface.readHeightAt({ x, z });
        const ground = {
            readHeight,
            readSlope: (x: number, z: number) =>
                Math.hypot(
                    readHeight(x + 0.5, z) - readHeight(x - 0.5, z),
                    readHeight(x, z + 0.5) - readHeight(x, z - 0.5),
                ),
            half: map.size / 2,
        };
        //  The widest reach from its middle of the granite models the
        //  dressing stands, read from their hulls.
        const reach = Math.max(
            ...(
                ["rock-painted-a", "rock-painted-b", "rock-painted-c"] as const
            ).map((name) => {
                const hull = models[name].hullPoints;
                let most = 0;
                for (let index = 0; index < hull.length; index += 3)
                    most = Math.max(
                        most,
                        Math.hypot(hull[index], hull[index + 2]),
                    );
                return most;
            }),
        );
        const boulders = forestEdge.listGranite(ground, 200);
        const ledges = forestEdge.listGraniteLedges(ground, 200);
        expect(boulders.length).toBeGreaterThan(0);
        expect(ledges.length).toBeGreaterThan(0);
        //  A metre of grass between the track's edge and any boulder or
        //  ledge, which the dressing draws alike.
        for (const piece of [...boulders, ...ledges])
            expect(
                forestEdge.readTrackDistance(piece.x, piece.z) -
                    reach * piece.scale,
            ).toBeGreaterThanOrEqual(track.half + 1);
    });
});

//  The track's distance as it reads every leg in turn, the reference the
//  planting's faster read must match point for point.
function measureToEveryLeg(
    x: number,
    z: number,
    points: readonly (readonly [number, number])[] = forestEdge.trackPoints,
) {
    let nearest = Infinity;
    for (let index = 1; index < points.length; index++) {
        const [ax, az] = points[index - 1];
        const dx = points[index][0] - ax;
        const dz = points[index][1] - az;
        const along = Math.min(
            Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0),
            1,
        );
        nearest = Math.min(
            nearest,
            measureLength(x - ax - along * dx, z - az - along * dz),
        );
    }
    return nearest;
}

describe("the track's distance", () => {
    it("reads as the distance to every leg does, along the track and over the map", () => {
        const points: [number, number][] = [];
        //  On each leg, at its ends and beside it, where the nearest leg
        //  changes.
        const track = forestEdge.trackPoints;
        for (let index = 1; index < track.length; index++) {
            const [ax, az] = track[index - 1];
            const [bx, bz] = track[index];
            for (let step = 0; step <= 20; step++) {
                const x = ax + ((bx - ax) * step) / 20;
                const z = az + ((bz - az) * step) / 20;
                for (const by of [0, 1e-9, 0.5, 3, 12])
                    points.push([x + by, z], [x, z - by]);
            }
        }
        //  A seeded cloud over the map and past its edge, and a lattice on
        //  whole and half metres, where a grid's cell edges fall.
        const random = createSeededRandom(5);
        for (let index = 0; index < 200_000; index++)
            points.push([random() * 3600 - 1800, random() * 3600 - 1800]);
        for (let x = -1800; x <= 1800; x += 7.5)
            for (let z = -1800; z <= 1800; z += 7.5) points.push([x, z]);
        points.push([0, 0], [-0, -0], [1e6, -1e6]);
        //  The grid's edges at 2,048 m each way, its corners, and a hair
        //  inside and past each, where a read leaves the grid for the scan.
        const edge = 2048;
        for (const at of [edge, edge - 1e-9, edge + 1e-9])
            for (const sign of [-1, 1]) {
                for (const along of [-edge, -700, 0, 700, edge])
                    points.push([sign * at, along], [along, sign * at]);
                points.push([sign * at, at], [sign * at, -at]);
            }
        for (const [x, z] of points) {
            const expected = measureToEveryLeg(x, z);
            const read = forestEdge.readTrackDistance(x, z);
            if (!Object.is(read, expected))
                expect({ x, z, read }).toEqual({ x, z, read: expected });
        }
    });

    it("measures every leg of a track too dense for its grid, and keeps no grid for it", () => {
        //  8,192 legs over one metre, so every leg is a candidate in every
        //  square, then one leg 500 m out, the nearest to the point read.
        const points = Array.from(
            { length: 8_193 },
            (_, index): [number, number] => [index % 2, 0],
        );
        points.push([0, 500]);
        const heldBefore = process.memoryUsage().arrayBuffers;
        const dense = createBiome({
            ...forestEdgeBiome,
            track: { ...forestEdgeBiome.track, points },
        });
        //  1 m beside the last leg's middle, some 250 m from the others.
        const [ax, az] = dense.trackPoints[8_192];
        const [bx, bz] = dense.trackPoints[8_193];
        const across = measureLength(bx - ax, bz - az);
        const x = (ax + bx) / 2 + (bz - az) / across;
        const z = (az + bz) / 2 - (bx - ax) / across;
        const read = dense.readTrackDistance(x, z);
        expect(read).toBe(measureToEveryLeg(x, z, dense.trackPoints));
        expect(read).toBeCloseTo(1, 6);
        //  The work bound: a grid of 16,384 squares would allocate 256 MB
        //  of slots, and the scan allocates none.
        expect(process.memoryUsage().arrayBuffers - heldBefore).toBeLessThan(
            32 * 2 ** 20,
        );
    });
});
