import {
    Matrix4,
    Vector3,
    type Mesh,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import type { CarBox } from "../../ball/contact";
import { createGlowCard } from "../effects/effectLook";
import { readColumn } from "../effects/effectSprites";
import { setLift } from "./setCues";

/** A hidden card for a set's column of light. */
export function createSetLiftCard() {
    const card = createGlowCard(readColumn(), { renderOrder: 3 });
    //  A named object, as a tool finds it: spawnite play see "set lift".
    card.name = "set lift";
    return card;
}

//  Scratch, written in place.
const foot = new Vector3();
const head = new Vector3();
const up = new Vector3();
const across = new Vector3();
const facing = new Vector3();
const basis = new Matrix4();

/** Writes into `out` the top of the setter's box, the car drawn at `pose`
 *  and turned to `attitude`, the car's own, as its view draws it while
 *  the body eases between ticks, or to the body's where it has none: where
 *  its column of light stands, so the column ties the setter to the ball
 *  however far away it set it. Answers `out`. */
export function writeSetterRoof(
    out: Vector3,
    pose: { position: Vector3Like; rotation: QuaternionLike },
    attitude: QuaternionLike | undefined,
    box: CarBox,
) {
    const { centre, halves } = box;
    return out
        .set(centre.x, centre.y + halves[1], centre.z)
        .applyQuaternion(attitude ?? pose.rotation)
        .add(pose.position);
}

/** Places `card` as a set's column of light, `shape` into its life, as
 *  `readLiftShape` reads it: from `start`, the setter's roof, at its foot, up to the underside of the drawn ball at `ball`, `radius`
 *  metres round, so the ball hides none of it, its foot rising after the
 *  ball by the shape's share of the way. It stands long along that line
 *  and turns round it to face `eye`. Answers false where the column has
 *  no length or looks straight along it, which leaves the card as it
 *  was. */
export function placeColumn(
    card: Mesh,
    {
        start,
        ball,
        radius,
        eye,
    }: { start: Vector3Like; ball: Vector3Like; radius: number; eye: Vector3 },
    shape: { foot: number },
) {
    head.copy(ball);
    head.y -= radius;
    foot.copy(start).lerp(head, shape.foot);
    const length = up.subVectors(head, foot).length();
    if (length < 0.01) return false;
    up.divideScalar(length);
    facing.addVectors(foot, head).multiplyScalar(0.5);
    facing.subVectors(eye, facing);
    across.crossVectors(up, facing);
    if (across.lengthSq() < 1e-8) return false;
    across.normalize();
    facing.crossVectors(across, up);
    card.position.addVectors(foot, head).multiplyScalar(0.5);
    card.quaternion.setFromRotationMatrix(basis.makeBasis(across, up, facing));
    card.scale.set(setLift.width, length, 1);
    return true;
}
