import { Vector3 } from "three";

/** Where a lobby shot stands and looks: the home's stage, the private
 *  match's setup. */
export interface LobbyShot {
    eye: Vector3;
    target: Vector3;
}

/** A shot to write into. */
export function createLobbyShot(): LobbyShot {
    return { eye: new Vector3(), target: new Vector3() };
}
