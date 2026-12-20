import { measureLength } from "@spawnite/engine/core";
import {
    Quaternion,
    Vector3,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import type { Tuning } from "../tuning/defaults";
import { readCarBox } from "./contact";

/** The upper half of an ellipsoid, in meters to the ball center. */
export interface SetDome {
    radius: number;
    height: number;
}

/** The height factor stretches only the room above a ball resting on the roof. */
export function readSetDome(
    reach: number,
    tuning: Readonly<Tuning>,
    ballRadius = tuning.ballRadius,
): SetDome {
    return {
        radius: ballRadius + reach,
        height: ballRadius + reach * tuning.setHeightFactor,
    };
}

/** The shell a ball's surface touches as its center enters `dome`: one ball
 *  radius inside it. Exact at the side and the crown. Between them a touching
 *  ball can be up to 1.2 cm outside the dome at the default tuning, more for
 *  a taller dome: 11 cm at a height factor of 3. */
export function readSetShell(dome: SetDome, ballRadius: number): SetDome {
    return {
        radius: dome.radius - ballRadius,
        height: dome.height - ballRadius,
    };
}

/** The share of its size, up to 1, that `shell` stands at with a ball of
 *  `ballRadius` touching it, the ball's center `across` and `above` from the
 *  base. The shell stands on the base, so a ball under it can meet only its
 *  foot. */
export function readShellFit(
    across: number,
    above: number,
    ballRadius: number,
    shell: SetDome,
) {
    if (above <= -ballRadius) return 1;
    const isClear = (share: number) =>
        above < 0
            ? measureLength(across - shell.radius * share, above) >= ballRadius
            : measureDomeShare(across, above, {
                  radius: shell.radius * share + ballRadius,
                  height: shell.height * share + ballRadius,
              }) >= 1;
    if (isClear(1)) return 1;
    let low = 0;
    let high = 1;
    //  Twelve halvings come within a millimeter of the default shell.
    for (let round = 0; round < 12; round++) {
        const middle = (low + high) / 2;
        if (isClear(middle)) low = middle;
        else high = middle;
    }
    return low;
}

const turn = new Quaternion();
const up = new Vector3();

/** Writes the dome's base center over the strike box, level with its highest
 *  corner even when the car rolls. The dome always points up the court's y axis. */
export function placeSetBase(
    position: Vector3Like,
    rotation: QuaternionLike,
    into: Vector3,
) {
    const { centre, halves } = readCarBox();
    turn.copy(rotation).normalize();
    into.copy(centre).applyQuaternion(turn).add(position);
    up.set(0, 1, 0).applyQuaternion(turn.invert());
    into.y +=
        Math.abs(up.x) * halves[0] +
        Math.abs(up.y) * halves[1] +
        Math.abs(up.z) * halves[2];
    return into;
}

/** The fraction of the dome needed to reach this center. No size reaches below the base. */
export function measureDomeShare(across: number, above: number, dome: SetDome) {
    if (above < 0) return Infinity;
    const side = across / dome.radius;
    const rise = above / dome.height;
    return Math.sqrt(side * side + rise * rise);
}
