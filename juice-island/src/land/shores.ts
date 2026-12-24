import { measureLength } from "@spawnite/engine/core";
import type { HeightfieldMap, MapTerrain } from "@spawnite/schema";
import {
    bookShelfZone,
    counterZone,
    dockBoardZone,
    dockFoot,
    eastOranges,
    fairStallZone,
    mangoTerrace,
    northEastLimes,
    pavilion,
    plateau,
    plaza,
    presses,
    southEastPlot,
    spawn,
    tastingStandZone,
    toolRackZone,
    trailheadZone,
    westBare,
    westLimes,
    westOranges,
    type Zone,
} from "./layout";
import {
    findOpeningLevel,
    IslandFeature,
    isFeatureOpenAt,
    topLevel,
} from "./levels";

//  The island's shore at each level: a whole island of its own size,
//  grown outward a level at a time, as the design page's island levels
//  set it. Level 6 is the map's own island. Below it, each level's shore
//  is a loop of points the island's ground follows: the map's own height
//  inside it, a beach down to the waterline, shallows, then the seabed,
//  never higher than the map's own ground. Hay Day and Township clear
//  locked land on one fixed map; Animal Crossing's and Dreamlight
//  Valley's islands are whole from the start. A whole island that grows
//  shows each level as a finished island, with no locked land in view.

/** The level whose island is the map's own, unchanged: the level table's
 *  top, so a level added to the table grows its island from the map and
 *  the shores below it. */
export const fullIslandLevel = topLevel;

/** A shore's points, x then z in metres, clockwise seen from above from
 *  the north-west. The shore runs through each on a smooth curve. */
export type ShoreLoop = readonly (readonly [x: number, z: number])[];

/** Each level's shore below the full island, index 0 for level 1. The
 *  dock's beach is the map's own from level 3, so the shore there lies
 *  out in the shallows and the map's beach stands. */
export const islandShores: readonly ShoreLoop[] = [
    //  Level 1: the west lime plot and the fruit stand.
    [
        [-26, -8.5],
        [-17, -9.2],
        [-8, -9],
        [-2.5, -6],
        [1.5, -0.5],
        [3, 7],
        [0.5, 12],
        [-6, 12.6],
        [-14, 9.6],
        [-24, 9.4],
        [-29.5, 6.5],
        [-30, -1.5],
    ],
    //  Level 2: the west press and the counter, and the path east.
    [
        [-26.8, -8.8],
        [-17, -9.4],
        [-8.6, -9.2],
        [-1, -8.5],
        [5.5, -4],
        [9, 2],
        [8, 8],
        [3.5, 12.5],
        [-4, 13.5],
        [-12.8, 10.3],
        [-24.5, 9.6],
        [-30, 7],
        [-30.5, -1.5],
    ],
    //  Level 3: the dock, on the map's south beach.
    [
        [-27, -9],
        [-17, -9.5],
        [-8.8, -9.5],
        [-0.5, -9],
        [6, -4.5],
        [9.6, 2],
        [9.5, 9],
        [10, 15],
        [11.5, 21],
        [10.5, 28],
        [5, 32],
        [-4, 32.5],
        [-10.5, 29],
        [-12, 22],
        [-11, 14.5],
        [-12.8, 10],
        [-24.5, 9.6],
        [-30.3, 7.3],
        [-30.8, -1.5],
    ],
    //  Level 4: the west bare plot and the west orange orchard.
    [
        [-29.5, -17],
        [-23, -20.2],
        [-14, -20.2],
        [-4.5, -19.5],
        [-1.8, -15.6],
        [0.5, -11],
        [6, -4.5],
        [9.6, 2],
        [9.5, 9],
        [10, 15],
        [11.5, 21],
        [10.5, 28],
        [5, 32],
        [-4, 32.5],
        [-10.5, 29],
        [-15, 24.5],
        [-23.7, 21.5],
        [-29.5, 16],
        [-31.5, 7.4],
        [-31.8, -4],
    ],
    //  Level 5: the east side, its three plots and two more presses.
    [
        [-29.8, -17.3],
        [-23, -20.4],
        [-14, -20.4],
        [-4.5, -19.6],
        [-1.6, -15.8],
        [6, -20],
        [20, -21],
        [27.5, -19.5],
        [30, -11],
        [30.6, 0.4],
        [30, 9.1],
        [29, 16.5],
        [25, 20.2],
        [17, 20.5],
        [12, 21.5],
        [11.5, 28],
        [5, 32],
        [-4, 32.5],
        [-10.5, 29.2],
        [-15.2, 24.7],
        [-24, 21.7],
        [-29.8, 16.2],
        [-32, 7.7],
        [-32.4, -4],
    ],
];

