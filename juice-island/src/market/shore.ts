import type { IslandGround } from "../views/islandGround";
import {
    createShoreReader,
    readShoreProfile,
    seaReach,
    type ShoreLoop,
} from "../land/shores";
import {
    marketSpots,
    orangeApproachZ,
    popApproachZ,
    type MarketSpot,
} from "./layout";
import { findOffer, isBuilt, MarketSite, type Market } from "./market";

/** The market's first shore. The meadow and the south beach run on past
 * the bottom of the screen, so the land reads larger than one view of it. */
export const homeShore: ShoreLoop = [
    [-31, -9.6],
    [-17, -9.2],
    [-8, -9],
    [-2.5, -6],
    [1.6, -0.5],
    [3.6, 7],
    [1.5, 13.2],
    [-7, 15],
    [-15, 14.4],
    [-26, 14.8],
    [-35.5, 10.5],
    [-37, 0],
];

/** Home after the east shore purchase. The west and the landing keep the
 * first shore's points, so the jetty and the grove stay where they were. */
export const eastShore: ShoreLoop = [
    ...homeShore.slice(0, 3),
    [1, -10],
    [12, -10.4],
    [18.4, -7],
    [20.5, 3],
    [18.5, 11.5],
    [10, 15],
    [1, 15.4],
    ...homeShore.slice(-5),
];

export enum ShoreStage {
    Home = "home",
    /** The price is showing, so the new coast is made ready between frames. */
    Offered = "offered",
    Open = "open",
}

export function readShoreStage(market: Market | undefined) {
    if (!market) return ShoreStage.Home;
    if (isBuilt(market, MarketSite.Shore)) return ShoreStage.Open;
    return findOffer(market)?.site === MarketSite.Shore
        ? ShoreStage.Offered
        : ShoreStage.Home;
}

const readHomeDistance = createShoreReader(homeShore);
const readEastDistance = createShoreReader(eastShore);

type Grid = Pick<IslandGround, "size" | "cell">;
type ReadHeight = (x: number, z: number) => number;

const xs = eastShore.map(([x]) => x);
const zs = eastShore.map(([, z]) => z);
// The curve swings up to half a metre past the points it runs through.
const reach = seaReach + 0.5;
const west = Math.min(...xs) - reach;
const east = Math.max(...xs) + reach;
const north = Math.min(...zs) - reach;
const south = Math.max(...zs) + reach;

interface ShoreHeights {
    home: Float64Array;
    /** Home and the east shore together. */
    market: Float64Array;
}

let shoreHeights: ShoreHeights | undefined;

/** The highest ground each grid point may have, before the purchase and
 * after it. One pass measures both, so the later shore adds little to a
 * page's start. */
function layShores({ size, cell }: Grid): ShoreHeights {
    if (shoreHeights) return shoreHeights;
    const samples = size / cell + 1;
    const deep = readShoreProfile(-seaReach);
    const home = new Float64Array(samples * samples).fill(deep);
    const market = home.slice();
    for (let row = 0; row < samples; row++) {
        const z = row * cell - size / 2;
        if (z <= north || z >= south) continue;
        for (let column = 0; column < samples; column++) {
            const x = column * cell - size / 2;
            if (x <= west || x >= east) continue;
            const index = row * samples + column;
            const distance = readHomeDistance(x, z);
            home[index] = readShoreProfile(distance);
            market[index] = readShoreProfile(
                Math.max(distance, readEastDistance(x, z)),
            );
        }
    }
    return (shoreHeights = { home, market });
}

let marketHeights: ReadHeight | undefined;

/** The ground under the market, on the room and every page from the first
 * visit. It already holds the east shore, out beyond the fence and below
 * the painted sea, so the purchase moves a few walls and rebuilds no
 * ground on either side. */
export function readMarketHeights({ size, cell }: Grid): ReadHeight {
    if (marketHeights) return marketHeights;
    const samples = size / cell + 1;
    const { market } = layShores({ size, cell });
    // Keep one function. A new one would rebuild the whole ground.
    return (marketHeights = (x, z) =>
        market[
            Math.round((z + size / 2) / cell) * samples +
                Math.round((x + size / 2) / cell)
        ]);
}

const homeGrounds = new WeakMap<IslandGround, IslandGround>();

