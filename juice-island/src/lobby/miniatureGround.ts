import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import islandMap from "../maps/island.json";
import {
    fullIslandLevel,
    type LevelTerrain,
    preloadLevel,
    readLevelTerrain,
} from "../land/shores";

//  The island's own ground, from its map's height grid and paint, sampled
//  every few metres and shrunk to a miniature: the lobby's islands have
//  the island's real coast, hill and paths, at a few thousand triangles
//  each, which a phone draws seven of.

/** A miniature's size against the island: a quarter, about 18 m across
 *  the land; a large one, such as the player's own, takes twice it. */
export const miniatureScale = 0.25;

/** Metres of the island between two of the miniature's ground points. */
const sampleCells = 2;
/** Metres of the island under which a cell's highest corner leaves it
 *  out: it stays under the sea. */
const shownAbove = -0.2;

/** The slope past which unpainted ground is rock, the map's 35°. */
const steepRadians = (35 * Math.PI) / 180;

/** Each paint's colour on a miniature, a shade under the ground's own,
 *  since the miniature's strong sun lifts it. */
const paintColours: Record<string, string> = {
    sand: "#e6c58c",
    grass: "#6ea83c",
    dirt: "#8c5a34",
    path: "#e9d3a4",
    "wet-sand": "#c8a26e",
    rock: "#a99682",
};

interface Grid {
    terrain: LevelTerrain;
    heights: number[][];
    paints: string[][];
}

/** Starts building `level`'s shore for the miniatures between frames, as
 *  the island's own shore builds its next level, and returns what stops
 *  it. */
export function preloadMiniatureLevel(level: number) {
    return preloadLevel(islandMap, level);
}

/** The ground's height at each grid point and its paint at each cell at
 *  each island level, parsed once a level. */
const grids = new Map<number, Grid>();
function readGrid(level = fullIslandLevel): Grid {
    const held = grids.get(level);
    if (held !== undefined) return held;
    const terrain = readLevelTerrain(islandMap, level);
    const grid = {
        terrain,
        heights: terrain.height.map((row) => row.split(" ").map(Number)),
        paints: terrain.paint.map((row) => row.split(" ")),
    };
    grids.set(level, grid);
    return grid;
}

/** The miniature's ground at the island's own size, which each miniature
 *  scales down: flat-faced triangles of the island's shape above the sea,
 *  each corner coloured by the paint of the cell it stands on, blended
 *  across the triangle so a coast reads as a curve rather than steps; its
 *  origin the island's centre at the sea's level. The sea's own shallows
 *  ring the coast. */
export function buildMiniatureGround(level: number): BufferGeometry {
    const { terrain, heights, paints } = readGrid(level);
    const half = (terrain.size * terrain.cell) / 2;
    const positions: number[] = [];
    const colours: number[] = [];
    const colour = new Color();
    const readHeight = (row: number, column: number) =>
        heights[Math.min(row, heights.length - 1)][
            Math.min(column, heights[0].length - 1)
        ];
    //  A cell the map leaves unpainted takes its ground's base, grass, and
    //  rock where it is steeper than the map's steep slope, as the ground's
    //  own rules draw it.
    const readPaint = (row: number, column: number) => {
        const token =
            paints[Math.min(row, paints.length - 1)]?.[
                Math.min(column, paints[0].length - 1)
            ];
        const index = Number(token);
        if (token !== undefined && token !== "." && Number.isInteger(index))
            return (
                paintColours[terrain.materials?.[index] ?? "sand"] ??
                paintColours.sand
            );
        const rise = Math.abs(
            readHeight(row, column + sampleCells) - readHeight(row, column),
        );
        const steepness = Math.atan2(rise, sampleCells * terrain.cell);
        if (readHeight(row, column) < 0.4) return paintColours.sand;
        return steepness > steepRadians
            ? paintColours.rock
            : paintColours.grass;
    };
    const lastPoint = terrain.size / terrain.cell;
    for (let row = 0; row < lastPoint; row += sampleCells)
        for (let column = 0; column < lastPoint; column += sampleCells) {
            const corners = [
                [row, column],
                [row, column + sampleCells],
                [row + sampleCells, column],
                [row + sampleCells, column + sampleCells],
            ] as const;
            const ys = corners.map(([r, c]) => readHeight(r, c));
            //  Only ground that reaches the sea's face: the sea hides the
            //  rest, and its shelf would draw dark patches through it.
            if (Math.max(...ys) < shownAbove) continue;
            for (const index of [0, 2, 1, 1, 2, 3]) {
                const [cornerRow, cornerColumn] = corners[index];
                positions.push(
                    cornerColumn * terrain.cell - half,
                    ys[index],
                    cornerRow * terrain.cell - half,
                );
                colour.set(readPaint(cornerRow, cornerColumn));
                colours.push(colour.r, colour.g, colour.b);
            }
        }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
    geometry.computeVertexNormals();
    return geometry;
}