/** Metres inland from the waterline over which the beach rises to the
 *  plateau, as the map's own south beach does in about six. */
export const shoreBeach = 4.5;
/** Metres out from the waterline the shallows run, and their depth at
 *  their outer edge, as the map's own shelf does. */
const shelfWidth = 10;
const shelfDepth = -1.5;
/** Metres past the shelf the ground falls to the seabed, and its depth:
 *  the map's own floor. */
const dropWidth = 6;
const seabed = -4;

/** The ground's height at `distance` metres inland of a level's
 *  waterline, out to sea where negative. */
export function readShoreProfile(distance: number) {
    if (distance >= 0) return (distance * plateau) / shoreBeach;
    const out = -distance;
    if (out <= shelfWidth) return (out / shelfWidth) * shelfDepth;
    return (
        shelfDepth +
        Math.min(1, (out - shelfWidth) / dropWidth) * (seabed - shelfDepth)
    );
}

/** Points each shore's curve is sampled at between two of its points. */
const curveSamples = 8;

/** The shore's closed Catmull-Rom curve through its points, as a polygon
 *  of `curveSamples` points a span. */
function sampleShore(loop: ShoreLoop): [x: number, z: number][] {
    const polygon: [number, number][] = [];
    const count = loop.length;
    for (let index = 0; index < count; index++) {
        const [p0, p1, p2, p3] = [-1, 0, 1, 2].map(
            (step) => loop[(index + step + count) % count],
        );
        for (let sample = 0; sample < curveSamples; sample++) {
            const t = sample / curveSamples;
            const t2 = t * t;
            const t3 = t2 * t;
            const along = (axis: 0 | 1) =>
                0.5 *
                (2 * p1[axis] +
                    (p2[axis] - p0[axis]) * t +
                    (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) *
                        t2 +
                    (3 * p1[axis] - p0[axis] - 3 * p2[axis] + p3[axis]) * t3);
            polygon.push([along(0), along(1)]);
        }
    }
    return polygon;
}

const shorePolygons = islandShores.map(sampleShore);

/** Each shore's tight box: a point outside it stands at least its
 *  distance from the box out to sea, so a far shore costs no edge. */
const polygonBoxes = shorePolygons.map((polygon) => ({
    minX: Math.min(...polygon.map(([x]) => x)),
    maxX: Math.max(...polygon.map(([x]) => x)),
    minZ: Math.min(...polygon.map(([, z]) => z)),
    maxZ: Math.max(...polygon.map(([, z]) => z)),
}));

/** Metres from `x`, `z` to the level's waterline, inland positive and out
 *  to sea negative; Infinity at the full island, whose shore is the
 *  map's. A level's island holds every island before it, so the island
 *  only ever grows, whatever a shore's curve does. */
export function readShoreDistance(level: number, x: number, z: number) {
    if (level > islandShores.length) return Number.POSITIVE_INFINITY;
    let distance = Number.NEGATIVE_INFINITY;
    for (let shore = 0; shore < level; shore++) {
        const box = polygonBoxes[shore];
        const outside = measureLength(
            Math.max(box.minX - x, 0, x - box.maxX),
            Math.max(box.minZ - z, 0, z - box.maxZ),
        );
        //  A shore whose box lies farther out than the nearest shore read
        //  so far changes nothing.
        if (outside > 0 && -outside <= distance) continue;
        distance = Math.max(
            distance,
            readPolygonDistance(shorePolygons[shore], x, z),
        );
    }
    return distance;
}