/** The first shore as the pages draw it until the purchase. */
export function readHomeGround(ground: IslandGround): IslandGround {
    const held = homeGrounds.get(ground);
    if (held) return held;
    const { size, cell } = ground;
    const samples = size / cell + 1;
    const { home: heights } = layShores(ground);
    const readCorner = (column: number, row: number) =>
        Math.min(
            heights[row * samples + column],
            ground.readHeightAt({
                x: column * cell - size / 2,
                z: row * cell - size / 2,
            }),
        );
    const home: IslandGround = {
        ...ground,
        // Split each cell along the same diagonal as the engine's ground.
        readHeightAt({ x, z }) {
            const across = (x + size / 2) / cell;
            const down = (z + size / 2) / cell;
            const column = Math.floor(across);
            const row = Math.floor(down);
            const u = across - column;
            const v = down - row;
            const far = u + v > 1 ? 1 : 0;
            const corner = readCorner(column + far, row + far);
            const left = readCorner(column, row + 1);
            const right = readCorner(column + 1, row);
            return far
                ? corner +
                      (left - corner) * (1 - u) +
                      (right - corner) * (1 - v)
                : corner + (left - corner) * v + (right - corner) * u;
        },
    };
    homeGrounds.set(ground, home);
    return home;
}

/** A wall's middle and its full size, seen from above. */
export type Wall = readonly [
    x: number,
    z: number,
    width: number,
    depth: number,
];

/** Four edges leave room to cross between the trays and the two trees. */
export const homeWalls: readonly Wall[] = [
    [-22.75, 0.35, 1, 11.5],
    [-5.5, 0.35, 1, 11.5],
    [-14.125, -4.9, 16.25, 1],
    [-14.125, 5.6, 16.25, 1],
];

/** The ground open to players after the purchase. The east half is deeper,
 * for a row of trees to the south and a second register to the north. */
export const openGround = {
    west: -24.6,
    middle: -4.4,
    east: 12.4,
    home: { north: -4.4, south: 5.1 },
    shore: { north: -5.6, south: 6.6 },
};

const { home, shore } = openGround;
export const openWalls: readonly Wall[] = [
    [openGround.west - 0.5, 0.35, 1, 11.5],
    [-14.75, home.north - 0.5, 20.7, 1],
    [-14.75, home.south + 0.5, 20.7, 1],
    [openGround.middle - 0.5, -5.5, 1, 2.2],
    [openGround.middle - 0.5, 6.35, 1, 2.5],
    [3.75, shore.north - 0.5, 16.3, 1],
    [3.75, shore.south + 0.5, 16.3, 1],
    [openGround.east + 0.5, 0.5, 1, 14.2],
];

/** Whether a footprint reaches ground a player can stand on, or the row
 * of machines and the shoppers behind the ice pop case and orange bin. */
export function reachesOpenGround([x, z]: MarketSpot, radius: number) {
    const { west: left, middle, east: right } = openGround;
    const isIn = (minX: number, maxX: number, minZ: number, maxZ: number) =>
        x + radius > minX &&
        x - radius < maxX &&
        z + radius > minZ &&
        z - radius < maxZ;
    return (
        isIn(left, middle, home.north, home.south) ||
        isIn(middle, right, shore.north, shore.south) ||
        isIn(
            marketSpots.popCase[0] - 0.3,
            marketSpots.jetty[0],
            popApproachZ - 0.3,
            home.north,
        ) ||
        isIn(
            marketSpots.jetty[0],
            marketSpots.orangeBin[0] + 0.3,
            orangeApproachZ - 0.3,
            orangeApproachZ + 0.3,
        ) ||
        isIn(-26.4, left, -1.1, 4.5)
    );
}

/** How long one patch of coast takes to rise as the wave reaches it, and
 * the wave's own time from the price to the far point. */
export const riseSeconds = 0.8;
export const waveSeconds = 1.35;
export const wetSeconds = 1.5;
export const revealSeconds = waveSeconds + riseSeconds + wetSeconds;
const waveReach = 25;

/** Seconds until the wave from the price reaches a point. */
export function readWaveDelay(x: number, z: number) {
    const [fromX, fromZ] = marketSpots.shore;
    const share = Math.min(1, Math.hypot(x - fromX, z - fromZ) / waveReach);
    return share * waveSeconds;
}
