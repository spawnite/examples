import { gameMap } from "../lantern/valley";
import { ForestEdge } from "./ForestEdge";
import { Valley } from "./Valley";

//  The room's own scene, which package.json's `spawnite.room` names: it
//  steps the map the rules read, the valley, or the forest edge where
//  `SCENE_GAME_MAP` names it, so one setting switches a room's map without
//  naming another file. A room and `spawnite play bench` load this file
//  alone, so it exports the game's plugins, what it sells and the bench's
//  bots.
export { game } from "../game";
export { bot, timeline } from "../night/bench";
export { products } from "../products";

/** The scene of the map the rules read: the same component the page opens
 *  as the game's start, so the room and the page mount alike. */
export const GameMap = gameMap === "valley" ? Valley : ForestEdge;
