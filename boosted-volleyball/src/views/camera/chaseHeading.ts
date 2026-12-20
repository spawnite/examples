import { Vector3, type Quaternion } from "three";
import { readFlatFrame, readFlatFrameNear } from "../../car/drive";

//  The chase camera's heading: the level way the eye stands behind the
//  car, which the swing then eases toward. The eye never rolls, so the
//  heading reads the car's attitude as a level way, and it must stay
//  steady where the nose stands near vertical, as on every wall.
//
//  On a surface, the floor, a curve, a wall or the roof, the heading is
//  the car's nose after the least turn that stands its roof upright: the
//  surface folded flat onto the floor. Straight up a wall reads as
//  straight into it, and a lean of the nose off straight up turns the
//  heading by the lean itself, through the curve too, where the nose's
//  level part alone swings far aside for a small lean. On the floor it is
//  the nose's own.
//
//  In the air the heading is the nose's level part, on the side of the
//  last frame's, so a flip whose nose passes straight up or down never
//  turns it round.
//  ponytail: near vertical in the air that level part is short, so a small
//  lean still swings the heading, as off a wall with a lean; a hold there
//  that keeps every loop and turn whole is its own design.

/** What the heading keeps from one frame to the next. */
export interface ChaseHeadingHold {
    /** The side the air's heading keeps, null before the first frame: the
     *  last frame's heading in the air, and on a surface the nose's level
     *  part, so the air reads a takeoff as it did before the fold. */
    last: Vector3 | null;
}

export function createChaseHeadingHold(): ChaseHeadingHold {
    return { last: null };
}

//  Scratch, written before every read.
const nose = new Vector3();
const roof = new Vector3();
const right = new Vector3();

/** Writes into `out` the heading of a car on a surface at `rotation`: its
 *  nose after the least turn that stands its roof upright, level and 1
 *  long. Past a wall toward the roof the fold keeps its share at the
 *  wall, so a car upside down on the roof reads its nose, and the one
 *  turn round a car driving onto the roof makes comes past the wall. */
export function readFoldedHeading(rotation: Quaternion, out: Vector3) {
    nose.set(0, 0, -1).applyQuaternion(rotation);
    roof.set(0, 1, 0).applyQuaternion(rotation);
    //  The least turn's two mirrors, across the half way between the roof
    //  and up and then across the level, leave the nose's level part less
    //  the roof's, scaled by the nose's climb over one plus the roof's.
    const fold = nose.y / (1 + Math.max(roof.y, 0));
    out.set(nose.x - fold * roof.x, 0, nose.z - fold * roof.z);
    if (out.lengthSq() < 1e-12) readFlatFrame(rotation, out, right);
    return out.normalize();
}

/** What the heading reads beside the rotation. */
export interface ChaseHeadingFrom {
    hold: ChaseHeadingHold;
    /** Whether the car stands on a surface, a wall's included. */
    isGrounded: boolean;
}

/** Writes into `out` the chase camera's heading for a car at `rotation`,
 *  level and 1 long, and keeps it in `hold` for the next frame. */
export function readChaseHeading(
    rotation: Quaternion,
    { hold, isGrounded }: ChaseHeadingFrom,
    out: Vector3,
) {
    if (isGrounded) {
        hold.last ??= new Vector3();
        readFlatFrame(rotation, hold.last, right);
        return readFoldedHeading(rotation, out);
    }
    if (hold.last)
        readFlatFrameNear(rotation, { near: hold.last, forward: out, right });
    else readFlatFrame(rotation, out, right);
    hold.last = (hold.last ?? new Vector3()).copy(out);
    return out;
}
