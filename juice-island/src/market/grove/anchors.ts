import { plateau } from "../../land/layout";
import type { Point } from "../../views/woodwork";
import { marketSites, marketSpots } from "../layout";
import { MarketProduct, MarketSite, type MarketMove } from "../market";

export const compostAnchor: Point = [
    marketSpots.compost[0] - 1.26,
    plateau + 0.88,
    marketSpots.compost[1],
];

export function treeBase(site: MarketSite): Point {
    const [x, z] = marketSites[site];
    return [x, plateau, z + 1.2];
}

/** Where the last coin lands: the ground at the front of what `site`
 *  builds, or undefined for a hire or an upgrade, which raises nothing. */
export function findBuildFoot(site: MarketSite): Point | undefined {
    const [x, z] = marketSites[site];
    const { pressBody, freezerBody } = marketSpots;
    switch (site) {
        case MarketSite.Till:
        case MarketSite.Shelf:
        case MarketSite.Rack:
        case MarketSite.PopCase:
        case MarketSite.OrangeBin:
            return [x, plateau + 0.09, z - 0.35];
        case MarketSite.Tree:
        case MarketSite.SecondTree:
        case MarketSite.OrangeTree:
        case MarketSite.SecondOrangeTree:
        case MarketSite.ThirdOrangeTree:
            return [x, plateau + 0.09, z + 1.9];
        case MarketSite.Press:
            return [pressBody[0], plateau + 0.09, pressBody[1] + 0.9];
        case MarketSite.Freezer:
            return [freezerBody[0], plateau + 0.09, freezerBody[1] + 0.6];
        default:
            return undefined;
    }
}

// Alternate sides so the first pair still reads clearly from above.
const spots: Point[] = [
    [-1.06, 2.16, 1.99],
    [0.69, 2.6, 1.53],
    [0.73, 1.66, 2.34],
    [-0.35, 2.3, 2.14],
    [-0.71, 2.6, 1.55],
    [1.05, 2.14, 1.93],
    [-0.69, 1.65, 2.33],
    [0, 1.7, 2.4],
    [0, 2.73, 1.57],
    [0.35, 2.28, 2.08],
    [-1.32, 1.49, 2.36],
    [1.37, 1.49, 2.36],
    [-1.34, 2.79, 1.54],
    [1.34, 2.79, 1.54],
];
// On the leaves of the tall crown and its low bough.
const secondSpots: Point[] = [
    [-1.2, 1.87, 2.04],
    [0.62, 2.7, 1.88],
    [0.3, 1.73, 2.28],
    [-0.1, 2.13, 1.97],
    [1.02, 2.37, 2.05],
    [-0.72, 1.8, 2.08],
    [-0.6, 2.46, 2.08],
    [-0.42, 2.67, 1.59],
    [0.84, 1.79, 2.23],
    [0.4, 2.22, 2.08],
    [-0.22, 1.83, 2.37],
    [0.05, 2.78, 2.05],
    [-1.02, 1.47, 2.28],
    [0.28, 2.9, 1.53],
];

export function fruitSpots(second: boolean) {
    return second ? secondSpots : spots;
}

export function fruitAnchor(site: MarketSite, index: number): Point {
    const [x, y, z] = treeBase(site);
    const [across, up, along] = fruitSpots(site === MarketSite.SecondTree)[
        index
    ];
    return [x + across, y + up, z + along];
}

export function hopperAnchor(index: number): Point {
    return [
        marketSpots.hopper[0] - 0.14 + ((index % 3) - 1) * 0.42,
        plateau + 1.09 + Math.floor(index / 6) * 0.37,
        marketSpots.pressBody[1] +
            ((Math.floor(index / 3) % 2) - 0.5) * 0.42 +
            0.16,
    ];
}

// Centre the first bottle on the belt, clear of the nozzle's shadow.
const columns = [0.5, -0.5, 1.5, -1.5];
const rows = [0.18, -0.27, 0.63];

export function spoutAnchor(index: number): Point {
    return [
        marketSpots.spout[0] + 0.14 + columns[index % 4] * 0.34,
        plateau + 0.83,
        marketSpots.pressBody[1] + rows[Math.floor(index / 4)],
    ];
}

/** The freezer's middle, a little west of its working line. */
export const freezerAxis = -0.12;

export function freezerInAnchor(index: number): Point {
    return [
        marketSpots.freezerBody[0] + freezerAxis + [0, 0.42, -0.42][index % 3],
        plateau + 0.98 + Math.floor(index / 6) * 0.36,
        marketSpots.freezerIn[1] +
            0.12 +
            (Math.floor(index / 3) % 2 ? -0.21 : 0.2),
    ];
}

// A solo crew's four pops stand side by side. Three more fill the gaps
// behind them and the last three the gaps in front.
const popSpots = [
    [0.5, 0],
    [-0.5, 0],
    [1.5, 0],
    [-1.5, 0],
    [0, -0.34],
    [1, -0.34],
    [-1, -0.34],
    [0, 0.3],
    [1, 0.3],
    [-1, 0.3],
];

export function freezerOutAnchor(index: number): Point {
    const [across, along] = popSpots[index];
    return [
        marketSpots.freezerBody[0] + freezerAxis + across * 0.38,
        plateau + 1.53,
        marketSpots.freezerOut[1] + along,
    ];
}

export function trayAnchor(site: MarketSite, index: number): Point {
    const [x, y, z] = treeBase(site);
    return [
        x + 1.35 + (index % 2 ? 0.2 : -0.2),
        y + 0.46 + Math.floor(index / 4) * 0.35,
        z + 1.6 + (index % 4 < 2 ? 0.2 : -0.2),
    ];
}

export function pickupAnchor({ product, site, stockIndex, tray }: MarketMove) {
    if (tray) return trayAnchor(site, stockIndex);
    switch (product) {
        case MarketProduct.Lime:
        case MarketProduct.Orange:
            return fruitAnchor(site, stockIndex);
        case MarketProduct.Bottle:
            return spoutAnchor(stockIndex);
        case MarketProduct.Pop:
            return freezerOutAnchor(stockIndex);
    }
}
