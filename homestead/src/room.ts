import { defineRoom } from "@spawnite/engine/core";

//  Palia and Animal Crossing keep the home plot each player's own and meet
//  in a shared place. Here the farm plays alone on the page, and only the
//  town is a room: Play opens the farm, and the farm's signposts send the
//  player into a town by Play's own pick, a friend's first.
/** The game's room: the town, the one kind, which only the page's
 *  signposts open. */
export const room = defineRoom({
    play: "alone",
    kinds: { town: { label: "Town", maxPlayers: 30 } },
});