/** The island's metres from its middle to its grid's edge, which all its
 *  land lies within. */
export function readIslandHalfSize() {
    const { terrain } = readGrid();
    return (terrain.size * terrain.cell) / 2;
}

/** The island's grid points that stand above the sea, in metres from its
 *  middle as x and z pairs, read once: its land is the square of a grid
 *  cell round each, as `readIslandHeight` reads the nearest point. */
let land: Float32Array | undefined;
export function readIslandLand() {
    if (land !== undefined) return land;
    const { terrain, heights } = readGrid();
    const half = readIslandHalfSize();
    const points: number[] = [];
    heights.forEach((row, rowIndex) =>
        row.forEach((height, column) => {
            if (height > 0)
                points.push(
                    column * terrain.cell - half,
                    rowIndex * terrain.cell - half,
                );
        }),
    );
    land = new Float32Array(points);
    return land;
}

/** The metres between the island's grid points. */
export function readIslandCell() {
    return readGrid().terrain.cell;
}

/** The island's ground height at a point of its own, in metres, from the
 *  map's grid: where a miniature's tree, hut or palm stands. */
export function readIslandHeight(
    x: number,
    z: number,
    level = fullIslandLevel,
): number {
    const { terrain, heights } = readGrid(level);
    const half = readIslandHalfSize();
    const row = Math.round((z + half) / terrain.cell);
    const column = Math.round((x + half) / terrain.cell);
    return heights[row]?.[column] ?? 0;
}

/** Bearings round the shore ring, and metres of the island from its
 *  coast to the ring's inner and outer edge: a band just off the beach,
 *  so the gold outline hugs the shore. */
const shoreRingBearings = 72;
const shoreRingInner = 0.6;
const shoreRingOuter = 3.4;
/** Metres of the island a ray from the middle steps outward while it
 *  looks for the coast, and the farthest it looks. */
const coastStep = 0.5;
const coastReach = 60;

/** A flat band round the island's coast at the sea's level, in the
 *  island's metres: at each bearing, where a ray from the middle first
 *  leaves the land, so an outlying rock never pulls the band off the
 *  shore, smoothed with its neighbours so a cove reads as a curve. */
