import {
    BufferGeometry,
    CatmullRomCurve3,
    Color,
    Float32BufferAttribute,
    MathUtils,
    Vector3,
} from "three";
import { createShoreReader, type ShoreLoop } from "../land/shores";
import type { IslandGround } from "../views/islandGround";
import { hashPoint, type Scatter } from "../views/scatter";
import type { Point } from "../views/woodwork";
import { beachProps } from "./ground/beachProps";
import { layMarketRim, layOpenRim } from "./grove/rim";
import { marketSpots } from "./layout";
import {
    eastShore,
    homeShore,
    readHomeGround,
    readWaveDelay,
    riseSeconds,
} from "./shore";
import { createSwell, type Swell } from "./swell";

// Only the shore and the ground a player sees are drawn. Lay the island
// once at the vertices, leaving the full heightfield to the room.
class Paint {
    private readonly positions: number[] = [];
    private readonly colours: number[] = [];
    private readonly indices: number[] = [];
    /** Metres out from the shore, on the sea alone. */
    private readonly reaches: number[] = [];

    dot([x, y, z]: Point, colour: Color, reach?: number) {
        this.positions.push(x, y, z);
        this.colours.push(colour.r, colour.g, colour.b);
        if (reach !== undefined) this.reaches.push(reach);
        return this.positions.length / 3 - 1;
    }

    join(end: number, stride: number) {
        const start = end - stride - 1;
        this.indices.push(start, end - 1, start + 1, start + 1, end - 1, end);
    }

    finish() {
        const geometry = new BufferGeometry();
        geometry.setAttribute(
            "position",
            new Float32BufferAttribute(this.positions, 3),
        );
        geometry.setAttribute(
            "color",
            new Float32BufferAttribute(this.colours, 3),
        );
        if (this.reaches.length)
            geometry.setAttribute(
                "reach",
                new Float32BufferAttribute(this.reaches, 1),
            );
        geometry.setIndex(this.indices);
        return geometry;
    }
}

/** A room with round corners, seen from above. */
type Clearing = readonly [
    x: number,
    z: number,
    halfWidth: number,
    halfDepth: number,
    corner: number,
];

/** Where the turf and the paving lie at one stage of the island. */
interface GroundPlan {
    readShore: (x: number, z: number) => number;
    /** Sand the grass keeps off. */
    sand: readonly Clearing[];
    court: readonly Clearing[];
    /** Grass that has grown back over the sand and the edge of the court. */
    turf: readonly Clearing[];
}

const landing: Clearing = [-10.8, -6.2, 5.4, 3.4, 0.6];
// Bare sand under the stones west of the pier.
const cove: Clearing = [-18.9, -6.6, 4.9, 2.6, 1.6];
// Feet have worn the grass away between the court and each place to work.
const worn: readonly Clearing[] = [
    [-20.3, 3.5, 1.8, 2, 1.2],
    [-17, 3.4, 1, 1.3, 0.9],
    [-9.2, 3.5, 2.1, 1.5, 1.1],
];
const regrown: readonly Clearing[] = [
    [-14.4, 2.75, 1.5, 0.95, 0.9],
    [-12.2, 3.1, 1.2, 0.7, 0.7],
    [-22.6, 1.9, 1, 1.2, 1],
];
const homePlan: GroundPlan = {
    readShore: createShoreReader(homeShore),
    sand: [[-13.9, -1.35, 9.1, 4.35, 2.4], landing, cove, ...worn],
    court: [[-13.3, -1.35, 7.4, 3.1, 1.5]],
    turf: regrown,
};
// The new aisle carries the court on past the orange bin, and the south
// side stays a meadow deep enough for a second row of trees.
const openPlan: GroundPlan = {
    readShore: createShoreReader(eastShore),
    sand: [
        [-6.2, -1.35, 19.4, 4.35, 2.4],
        landing,
        cove,
        [0, -6.6, 8.2, 2.6, 1.6],
        ...worn,
        [-1, 4.3, 1.3, 1.6, 1.1],
    ],
    court: [[-5.5, -1.35, 17.4, 3.1, 1.5]],
    turf: [...regrown, [-4.1, 3.2, 1.3, 1.1, 1], [5, 3.1, 1.5, 1, 1]],
};

/** How far inside a rounded room a point is. */
function readInside(
    x: number,
    z: number,
    [midX, midZ, halfWidth, halfDepth, corner]: Clearing,
) {
    const across = Math.abs(x - midX) - halfWidth + corner;
    const down = Math.abs(z - midZ) - halfDepth + corner;
    return (
        corner -
        Math.hypot(Math.max(across, 0), Math.max(down, 0)) -
        Math.min(Math.max(across, down), 0)
    );
}

