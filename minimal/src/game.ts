import { defineGame } from "@spawnite/engine/core";
import { cameras } from "@spawnite/engine/cameras";
import { characters } from "@spawnite/engine/characters";
import { behaviours } from "@spawnite/engine/behaviours";
import { registerMaps } from "@spawnite/engine";

//  Every map file under src/maps, each by its file name, for the page, the
//  room and spawnite simulate alike, which all load this module. `add_map`
//  writes a new map there.
registerMaps(import.meta.glob("./maps/*.json"));

/** The game, whose plugins the page and the room run: the character the
 *  player controls, the camera that follows it, and the engine's
 *  behaviours, such as Interact, Pickup and Trigger. */
export const game = defineGame({
    stylizedWater: true,
    name: "minimal",
    start: "play",
    plugins: [cameras(), characters(), behaviours()],
});
