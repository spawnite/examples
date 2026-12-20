import type { ArenaNumbers } from "./dimensions";

//  The shape of the land round the court, in numbers: where the waterline
//  runs, where the road runs, and how high the ground stands at a point.
//  Metres from the court's middle, x along it and z across, the sea at -z.
//  The shore's material reads the same lines, so they stay simple: a few
//  sines and smooth steps.

/** Which way along z the sea lies: -1, so orange looks out over it on its
 *  left and blue on its right. */
export const seaSide = -1;
/** The sea's surface, metres under the court's floor. */
export const seaLevel = -0.6;
/** Metres from the middle to the world's edge, inside the camera's far
 *  plane of 1,000 m. */
export const worldReach = 900;

/** How large the venue kit's pieces are drawn, against their size in its
 *  files: 1, the size of the things round a real beach, beside which the
 *  court's cars are small, as Rocket League's are. */
export const kitScale = 1;

/** How far the flat fairground reaches along the court and out to the
 *  land, metres, before the ground starts to rise. */
export const flatAlong = 125;
const flatLand = 125;
/** The coaster's own flat ground: its middle, its half length along the
 *  court, its half depth, and how far the hills take to rise round it. */
export const coasterGround = { x: 104, z: 114, along: 122, deep: 32, rise: 60 };
/** The beach's slope, under the water too, and how far inland of the
 *  waterline it meets the flat ground. */
export const beachSlope = 0.2;
/** Distance from the waterline to the level sand, in meters. */
export const beachRun = 3;
/** High-water mark in metres inland, clear of every parking slot. */
export const maxDampReach = 2.62;
/** The deepest the sea's floor goes, metres under the court's floor. */
const seaFloor = -12;

/** The waterline's own numbers: how far out it runs past the court, three
 *  swings along it, and the headland that closes the bay past each
 *  end, how far out it reaches and between which x it grows. */
export const waterline = {
    out: 47,
    swings: [
        { size: 0.83, rate: 0.14, phase: 0.07 },
        { size: 2.4, rate: 0.031, phase: 0.6 },
        { size: 5, rate: 0.0113, phase: 1.9 },
    ],
    headlands: [
        { side: 1, reach: 150, from: 190, to: 430 },
        // Carry the dry bank under the outer track and the windrows
        // beside it without moving the slope below the lookout.
        { side: -1, reach: 0.61, from: 43, to: 50 },
        { side: -1, reach: 250, from: 200, to: 520 },
    ],
} as const;

// The home sky is a plane in front of the car. Keep the same projection
// on the coat. Only the high clouds drift, so bake their middle position.
export const bayPlane = {
    x: 318,
    height: 374 / 2.06,
    origin: -293.5,
    scale: 0.88 / 525,
    offset: 0.11,
};

/** Center of the level pier deck. The home sea measures its shade
 * along the same bearing as the boardwalk, in degrees from +x. */
export const pierDeck = { x: 159, z: -132, turn: 64 } as const;

/** The rock the lighthouse stands on, out in the bay. */
export const islet = { x: -104, z: -79, radius: 28, height: 7 };

/** The mountains round the bay, each a piece of the kit by its place, its turn
 *  in degrees and its size. Each range is shaped for one end of the court, and
 *  both stand again farther off, behind the other. */
export const ranges = [
    { piece: "range-bluff", x: 448, z: 0, turn: 0, scale: 1 },
    { piece: "range-cape", x: -446, z: 0, turn: 180, scale: 1 },
    { piece: "range-cape", x: 590, z: 200, turn: -12, scale: 1.12 },
    { piece: "range-bluff", x: -590, z: 210, turn: 192, scale: 1.05 },
] as const;

/** The coast road's own numbers: how far inland it runs past the court, half
 *  its width, and the bend toward the sea past each end. */
export const road = { out: 66, halfWidth: 4.2, bend: 90, from: 140, to: 520 };

export function ease(from: number, to: number, value: number) {
    const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
    return t * t * (3 - 2 * t);
}

/** Metres out on the sea side the waterline stands at `x`. A wider court
 *  pushes the whole line out. */