/** The dry sand between the turf and the wet edge of the beach. */
const beachWidth = 3.6;
/** The material needs a point's distance only near an edge. */
const edgeReach = 2;

/** Writes how far inside the grass and the court a point is into the red
 * and the blue of `tint`. The material draws both edges from them. */
function planGround(x: number, z: number, plan: GroundPlan, tint: Color) {
    const inside = (rooms: readonly Clearing[]) =>
        Math.max(...rooms.map((room) => readInside(x, z, room)));
    const bend =
        0.34 * Math.sin(0.62 * x + 0.4 * z) + 0.26 * Math.cos(0.83 * z);
    const open = Math.min(
        plan.readShore(x, z) - beachWidth,
        -inside(plan.sand),
    );
    const grass = Math.max(open + bend, inside(plan.turf));
    tint.r = MathUtils.clamp(grass, -edgeReach, edgeReach);
    tint.b = MathUtils.clamp(inside(plan.court), -edgeReach, edgeReach);
}

// Bake shade into the same vertices as the sand. Keep only the deepest
// shadow at each point so a group of stones cannot turn the beach black.
function beachShadows(...rims: readonly Scatter[]) {
    const [landing, front] = marketSpots.jetty;
    const shadows = [
        { x: landing, z: front - 2.4, width: 1.85, depth: 3.5 },
        { x: -9.25, z: -6.1, width: 5.25, depth: 2.38 },
        ...beachProps
            .filter(({ radius }) => radius)
            .map(({ x, z, radius }) => ({
                x: x - 0.2 * radius,
                z: z + 0.16 * radius,
                width: radius * 1.12,
                depth: radius * 0.92,
            })),
    ];
    for (const [model, placements] of rims.flatMap((rim) => [...rim])) {
        for (const {
            position: [x, , z],
            scale = 1,
        } of placements) {
            const size = typeof scale === "number" ? scale : scale[0];
            const radius = Math.max(0.46, size * 0.74);
            shadows.push({
                x: x - 0.09,
                z: z + 0.11,
                width: radius,
                depth: radius * 0.86,
            });
            if (model === "palm")
                shadows.push({
                    x: x - 1.1,
                    z: z + 0.8,
                    width: 2.3 * size,
                    depth: 1.65 * size,
                });
        }
    }
    return shadows;
}

function shadeBeach([x, , z]: Point, shadows: ReturnType<typeof beachShadows>) {
    let nearest = 1;
    for (const spot of shadows) {
        if (Math.abs(spot.x - x) > spot.width) continue;
        const distance =
            ((x - spot.x) / spot.width) ** 2 + ((z - spot.z) / spot.depth) ** 2;
        nearest = Math.min(nearest, distance);
    }
    return 0.36 + 0.64 * MathUtils.smoothstep(nearest, 0.09, 1);
}

interface BeachLook {
    ground: IslandGround;
    plan: GroundPlan;
    shadows: ReturnType<typeof beachShadows>;
}

function lightBeach(point: Point, tint: Color, look: BeachLook) {
    planGround(point[0], point[2], look.plan, tint);
    tint.g = shadeBeach(point, look.shadows);
}

interface SandOptions {
    look: BeachLook;
    paint: Paint;
    scale: number;
    /** Metres of sand from the west edge to the east. */
    span: number;
}

const beachWest = -40;
const beachNorth = -13;
const beachDepth = 32;
const homeSpan = 47;
const openSpan = 64;

/** Lays the sand a row at a time, so a coast can be made between frames. */
function* laySand({ look, paint, scale, span }: SandOptions) {
    const tint = new Color();
    const width = span * scale;
    for (let row = 0; row <= beachDepth * scale; row++) {
        const zCentre = beachNorth + row / scale;
        const nearby = {
            ...look,
            shadows: look.shadows.filter(
                (spot) => Math.abs(zCentre - spot.z) < spot.depth + 0.2 / scale,
            ),
        };
        for (let column = 0; column <= width; column++) {
            const x =
                beachWest +
                (column + 0.38 * (hashPoint(row, column, 3) - 0.5)) / scale;
            const z =
                beachNorth +
                (row + 0.38 * (hashPoint(row, column, 1) - 0.5)) / scale;
            const point: Point = [x, look.ground.readHeightAt({ x, z }), z];
            lightBeach(point, tint, nearby);
            const index = paint.dot(point, tint);
            if (row && column) paint.join(index, width + 1);
        }
        yield;
    }
}

function readHomeLook(ground: IslandGround): BeachLook {
    return {
        ground,
        plan: homePlan,
        shadows: beachShadows(layMarketRim(ground)),
    };
}

