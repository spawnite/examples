import { useWorld } from "@spawnite/engine";
import { readLocalCar } from "../car/car";
import { useSetPresses } from "../views/set/setPresses";
import { playSetPress, SetPressSound } from "./courtSounds";

/** Sounds each car's set press as the page hears it: the player's own at
 *  the press, another car's from that car. A correction of a press already
 *  heard sounds nothing more. */
export function SetPressSounds() {
    const world = useWorld();
    useSetPresses((press) => {
        if (press.kind !== "press") return;
        playSetPress(
            press.isSet ? SetPressSound.Took : SetPressSound.Empty,
            press.car,
            press.car === readLocalCar(world),
        );
    });
    return null;
}
