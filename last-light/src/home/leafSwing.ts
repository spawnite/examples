//  A door's or a gate's leaf swings on a damped hinge: fast at first,
//  slowing into its stop and never past it, as Rust's and Valheim's doors
//  swing in about a third of a second (from memory). A look alone: the
//  leaf's collider turns to a trigger at once, as before (`doors.ts`).

/** The leaf's angle about its hinge when open, a quarter turn. */
export const leafOpenRadians = Math.PI / 2;

/** How fast the leaf closes on its stop, each second: 95% of the way in
 *  3 / 9 s, a third of a second. */
const swingRate = 9;

/** Radians from its stop within which the leaf rests on it: about a
 *  degree, too small to see it snap. */
const restRadians = 0.02;

/** The leaf's angle a frame `delta` seconds on from `angle`, swinging
 *  open or shut. The same at any frame rate. */
export function stepLeafAngle(angle: number, isOpen: boolean, delta: number) {
    const target = isOpen ? leafOpenRadians : 0;
    const next = target + (angle - target) * Math.exp(-swingRate * delta);
    return Math.abs(next - target) < restRadians ? target : next;
}