/** Metres from `x`, `z` to `polygon`'s edge, inside positive. */
function readPolygonDistance(
    polygon: readonly (readonly [x: number, z: number])[],
    x: number,
    z: number,
) {
    let nearestSquared = Number.POSITIVE_INFINITY;
    let isInside = false;
    for (let index = 0; index < polygon.length; index++) {
        const [ax, az] = polygon[index];
        const [bx, bz] = polygon[(index + 1) % polygon.length];
        const edgeX = bx - ax;
        const edgeZ = bz - az;
        const share = Math.max(
            0,
            Math.min(
                1,
                ((x - ax) * edgeX + (z - az) * edgeZ) /
                    (edgeX * edgeX + edgeZ * edgeZ),
            ),
        );
        const awayX = x - ax - edgeX * share;
        const awayZ = z - az - edgeZ * share;
        nearestSquared = Math.min(
            nearestSquared,
            awayX * awayX + awayZ * awayZ,
        );
        if (az > z !== bz > z && x < ax + ((z - az) * edgeX) / edgeZ)
            isInside = !isInside;
    }
    //  One root for the nearest edge, rather than one an edge.
    const nearest = Math.sqrt(nearestSquared);
    return isInside ? nearest : -nearest;
}

/** Reads metres inland of `loop`'s own waterline, out to sea negative, for
 *  a shore that belongs to no level. */
export function createShoreReader(loop: ShoreLoop) {
    const polygon = sampleShore(loop);
    return (x: number, z: number) => readPolygonDistance(polygon, x, z);
}

/** Metres past a shore's points beyond which the ground is seabed: the
 *  shelf and the drop. */
export const seaReach = shelfWidth + dropWidth;

/** Each shore's box, grown by `seaReach`: a point outside every box of
 *  its level lies on the seabed, read with no distance. */
const shoreBoxes = islandShores.map((loop) => {
    const xs = loop.map(([x]) => x);
    const zs = loop.map(([, z]) => z);
    return {
        minX: Math.min(...xs) - seaReach,
        maxX: Math.max(...xs) + seaReach,
        minZ: Math.min(...zs) - seaReach,
        maxZ: Math.max(...zs) + seaReach,
    };
});

/** Whether `x`, `z` lies within `seaReach` of a shore up to `level`'s
 *  box: past it, the ground is seabed whatever the shore. */
function isNearShore(level: number, x: number, z: number) {
    for (let shore = 0; shore < level; shore++) {
        const box = shoreBoxes[shore];
        if (x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ)
            return true;
    }
    return false;
}

/** Each map's height function a level, made once, so a `GroundHeights` is
 *  handed the same function each render. */
const heightFunctions = new WeakMap<
    IslandMap,
    Map<number, (x: number, z: number) => number | undefined>
>();

/** The highest the ground stands at each grid point of the map at
 *  `level`, its shore's profile, for a `GroundHeights` with `blend="min"`
 *  that sinks the land outside the level's shore and leaves the ground as
 *  it stands inside, a devtools edit included; or undefined at the full
 *  island, which stands on the map as it is. It reads the profile
 *  `readLevelTerrain` works out, so a change costs one pass over the
 *  grid. */
export function readLevelHeights(map: IslandMap, level: number) {
    if (level >= fullIslandLevel) return undefined;
    let held = heightFunctions.get(map);
    if (!held) heightFunctions.set(map, (held = new Map()));
    let height = held.get(level);
    if (!height) {
        const { terrain, targets } = readLevel(map, level);
        const half = terrain.size / 2;
        height = (x, z) =>
            targets?.[Math.round((z + half) / terrain.cell)]?.[
                Math.round((x + half) / terrain.cell)
            ];
        held.set(level, height);
    }
    return height;
}