export function createBeach(ground: IslandGround, coarse: boolean) {
    const paint = new Paint();
    const look = readHomeLook(ground);
    const sand = laySand({
        look,
        paint,
        scale: coarse ? 1.5 : 2,
        span: homeSpan,
    });
    while (!sand.next().done);
    return paint.finish();
}

export interface CoastOptions {
    ground: IslandGround;
    coarse: boolean;
}

function* layOpenBeach({ ground, coarse }: CoastOptions) {
    const paint = new Paint();
    const { kept, arriving } = layOpenRim(ground, readHomeGround(ground));
    yield;
    const look: BeachLook = {
        ground,
        plan: openPlan,
        shadows: beachShadows(kept, ...arriving),
    };
    yield* laySand({ look, paint, scale: coarse ? 1.5 : 2, span: openSpan });
    return paint.finish();
}

function raiseBeach(geometry: BufferGeometry, ground: IslandGround) {
    const home = readHomeGround(ground);
    const before = readHomeLook(home);
    return createSwell({
        geometry,
        findStart({ at, tint }) {
            const { x, z } = at;
            at.y = home.readHeightAt({ x, z });
            lightBeach([x, at.y, z], tint, before);
        },
    });
}

// The pale lip partly covers the beach. Colour beneath it falls off
// through the mint shallows into a deep blue beyond the ferry.
const bands = [
    [-1.7, "#ffeac3"],
    [-0.24, "#fbfff0"],
    [0.28, "#edffff"],
    [0.4, "#8de6cc"],
    [0.56, "#5ed4bd"],
    [0.74, "#9aeddf"],
    [0.94, "#5ad5c3"],
    [1.4, "#50d5be"],
    [2, "#3ac9bf"],
    [2.8, "#31c5c1"],
    [3.9, "#25bebe"],
    [5, "#20b7c3"],
    [6, "#1aafc2"],
    [7.1, "#0da3bf"],
    [8.2, "#06a0bd"],
    [9.4, "#0096ba"],
    [10.8, "#008db6"],
    [12.4, "#0684b4"],
    [14.2, "#097db0"],
    [16.8, "#0d76a9"],
    [20, "#0c70a7"],
    [24, "#0a6aa3"],
    [144, "#106395"],
] as const;

// The rings of the painted sea spread away from this point. After the
// purchase they spread from a line, which keeps the shallows as wide along
// the two long sides as they are at the ends.
const bayCentre = -14;
const openCentre = 5;

function createLoop(shore: ShoreLoop) {
    return new CatmullRomCurve3(
        shore.map(([x, z]) => new Vector3(x, 0, z)),
        true,
        "catmullrom",
    );
}

function traceShore(shore: ShoreLoop, count: number) {
    return createLoop(shore).getPoints(count).reverse();
}

interface BayOptions {
    outline: readonly Vector3[];
    /** How far east the rings' centre line runs. */
    centre: number;
}

function* layBay(paint: Paint, { outline, centre }: BayOptions) {
    const count = outline.length - 1;
    const tint = new Color();
    for (const [row, [distance, colour]] of bands.entries()) {
        const base = new Color(colour);
        for (let column = 0; column <= count; column++) {
            const { x, z } = outline[column % count];
            const from = MathUtils.clamp(x, bayCentre, centre);
            const along = Math.hypot(x - from, z);
            const noise = hashPoint(x, z, row) - 0.5;
            const foam =
                0.23 * Math.sin(x * 2.7 + z * 3) +
                0.1 * Math.cos(x * 4 - z * 2.1);
            const width =
                distance < 1
                    ? // Calm the last ring, or a crest passes the one outside.
                      distance +
                      foam * (row < 2 ? 0.35 : distance > 0.9 ? 0.6 : 1)
                    : distance + 0.14 * Math.cos(x + distance) + 0.08 * noise;
            const radius = 1 + width / along;
            const seaX = (x - from) * radius + from;
            const seaZ = z * radius;
            const swell =
                Math.sin(seaZ * 2.9 + Math.sin(seaX * 0.83)) *
                Math.cos(seaX * 0.79 + seaZ * 1.6);
            const light =
                row === 5 ? 0.9 + 0.25 * Math.sin(x * 3 + z * 1.7) : 1;
            tint.copy(base).multiplyScalar(
                light + 0.055 * noise + 0.115 * swell,
            );
            const pier = Math.abs(seaX + 14.3) - 1.3;
            const hull =
                Math.hypot((seaX + 11.8) / 1.4, (seaZ + 12.7) / 2.7) - 1;
            const shade = Math.min(Math.max(pier, -seaZ - 13.6), hull);
            if (seaZ < 0)
                tint.multiplyScalar(
                    0.62 + 0.38 * MathUtils.smoothstep(shade, -0.2, 0.65),
                );
            const index = paint.dot([seaX, 0, seaZ], tint, distance);
            if (row && column) paint.join(index, count + 1);
        }
        yield;
    }
}

