import { plateau } from "../../land/layout";
import type { Point } from "../../views/woodwork";
import { marketSites, marketSpots, type MarketSpot } from "../layout";
import { MarketProduct } from "../market";
import { displayPlaces } from "./display";
import { productDisplays } from "../products";

export function standFoot([x, z]: MarketSpot): Point {
    return [x, plateau, z - 1];
}

export const ledge: Point = [
    marketSpots.till[0] - 1.15,
    plateau + 1.08,
    marketSpots.till[1] - 1,
];

export const coinScale = 0.68;
/** Coins on the tray are thick, so a good minute stands up tall. It stops at
 *  the chest, below the face of whoever serves. */
export const coinStretch = 1.45;
const coinRise = 0.16 * coinScale * coinStretch;
export const cashSlots: readonly Point[] = Array.from(
    { length: 36 },
    (_, index): Point => [
        ledge[0] + ((index % 3) - 1) * 0.46,
        ledge[1] + (Math.floor(index / 6) + 0.5) * coinRise,
        ledge[2] + (index % 6 < 3 ? -0.225 : 0.225),
    ],
);

interface SlotOptions {
    product: MarketProduct;
    capacity: number;
    index: number;
}

// Both the stock and the approaching goods use these fixed positions.
const slotsByProduct: Record<MarketProduct, Map<number, Point[]>> = {
    [MarketProduct.Orange]: new Map(),
    [MarketProduct.Lime]: new Map(),
    [MarketProduct.Bottle]: new Map(),
    [MarketProduct.Pop]: new Map(),
};
// Lift the ice clear of the snow so the wooden stick shows beneath it.
const popRise = 0.07;

export function displaySlot({ product, capacity, index }: SlotOptions): Point {
    const cache = slotsByProduct[product];
    // Stock above the new limit remains on display after a friend leaves.
    const places = Math.max(capacity, index + 1);
    let slots = cache.get(places);
    if (!slots) {
        const [x, y, z] = standFoot(marketSites[productDisplays[product].site]);
        const rise = product === MarketProduct.Pop ? popRise : 0;
        slots = displayPlaces(places).map(([across, height, depth]) => [
            x + across,
            y + height + rise,
            z + depth,
        ]);
        cache.set(places, slots);
    }
    return slots[index];
}