/** Whether `x`, `z` stands on the level's land, `margin` metres inland of
 *  its waterline. */
export function isOnLevelLand(level: number, x: number, z: number, margin = 0) {
    return readShoreDistance(level, x, z) > margin;
}

/** The marks the map's grids write: a value left to the rules. */
const untouched = ".";

/** Metres inland of the waterline over which the beach's paint runs: the
 *  wet sand at the water, its wet edge, then the dry sand up to the lawn,
 *  short of the beach's top, so the plateau's own lawn meets it. */
const wetSandTo = 0.6;
const wetEdgeTo = 1.8;
const beachSand = 3.2;
const wetEdgeBlend = 0.5;
/** A point's sink, in metres, past which the engine draws its cells in the
 *  map's rules, whose base is lawn, as `GroundHeights`' `ignoreMapPaint`
 *  says. Above the beach's sand such a cell keeps the map's sand as paint,
 *  so no strip of lawn rings the beach where the map has none. */
const movedMetres = 0.01;
/** The share of a lawn overlay from which the map draws a cell as lawn. */
const lawnOverlay = 0.5;

/** A map's terrain at a level: its grid and the rows of its heights and
 *  its paint, as the map file writes them. */
export type LevelTerrain = Pick<MapTerrain, "size" | "cell" | "materials"> &
    Required<Pick<MapTerrain, "height" | "paint" | "overlay" | "blend">>;

/** What the shores read of a map: its terrain block and its sea, as the
 *  map file holds them or the engine parsed them. */
export type IslandMap = Pick<HeightfieldMap, "terrain" | "sea">;

/** A point in metres, x and z. */
type Position = readonly [x: number, z: number];

/** The cells of a level's beach, each by its centre: the wet sand at the
 *  water and the dry sand above it, which the ground draws over the
 *  map's own paint there. */
export interface LevelBeach {
    sand: Position[];
    wetSand: Position[];
}

interface LevelGround {
    terrain: LevelTerrain;
    beach: LevelBeach;
    /** Each point's highest ground at the level, from its shore, row by
     *  row from the north edge; none at the full island. */
    targets?: number[][];
}

/** A level below the full island, as its build leaves it. */
interface Level extends LevelGround {
    targets: number[][];
    /** The level's land, as `readIslandOutline` gives it. */
    outline: Point[];
}

const levels = new WeakMap<IslandMap, Map<number, Level>>();

/** Each map's levels part built, by level, which `preloadLevel` steps in
 *  slices and `readLevel` finishes. */
const builds = new WeakMap<IslandMap, Map<number, Generator<void, Level>>>();

/** The map's terrain at `level`: each height point the lower of the map's
 *  own and the level's shore profile, and each cell whose ground the
 *  shore sets painted as a beach, wet sand to dry, or left to the
 *  seabed's rules under the sea. The full island's is the map's own. */
export function readLevelTerrain(map: IslandMap, level: number): LevelTerrain {
    return readLevel(map, level).terrain;
}

/** The cells of the level's beach, none at the full island, whose beach
 *  is the map's. */
export function readLevelBeach(map: IslandMap, level: number) {
    return readLevel(map, level).beach;
}

function readLevel(map: IslandMap, level: number): LevelGround {
    if (level >= fullIslandLevel)
        return {
            terrain: requireTerrain(map),
            beach: { sand: [], wetSand: [] },
        };
    return finishLevel(map, level);
}

/** `map`'s level below the full island, finishing any build of it a
 *  preload started. */
function finishLevel(map: IslandMap, level: number): Level {
    let built = stepLevel(map, level);
    while (!built) built = stepLevel(map, level);
    return built;
}

/** Milliseconds a slice of a level's build runs before it gives the
 *  thread back: a quarter of a frame at 60 fps, so the frame it shares
 *  stays inside the budget. */
