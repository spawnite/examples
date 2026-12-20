// @vitest-environment node
import { flight } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import {
    ArenaPart,
    ballFacetChords,
    buildArena,
    readArenaFlight,
    readArenaNumbers,
    type ArenaNumbers,
} from "../../src/arena/dimensions";
import {
    buildShellMesh,
    measureCoreReach,
    readCoreShape,
    readFacetNormals,
    type Vec,
} from "../../src/arena/facets";
import {
    buildArenaSurface,
    measureShell,
    PlaneBit,
    readCurveRadius,
} from "../../src/arena/surface";
import { tuningDefaults, tuningEntries } from "../../src/tuning/defaults";

//  The rounded shell as flat pieces: the triangles the court is drawn
//  with lie on the surface the car meets, and the planes the ball bounces
//  off each touch it from outside, as the flight holds them.

const defaults = readArenaNumbers(tuningDefaults);

const courts: [string, ArenaNumbers][] = [
    ["the defaults at 2.56 m", { ...defaults, curveRadius: 2.56 }],
    [
        "76 by 50 m under a 23.5 m roof at 2.56 m",
        {
            ...defaults,
            length: 76,
            width: 50,
            roofHeight: 23.5,
            curveRadius: 2.56,
        },
    ],
    [
        "the smallest court with the deepest cut at its largest radius",
        {
            length: tuningEntries.arenaLength.min,
            width: tuningEntries.arenaWidth.min,
            netHeight: tuningEntries.netHeight.min,
            roofHeight: tuningEntries.roofHeight.min,
            cornerCut: tuningEntries.cornerCut.max,
            topEdge: tuningEntries.topEdge.max,
            netThickness: tuningEntries.netThickness.min,
            curveRadius: tuningEntries.curveRadius.max,
        },
    ],
];

function dot(a: Vec, b: Vec) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Every corner of the drawn mesh, with its normal into the court. */
function readMeshPoints(numbers: ArenaNumbers) {
    const shape = readCoreShape(buildArenaSurface(numbers));
    const points: { point: Vec; normal: Vec; feature: number }[] = [];
    for (const { positions, normals, feature } of buildShellMesh(shape, 8))
        for (let at = 0; at < positions.length; at += 3)
            points.push({
                point: [positions[at], positions[at + 1], positions[at + 2]],
                normal: [normals[at], normals[at + 1], normals[at + 2]],
                feature,
            });
    return points;
}

describe("the core at the defaults with a 3 m curve", () => {
    const shape = readCoreShape(
        buildArenaSurface({ ...defaults, curveRadius: 3 }),
    );

    it("has the shell's 14 faces, 36 edges and 24 corners, three faces at each", () => {
        expect(shape.faces).toHaveLength(14);
        expect(shape.edges).toHaveLength(36);
        expect(shape.corners).toHaveLength(24);
        for (const corner of shape.corners)
            expect(corner.faces).toHaveLength(3);
    });

    it("stands its floor the radius up and in from each wall", () => {
        const floor = shape.faces.find(
            ({ plane }) => plane.bit === PlaneBit.floor,
        );
        expect(floor?.corners).toHaveLength(8);
        for (const [x, y, z] of floor?.corners ?? []) {
            expect(y).toBeCloseTo(3, 9);
            expect(Math.abs(x)).toBeLessThanOrEqual(
                defaults.length / 2 - 3 + 1e-9,
            );
            expect(Math.abs(z)).toBeLessThanOrEqual(
                defaults.width / 2 - 3 + 1e-9,
            );
        }
    });
});

