import { isPlayingAlone, type World } from "@spawnite/engine/core";

//  The game runs one composition in two places: the farm alone on the
//  page, and the town in a room. The town's room lists the farm's plugins,
//  since the page and the room compare theirs, and runs none of their
//  systems, so the farm's land never reaches the town.
//  ponytail: one gate per system; a plugin a kind leaves out, the engine's
//  "a room changes its scene", would lift it.
/** `run`, stepped only where the game plays alone. */
export const runAlone =
    <Step extends { world: World }>(run: (step: Step) => void) =>
    (step: Step) => {
        if (isPlayingAlone(step.world)) run(step);
    };