export function createBay(coarse: boolean) {
    const paint = new Paint();
    const outline = traceShore(homeShore, coarse ? 96 : 144);
    const rows = layBay(paint, { outline, centre: bayCentre });
    while (!rows.next().done);
    return paint.finish();
}

// The two shores share their first three points and their last five. Match
// the points between them by their share of the coast that moves.
const homeMoves = [2, 7];
const openMoves = [2, 10];
function matchHomeShare(share: number) {
    const spans = eastShore.length;
    const at = share * spans;
    const [start, end] = openMoves;
    const [from, to] = homeMoves;
    const home =
        at <= start
            ? at
            : at < end
              ? from + ((at - start) / (end - start)) * (to - from)
              : at - end + to;
    return home / homeShore.length;
}

/** The foam a moving shoreline carries, up to white at 1. */
const foamGlow = 0.42;
/** Seconds the water waits after the wave, or it leaves the bed bare
 * before the sand there has risen. */
const seaHold = 0.12;
const openColumns = { coarse: 150, fine: 225 };

function* layOpenBay(coarse: boolean) {
    const paint = new Paint();
    const count = coarse ? openColumns.coarse : openColumns.fine;
    yield* layBay(paint, {
        outline: traceShore(eastShore, count),
        centre: openCentre,
    });
    return paint.finish();
}

function* raiseBay(geometry: BufferGeometry, coarse: boolean) {
    const count = coarse ? openColumns.coarse : openColumns.fine;
    const loop = createLoop(homeShore);
    const paint = new Paint();
    yield* layBay(paint, {
        outline: Array.from({ length: count + 1 }, (_, index) =>
            loop.getPoint(matchHomeShare(1 - index / count) % 1),
        ),
        centre: bayCentre,
    });
    const origin = paint.finish();
    const finished = geometry.getAttribute("position");
    const places = origin.getAttribute("position");
    const colours = origin.getAttribute("color");
    const width = count + 1;
    const shore = new Vector3();
    const swell = yield* createSwell({
        geometry,
        findStart(point) {
            const { index, at, tint } = point;
            at.fromBufferAttribute(places, index);
            tint.fromBufferAttribute(colours, index);
            // Send the shallows out with the shore beside them. Rows that
            // wait for the wave are overtaken, and the sheet folds.
            const column = index % width;
            // They arrive as the sand there breaks the surface.
            shore.fromBufferAttribute(places, column);
            const from = readWaveDelay(shore.x, shore.z) + seaHold;
            shore.fromBufferAttribute(finished, column);
            const to = readWaveDelay(shore.x, shore.z) + riseSeconds;
            point.span = [from, to];
            const [distance] = bands[Math.floor(index / width)];
            point.foam =
                foamGlow * (1 - MathUtils.smoothstep(distance, 0.5, 2));
        },
    });
    origin.dispose();
    return swell;
}

/** The sand and the sea round the open shore. It is made a few rows at a
 * time while its price is showing, or at once where it is needed first.
 * Its vertices start on the ones the home beach and bay draw, so the
 * exchange of the meshes cannot be seen. */
export class Coast {
    private beach?: BufferGeometry;
    private sea?: BufferGeometry;
    private swells?: Swell[];
    private readonly steps: Generator<void, void>;

    constructor(options: CoastOptions) {
        this.steps = this.build(options);
    }

    private *build({ ground, coarse }: CoastOptions) {
        const beach = (this.beach = yield* layOpenBeach({ ground, coarse }));
        const sea = (this.sea = yield* layOpenBay(coarse));
        this.swells = [
            yield* raiseBeach(beach, ground),
            yield* raiseBay(sea, coarse),
        ];
    }

    /** Works for up to this many milliseconds. */
    prepare(milliseconds: number) {
        const end = performance.now() + milliseconds;
        while (!this.swells && performance.now() < end) this.steps.next();
    }

    readShape() {
        while (!this.beach || !this.sea) this.steps.next();
        return { beach: this.beach, sea: this.sea };
    }

    /** Draws the coast this long after the purchase. */
    draw(seconds: number) {
        while (!this.swells) this.steps.next();
        for (const swell of this.swells) swell.draw(seconds);
    }

    dispose() {
        this.beach?.dispose();
        this.sea?.dispose();
    }
}
