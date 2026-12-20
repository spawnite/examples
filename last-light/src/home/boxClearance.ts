import {
    CharacterTrait,
    readCharacterCapsule,
    type CharacterCapsuleSize,
    type Entity,
} from "@spawnite/engine/core";
import { Euler, Quaternion, Vector3, type Vector3Like } from "three";
import type { HomeCollider } from "./kit";

/** The capsule `character` stands in now: its body's, cut to its crouch
 *  where it crouches. */
export function readCapsuleNow(character: Entity): CharacterCapsuleSize {
    const body = readCharacterCapsule(character);
    const now = character.get(CharacterTrait)?.height ?? 0;
    const height = now > 0 ? Math.min(now, body.height) : body.height;
    return { radius: Math.min(body.radius, height / 2), height };
}

/** A box of a piece's colliders in the world. */
export interface PlacedBox {
    middle: Vector3;
    turn: Quaternion;
    /** Half its size on each of its axes. */
    half: Vector3;
    /** The piece it is one of. */
    piece?: Entity;
}

/** No offset or turn: a collider's pose where it states none. */
const noPose: readonly number[] = [];

/** The boxes of `colliders` that meet a character, placed at `at` turned
 *  by `rotation`, added to `into`, each written over a box of `pool`
 *  where it holds one, so a pass that runs each step makes none anew. A
 *  trigger meets nothing, and nor does the collider at `skipped`. */
export function placeBoxes(
    at: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number; w: number },
    colliders: readonly HomeCollider[],
    piece?: Entity,
    into: PlacedBox[] = [],
    pool?: PlacedBox[],
    skipped = -1,
): PlacedBox[] {
    pieceTurn.set(rotation.x, rotation.y, rotation.z, rotation.w);
    for (let index = 0; index < colliders.length; index++) {
        const collider = colliders[index];
        if (collider.trigger || index === skipped) continue;
        const [width, height, depth] = collider.shape.size;
        const [pitch = 0, yaw = 0, roll = 0] = collider.rotation ?? noPose;
        const slot = into.length;
        const box: PlacedBox = (pool && pool[slot]) ?? {
            middle: new Vector3(),
            turn: new Quaternion(),
            half: new Vector3(),
        };
        if (pool) pool[slot] = box;
        const [x = 0, y = 0, z = 0] = collider.offset ?? noPose;
        box.middle
            .set(x, y, z)
            .applyQuaternion(pieceTurn)
            .add(atScratch.set(at.x, at.y, at.z));
        box.turn
            .copy(pieceTurn)
            .multiply(
                colliderTurn.setFromEuler(colliderEuler.set(pitch, yaw, roll)),
            );
        box.half.set(width / 2, height / 2, depth / 2);
        box.piece = piece;
        into.push(box);
    }
    return into;
}

//  A box pass's scratch, written in place.
const pieceTurn = new Quaternion();
const colliderTurn = new Quaternion();
const colliderEuler = new Euler();
const atScratch = new Vector3();

const inverse = new Quaternion();
const foot = new Vector3();
const crown = new Vector3();
const along = new Vector3();

/** Metres from `point`, in a box's frame, to the box of half size
 *  `half`: 0 inside it. */
function measureToBox(point: Vector3, half: Vector3) {
    const x = Math.max(Math.abs(point.x) - half.x, 0);
    const y = Math.max(Math.abs(point.y) - half.y, 0);
    const z = Math.max(Math.abs(point.z) - half.z, 0);
    return Math.sqrt(x * x + y * y + z * z);
}

/** Metres between the axis of a capsule whose feet stand at `place` and
 *  `box`, with the axis's two ends in the box's frame left in `foot` and
 *  `crown`, and the axis's point nearest the box in `along`. The distance
 *  from a box along a segment is convex, so a ternary search finds its
 *  least to well under a millimetre. */
export function measureAxisToBox(
    place: Vector3Like,
    box: PlacedBox,
    capsule: CharacterCapsuleSize,
    closestPoint?: Vector3,
) {
    inverse.copy(box.turn).invert();
    foot.set(place.x, place.y + capsule.radius, place.z)
        .sub(box.middle)
        .applyQuaternion(inverse);
    crown
        .set(place.x, place.y + capsule.height - capsule.radius, place.z)
        .sub(box.middle)
        .applyQuaternion(inverse);
    let low = 0;
    let high = 1;
    for (let pass = 0; pass < 40; pass++) {
        const a = low + (high - low) / 3;
        const b = high - (high - low) / 3;
        if (
            measureToBox(along.lerpVectors(foot, crown, a), box.half) <=
            measureToBox(along.lerpVectors(foot, crown, b), box.half)
        )
            high = b;
        else low = a;
    }
    along.lerpVectors(foot, crown, low);
    closestPoint?.copy(along);
    return measureToBox(along, box.half);
}

/** The capsule's axis halfway up, from feet at `place`, in `box`'s frame,
 *  or undefined where the capsule stands clear of the box. */
export function readInside(
    place: Vector3,
    box: PlacedBox,
    capsule: CharacterCapsuleSize,
) {
    if (!isCapsuleOverlappingBox(place, box, capsule)) return undefined;
    return foot.clone().add(crown).multiplyScalar(0.5);
}

/** Whether a capsule from `place` meets `box`, with nothing made: the
 *  axis's ends `measureAxisToBox` leaves are what `readInside` reads. */
export function isCapsuleOverlappingBox(
    place: Vector3Like,
    box: PlacedBox,
    capsule: CharacterCapsuleSize,
    tolerance = 0,
) {
    //  Bounds first, so a character far off costs one distance, not the
    //  axis's search.
    const reach = box.half.length() + capsule.height / 2 + capsule.radius;
    const dx = place.x - box.middle.x;
    const dy = place.y + capsule.height / 2 - box.middle.y;
    const dz = place.z - box.middle.z;
    if (dx * dx + dy * dy + dz * dz >= reach * reach) return false;
    return measureAxisToBox(place, box, capsule) < capsule.radius - tolerance;
}
