import {
    PlayerTrait,
    readPlayerId,
    readPlayers,
    readTrait,
    type PlayerId,
    type World,
} from "@spawnite/engine";
import { readCrewColour } from "../../hud/crew";

/** The blue of the shirt and the hat band in the player's own file. */
export const azure = "#2f8ff0";

// In the order the seats take them. The first five read apart on a shirt
// 40 pixels tall, and the last two are each close to one of those. The pink
// and the violet are left to the outfits that sell them.
export const playerColours = [
    azure,
    "#e8322a",
    "#ffc60a",
    "#12823f",
    "#2c2f86",
    "#ff8a1f",
    "#0fb9b1",
] as const;
export type PlayerColour = (typeof playerColours)[number];

/** The colour of a player's shirt, hat, ring, plate and payment. A seat is
 *  its player's until they leave, so nobody changes colour as others come
 *  and go. Alone, a player keeps the hat their id has always given them. */
export function readMarketColour(world: World, playerId: PlayerId) {
    const players = readPlayers(world);
    const player = players.find((other) => readPlayerId(other) === playerId);
    const seat = player && readTrait(player, PlayerTrait)?.seat;
    if (players.length < 2 || seat === undefined)
        return readCrewColour(playerId);
    return playerColours[seat % playerColours.length];
}