const sliceMilliseconds = 4;

/** A level a preload is building. */
interface Preload {
    map: IslandMap;
    level: number;
}

/** Every level waiting on a slice, the island's and the lobby's alike, in
 *  the order asked, so one slice's budget covers them all. */
const preloads = new Set<Preload>();
let isSliceQueued = false;

/** Starts building `map`'s terrain at `level` in slices between frames,
 *  so the upgrade to it reads it whole rather than building it in the
 *  upgrade's frame, the room's tick included. A level a slice has not
 *  reached yet is finished at once by its first read. Answers a stop,
 *  which keeps what the slices built, or nothing where there is nothing
 *  to build: a level already built, or the full island, whose terrain is
 *  the map's. */
export function preloadLevel(
    map: IslandMap,
    level: number,
): (() => void) | undefined {
    if (level >= fullIslandLevel || levels.get(map)?.has(level))
        return undefined;
    const preload = { map, level };
    preloads.add(preload);
    queueSlice();
    return () => {
        preloads.delete(preload);
    };
}

/** Queues the next slice: on a page, one after the next frame, so a frame
 *  holds at most one slice; in the room, which draws no frames, the next
 *  task. */
function queueSlice() {
    if (isSliceQueued) return;
    isSliceQueued = true;
    if (typeof requestAnimationFrame === "function")
        requestAnimationFrame(() => setTimeout(runSlice, 0));
    else setTimeout(runSlice, 0);
}

function runSlice() {
    isSliceQueued = false;
    const end = performance.now() + sliceMilliseconds;
    for (const preload of preloads) {
        while (!stepLevel(preload.map, preload.level)) {
            if (performance.now() < end) continue;
            queueSlice();
            return;
        }
        preloads.delete(preload);
    }
}

/** Runs one step of `map`'s build of `level`, and answers the level once
 *  it is built. */
function stepLevel(map: IslandMap, level: number): Level | undefined {
    let held = levels.get(map);
    if (!held) levels.set(map, (held = new Map()));
    const cached = held.get(level);
    if (cached) return cached;
    let mapBuilds = builds.get(map);
    if (!mapBuilds) builds.set(map, (mapBuilds = new Map()));
    let steps = mapBuilds.get(level);
    if (!steps) mapBuilds.set(level, (steps = buildLevel(map, level)));
    const step = steps.next();
    if (!step.done) return undefined;
    mapBuilds.delete(level);
    held.set(level, step.value);
    return step.value;
}

/** Builds `map`'s terrain at `level` below the full island, yielding after
 *  each row of each pass, so `preloadLevel` can spread it over frames. */