export function buildShoreRing(level: number): BufferGeometry {
    const [middleX, middleZ] = readIslandMiddle(level);
    const coast: number[] = [];
    for (let index = 0; index < shoreRingBearings; index++) {
        const bearing = (index / shoreRingBearings) * Math.PI * 2;
        let radius = 0;
        while (
            radius < coastReach &&
            readIslandHeight(
                middleX + Math.cos(bearing) * radius,
                middleZ + Math.sin(bearing) * radius,
                level,
            ) > 0
        )
            radius += coastStep;
        coast.push(radius);
    }
    const positions: number[] = [];
    const indices: number[] = [];
    for (let index = 0; index < shoreRingBearings; index++) {
        const bearing = (index / shoreRingBearings) * Math.PI * 2;
        const radius =
            (coast[(index + shoreRingBearings - 1) % shoreRingBearings] +
                2 * coast[index] +
                coast[(index + 1) % shoreRingBearings]) /
            4;
        for (const edge of [shoreRingInner, shoreRingOuter])
            positions.push(
                middleX + Math.cos(bearing) * (radius + edge),
                0,
                middleZ + Math.sin(bearing) * (radius + edge),
            );
        const next = (index + 1) % shoreRingBearings;
        indices.push(
            index * 2,
            next * 2,
            index * 2 + 1,
            index * 2 + 1,
            next * 2,
            next * 2 + 1,
        );
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

/** The middle a ray to the coast is cast from at `level`: the full
 *  island's origin, or the middle of a smaller island's land, which the
 *  origin stands at the edge of. */
export function readIslandMiddle(level: number): [x: number, z: number] {
    if (level >= fullIslandLevel) return [0, 0];
    let middle = middles.get(level);
    if (!middle) {
        middle = measureIslandMiddle(level);
        middles.set(level, middle);
    }
    return middle;
}

/** Each level's middle, measured once: a walker reads it every frame. */
const middles = new Map<number, [x: number, z: number]>();

function measureIslandMiddle(level: number): [x: number, z: number] {
    const { terrain, heights } = readGrid(level);
    const half = (terrain.size * terrain.cell) / 2;
    let [sumX, sumZ, count] = [0, 0, 0];
    heights.forEach((row, rowIndex) =>
        row.forEach((height, column) => {
            if (height <= 0) return;
            sumX += column * terrain.cell - half;
            sumZ += rowIndex * terrain.cell - half;
            count++;
        }),
    );
    return count === 0 ? [0, 0] : [sumX / count, sumZ / count];
}

/** Points on the island's beach, between the sea and its grass, every few
 *  metres round the coast: where a miniature's palms and rocks stand. */
export function listShorePoints(
    count: number,
    level = fullIslandLevel,
): [x: number, z: number][] {
    const { terrain, heights } = readGrid(level);
    const [middleX, middleZ] = readIslandMiddle(level);
    const half = (terrain.size * terrain.cell) / 2;
    const beach: [x: number, z: number][] = [];
    for (let row = 0; row < heights.length; row += 3)
        for (let column = 0; column < heights[row].length; column += 3) {
            const height = heights[row][column];
            if (height > 0.3 && height < 1.2)
                beach.push([
                    column * terrain.cell - half,
                    row * terrain.cell - half,
                ]);
        }
    //  The outer coast alone: at each bearing, the beach point farthest
    //  from the island's middle, so nothing stands on a low spot inland.
    const outermost = new Map<number, [x: number, z: number]>();
    for (const point of beach) {
        const bearing = Math.round(
            Math.atan2(point[1] - middleZ, point[0] - middleX) * 24,
        );
        const held = outermost.get(bearing);
        if (
            held === undefined ||
            Math.hypot(point[0] - middleX, point[1] - middleZ) >
                Math.hypot(held[0] - middleX, held[1] - middleZ)
        )
            outermost.set(bearing, point);
    }
    beach.length = 0;
    beach.push(...outermost.values());
    //  Round the coast by angle, then evenly along it.
    beach.sort(
        ([firstX, firstZ], [secondX, secondZ]) =>
            Math.atan2(firstZ - middleZ, firstX - middleX) -
            Math.atan2(secondZ - middleZ, secondX - middleX),
    );
    const step = Math.max(1, Math.floor(beach.length / count));
    return beach.filter((_, index) => index % step === 0).slice(0, count);
}

/** Points on the island's open lawn, clear of the plots, every few
 *  metres: where a miniature's shrubs and flowers stand. */
export function listLawnPoints(
    count: number,
    isClear: (x: number, z: number) => boolean,
    level = fullIslandLevel,
): [x: number, z: number][] {
    const { terrain, heights, paints } = readGrid(level);
    const half = (terrain.size * terrain.cell) / 2;
    const lawn: [x: number, z: number][] = [];
    for (let row = 0; row < heights.length; row += 2)
        for (let column = 0; column < heights[row].length; column += 2) {
            const height = heights[row][column];
            const x = column * terrain.cell - half;
            const z = row * terrain.cell - half;
            if (
                height > 1 &&
                height < 6 &&
                paints[row]?.[column] === "." &&
                isClear(x, z)
            )
                lawn.push([x, z]);
        }
    const step = Math.max(1, Math.floor(lawn.length / count));
    return lawn.filter((_, index) => index % step === 0).slice(0, count);
}