describe.each(courts)("the rounded shell at %s", (_name, numbers) => {
    const surface = buildArenaSurface(numbers);
    const shape = readCoreShape(surface);
    const points = readMeshPoints(numbers);

    it("draws every corner on the surface, its normal the surface's own", () => {
        let worstGap = 0;
        let worstTurn = 0;
        for (const { point, normal } of points) {
            const hit = measureShell(surface, {
                x: point[0],
                y: point[1],
                z: point[2],
            });
            worstGap = Math.max(worstGap, Math.abs(hit.clearance));
            worstTurn = Math.max(worstTurn, 1 - dot(hit.normal, normal));
        }
        expect(worstGap).toBeLessThan(1e-9);
        expect(worstTurn).toBeLessThan(1e-9);
    });

    it("draws a closed surface: every triangle's edge is another's, the other way round", () => {
        const key = (p: Vec) => p.map((value) => value.toFixed(6)).join(",");
        const edges = new Map<string, number>();
        for (let at = 0; at < points.length; at += 3)
            for (let side = 0; side < 3; side++) {
                const from = key(points[at + side].point);
                const to = key(points[at + ((side + 1) % 3)].point);
                if (from === to) continue;
                edges.set(
                    `${from}|${to}`,
                    (edges.get(`${from}|${to}`) ?? 0) + 1,
                );
            }
        const unmatched = [...edges.entries()].filter(([edge, count]) => {
            const [from, to] = edge.split("|");
            return edges.get(`${to}|${from}`) !== count;
        });
        expect(unmatched.slice(0, 3)).toEqual([]);
    });

    it("winds every triangle to face into the court", () => {
        for (let at = 0; at < points.length; at += 3) {
            const [p, q, r] = [points[at], points[at + 1], points[at + 2]];
            const u: Vec = [
                q.point[0] - p.point[0],
                q.point[1] - p.point[1],
                q.point[2] - p.point[2],
            ];
            const v: Vec = [
                r.point[0] - p.point[0],
                r.point[1] - p.point[1],
                r.point[2] - p.point[2],
            ];
            const facing: Vec = [
                u[1] * v[2] - u[2] * v[1],
                u[2] * v[0] - u[0] * v[2],
                u[0] * v[1] - u[1] * v[0],
            ];
            expect(dot(facing, p.normal)).toBeGreaterThan(0);
        }
    });

    it("holds the curve from outside with each of the ball's planes, every one touching it", () => {
        for (const normal of readFacetNormals(shape, ballFacetChords)) {
            const offset = measureCoreReach(shape, normal) + surface.radius;
            let least = Infinity;
            for (const { point } of points)
                least = Math.min(least, offset - dot(normal, point));
            expect(least).toBeGreaterThan(-1e-9);
            //  Touching: within a step's sag of the drawn mesh.
            expect(least).toBeLessThan(0.05);
        }
    });

    it("builds the flight's facets from those planes, as the flight streams them", () => {
        const arena = buildArena(numbers);
        const facets = arena.bounceOff.filter(
            ({ part }) => part === ArenaPart.Facet,
        );
        expect(arena.bounceOff[0]?.part).toBe(ArenaPart.NetWall);
        expect(facets).toHaveLength(arena.bounceOff.length - 1);
        //  Each box's inner face, from the flight's rounded numbers.
        const boxes = flight(readArenaFlight(arena)).bounceOff.slice(1);
        for (const box of boxes) {
            const [x, y, z, w] = box.rotation;
            const size = Math.sqrt(x * x + y * y + z * z + w * w);
            const [qx, qy, qz, qw] = [x / size, y / size, z / size, w / size];
            const normal: Vec = [
                2 * (qw * qy + qz * qx),
                2 * (qz * qy - qw * qx),
                1 - 2 * (qx * qx + qy * qy),
            ];
            const offset = dot(normal, box.position) - box.halfSize[2];
            let least = Infinity;
            for (const { point } of points)
                least = Math.min(least, offset - dot(normal, point));
            //  Never inside the court by more than the stream's rounding.
            expect(least).toBeGreaterThan(-5e-4);
            expect(least).toBeLessThan(0.06);
        }
    });

    it("keeps the court inside the facets near the curve: 5% of the radius at the floor's curves, 8% at the rest", () => {
        const radius = readCurveRadius(numbers);
        const planes = readFacetNormals(shape, ballFacetChords)
            .filter((normal) => normal[1] !== -1)
            .map((normal) => ({
                normal,
                offset: measureCoreReach(shape, normal) + surface.radius,
            }));
        const { length, width, roofHeight } = numbers;
        let foot = 0;
        let top = 0;
        //  A grid through the curves along one end wall, one side wall and
        //  a corner, from the floor to the roof.
        for (let i = 0; i <= 40; i++)
            for (let j = 0; j <= 60; j++)
                for (const [x, z] of [
                    [length / 2 - (8 * i) / 40, 0],
                    [0.3 * length, width / 2 - (8 * i) / 40],
                    [length / 2 - (5 * i) / 40, width / 2 - (5 * i) / 40],
                ] as const) {
                    const p: Vec = [x, (roofHeight * j) / 60, z];
                    if (
                        planes.some(
                            ({ normal, offset }) => dot(normal, p) > offset,
                        )
                    )
                        continue;
                    const hit = measureShell(surface, {
                        x: p[0],
                        y: p[1],
                        z: p[2],
                    });
                    if (hit.feature & PlaneBit.floor)
                        foot = Math.max(foot, -hit.clearance);
                    else top = Math.max(top, -hit.clearance);
                }
        //  2.2% on the defaults; 4.4% where two deep corner cuts meet at
        //  a right angle and the corner's piece is a whole octant.
        expect(foot).toBeLessThan(0.05 * radius);
        expect(top).toBeLessThan(0.08 * radius);
    });
});

describe("at a radius of 0", () => {
    it("bounces the ball off today's 14 boxes", () => {
        const arena = buildArena({ ...defaults, curveRadius: 0 });
        expect(arena.bounceOff.map(({ part }) => part)).not.toContain(
            ArenaPart.Facet,
        );
        expect(arena.bounceOff).toHaveLength(14);
    });
});
