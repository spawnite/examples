import { Vector3 } from "three";
import { createCarState } from "../../car/car";
import { sprungSpawnHeight } from "../../car/rideHeight";
import { placeAtRest } from "../../car/sprung";
import { readPrivateSeatSpot } from "../../lobby/lobby";
import { Side } from "../../rules/sides";
import type { Tuning } from "../../tuning/defaults";

/** Metres above the centre of a parked car, clear of its roof. */
export const plateHeight = 0.44;

/** The camera sees the two Blue seats closer together. Centre the
 * front label toward the nose and the rear one toward the tail so the
 * panels fit side by side without pushing a name up onto the rail. */
export function readPlateOffset(side: Side, seat: number) {
    const outward = side === Side.Orange ? -0.16 : 0.16;
    return seat === 0 ? -outward : outward;
}

/** Where a car at rest stands over the sand at `side`'s `seat`: its
 *  centre and its yaw, as the room parks one there. A bot's ghost and its
 *  plate stand on it. */
export function readRestCentre(
    tuning: Readonly<Tuning>,
    side: Side,
    seat: number,
) {
    const spot = readPrivateSeatSpot(side, seat);
    const state = createCarState(spot.yaw, {
        bars: tuning,
        at: new Vector3(spot.x, sprungSpawnHeight, spot.z),
    });
    placeAtRest(state, tuning);
    return { centre: state.centre, yaw: spot.yaw };
}
