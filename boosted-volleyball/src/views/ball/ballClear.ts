import { Vector3 } from "three";
import {
    cameraPosition,
    float,
    mix,
    positionWorld,
    smoothstep,
    step,
    uniform,
} from "three/tsl";

//  A ball an effect keeps clear of, pixel by pixel: whatever the effect
//  draws between the eye and the ball, over the ball's disc and a little
//  past it, fades out, so the ball is never hidden.

/** A ball an effect keeps clear of. */
export function createBallClear() {
    return {
        centre: uniform(new Vector3()),
        radius: uniform(1),
        on: uniform(0),
    };
}

/** A ball an effect keeps clear of. */
export type BallClear = ReturnType<typeof createBallClear>;

/** SetRangeView places this mask for the lantern and skins only when
 *  the ball has a drawn pose. The floor ring follows the court's flight
 *  position, which can fall back to the simulation between poses. */
export const courtBallClear = createBallClear();

/** Places `clear` on the ball at `at` of `radius`, or takes it off. */
export function placeBallClear(
    clear: BallClear,
    at: Readonly<Vector3> | null,
    radius: number,
) {
    clear.on.value = at ? 1 : 0;
    if (!at) return;
    clear.centre.value.copy(at);
    clear.radius.value = radius;
}

/** How much of a pixel stands against `clear`: its distance off the ray
 *  from the eye to the ball's centre, taken at the ball's distance. */
export function readBallClearNode(clear: BallClear) {
    const toBall = clear.centre.sub(cameraPosition);
    const distance = toBall.length();
    const way = toBall.div(distance);
    const toPoint = positionWorld.sub(cameraPosition);
    const along = toPoint.dot(way);
    const off = toPoint
        .sub(way.mul(along))
        .length()
        .mul(distance.div(along.max(0.001)));
    const kept = smoothstep(clear.radius, clear.radius.mul(1.25), off);
    const before = step(along, distance).mul(step(0, along));
    return mix(float(1), kept, before.mul(clear.on));
}
