import { measureLength } from "@spawnite/engine";
import { MathUtils } from "three";

const { smoothstep, lerp } = MathUtils;

/** A side of a map: north is -z, toward its first row, as the file
 *  reads top down, and east is +x. */
export enum MapSide {
    North = "north",
    East = "east",
    South = "south",
    West = "west",
}

/** What the outer ground is built from: a map `width` by `depth` metres,
 *  centred on the origin, and the height of its edge cell at a point on
 *  its boundary. */
export interface OuterGroundOptions {
    width: number;
    depth: number;
    seed: number;
    /** Metres the ground reaches past each edge. @defaultValue 170 */
    reach?: number;
    /** The side the hills and the ridge rise behind, away from the
     *  camera. @defaultValue `MapSide.North` */
    ridge?: MapSide;
    /** A map cell's width and depth in metres, which the grid's nearest
     *  band steps by. @defaultValue [1, 1] */
    cellSize?: readonly [width: number, depth: number];
    readEdgeHeight: (x: number, z: number) => number;
}

/** A point turned so `ridge` lies north, -z, with the map's size in that
 *  frame: the height and the forest are written for a northern ridge. */
export function turnToRidge(
    {
        width,
        depth,
        ridge = MapSide.North,
    }: Pick<OuterGroundOptions, "width" | "depth" | "ridge">,
    { x, z }: GroundPoint,
) {
    switch (ridge) {
        case MapSide.North:
            return { x, z, width, depth };
        case MapSide.South:
            return { x: -x, z: -z, width, depth };
        case MapSide.East:
            return { x: z, z: -x, width: depth, depth: width };
        case MapSide.West:
            return { x: -z, z: x, width: depth, depth: width };
    }
}

/** A point in the ridge's frame turned back into the map's. */
export function turnFromRidge(
    ridge: MapSide = MapSide.North,
    { x, z }: GroundPoint,
): GroundPoint {
    switch (ridge) {
        case MapSide.North:
            return { x, z };
        case MapSide.South:
            return { x: -x, z: -z };
        case MapSide.East:
            return { x: -z, z: x };
        case MapSide.West:
            return { x: z, z: -x };
    }
}

/** A point on the ground, in the map's metres. */
export interface GroundPoint {
    x: number;
    z: number;
}

//  Luminati's outer ground, its numbers rebuilt (slice 3's notes): a roll
//  of ±1.6 m ramped in over 10 m, hills behind the map to 7 m by 40 m out
//  plus 9 m of noise, a ridge 18 to 52 m from 55 to 120 m out, and the
//  sides and the camera's side 4 to 18 m from 18 to 90 m out. The camera
//  looks -z, so the hills and the ridge stand behind the map. Unity and
//  Unreal leave this to a terrain the creator sculpts; Godot to a mesh.
export const outerGroundProportions = {
    reach: 170,
    seam: 0.04,
    roll: { frequency: 0.05, octaves: 3, height: 3.2, ramp: 10 },
    hills: { rise: 7, riseOver: 40, noise: 9, frequency: [0.03, 0.04] },
    ridge: { from: 55, to: 120, low: 18, span: 34, frequency: 0.018 },
    sides: { from: 18, to: 90, low: 4, span: 14, frequency: 0.02 },
    sink: 0.6,
    //  1 m steps across the map and 16 m past it, 2 m to 40 m, 10 m on.
    steps: [
        { out: 16, size: 1 },
        { out: 40, size: 2 },
    ],
    farStep: 10,
    farTint: [0.78, 0.86, 0.72],
    slopeTint: [0.62, 0.6, 0.66],
    edgeShade: 0.62,
    textureMetres: 4,
} as const;

