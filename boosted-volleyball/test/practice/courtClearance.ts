import { flight, measureLength } from "@spawnite/engine/core";
import { Quaternion, Vector3, type Vector3Like } from "three";
import {
    buildArena,
    readArenaFlight,
    type ArenaNumbers,
} from "../../src/arena/dimensions";

//  An oracle for a held ball's place, independent of the fits it checks:
//  the distance from a point to the nearest box the ball bounces off, read
//  from the court's own built boxes.

const turn = new Quaternion();
const local = new Vector3();

/** Metres from `at` to the nearest box the ball bounces off on `court`,
 *  the net wall, the walls, the roof, the top edges and the corner walls
 *  among them, on a flat court as on a curved one. */
export function measureClearance(court: ArenaNumbers, at: Vector3Like) {
    const { bounceOff } = flight(readArenaFlight(buildArena(court)));
    let nearest = Infinity;
    for (const { position, halfSize, rotation } of bounceOff) {
        const [qx, qy, qz, qw] = rotation;
        const [px, py, pz] = position;
        const [hx, hy, hz] = halfSize;
        turn.set(qx, qy, qz, qw).normalize().invert();
        local.set(at.x - px, at.y - py, at.z - pz).applyQuaternion(turn);
        nearest = Math.min(
            nearest,
            measureLength(
                Math.max(0, Math.abs(local.x) - hx),
                Math.max(0, Math.abs(local.y) - hy),
                Math.max(0, Math.abs(local.z) - hz),
            ),
        );
    }
    return nearest;
}
