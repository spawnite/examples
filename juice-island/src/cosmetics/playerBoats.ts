import {
    readEquippedProduct,
    readPlayerId,
    readPlayers,
    type PlayerId,
    type ProductKeyInSlot,
    type World,
} from "@spawnite/engine/core";
import { boatSlot } from "../products";

//  Each player's own boat, a product in the `boat` slot, lies at anchor
//  west of the dock while its player is on the island, the trading boat's
//  berth and its way in lying east of it. It is a look alone: nothing
//  boards it, loads it or taps it, and it goes with its player, since the
//  room reads no absent player's products.

/** A product the boat slot holds. */
export type BoatProduct = ProductKeyInSlot<typeof boatSlot>;

/** Each boat's model, by its product key. */
export const boatModels: Record<BoatProduct, string> = {
    sunsetSkiff: "sunset-skiff",
};

/** The anchorage, in the bay west of the dock and south of the beach
 *  pavilion, 1.2 to 1.6 m deep: boats to a row, the first boat's place
 *  beside the dock, and the metres west to the next boat and out to sea
 *  to the next row. */
const boatsToRow = 4;
const firstAnchor: [x: number, z: number] = [-2, 34];
const boatSpacing = 4;
const rowSpacing = 4.5;

/** Where the boat at `index` of the anchorage lies, x then z. Two rows
 *  hold as many boats as a room holds players. */
export function readBoatAnchor(index: number): [x: number, z: number] {
    return [
        firstAnchor[0] - (index % boatsToRow) * boatSpacing,
        firstAnchor[1] + Math.floor(index / boatsToRow) * rowSpacing,
    ];
}

/** A player's boat at anchor. */
export interface PlayerBoat {
    playerId: PlayerId;
    /** Its place in the anchorage, from 0. */
    anchor: number;
    model: string;
    x: number;
    z: number;
}

/** The boats at anchor: one for each player on the island whose boat slot
 *  holds a boat the player owns, as the room streams it to every page.
 *  Each player keeps the anchor of their place among the island's
 *  players by id, which every page orders alike. */
export function listPlayerBoats(world: World): PlayerBoat[] {
    //  ponytail: a player's anchor moves when a player with a lower id
    //  joins or leaves; a saved anchor per player would hold it still.
    return readPlayers(world)
        .map((player) => ({ player, playerId: readPlayerId(player) }))
        .sort((first, second) => (first.playerId < second.playerId ? -1 : 1))
        .flatMap(({ player, playerId }, index) => {
            const boat = readEquippedProduct(world, player, boatSlot);
            if (boat === null || !Object.hasOwn(boatModels, boat)) return [];
            const [x, z] = readBoatAnchor(index);
            return [{ playerId, anchor: index, model: boatModels[boat], x, z }];
        });
}