/** A lattice value in 0..1 at the whole point (x, z), for `seed`. */
function hashLattice(x: number, z: number, seed: number) {
    let hash =
        Math.imul(x, 374761393) +
        Math.imul(z, 668265263) +
        Math.imul(seed, 1442695041);
    hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in 0..1. */
function readValueNoise(x: number, z: number, seed: number) {
    const left = Math.floor(x);
    const top = Math.floor(z);
    const across = smoothstep(x - left, 0, 1);
    const down = smoothstep(z - top, 0, 1);
    return lerp(
        lerp(
            hashLattice(left, top, seed),
            hashLattice(left + 1, top, seed),
            across,
        ),
        lerp(
            hashLattice(left, top + 1, seed),
            hashLattice(left + 1, top + 1, seed),
            across,
        ),
        down,
    );
}

/** Fractal value noise in 0..1: `octaves` layers, each twice as fine and
 *  half as strong. */
export function readFractalNoise(
    x: number,
    z: number,
    { octaves, seed }: { octaves: number; seed: number },
) {
    let sum = 0;
    let total = 0;
    //  Each octave twice as fine and half as strong, by whole steps.
    let scale = 1;
    let weight = 1;
    for (let octave = 0; octave < octaves; octave += 1) {
        sum +=
            readValueNoise(x * scale, z * scale, seed + octave * 31) * weight;
        total += weight;
        scale *= 2;
        weight *= 0.5;
    }
    return sum / total;
}

/** How far `point` stands past the map's rectangle, and the nearest
 *  point on its boundary. */
function measureOutside(
    { width, depth }: OuterGroundOptions,
    { x, z }: GroundPoint,
) {
    const edgeX = MathUtils.clamp(x, -width / 2, width / 2);
    const edgeZ = MathUtils.clamp(z, -depth / 2, depth / 2);
    return {
        distance: measureLength(x - edgeX, z - edgeZ),
        edgeX,
        edgeZ,
    };
}

/** The outer ground's height at `point`. */
export function measureOuterHeight(
    options: OuterGroundOptions,
    point: GroundPoint,
) {
    const { seed, readEdgeHeight } = options;
    const { roll, hills, ridge, sides, seam, sink } = outerGroundProportions;
    const { distance, edgeX, edgeZ } = measureOutside(options, point);
    const base = readEdgeHeight(edgeX, edgeZ) - seam;
    //  Written for a ridge to the north; another side turns the point.
    const { x, z, width, depth } = turnToRidge(options, point);
    const rolled = smoothstep(distance, 0, roll.ramp);
    //  Metres behind the map's back edge, and past its sides or front.
    const behind = -(z + depth / 2);
    const beside = Math.max(-x - width / 2, x - width / 2, z - depth / 2);
    const rollHeight =
        rolled *
        (readFractalNoise(x * roll.frequency, z * roll.frequency, {
            octaves: roll.octaves,
            seed: seed + 91,
        }) -
            0.5) *
        roll.height;
    const hillHeight =
        smoothstep(behind, -2, 30) *
        (smoothstep(behind, 0, hills.riseOver) * hills.rise +
            readFractalNoise(x * hills.frequency[0], z * hills.frequency[1], {
                octaves: 4,
                seed: seed + 17,
            }) *
                hills.noise *
                smoothstep(behind, 6, 40));
    const ridgeHeight =
        smoothstep(behind, ridge.from, ridge.to) *
        (ridge.low +
            readFractalNoise(x * ridge.frequency, 0, {
                octaves: 4,
                seed: seed + 23,
            }) *
                ridge.span);
    const sideHeight =
        smoothstep(beside, sides.from, sides.to) *
        (sides.low +
            readFractalNoise(x * sides.frequency, z * sides.frequency, {
                octaves: 3,
                seed: seed + 29,
            }) *
                sides.span);
    return Math.max(
        base + rollHeight + hillHeight + ridgeHeight + sideHeight,
        base - sink * rolled,
    );
}

/** The grid's lines along one axis of a map `size` across: 1 m near it,
 *  then 2 m, then 10 m out to `reach`. */
function listGridLines(size: number, reach: number, cell: number) {
    const lines = new Set<number>();
    const half = size / 2;
    let out = 0;
    //  The nearest band steps a cell at a time, so the seam meets every
    //  edge cell's corner; the reference's cells are a metre.
    const steps = outerGroundProportions.steps.map((band, index) =>
        index === 0 ? { ...band, size: cell } : band,
    );
    for (const { out: until, size: step } of steps) {
        for (; out < Math.min(until, reach) - 1e-9; out += step) {
            lines.add(half + out);
            lines.add(-half - out);
        }
    }
    for (; out < reach - 1e-9; out += outerGroundProportions.farStep) {
        lines.add(half + out);
        lines.add(-half - out);
    }
    lines.add(half + reach);
    lines.add(-half - reach);
    const cells = Math.round(size / cell);
    for (let index = 0; index <= cells; index += 1)
        lines.add(-half + index * cell);
    return [...lines].sort((a, b) => a - b);
}

/** The outer ground as one indexed grid with the map's rectangle as a
 *  hole: its lines, and each vertex's position, colour and texture
 *  coordinate. It receives shadow, casts none and takes no collider. */
export function buildOuterGround(options: OuterGroundOptions) {
    const reach = options.reach ?? outerGroundProportions.reach;
    const [cellX, cellZ] = options.cellSize ?? [1, 1];
    const columns = listGridLines(options.width, reach, cellX);
    const rows = listGridLines(options.depth, reach, cellZ);
    const count = columns.length * rows.length;
    const position = new Float32Array(count * 3);
    const color = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const heights = new Float32Array(count);
    const at = (column: number, row: number) => row * columns.length + column;
    //  Every vertex past a stretch of edge reads the same edge point, and a
    //  block map's read of it is dear: each point once.
    const edgeHeights = new Map<string, number>();
    const measured: OuterGroundOptions = {
        ...options,
        readEdgeHeight: (x, z) => {
            const key = `${x}:${z}`;
            let height = edgeHeights.get(key);
            if (height === undefined) {
                height = options.readEdgeHeight(x, z);
                edgeHeights.set(key, height);
            }
            return height;
        },
    };
    rows.forEach((z, row) =>
        columns.forEach((x, column) => {
            heights[at(column, row)] = measureOuterHeight(measured, { x, z });
        }),
    );
    const { farTint, slopeTint, edgeShade, textureMetres } =
        outerGroundProportions;
    rows.forEach((z, row) =>
        columns.forEach((x, column) => {
            const vertex = at(column, row);
            const height = heights[vertex];
            //  Rise over run to the steepest neighbour.
            let slope = 0;
            for (const [stepX, stepZ] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
            ]) {
                const nextColumn = column + stepX;
                const nextRow = row + stepZ;
                if (
                    columns[nextColumn] === undefined ||
                    rows[nextRow] === undefined
                )
                    continue;
                const run = measureLength(
                    columns[nextColumn] - x,
                    rows[nextRow] - z,
                );
                slope = Math.max(
                    slope,
                    Math.abs(heights[at(nextColumn, nextRow)] - height) / run,
                );
            }
            const { distance } = measureOutside(options, { x, z });
            const far = smoothstep(distance, 20, 80);
            const steep = smoothstep(slope, 0.55, 1.2);
            const shade =
                lerp(edgeShade, 1, smoothstep(distance, 0, 14)) *
                (0.9 +
                    0.2 *
                        readFractalNoise(x * 0.11, z * 0.11, {
                            octaves: 2,
                            seed: options.seed + 4,
                        }));
            for (let channel = 0; channel < 3; channel += 1)
                color[vertex * 3 + channel] =
                    lerp(
                        lerp(1, farTint[channel], far),
                        slopeTint[channel],
                        steep,
                    ) * shade;
            position.set([x, height, z], vertex * 3);
            uv.set([x / textureMetres, -z / textureMetres], vertex * 2);
        }),
    );
    const index: number[] = [];
    for (let row = 0; row + 1 < rows.length; row += 1)
        for (let column = 0; column + 1 < columns.length; column += 1) {
            const middleX = (columns[column] + columns[column + 1]) / 2;
            const middleZ = (rows[row] + rows[row + 1]) / 2;
            if (
                Math.abs(middleX) < options.width / 2 &&
                Math.abs(middleZ) < options.depth / 2
            )
                continue;
            const a = at(column, row);
            const b = at(column + 1, row);
            const c = at(column, row + 1);
            const d = at(column + 1, row + 1);
            index.push(a, c, b, b, c, d);
        }
    /** The line at or before `value` in `lines`, by halving. */
    const findLine = (lines: readonly number[], value: number) => {
        let low = 0;
        let high = lines.length - 2;
        while (low < high) {
            const middle = (low + high + 1) >> 1;
            if (lines[middle] <= value) low = middle;
            else high = middle - 1;
        }
        return low;
    };
    /** The drawn ground's height at (x, z): on the triangle under it, as
     *  the index splits each cell, so a tree's foot meets the faces a
     *  player sees, not the smooth height between grid lines. */
    const readHeight = (x: number, z: number) => {
        const column = findLine(columns, x);
        const row = findLine(rows, z);
        const across = MathUtils.clamp(
            (x - columns[column]) / (columns[column + 1] - columns[column]),
            0,
            1,
        );
        const down = MathUtils.clamp(
            (z - rows[row]) / (rows[row + 1] - rows[row]),
            0,
            1,
        );
        const a = heights[at(column, row)];
        const b = heights[at(column + 1, row)];
        const c = heights[at(column, row + 1)];
        const d = heights[at(column + 1, row + 1)];
        //  Split from b to c: a, c, b above the diagonal, b, c, d below.
        return across + down <= 1
            ? a + (b - a) * across + (c - a) * down
            : d + (c - d) * (1 - across) + (b - d) * (1 - down);
    };
    return {
        columns,
        rows,
        position,
        color,
        uv,
        index: Uint32Array.from(index),
        readHeight,
    };
}
