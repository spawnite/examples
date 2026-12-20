// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readArenaNumbers,
    type ArenaNumbers,
} from "../../../src/arena/dimensions";
import { tuningDefaults, tuningEntries } from "../../../src/tuning/defaults";
import {
    buildCourtFaces,
    buildCurvedCourt,
    FaceKind,
    measureArea,
    type Point,
} from "../../../src/views/court/courtShape";
import {
    createGlassChart,
    latticeCell,
    measureHexGap,
    type ChartPoint,
} from "../../../src/views/court/glassChart";

//  The lattice is drawn in the chart's two distances, along the court and
//  up it, so it neither smears nor breaks where the chart keeps the
//  surface's own lengths and agrees wherever two pieces meet.

const numbers = readArenaNumbers(tuningDefaults);
const chart = createGlassChart(numbers);
const pieces = (buildCurvedCourt(numbers)?.pieces ?? [])
    .filter(({ isFoot }) => !isFoot)
    .map((piece) => ({ ...piece, at: chart.read(piece) }));

const measure = (a: readonly number[], b: readonly number[]) =>
    Math.hypot(...a.map((value, index) => value - (b[index] ?? 0)));

/** The level way every corner of a piece faces, where they agree, as on a
 *  flat wall, a slope or a straight bend: null on a rounded corner, whose
 *  bend turns both ways at once. A corner on the roof's edge faces
 *  straight up and fits any. */
function readWay(normals: readonly Point[]) {
    const ways = normals
        .map(([x, , z]) => [x, z, Math.hypot(x, z)] as const)
        .filter(([, , level]) => level > 1e-3)
        .map(([x, z, level]) => [x / level, z / level] as const);
    const [first] = ways;
    if (!first) return null;
    return ways.every((way) => measure(way, first) < 1e-3) ? first : null;
}

/** Whether a piece is the flat slope between the two bends. */
function isSlope(normals: readonly Point[]) {
    return normals.every(
        ([, y]) => Math.abs(Math.abs(y) - Math.SQRT1_2) < 1e-3,
    );
}

/** Each edge's length in the chart as a share of its length on the glass. */
function readShares({ corners, at }: (typeof pieces)[number]) {
    return corners.flatMap((corner, index) => {
        const next = (index + 1) % corners.length;
        const real = measure(corner, corners[next] ?? corner);
        if (real < 0.05) return [];
        return [measure(at[index] ?? [0, 0], at[next] ?? [0, 0]) / real];
    });
}

