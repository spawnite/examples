import type { ArenaNumbers } from "../../arena/dimensions";
import {
    readCurveRadius,
    readKeptCuts,
    readTopEdgeLines,
} from "../../arena/surface";
import { measureBoardRun, readBoardRunShape } from "./boardRun";
import { FaceKind, type Point } from "./courtShape";

//  Where the glass's lattice is drawn: two distances on the glass itself,
//  along the court's outline and up from the sand, carried over the bend
//  into the roof by the surface's own length. The cells then keep their
//  shape up a wall and round the bend, where a pattern laid by the
//  point's height or by a turning plane packs its rows into stripes.

/** Metres across one cell of the lattice, flat to flat. */
export const latticeCell = 3;

/** A point of the chart: metres along the court's outline, and up. */
export type ChartPoint = readonly [along: number, up: number];

/** A face or a part of one, with the normal at each corner pointing into
 *  the court, one for all where `normals` has one. */
interface ChartedPiece {
    corners: readonly Point[];
    normals: readonly Point[];
    kind: FaceKind;
}

/** A level direction, one metre long. */
type Level = readonly [x: number, z: number];

/** A piece with its chart's point at each corner. */
interface PlacedPiece extends ChartedPiece {
    at: readonly ChartPoint[];
}

/** Metres a triangle's straight run may miss the chart's own by halfway
 *  along an edge before the edge is cut, about a pixel at 10 m, the
 *  shortest edge cut, and the most cuts down one triangle. The run turns
 *  sharply at the tip of each rounded corner's bend, where no cut ends it. */
const mostMiss = 0.01;
const leastCut = 0.12;
const mostCuts = 8;

/** Metres between two rows of the lattice's cells, and between two lines
 *  it mirrors across. */
const latticeRow = (latticeCell * Math.sqrt(3)) / 2;

/** Metres from a point of the chart to the nearest line of a lattice of
 *  `cell` metres. */
export function measureHexGap([along, up]: ChartPoint, cell: number) {
    const wrap = (value: number, span: number) =>
        value - span * Math.floor(value / span) - span / 2;
    const tall = Math.sqrt(3);
    const [x, y] = [along / cell, up / cell];
    const a = [wrap(x, 1), wrap(y, tall)] as const;
    const b = [wrap(x - 0.5, 1), wrap(y - tall / 2, tall)] as const;
    const [nx, ny] = Math.hypot(...a) < Math.hypot(...b) ? a : b;
    const across = Math.abs(nx);
    const centre = Math.max(across * 0.5 + Math.abs(ny) * (tall / 2), across);
    return (0.5 - centre) * cell;
}

/** The chart of the court `numbers` describe. `read` gives a piece's
 *  corners, `place` the piece with them, cut finer where a triangle would
 *  bend the chart, `readRoof` a point of the roof, and `seam` is how far up
 *  the walls' bends end and the roof starts. */
