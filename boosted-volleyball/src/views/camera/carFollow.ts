import type { World } from "@spawnite/engine/core";
import {
    MathUtils,
    type Quaternion,
    type QuaternionLike,
    type Vector3,
    type Vector3Like,
} from "three";
import { sprungBodyLift } from "../../car/rideHeight";
import { readCarCourt } from "../../car/court";
import { readRestTravel, readWheelTravel } from "../../car/sprung";

//  The sprung car's follow point, which the camera's boom pivots on: the
//  drawn body's centre, with only what the springs move eased in, so a
//  landing's springs show in the frame without shaking it while the car's
//  own travel, a fall or a climb up a wall, passes whole.

/** The springs' share the follow point has taken up, between frames:
 *  null before the first. */
export interface SpringFollow {
    eased: number | null;
}

//  Scratch, written in place on each read: one length per wheel.
const lengths = [0, 0, 0, 0];

/** How far the springs hold the car past its rest stance, m, where it is
 *  drawn: the mean of each spring's length less its length at the
 *  defaults' rest, full droop where its wheel meets nothing. 0 before any
 *  car has stepped. Pass the drawn place, which runs between two ticks:
 *  read at the tick's, a landing's springs would move ahead of the car. */
export function readSpringShare(
    world: World,
    car: { readonly centre: Vector3Like; readonly rotation: QuaternionLike },
) {
    const court = readCarCourt(world, car.centre.x);
    if (!court) return 0;
    readWheelTravel(car, court, lengths);
    const rest = readRestTravel();
    let sum = 0;
    for (let index = 0; index < lengths.length; index++)
        sum += (lengths[index] ?? 0) - (rest[index] ?? 0);
    return sum / lengths.length;
}

/** Writes into `out` the follow point of the sprung car whose centre of
 *  mass stands at `centre`, turned `attitude`, its springs at `share`: the
 *  body's centre, `sprungBodyLift` along the car's up, less the springs'
 *  travel the follow has not yet taken up, at `rate` a second. The gap stays within the
 *  springs' own range, so it never builds with the car's speed. */
export function followSprungBody(
    follow: SpringFollow,
    {
        centre,
        attitude,
        share,
        rate,
    }: {
        centre: Vector3Like;
        attitude: Readonly<Quaternion>;
        share: number;
        rate: number;
    },
    deltaSeconds: number,
    out: Vector3,
) {
    const eased =
        follow.eased === null
            ? share
            : MathUtils.damp(follow.eased, share, rate, deltaSeconds);
    follow.eased = eased;
    return out
        .set(0, sprungBodyLift + eased - share, 0)
        .applyQuaternion(attitude)
        .add(centre);
}