describe("the glass's chart", () => {
    it("covers every piece over the foot", () => {
        expect(pieces.length).toBeGreaterThan(100);
        for (const { corners, at } of pieces) {
            expect(at).toHaveLength(corners.length);
            for (const [along, up] of at) {
                expect(Number.isFinite(along)).toBe(true);
                expect(Number.isFinite(up)).toBe(true);
            }
        }
    });

    //  Each edge is as long in the chart as on the glass.
    it("keeps the glass's own lengths on the walls, the bends and the roof", () => {
        const kept = pieces.filter(
            ({ kind, normals }) =>
                kind === FaceKind.Roof ||
                (readWay(normals) !== null && !isSlope(normals)),
        );
        const bends = kept.filter(({ normals }) =>
            normals.some(([, y]) => Math.abs(y) > 0.1 && Math.abs(y) < 0.6),
        );
        expect(bends.length).toBeGreaterThan(20);
        for (const piece of kept)
            for (const share of readShares(piece)) {
                expect(share).toBeGreaterThan(0.95);
                expect(share).toBeLessThan(1.05);
            }
    });

    //  The slope is measured by its rise, so the corners, which have none,
    //  reach the roof level with the walls: 0.71 of its length, and a
    //  little less along its slanted ends.
    it("squashes the short slope between the bends by no more than its rise", () => {
        const slopes = pieces.filter(({ normals }) => isSlope(normals));
        expect(slopes.length).toBeGreaterThan(0);
        for (const piece of slopes)
            for (const share of readShares(piece)) {
                expect(share).toBeGreaterThan(0.64);
                expect(share).toBeLessThan(1.05);
            }
    });

    //  Where two pieces share a corner, the lattice drawn on each meets
    //  the other's, but for the seam round the roof at the ends and the
    //  corners, which the seam's line covers.
    it("meets itself wherever two pieces meet under the roof's seam", () => {
        const seen = new Map<string, number>();
        let shared = 0;
        for (const { corners, at, kind } of pieces) {
            if (kind === FaceKind.Roof) continue;
            corners.forEach((corner, index) => {
                const [along, up] = at[index] ?? [0, 0];
                //  A rounded corner's bend narrows to a point on the roof.
                if (chart.seam - up < 0.01) return;
                const key = corner.map((v) => v.toFixed(3)).join();
                const gap = measureHexGap([along, up], latticeCell);
                const other = seen.get(key);
                if (other === undefined) seen.set(key, gap);
                else {
                    shared++;
                    expect(Math.abs(gap - other)).toBeLessThan(0.02);
                }
            });
        }
        expect(shared).toBeGreaterThan(100);
    });

    //  A triangle carries its corners' runs across in a straight line, so
    //  one whose own run bends draws a line in steps.
    it("is cut finely enough that no triangle bends a line", () => {
        const placed = pieces.flatMap((piece) => chart.place(piece));
        let checked = 0;
        for (const { corners, normals, at, kind } of placed) {
            if (kind === FaceKind.Roof || corners.length !== 3) continue;
            const [first] = normals;
            if (normals.every((n) => measure(n, first ?? n) < 1e-6)) continue;
            corners.forEach((corner, index) => {
                const next = (index + 1) % 3;
                const to = corners[next] ?? corner;
                if (measure(corner, to) < 0.25) return;
                //  Both ends on the roof's edge face straight up.
                if (normals[index]?.[1] === -1 && normals[next]?.[1] === -1)
                    return;
                const middle = corner.map(
                    (v, axis) => (v + (to[axis] ?? v)) / 2,
                ) as unknown as Point;
                const sum = (normals[index] ?? [0, 0, 0]).map(
                    (v, axis) => v + (normals[next]?.[axis] ?? 0),
                );
                const normal = sum.map(
                    (v) => v / Math.hypot(...sum),
                ) as unknown as Point;
                const [own = [0, 0]] = chart.read({
                    corners: [middle],
                    normals: [normal],
                    kind,
                });
                const [a, b] = [at[index] ?? [0, 0], at[next] ?? [0, 0]];
                const miss = Math.abs(
                    measureHexGap(
                        [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
                        latticeCell,
                    ) - measureHexGap([own[0], own[1]], latticeCell),
                );
                checked++;
                expect(miss).toBeLessThan(0.02);
            });
        }
        expect(checked).toBeGreaterThan(200);
        //  The whole glass stays one small mesh, and no part of it is lost.
        expect(placed.length).toBeLessThan(pieces.length * 1.5);
        const area = (parts: readonly { corners: readonly Point[] }[]) =>
            parts.reduce((all, part) => all + measureArea(part.corners), 0);
        expect(area(placed)).toBeCloseTo(area(pieces), 3);
    });

    it("runs on over the roof from one side wall to the other", () => {
        const ends = new Set<string>();
        for (const { corners, normals, at, kind } of pieces) {
            const way = readWay(normals);
            if (kind === FaceKind.Roof || !way || Math.abs(way[1]) < 0.999)
                continue;
            corners.forEach((corner, index) => {
                const point = at[index] ?? [0, 0];
                if (chart.seam - point[1] > 1e-3) return;
                ends.add(corner.map((v) => v.toFixed(2)).join());
                const roof = measureHexGap(chart.readRoof(corner), latticeCell);
                expect(
                    Math.abs(roof - measureHexGap(point, latticeCell)),
                ).toBeLessThan(0.02);
            });
        }
        //  Both ends of both sides: each bend is one strip between them.
        expect(ends.size).toBe(4);
    });

    //  Read off the mesh's own edges on the roof's outline, all round it.
    it("stands the seam at one height all round", () => {
        let round = 0;
        for (const { corners, at, kind } of pieces) {
            if (kind === FaceKind.Roof) continue;
            corners.forEach((corner, index) => {
                const next = (index + 1) % corners.length;
                const to = corners[next] ?? corner;
                if (Math.min(corner[1], to[1]) < numbers.roofHeight - 1e-6)
                    return;
                round += measure(corner, to);
                expect(at[index]?.[1]).toBeCloseTo(chart.seam, 6);
                expect(at[next]?.[1]).toBeCloseTo(chart.seam, 6);
            });
        }
        const outline = pieces
            .filter(({ kind }) => kind === FaceKind.Roof)
            .flatMap(({ corners }) =>
                corners.map((corner, index) => ({
                    from: corner,
                    to: corners[(index + 1) % corners.length] ?? corner,
                })),
            );
        const key = (a: Point, b: Point) =>
            [a, b]
                .map((point) => point.map((v) => v.toFixed(3)).join())
                .sort()
                .join("|");
        const counts = new Map<string, number>();
        for (const { from, to } of outline)
            counts.set(key(from, to), (counts.get(key(from, to)) ?? 0) + 1);
        const perimeter = outline
            .filter(({ from, to }) => counts.get(key(from, to)) === 1)
            .reduce((sum, { from, to }) => sum + measure(from, to), 0);
        expect(perimeter).toBeGreaterThan(100);
        expect(round).toBeCloseTo(perimeter, 3);
    });
});

//  The tuning panel rebuilds the court at any of these, so each must chart
//  whole: a number that is not finite would leave a hole in the glass.
describe("the chart of a court the sliders reshape", () => {
    it.each<{ name: string; over: Partial<ArenaNumbers> }>([
        { name: "no curves", over: { curveRadius: 0 } },
        {
            name: "no curves and no corners",
            over: { curveRadius: 0, cornerCut: 0 },
        },
        {
            name: "no curves and corners its slopes close over",
            over: { curveRadius: 0, cornerCut: 0.5 },
        },
        { name: "no corners", over: { cornerCut: 0 } },
        {
            name: "no curves and no top edge",
            over: { curveRadius: 0, topEdge: 0 },
        },
        { name: "no top edge", over: { topEdge: 0 } },
        {
            name: "its largest corners",
            over: { cornerCut: tuningEntries.cornerCut.max },
        },
        {
            name: "its largest curves",
            over: { curveRadius: tuningEntries.curveRadius.max },
        },
        {
            name: "a short wall under a wide top edge",
            over: { roofHeight: 10, topEdge: 6, curveRadius: 6 },
        },
    ])("is whole with $name", ({ over }) => {
        const court = { ...numbers, ...over };
        const own = createGlassChart(court);
        const curved = buildCurvedCourt(court);
        const glass = curved
            ? curved.pieces.filter(({ isFoot }) => !isFoot)
            : buildCourtFaces(court)
                  .filter(({ kind }) => kind !== FaceKind.Floor)
                  .map(({ corners, normal, kind }) => ({
                      corners,
                      normals: [normal.map((v) => -v) as unknown as Point],
                      kind,
                  }));
        expect(glass.length).toBeGreaterThan(4);
        for (const piece of glass)
            for (const [along, up] of own.read(piece)) {
                expect(Number.isFinite(along)).toBe(true);
                expect(up).toBeGreaterThan(-0.01);
                if (piece.kind !== FaceKind.Roof)
                    expect(up).toBeLessThan(own.seam + 0.01);
            }

        //  Along every edge two faces share under the roof's seam, the
        //  lattice on one meets the other's, and along the sides' tops it
        //  meets the roof's.
        const seen = new Map<string, number[]>();
        let [joins, sides] = [0, 0];
        for (const piece of glass) {
            if (piece.kind === FaceKind.Roof) continue;
            const at = own.read(piece);
            const isSide = piece.normals.every(([x]) => Math.abs(x) < 1e-6);
            piece.corners.forEach((corner, index) => {
                const next = (index + 1) % piece.corners.length;
                const to = piece.corners[next] ?? corner;
                if (measure(corner, to) < 1e-3) return;
                const [a, b] = [at[index] ?? [0, 0], at[next] ?? [0, 0]];
                const ends = [
                    { point: corner, place: a },
                    { point: to, place: b },
                ].sort((p, q) => (p.point.join() < q.point.join() ? -1 : 1));
                const shares = [0, 0.25, 0.5, 0.75, 1];
                const [from, end] = ends;
                if (!from || !end) return;
                const mix = (p: readonly number[], q: readonly number[]) =>
                    shares.map((share) =>
                        p.map((v, axis) => v + ((q[axis] ?? v) - v) * share),
                    );
                const gaps = mix(from.place, end.place).map(
                    ([along = 0, up = 0]) =>
                        measureHexGap([along, up], latticeCell),
                );
                if (Math.min(a[1], b[1]) > own.seam - 1e-6) {
                    if (!isSide) return;
                    sides++;
                    mix(from.point, end.point).forEach((point, step) => {
                        const roof = own.readRoof(point as unknown as Point);
                        expect(
                            Math.abs(
                                measureHexGap(roof, latticeCell) -
                                    (gaps[step] ?? 0),
                            ),
                        ).toBeLessThan(0.02);
                    });
                    return;
                }
                //  A rounded corner's bend narrows to a point on the roof.
                if (curved && own.seam - Math.max(a[1], b[1]) < 0.01) return;
                const key = ends
                    .map(({ point }) => point.map((v) => v.toFixed(3)).join())
                    .join("|");
                const other = seen.get(key);
                if (!other) seen.set(key, gaps);
                else {
                    joins++;
                    gaps.forEach((gap, step) =>
                        expect(Math.abs(gap - (other[step] ?? 0))).toBeLessThan(
                            0.02,
                        ),
                    );
                }
            });
        }
        expect(joins).toBeGreaterThan(3);
        expect(sides).toBeGreaterThanOrEqual(2);
    });
});

describe("the hexagons' gap", () => {
    it.each<{ name: string; at: ChartPoint; gap: number }>([
        { name: "a cell's middle", at: [0, 0], gap: latticeCell / 2 },
        { name: "a side's middle", at: [latticeCell / 2, 0], gap: 0 },
        { name: "the next cell's middle", at: [latticeCell, 0], gap: 1.5 },
        {
            name: "the next row's middle",
            at: [latticeCell / 2, (latticeCell * Math.sqrt(3)) / 2],
            gap: 1.5,
        },
    ])("is $gap m at $name", ({ at, gap }) => {
        expect(measureHexGap(at, latticeCell)).toBeCloseTo(gap, 9);
    });
});
