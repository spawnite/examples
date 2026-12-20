import type { ArenaNumbers } from "../../arena/dimensions";
import {
    flatAlong,
    hashPair,
    measureGround,
    measureRoad,
    measureWaterline,
    sampleNoise,
    seaSide,
} from "../../arena/coast";
import { hillside, type VenuePlacement } from "./venueLayout";

//  What grows over the hills: small houses where the town is, trees between
//  them and past the ends, and the bare lights of the streets farther up.
//  Scattered by a seeded hash, the same on every page.

/** Whether a point is dry ground clear of the road and the fair. */
export function isOpen(
    numbers: ArenaNumbers,
    x: number,
    z: number,
    margin: number,
) {
    if (measureWaterline(numbers, x) - z * seaSide < 26) return false;
    if (Math.abs(z - measureRoad(x)) < 9 + margin) return false;
    const inFair = Math.abs(x) < flatAlong + 70 && z > 26 && z < 158;
    const atEnds = Math.abs(x) < 130 && Math.abs(z) < 62;
    return !inFair && !atEnds;
}

/** How much town stands at a point, 0 to 1: more inland, in patches. */
function measureTown(x: number, z: number) {
    return (
        sampleNoise(x * 0.011 + 40, z * 0.011) * 0.75 + (z > 100 ? 0.28 : 0.04)
    );
}

/** A plot on one of the hill town's streets: its middle, and the turn that
 *  has its front look down the slope. */
interface Plot {
    x: number;
    z: number;
    turn: number;
    order: number;
    street: number;
}

/** The hill town's streets: each follows the slope round the bay, a row of
 *  houses that touch after a row, and breaks off where the town thins out. */
function walkStreets(numbers: ArenaNumbers, visit: (plot: Plot) => void) {
    for (const [street, away] of hillside.streets.entries()) {
        const follow = (bearing: number) => {
            const out =
                away +
                Math.sin(bearing * 5 + street * 0.7) * 11 +
                Math.sin(bearing * 13 + street) * 4;
            return {
                x: Math.cos(bearing) * out * 1.25,
                z: Math.sin(bearing) * out,
            };
        };
        let bearing = Math.PI * 0.1;
        for (let order = 0; bearing < Math.PI * 0.9; order++) {
            const from = follow(bearing);
            let to = from;
            while (Math.hypot(to.x - from.x, to.z - from.z) < hillside.row) {
                bearing += 0.002;
                to = follow(bearing);
            }
            const x = (from.x + to.x) / 2;
            const z = (from.z + to.z) / 2;
            if (!isOpen(numbers, x, z, 8)) continue;
            //  Quarters several streets deep, with woods between them.
            if (sampleNoise(bearing * 6.4 + 1.5, street * 0.42) < 0.54)
                continue;
            visit({
                x,
                z,
                turn:
                    (Math.atan2(from.z - to.z, to.x - from.x) * 180) / Math.PI,
                order,
                street,
            });
        }
    }
}

/** The middle and the turn of each row of houses in the hill town. */
export function listRows(numbers: ArenaNumbers) {
    const rows: { x: number; z: number; turn: number }[] = [];
    walkStreets(numbers, ({ x, z, turn }) => rows.push({ x, z, turn }));
    return rows;
}

/** How high a grove or a pine stands: on the lowest ground under its trunks,
 *  which lean out of its middle, and a little in it, since the ground is drawn
 *  in broad triangles. */
export function measureRoots(numbers: ArenaNumbers, x: number, z: number) {
    const reach = 5;
    const around = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
        measureGround(
            numbers,
            x + Math.cos((i * Math.PI) / 4) * reach,
            z + Math.sin((i * Math.PI) / 4) * reach,
        ),
    );
    return Math.min(measureGround(numbers, x, z), ...around) - 0.3;
}

