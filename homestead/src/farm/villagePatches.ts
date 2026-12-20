import type { Position } from "@spawnite/engine";
import { villagePlaces } from "../maps/villagePlaces";
import { patchPrices } from "./plot";
import { woodlotPosition } from "./woodlot";

/** A place as the land save keys it: its middle's x and z, to the
 *  centimetre. */
export const readPlaceKey = (x: number, z: number) =>
    `${x.toFixed(2)},${z.toFixed(2)}`;

/** One of the village's locked plots: its name, its middle and the coins
 *  its sign asks. */
export interface VillagePatch {
    name: string;
    position: Position;
    price: number;
}

/** The woodlot's name among the village's locked plots: it opens into
 *  spots, not a plot. */
export const woodlotName = "woodlot";

/** The village's locked plots, the woodlot among them, each gated east
 *  onto the lane, at their places in `villagePlaces`. */
export const villagePatches: readonly VillagePatch[] = [
    { name: "stony", position: villagePlaces.stony, price: patchPrices.stony },
    { name: "woods", position: villagePlaces.woods, price: patchPrices.woods },
    {
        name: woodlotName,
        position: woodlotPosition,
        price: patchPrices.woodlot,
    },
];

/** The price of the cheapest village plot, the woodlot aside, whose
 *  place `open` does not name, as the village's saved land keeps its
 *  opened plots, or null where every one stands open. */
export function findNextVillagePrice(open: readonly string[]) {
    let cheapest: number | null = null;
    for (const { name, position, price } of villagePatches) {
        if (name === woodlotName) continue;
        if (open.includes(readPlaceKey(position[0], position[2]))) continue;
        if (cheapest === null || price < cheapest) cheapest = price;
    }
    return cheapest;
}
