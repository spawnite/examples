import { readInput, type Entity } from "@spawnite/engine/core";
import { driving } from "../car/inputs";

/** Whether the driver holds any of the car's inputs: a mode the page holds
 *  for a setting, such as the aerial safety, is no input. A flight course's
 *  clock and a drill's held shot start on it, as Rocket League starts a
 *  training shot on the player's first input. */
export function isDriving(car: Entity, isPressHeld = false) {
    const { inputs } = driving;
    return (
        readInput(car, inputs.throttle) !== 0 ||
        readInput(car, inputs.pitch) !== 0 ||
        readInput(car, inputs.stickPitch) !== 0 ||
        readInput(car, inputs.steer) !== 0 ||
        readInput(car, inputs.stickSteer) !== 0 ||
        readInput(car, inputs.boost) ||
        readInput(car, inputs.jump) ||
        (!isPressHeld &&
            (readInput(car, inputs.boostPress) ||
                readInput(car, inputs.jumpPress))) ||
        readInput(car, inputs.lift) ||
        readInput(car, inputs.slide) ||
        readInput(car, inputs.airRoll)
    );
}