function* buildLevel(map: IslandMap, level: number): Generator<void, Level> {
    const terrain = requireTerrain(map);
    const beach: LevelBeach = { sand: [], wetSand: [] };
    const { size, cell } = terrain;
    const half = size / 2;
    const heights: number[][] = [];
    for (const row of terrain.height) {
        heights.push(row.split(" ").map(Number));
        yield;
    }
    //  Each point's distance from the shore, read once: a cell's is the
    //  mean of its corners'.
    const distances: number[][] = [];
    for (let rowIndex = 0; rowIndex < heights.length; rowIndex++) {
        const z = rowIndex * cell - half;
        distances.push(
            heights[rowIndex].map((_, column) => {
                const x = column * cell - half;
                return isNearShore(level, x, z)
                    ? readShoreDistance(level, x, z)
                    : -seaReach;
            }),
        );
        yield;
    }
    const targets: number[][] = [];
    const sinks: number[][] = [];
    for (let rowIndex = 0; rowIndex < heights.length; rowIndex++) {
        const target = distances[rowIndex].map(readShoreProfile);
        targets.push(target);
        sinks.push(
            heights[rowIndex].map((height, column) =>
                Math.min(height, target[column]),
            ),
        );
        yield;
    }
    const sea = requireSea(map);
    const sand = String(requireMaterial(terrain, "sand"));
    const wetSand = String(requireMaterial(terrain, "wet-sand"));
    //  The map's ground base, which the rules draw where nothing is painted.
    const grass = String(requireMaterial(terrain, "grass"));
    const paint: string[][] = [];
    const overlay: string[][] = [];
    const blend: string[][] = [];
    for (let rowIndex = 0; rowIndex < terrain.paint.length; rowIndex++) {
        paint.push(terrain.paint[rowIndex].split(" "));
        overlay.push(terrain.overlay[rowIndex].split(" "));
        blend.push(terrain.blend[rowIndex].split(" "));
        yield;
    }
    const isMoved = (row: number, column: number) =>
        sinks[row][column] < heights[row][column] - movedMetres;
    for (let rowIndex = 0; rowIndex < paint.length; rowIndex++) {
        for (let column = 0; column < paint[rowIndex].length; column++) {
            const x = (column + 0.5) * cell - half;
            const z = (rowIndex + 0.5) * cell - half;
            const distance =
                (distances[rowIndex][column] +
                    distances[rowIndex][column + 1] +
                    distances[rowIndex + 1][column] +
                    distances[rowIndex + 1][column + 1]) /
                4;
            //  A cell no corner of which the shore sank keeps the map's
            //  paint.
            if (
                !isMoved(rowIndex, column) &&
                !isMoved(rowIndex, column + 1) &&
                !isMoved(rowIndex + 1, column) &&
                !isMoved(rowIndex + 1, column + 1)
            )
                continue;
            //  Above the beach's sand, the rules' lawn stands where the map
            //  draws lawn, and the map's sand everywhere else.
            const isMapLawn =
                paint[rowIndex][column] === untouched ||
                paint[rowIndex][column] === grass ||
                (overlay[rowIndex][column] === grass &&
                    Number(blend[rowIndex][column]) >= lawnOverlay);
            if (distance >= beachSand && isMapLawn) continue;
            const set = (paintMark: string, overlayMark = untouched) => {
                paint[rowIndex][column] = paintMark;
                overlay[rowIndex][column] = overlayMark;
                blend[rowIndex][column] =
                    overlayMark === untouched
                        ? untouched
                        : String(wetEdgeBlend);
            };
            //  The engine reads a cell's ground at its centre, on the
            //  diagonal its grid splits the cell along, from the corner
            //  south-west to the one north-east, and draws it as seabed
            //  only where that lies under the sea.
            const centre =
                (sinks[rowIndex + 1][column] + sinks[rowIndex][column + 1]) / 2;
            if (centre < sea) set(untouched);
            else if (distance < wetSandTo) {
                set(wetSand);
                beach.wetSand.push([x, z]);
            } else {
                if (distance < wetEdgeTo) set(sand, wetSand);
                else set(sand);
                beach.sand.push([x, z]);
            }
        }
        yield;
    }
    //  The outline reads the heights as the grid writes them, so its shore
    //  points are the ground's.
    const height: string[] = [];
    const outline: Point[] = [];
    for (let rowIndex = 0; rowIndex < sinks.length; rowIndex++) {
        const row = sinks[rowIndex].map(writtenHeight);
        height.push(row.join(" "));
        outline.push(...listRowOutline(row, rowIndex, terrain));
        yield;
    }
    const paintRows: string[] = [];
    const overlayRows: string[] = [];
    const blendRows: string[] = [];
    for (let rowIndex = 0; rowIndex < paint.length; rowIndex++) {
        paintRows.push(paint[rowIndex].join(" "));
        overlayRows.push(overlay[rowIndex].join(" "));
        blendRows.push(blend[rowIndex].join(" "));
        yield;
    }
    const levelTerrain: LevelTerrain = {
        ...terrain,
        height,
        paint: paintRows,
        overlay: overlayRows,
        blend: blendRows,
    };
    return { terrain: levelTerrain, beach, targets, outline };
}

