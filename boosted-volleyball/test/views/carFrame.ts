import {
    MathUtils,
    Vector3,
    type PerspectiveCamera,
    type Quaternion,
} from "three";

//  What the car's frame keeps, read from a camera stood where the frame
//  keeper left it: the car tests and the wall tests share these.

/** Points of the car, in its own frame, at `at` turned by `attitude`. */
export interface CarPoints {
    at: Vector3;
    attitude: Quaternion;
    points: readonly Vector3[];
}

/** Whether every one of `points` lies in the frame, inside `margin` of
 *  its edges in the screen's -1 to 1 units. */
export function arePointsInFrame(
    camera: PerspectiveCamera,
    { at, attitude, points }: CarPoints,
    margin = 0.019,
) {
    return points.every((point) => {
        const corner = point.clone().applyQuaternion(attitude).add(at);
        const ahead = corner.clone().applyMatrix4(camera.matrixWorldInverse).z;
        const { x, y } = corner.clone().project(camera);
        return (
            ahead < 0 && Math.abs(x) <= 1 - margin && Math.abs(y) <= 1 - margin
        );
    });
}

/** Where the top of the ball of `radius` at `ball` stands in the frame,
 *  in the screen's -1 to 1 units up from the middle: the plane through
 *  the eye and the screen's across that touches its top, whose distance
 *  from the centre is the radius in the plane the look turns in. */
export function readBallTop(
    camera: PerspectiveCamera,
    ball: Vector3,
    radius: number,
) {
    const view = ball.clone().applyMatrix4(camera.matrixWorldInverse);
    const angle =
        Math.atan2(view.y, -view.z) +
        Math.asin(Math.min(1, radius / Math.hypot(view.y, view.z)));
    return Math.tan(angle) / Math.tan(MathUtils.degToRad(camera.fov / 2));
}

/** Whether any of the ball of `radius` at `ball` shows in the frame: its
 *  sphere ahead of the eye and not wholly past any of the frame's four
 *  edge planes. */
export function isBallSeen(
    camera: PerspectiveCamera,
    ball: Vector3,
    radius: number,
) {
    const view = ball.clone().applyMatrix4(camera.matrixWorldInverse);
    const ahead = -view.z;
    if (ahead <= -radius) return false;
    const tanUp = Math.tan(MathUtils.degToRad(camera.fov / 2));
    const tanAcross = tanUp * camera.aspect;
    /** How far the centre stands past the edge plane whose tangent is
     *  `tan`, `off` metres from the middle across that plane's axis. */
    const past = (off: number, tan: number) =>
        (Math.abs(off) - ahead * tan) / Math.hypot(1, tan);
    return past(view.x, tanAcross) < radius && past(view.y, tanUp) < radius;
}