export function createGlassChart(numbers: ArenaNumbers) {
    const radius = readCurveRadius(numbers);
    const shape = readBoardRunShape(numbers, radius, latticeCell);
    //  Each quarter is stretched to whole half cells, so the four match
    //  and the outline meets itself again after whole cells.
    const half = latticeCell / 2;
    const quarter = Math.max(Math.round(shape.quarter / half), 1) * half;
    const runScale = quarter / shape.quarter;
    const seamUp = numbers.roofHeight - radius + (radius * Math.PI) / 2;
    const roof = readEdges(numbers, numbers.roofHeight - radius);
    const roofEdge = roof.side;
    //  The roof carries the side walls' lattice from one to the other, so
    //  the rows are stretched to mirror along its middle.
    const middle = seamUp + roofEdge;
    const upScale =
        (Math.max(Math.round(middle / latticeRow), 1) * latticeRow) / middle;

    /** The run round the whole outline, from the middle of the side at
     *  positive z. */
    const readRound = (
        x: number,
        z: number,
        quarterRun = measureBoardRun(x, z, shape),
    ) => {
        const run = quarterRun * runScale;
        if (x >= 0) return z >= 0 ? run : 2 * quarter - run;
        return z >= 0 ? 4 * quarter - run : 2 * quarter + run;
    };

    //  With no curve, every corner of a face stands on an edge two faces
    //  share, so it takes that edge's own run whichever face asks. Read
    //  out along each face's own normal, the two would disagree.
    const readSharpRun = ([x, y, z]: Point) => {
        const [ax, az] = [Math.abs(x), Math.abs(z)];
        const [start, end] = [
            shape.sideEnd[0],
            shape.sideEnd[0] + shape.cornerLength,
        ];
        const meets = (gap: number) => Math.abs(gap) < 1e-3;
        const edges = readEdges(numbers, y);
        const isSide = meets(az - edges.side);
        const isEnd = meets(ax - edges.end);
        //  Over a small corner its slopes close, and the two meet there.
        if (isSide === isEnd) return readRound(x, z, (start + end) / 2);
        return readRound(x, z, isSide ? start : end);
    };

    //  A side's bend ends on a corner's crease, or on the end's bend where
    //  no corner stands between, a little past where the upright wall below
    //  it ends and at less of a run. So the roof takes the run of the
    //  bend's edge from end to end.
    const bendEnd = Math.min(
        shape.sideEnd[0] + numbers.width / 2 - radius - roofEdge,
        roof.end,
    );
    const roofScale =
        (radius > 0
            ? readRound(bendEnd, roofEdge + radius + numbers.topEdge)
            : readSharpRun([bendEnd, numbers.roofHeight, roofEdge])) / bendEnd;
    const readRoof = ([x, , z]: Point): ChartPoint => [
        x * roofScale,
        (seamUp + roofEdge - z) * upScale,
    ];

    /** The chart on a wall or a bend, at a point whose normal points into
     *  the court. `way` stands in where that has no level part. */
    const readPoint = (point: Point, normal: Point, way: Level) => {
        const [x, y, z] = point;
        if (radius <= 0) return [readSharpRun(point), y * upScale] as const;
        const [nx, ny, nz] = [-normal[0], -normal[1], -normal[2]];
        const [lx, lz] = readLevel(nx, nz) ?? way;
        //  Out past the upright wall below, which the bend leans in from,
        //  so the outline is read where the wall stands.
        const out = radius + numbers.topEdge;
        const along = readRound(
            x - nx * radius + lx * out,
            z - nz * radius + lz * out,
        );
        //  Round a bend, its arc's length in place of its rise.
        const turned = Math.atan2(ny, Math.hypot(nx, nz));
        return [along, (y + radius * (turned - ny)) * upScale] as const;
    };

    const read = ({ corners, normals, kind }: ChartedPiece): ChartPoint[] => {
        if (kind === FaceKind.Roof) return corners.map(readRoof);
        const way = readWay(normals);
        const [first = [0, -1, 0]] = normals;
        const points = corners.map((corner, index) =>
            readPoint(corner, normals[index] ?? first, way),
        );
        return unwrap(points, 4 * quarter);
    };

    /** The middle of a triangle's edge, where its straight run misses the
     *  chart's there by more than a line can hide, or null. */
    const readMiss = (
        { corners, normals, at }: PlacedPiece,
        [from, to]: readonly [number, number],
        way: Level,
    ) => {
        const [a, b] = [corners[from], corners[to]];
        const [na, nb] = [normals[from], normals[to]];
        const [pa, pb] = [at[from], at[to]];
        if (!a || !b || !na || !nb || !pa || !pb) return null;
        const size = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        if (size < leastCut) return null;
        const corner = blend(a, b, 0.5);
        const summed = blend(na, nb, 0.5);
        const normal = blend([0, 0, 0], summed, 1 / Math.hypot(...summed));
        const straight = (pa[0] + pb[0]) / 2;
        const [, own = pa] = unwrap(
            [[straight, 0], readPoint(corner, normal, way)],
            4 * quarter,
        );
        const miss = Math.hypot(
            own[0] - straight,
            own[1] - (pa[1] + pb[1]) / 2,
        );
        return miss > mostMiss ? { corner, normal, point: own, size } : null;
    };

    /** A rounded corner's slanted edges narrow unevenly, so two triangles
     *  across one draw its lines in steps. An edge is cut by what it misses
     *  alone, so two pieces that share it are cut alike and still meet. */
    const cut = (piece: PlacedPiece, way: Level, depth = 0): PlacedPiece[] => {
        if (depth >= mostCuts) return [piece];
        const [worst] = [0, 1, 2]
            .map((from) => {
                const to = (from + 1) % 3;
                return { from, to, middle: readMiss(piece, [from, to], way) };
            })
            .sort((a, b) => (b.middle?.size ?? 0) - (a.middle?.size ?? 0));
        if (!worst?.middle) return [piece];
        const { middle } = worst;
        const swap = (index: number): PlacedPiece => ({
            kind: piece.kind,
            corners: swapAt(piece.corners, index, middle.corner),
            normals: swapAt(piece.normals, index, middle.normal),
            at: swapAt(piece.at, index, middle.point),
        });
        return [
            ...cut(swap(worst.to), way, depth + 1),
            ...cut(swap(worst.from), way, depth + 1),
        ];
    };

    const place = (piece: ChartedPiece): PlacedPiece[] => {
        const placed = { ...piece, at: read(piece) };
        const isCurved =
            piece.kind !== FaceKind.Roof &&
            piece.corners.length === 3 &&
            piece.normals.some(
                (normal) => measureTurn(normal, piece.normals[0]) > 1e-6,
            );
        return isCurved ? cut(placed, readWay(piece.normals)) : [placed];
    };

    return {
        read,
        place,
        readRoof,
        seam: seamUp * upScale,
        quarter,
        corner: shape.meeting * runScale,
    };
}