/** A height as the level's grid writes it, to the millimetre. */
function writtenHeight(value: number) {
    return Number(value.toFixed(3));
}

function requireTerrain(map: IslandMap): LevelTerrain {
    const { terrain } = map;
    const { height, paint, overlay, blend } = terrain ?? {};
    if (!terrain || !height || !paint || !overlay || !blend)
        throw new Error(
            "shores.ts: the island map has no terrain block with heights, paint, overlay and blend; the level shores sink its own grid.",
        );
    return { ...terrain, height, paint, overlay, blend };
}

function requireSea(map: IslandMap) {
    if (map.sea === undefined)
        throw new Error(
            'shores.ts: the island map sets no sea height; add its "sea", since each level\'s beach runs down to it.',
        );
    return map.sea;
}

function requireMaterial(terrain: LevelTerrain, name: string) {
    const index = terrain.materials?.indexOf(name) ?? -1;
    if (index < 0)
        throw new Error(
            `shores.ts: the island map's terrain paints no "${name}"; add it to its materials, since each level's beach is painted in it.`,
        );
    return index;
}

/** A point in metres: x, z, then its height. */
type Point = readonly [x: number, z: number, y: number];

/** The island's land at `level`: the west end, the east end and the
 *  highest point of each row of its height points above the sea, which
 *  the camera frames after an upgrade. A row's highest point stands for
 *  the hill a row crosses, which rises on the screen above the shore. */
export function readIslandOutline(map: IslandMap, level: number) {
    if (level < fullIslandLevel) return finishLevel(map, level).outline;
    let outline = fullOutlines.get(map);
    if (!outline) {
        const terrain = requireTerrain(map);
        outline = terrain.height.flatMap((row, rowIndex) =>
            listRowOutline(row.split(" ").map(Number), rowIndex, terrain),
        );
        fullOutlines.set(map, outline);
    }
    return outline;
}

/** Each map's full island outline, read at its first ask. */
const fullOutlines = new WeakMap<IslandMap, Point[]>();

/** The outline points of row `rowIndex` of a terrain's height points, as
 *  `readIslandOutline` gives them: none where the row has no land. */
function listRowOutline(
    row: readonly number[],
    rowIndex: number,
    { size, cell }: Pick<LevelTerrain, "size" | "cell">,
): Point[] {
    const land = row.flatMap((value, column) => (value > 0 ? [column] : []));
    if (land.length === 0) return [];
    const half = size / 2;
    const z = rowIndex * cell - half;
    const top = land.reduce((highest, column) =>
        row[column] > row[highest] ? column : highest,
    );
    return [land[0], land[land.length - 1], top].map((column) => [
        column * cell - half,
        z,
        row[column],
    ]);
}

/** The island's land at `level`, in metres along x and along z: the box
 *  round every height point above the sea. */
export function measureIsland(map: IslandMap, level: number) {
    const outline = readIslandOutline(map, level);
    const xs = outline.map(([x]) => x);
    const zs = outline.map(([, z]) => z);
    return {
        width: Math.max(...xs) - Math.min(...xs),
        depth: Math.max(...zs) - Math.min(...zs),
    };
}

/** A place of the layout, and the level whose island first holds it:
 *  the level that opens `feature`, as the level table sets. */
export interface LevelPlace {
    name: string;
    zone: Zone;
    /** The part of the island it belongs to, whose level grows its land. */
    feature: IslandFeature;
    level: number;
    /** Whether it stands on land its level adds, in the sea a level
     *  before. */
    isNewLand: boolean;
}

/** A point as a zone of no size. */
function readPoint(centre: readonly [x: number, z: number]): Zone {
    return { centre: [centre[0], centre[1]], size: [0, 0] };
}

/** Where a player arrives on a fresh island: on its sand between the
 *  plot and the stand. */
const standArrival: readonly [x: number, z: number] = [-2.4, 2.4];
/** Where a player arrives once the press opens: on the new land east of
 *  it. From the dock's level on, a player arrives at the layout's spawn
 *  on the south beach by the dock. */