export function measureWaterline({ width }: ArenaNumbers, x: number) {
    let out = Math.max(waterline.out, width / 2 + 15);
    for (const { size, rate, phase } of waterline.swings)
        out += Math.sin(x * rate + phase) * size;
    for (const { side, reach, from, to } of waterline.headlands)
        out += reach * ease(from, to, x * side);
    return out;
}

/** The kit and the water use the same moorings, even on a wide court. */
export const dinghyTravel = 6;
/** Half length and beam at the waterline in metres. The sides taper
 * toward the bow at +x and finish at a flat stern. */
export const dinghyHull = { halfLength: 4, halfWidth: 1.06, taper: 0.28 };
export const dinghies = [
    // Beyond the flight gates, clear of the pier and the two serve views.
    { x: 116, offshore: 206, size: 1.24, accent: "#f55c24" },
    { x: -184, offshore: 606, size: 1.1, accent: "#32cde2" },
].map(({ x, offshore, size, accent }) => ({
    x,
    size,
    accent,
    readZ: (numbers: ArenaNumbers) => -measureWaterline(numbers, x) - offshore,
}));

export function readDinghies(numbers: ArenaNumbers) {
    return dinghies.map(({ x, readZ, size, accent }) => ({
        x,
        z: readZ(numbers),
        size,
        accent,
    }));
}

export const moorings = {
    sloop: { x: 158, z: -51 },
    launch: { x: 37, z: -79 },
};

/** Where the coast road's middle runs at `x`, along z. */
export function measureRoad(x: number) {
    return road.out - road.bend * ease(road.from, road.to, Math.abs(x));
}

/** A pseudo-random number from 0 to 1 for two numbers, the same every run. */
export function hashPair(a: number, b: number) {
    const h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return h - Math.floor(h);
}

/** A smooth pseudo-random field in 0..1, the same every run. */
export function sampleNoise(x: number, z: number) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const hash = (a: number, b: number) => {
        const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
        return h - Math.floor(h);
    };
    const bend = (t: number) => t * t * (3 - 2 * t);
    const top = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * bend(fx);
    const bottom =
        hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * bend(fx);
    return top + (bottom - top) * bend(fz);
}

/** How high the lighthouse's rock reaches at a point, far under the sea away
 *  from it. */
export function measureIslet(x: number, z: number) {
    const away = Math.hypot(x - islet.x, z - islet.z) / islet.radius;
    return islet.height - (islet.height + 12) * ease(0.35, 1, away);
}

/** The ground's height at a point: flat under the court and the fair,
 *  rising through low dunes into hills that stand highest inland and
 *  lowest past the ends, and falling to the sea. */
export function measureGround(numbers: ArenaNumbers, x: number, z: number) {
    const inland = measureWaterline(numbers, x) - z * seaSide;
    const beach = Math.max((inland - beachRun) * beachSlope, seaFloor);
    if (beach < 0) {
        return Math.max(beach, measureIslet(x, z));
    }
    const past = Math.max(
        Math.abs(x) - Math.max(flatAlong, numbers.length / 2 + 40),
        z - Math.max(flatLand, numbers.width / 2 + 40),
        0,
    );
    if (past === 0) return 0;
    const bearing = Math.atan2(z, Math.abs(x));
    //  1 straight inland, less past the ends, least on the headlands.
    const share = 0.34 + 0.66 * ease(0.05, 1.1, bearing);
    const broad = sampleNoise(x * 0.0052 + 3, z * 0.0052 + 9);
    const fine = sampleNoise(x * 0.017 + 11, z * 0.017);
    const height =
        ease(0, 90, past) * (2 + fine * 7) +
        ease(30, 330, past) * (34 + broad * 70 + fine * 8) * share +
        ease(330, 800, past) * (25 + broad * 110) * share;
    //  The road keeps a gentle valley, and the ground comes down to the
    //  beach.
    const fromRoad = Math.abs(z - measureRoad(x)) - road.halfWidth;
    const offCoaster = Math.hypot(
        Math.max(Math.abs(x - coasterGround.x) - coasterGround.along, 0),
        Math.max(Math.abs(z - coasterGround.z) - coasterGround.deep, 0),
    );
    const level = ease(0, coasterGround.rise, offCoaster);
    return (
        height *
        level *
        (0.1 + 0.9 * ease(4, 60, fromRoad)) *
        ease(2, 70, inland)
    );
}