/** The point `share` of the way from `a` to `b`. */
function blend(a: Point, b: Point, share: number): Point {
    return [
        a[0] + (b[0] - a[0]) * share,
        a[1] + (b[1] - a[1]) * share,
        a[2] + (b[2] - a[2]) * share,
    ];
}

/** `list` with `value` at `index`. */
function swapAt<T>(list: readonly T[], index: number, value: T): T[] {
    return list.map((kept, at) => (at === index ? value : kept));
}

/** How far apart two normals point. */
function measureTurn(a: Point, b: Point = a) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Metres from the court's middle to its side and to its end, `y` metres
 *  up, on the surface its curves are rolled round: the court's own where it
 *  has none. */
function readEdges(numbers: ArenaNumbers, y: number) {
    const radius = readCurveRadius(numbers);
    const side = numbers.width / 2 - radius;
    const end = numbers.length / 2 - radius;
    if (!readKeptCuts(numbers).keepsBevel) return { side, end };
    const { sideLine, endLine } = readTopEdgeLines(numbers);
    return {
        side: Math.min(side, sideLine - y),
        end: Math.min(end, endLine - y),
    };
}

/** The level way a piece faces out of the court. A corner on the roof's
 *  edge faces straight up, so it takes the way the rest of its piece does. */
function readWay(normals: readonly Point[]): Level {
    const x = normals.reduce((sum, normal) => sum - normal[0], 0);
    const z = normals.reduce((sum, normal) => sum - normal[2], 0);
    return readLevel(x, z) ?? [0, 1];
}

/** The level direction of `x`, `z`, or null where it has none. */
function readLevel(x: number, z: number): Level | null {
    const size = Math.hypot(x, z);
    return size < 1e-3 ? null : [x / size, z / size];
}

/** `points` with their runs brought within half of `round` of the first,
 *  so a piece across the outline's start reads on rather than back. */
function unwrap(points: readonly ChartPoint[], round: number): ChartPoint[] {
    const first = points[0]?.[0] ?? 0;
    return points.map(([along, up]) => [
        along - Math.round((along - first) / round) * round,
        up,
    ]);
}
