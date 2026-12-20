import { readPlayers, type Entity, type World } from "@spawnite/engine/core";

// ponytail: one player a land today, so the world's first player is the
// land's; a shared world needs its rule, the land's owner or a split.
/** The land's player, whose wallet the villagers' sales pay with no press,
 *  or undefined in a world with none. */
export const findLandPlayer = (world: World): Entity | undefined =>
    readPlayers(world)[0];
