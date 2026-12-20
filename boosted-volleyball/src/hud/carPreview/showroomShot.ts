import { cosine, sine } from "@spawnite/engine/core";
import { MathUtils, Vector3 } from "three";
import { stockSetup, type ShowroomSetup } from "./showroomSetup";

/** What the camera frames this frame. */
export interface ShowroomShot {
    eye: Vector3;
    target: Vector3;
}

export function createShowroomShot(): ShowroomShot {
    return { eye: new Vector3(), target: new Vector3() };
}

/** What the lens gives the shot. */
export interface ShowroomLens {
    aspect: number;
    fieldOfViewDegrees: number;
}

/** Offset the eye and target together to leave room for the menu. */
export function placeShowroomShot(
    out: ShowroomShot,
    { fieldOfViewDegrees, aspect }: ShowroomLens,
    setup = stockSetup,
    wake = 0,
): ShowroomShot {
    const parked = setup.halfWidth;
    // Pull back and move the body towards the panel together. This
    // leaves room for both the nearer spray and the tip of the trail.
    const halfWidth = MathUtils.lerp(parked, 3.55, wake);
    const frameAspect = Math.min(aspect, 16 / 9);
    const halfAngle = MathUtils.degToRad(fieldOfViewDegrees) / 2;
    const halfHeight = sine(halfAngle) / cosine(halfAngle);
    const distance = halfWidth / (halfHeight * frameAspect);
    const { x, y, z } = setup.place;
    // Keep the studio centred on the body even as the menu lens changes.
    // The floor and both lamps are laid out in these same axes.
    const centre = y + setup.height;
    const offset = MathUtils.lerp(
        setup.frameX * parked,
        setup.isGarage ? 0.13 : -0.13,
        wake,
    );
    const pitch = MathUtils.degToRad(setup.pitchDegrees);
    out.target.set(x - offset, centre, z);
    out.eye.set(
        x - offset,
        centre + distance * sine(pitch),
        z + distance * cosine(pitch),
    );
    return out;
}

/** Follow the car from behind, along its stage heading. */
export function readBoostYaw(setup: ShowroomSetup) {
    // The wake runs away from the editor on either side of the screen.
    return MathUtils.degToRad(setup.isGarage ? 41 : -41);
}
