import { MarketSite } from "./market";

export const buyRadius = 0.9;
export const paymentMargin = 0.06;
export const orangeApproachZ = -7.29;
export const popApproachZ = -5.38;
export const workRadius = 1;
/** The starting pile answers past the edge of the ring drawn round it. */
export const pileRadius = 1.5;
/** Coins on the checkout come to anyone this close to its counter. */
const collectReach = 1.7;
export type MarketSpot = readonly [x: number, z: number];
export const counterSize = { width: 4.04, depth: 1.04 };
export const cashierOffset: MarketSpot = [0.68, -0.41];

/** Ground points for the character's feet. The press sits beyond the line
 * between the two trays so a player can cross it in one movement. */
export const marketSpots = {
    spawn: [-13.5, 1],
    pile: [-12, -1],
    till: [-10, -3.6],
    shelf: [-15.5, -1.1],
    tree: [-21, 4.5],
    secondTree: [-17, 4.5],
    cashier: [-6.7, 1.4],
    rack: [-8.3, -0.5],
    press: [-8.7, 4.5],
    hopper: [-10, 4.5],
    spout: [-7.4, 4.5],
    pressBody: [-8.7, 5.9],
    compost: [-21.4, 1.5],
    basket: [-13.4, 4.5],
    runner: [-18.4, -0.9],
    shore: [-6.5, -2.15],
    popCase: [-21, -1.4],
    freezer: [-24, 1.7],
    freezerIn: [-24, 3],
    freezerOut: [-24, 0.4],
    freezerBody: [-25.2, 1.7],
    orangeBin: [0, -1.5],
    orangeTree: [-1, 5.8],
    picker: [-18.5, 1.6],
    secondOrangeTree: [3, 5.8],
    thirdOrangeTree: [7, 5.8],
    secondRunner: [2.5, -0.7],
    jetty: [-14.2, -4.1],
    ferry: [-14.2, -13.5],
} as const satisfies Record<string, MarketSpot>;

/** The hull sits alongside the ferry landing. */
export const ferryHull: MarketSpot = [
    marketSpots.ferry[0] + 2.46,
    marketSpots.ferry[1] + 0.85,
];
export const ferryRollSpeed = 1.75;

/** Whether a player stands near enough to collect the coins on the checkout.
 * The coins lie at the counter's west end, so the whole counter counts, the
 * same from every side. */
export function isBesideCounter({ x, z }: { x: number; z: number }) {
    const [left, top] = marketSpots.till;
    return (
        Math.hypot(
            Math.max(0, Math.abs(x - left) - counterSize.width / 2),
            Math.max(0, Math.abs(z - (top - 1)) - counterSize.depth / 2),
        ) <= collectReach
    );
}

/** A player's boat beside the ferry, small enough that its hull shows from
 * the checkout on a sideways phone. */
export const boatScale = 0.75;

/** Where each player's own boat lies, broadside to the camera. The first two
 * are drawn up at the water's edge west of the pier, where no awning hides
 * them. The rest float as close to the beach as the hull allows, with the
 * shore for sale in place too, most of them east of the pier. */
const boatRow: readonly MarketSpot[] = [
    [-18.3, -9.3],
    [-21.8, -9.8],
    [-5.1, -10.9],
    [-8.7, -10.7],
    [-1.5, -11.2],
    [-25.3, -11.5],
    [2.1, -11.4],
    [5.7, -11.6],
];

/** The berth of the player at `index`. Past the first row, boats lie
 * further out. */
export function readBoatBerth(index: number): MarketSpot {
    const [x, z] = boatRow[index % boatRow.length];
    return [x, z - 3.2 * Math.floor(index / boatRow.length)];
}

export const marketSites: Record<MarketSite, MarketSpot> = {
    [MarketSite.Till]: marketSpots.till,
    [MarketSite.Shelf]: marketSpots.shelf,
    [MarketSite.Tree]: marketSpots.tree,
    [MarketSite.SecondTree]: marketSpots.secondTree,
    [MarketSite.Cashier]: marketSpots.cashier,
    [MarketSite.Rack]: marketSpots.rack,
    [MarketSite.Press]: marketSpots.press,
    [MarketSite.Basket]: marketSpots.basket,
    [MarketSite.Runner]: marketSpots.runner,
    [MarketSite.Shore]: marketSpots.shore,
    [MarketSite.PopCase]: marketSpots.popCase,
    [MarketSite.Freezer]: marketSpots.freezer,
    [MarketSite.OrangeBin]: marketSpots.orangeBin,
    [MarketSite.OrangeTree]: marketSpots.orangeTree,
    [MarketSite.Picker]: marketSpots.picker,
    [MarketSite.SecondOrangeTree]: marketSpots.secondOrangeTree,
    [MarketSite.ThirdOrangeTree]: marketSpots.thirdOrangeTree,
    [MarketSite.SecondRunner]: marketSpots.secondRunner,
};
