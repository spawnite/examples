import { holdInput, stepSeconds } from "@spawnite/engine/core";
import { swordplay } from "../../src/combat/swordplay";

//  Apart from the fight's other steps, which open Gatewick, so a farm test
//  that swings the sword goes out with the game's template.

export const tick = 1 / 60;

/** One sword click aimed along world (x, z): the press on one step, the
 *  release on the next. */
export function click(
    game: Parameters<typeof stepSeconds>[0],
    aim: { x: number; z: number },
) {
    holdInput(game, swordplay.inputs.aim, { x: aim.x, y: -aim.z });
    holdInput(game, swordplay.inputs.attack, true);
    stepSeconds(game, tick);
    holdInput(game, swordplay.inputs.attack, false);
}