/** The houses and trees, each standing at its own ground's height. */
export function scatterHillside(numbers: ArenaNumbers, low: boolean) {
    const placed: (VenuePlacement & { y: number })[] = [];
    const rows = ["terrace-a", "terrace-b", "terrace-c"] as const;
    const farRows = [
        "terrace-a-low",
        "terrace-b-low",
        "terrace-c-low",
    ] as const;
    walkStreets(numbers, ({ x, z, turn, order, street }) => {
        const pick = pickRow(order, street);
        const isChapel = isChapelPlot(order, street);
        placed.push({
            piece: isChapel
                ? "chapel"
                : ((street < 3 ? rows : farRows)[pick] ?? "terrace-a-low"),
            x,
            z,
            //  Its wall steps down to the slope in front.
            y: seatTerrace(numbers, { x, z, turn }),
            turn,
            tint: [
                0.68 * hillside.fade[0] ** street,
                0.7 * hillside.fade[1] ** street,
                0.84 * hillside.fade[2] ** street,
            ],
        });
    });
    for (let i = 0; i < hillside.trees; i++) {
        const bearing = hashPair(i, 11) * Math.PI * 2;
        const away = 84 + 330 * hashPair(i, 12) ** 1.5;
        const x = Math.cos(bearing) * away * 1.2;
        const z = Math.sin(bearing) * away;
        if (!isOpen(numbers, x, z, 2)) continue;
        //  Farther out the hills are one pale shape, which a tree would hang over.
        if (Math.hypot(x, z) > hillside.treesTo) continue;
        if (sampleNoise(x * 0.02 + 70, z * 0.02) < 0.42) continue;
        if (placed.some((row) => Math.hypot(row.x - x, row.z - z) < 12))
            continue;
        if (low && i % 2) continue;
        //  Leaves show only on the near ones.
        const far = away > hillside.leaves;
        placed.push({
            piece:
                hashPair(i, 13) < 0.7
                    ? far
                        ? "grove-low"
                        : "grove"
                    : far
                      ? "pine-low"
                      : "pine",
            x,
            z,
            y: measureRoots(numbers, x, z),
            turn: hashPair(i, 14) * 360,
        });
    }
    return placed;
}

/** Which of the three terraces a plot holds. */
function pickRow(order: number, street: number) {
    return (order * 2 + street) % 3;
}

function isChapelPlot(order: number, street: number) {
    return hillside.chapels.some(
        ([at, along]) => at === street && along === order,
    );
}

/** The retaining wall extends 6 m below the street. On steep plots
 * leave a metre buried at the lowest corner for the coarse land mesh. */
function seatTerrace(
    numbers: ArenaNumbers,
    { x, z, turn }: Pick<Plot, "x" | "z" | "turn">,
) {
    const yaw = (turn * Math.PI) / 180;
    const right = Math.cos(yaw);
    const forward = Math.sin(yaw);
    let floor = measureGround(numbers, x, z) + 0.6;
    for (const along of [-12, 12])
        for (const across of [-6, 4])
            floor = Math.min(
                floor,
                5 +
                    measureGround(
                        numbers,
                        x + right * along + forward * across,
                        z - forward * along + right * across,
                    ),
            );
    return floor;
}

/** A light the town lays with no piece of the kit round it: where it
 *  stands and its light. */
export interface TownLight {
    x: number;
    y: number;
    z: number;
    color: readonly [number, number, number];
}

/** One amber light far off, `pale` from 0 to 1 toward white. */
function readTownLight(
    x: number,
    y: number,
    z: number,
    bright: number,
    pale: number,
): TownLight {
    return {
        x,
        y,
        z,
        color: [
            bright,
            bright * (0.48 + pale * 0.14),
            bright * (0.2 + pale * 0.1),
        ],
    };
}

/** The farther town's lights: the coast road's lamps and the hill town's
 *  street lamps and the lights on the higher slopes. Only the road
 *  lamps come on before dark. */
export function scatterLights(
    numbers: ArenaNumbers,
    sunlit: boolean,
): {
    lamps: TownLight[];
    far: TownLight[];
} {
    const lights: TownLight[] = [];
    //  A lamp every 26 m along the coast road, past both ends.
    for (let step = 5; step < 22; step++)
        for (const side of [-1, 1]) {
            const x = side * step * 26;
            const z = measureRoad(x) + 6;
            lights.push({
                x,
                y: measureGround(numbers, x, z) + 6,
                z,
                color: [0.6, 0.33, 0.13],
            });
        }
    if (sunlit) return { lamps: lights, far: [] };
    //  And the hill town's own street lamps, along the foot of each row.
    walkStreets(numbers, ({ x, z, turn, order, street }) => {
        const yaw = (turn * Math.PI) / 180;
        for (const side of [order % 2 ? -6 : 6]) {
            const lampX = x + Math.cos(yaw) * side + Math.sin(yaw) * 6.5;
            const lampZ = z - Math.sin(yaw) * side + Math.cos(yaw) * 6.5;
            lights.push(
                readTownLight(
                    lampX,
                    measureGround(numbers, lampX, lampZ) + 4,
                    lampZ,
                    1.1,
                    hashPair(order + side, street + 5),
                ),
            );
        }
    });
    const far: TownLight[] = [];
    for (let i = 0; i < hillside.lights * 3; i++) {
        if (far.length >= hillside.lights) break;
        const bearing = hashPair(i, 21) * Math.PI * 2;
        const away = 300 + 470 * hashPair(i, 22);
        const x = Math.cos(bearing) * away;
        const z = Math.sin(bearing) * away;
        if (!isOpen(numbers, x, z, 0) || measureTown(x, z) < 0.5) continue;
        const bright = 0.35 + hashPair(i, 23) * 0.5;
        far.push(
            readTownLight(
                x,
                measureGround(numbers, x, z) + 3,
                z,
                bright,
                hashPair(i, 24),
            ),
        );
    }
    return { lamps: lights, far };
}