const pressArrival: readonly [x: number, z: number] = [4, 2];

/** Where a player arrives on an island at `level`, by the parts of the
 *  island its level opens. */
export function readArrival(level: number): [x: number, z: number] {
    const arrival = isFeatureOpenAt(level, IslandFeature.Dock)
        ? spawn
        : isFeatureOpenAt(level, IslandFeature.Juicery)
          ? pressArrival
          : standArrival;
    return [arrival[0], arrival[1]];
}

/** The layout's places, each with the part of the island it belongs to:
 *  what the levels' shores are drawn round. The west limes stand from
 *  level 1 with the fruit stand, and level 2's arrival with the press. */
const places: readonly Omit<LevelPlace, "level">[] = [
    {
        name: "west limes",
        zone: westLimes,
        feature: IslandFeature.FruitStand,
        isNewLand: false,
    },
    {
        name: "fruit stand",
        zone: counterZone,
        feature: IslandFeature.FruitStand,
        isNewLand: false,
    },
    {
        name: "west press",
        zone: presses[0],
        feature: IslandFeature.Juicery,
        isNewLand: false,
    },
    {
        name: "press arrival",
        zone: readPoint(pressArrival),
        feature: IslandFeature.Juicery,
        isNewLand: true,
    },
    {
        name: "dock foot",
        zone: readPoint(dockFoot),
        feature: IslandFeature.Dock,
        isNewLand: true,
    },
    {
        name: "dock board",
        zone: dockBoardZone,
        feature: IslandFeature.Dock,
        isNewLand: true,
    },
    {
        name: "arrival",
        zone: readPoint(spawn),
        feature: IslandFeature.Dock,
        isNewLand: true,
    },
    {
        name: "west bare plot",
        zone: westBare,
        feature: IslandFeature.WestSide,
        isNewLand: true,
    },
    {
        name: "west oranges",
        zone: westOranges,
        feature: IslandFeature.WestSide,
        isNewLand: true,
    },
    {
        name: "tool rack",
        zone: toolRackZone,
        feature: IslandFeature.Workers,
        isNewLand: false,
    },
    {
        name: "north-east limes",
        zone: northEastLimes,
        feature: IslandFeature.EastSide,
        isNewLand: true,
    },
    {
        name: "east oranges",
        zone: eastOranges,
        feature: IslandFeature.EastSide,
        isNewLand: true,
    },
    {
        name: "south-east plot",
        zone: southEastPlot,
        feature: IslandFeature.EastSide,
        isNewLand: true,
    },
    {
        name: "east press",
        zone: presses[1],
        feature: IslandFeature.EastSide,
        isNewLand: false,
    },
    {
        name: "third press",
        zone: presses[2],
        feature: IslandFeature.EastSide,
        isNewLand: false,
    },
    {
        name: "mango terrace",
        zone: mangoTerrace,
        feature: IslandFeature.Island,
        isNewLand: false,
    },
    {
        name: "plaza",
        zone: plaza,
        feature: IslandFeature.Island,
        isNewLand: true,
    },
    {
        name: "pavilion",
        zone: pavilion,
        feature: IslandFeature.Island,
        isNewLand: false,
    },
    {
        name: "tasting stand",
        zone: tastingStandZone,
        feature: IslandFeature.Island,
        isNewLand: true,
    },
    {
        name: "trailhead",
        zone: trailheadZone,
        feature: IslandFeature.Island,
        isNewLand: false,
    },
    {
        name: "fair stall",
        zone: fairStallZone,
        feature: IslandFeature.Island,
        isNewLand: false,
    },
    {
        name: "bottle book",
        zone: bookShelfZone,
        feature: IslandFeature.Island,
        isNewLand: false,
    },
];

/** Each place with the level that first holds it. */
export const levelPlaces: readonly LevelPlace[] = places.map((place) => ({
    ...place,
    level: findOpeningLevel(place.feature),
}));
