import { Quaternion, Vector3, type Bone } from "three";
import type { HandGrip, PosedModel } from "@spawnite/engine";
import { readBindTurn } from "./bindTurn";

//  Closes a keeper's fingers on what his hand holds, after the engine's
//  pose, for a hold whose clip keys no fingers, such as the chop's on the
//  axe's haft. The engine's `HeldItem` grip does this for an item in the
//  hand, but it also points the arm along the look while the player
//  strafes, which the chop's swing must not; Unreal lays a hand pose over
//  any animation per bone the same way. The weapons' clips key their own
//  fingers.

/** The fingers, in the order of `HandGrip`. */
const fingerKeys = ["thumb", "index", "middle", "ring", "little"] as const;

//  Knuckle, middle and tip joints at a fist, as the engine's grip and
//  scripts/woodsman/guns.py bend them, in radians.
const fingerBends = [85, 100, 65].map((degrees) => (degrees * Math.PI) / 180);
const thumbBends = [45, 25, 25].map((degrees) => (degrees * Math.PI) / 180);

/** One hand's fingers, read once a body. */
export interface HandFingers {
    hand: Bone;
    /** The hand's turn in its skin's bind pose, the root's axes. */
    bind: Quaternion;
    /** Each finger's three bones, knuckle to tip, by `HandGrip` key. */
    fingers: Record<keyof HandGrip, Bone[]>;
}

/** A read kept for the body root it was made on. */
export interface KeptByRoot<T> {
    root: object | null;
    value: T | null;
}

/** `kept`'s value, read again with `read` where `root` is not the root it
 *  was read on: a body that swaps its model hands its callbacks a new root
 *  handle, and the bones the old one named draw nothing. */
export function readKeptByRoot<T>(
    kept: KeptByRoot<T>,
    root: object,
    read: () => T | null,
): T | null {
    if (kept.root !== root) {
        kept.root = root;
        kept.value = read();
    }
    return kept.value;
}

/** `side`'s hand and fingers on `posed`, under the Mixamo names
 *  `scripts/woodsman/fingers.py` gives them, or null on a body with no
 *  finger bones. */
export function readHandFingers(
    posed: PosedModel,
    side: "Left" | "Right",
): HandFingers | null {
    const hand = posed.rawBone(`${side}Hand`);
    if (!hand) return null;
    const readChain = (name: string) => {
        const bones: Bone[] = [];
        for (const joint of [1, 2, 3]) {
            const bone = posed.rawBone(`${side}Hand${name}${joint}`);
            if (!bone) return null;
            bones.push(bone);
        }
        return bones;
    };
    const thumb = readChain("Thumb");
    const index = readChain("Index");
    const middle = readChain("Middle");
    const ring = readChain("Ring");
    const little = readChain("Pinky");
    if (!thumb || !index || !middle || !ring || !little) return null;
    const fingers = { thumb, index, middle, ring, little };
    const bind = readBindTurn(posed.rawRoot, hand);
    return bind ? { hand, bind, fingers } : null;
}

//  Written in place on each call.
const scratch = {
    palm: new Vector3(),
    along: new Vector3(),
    axis: new Vector3(),
    at: new Vector3(),
    next: new Vector3(),
    turn: new Quaternion(),
    parent: new Quaternion(),
    hand: new Quaternion(),
};

/** Turns `bone` by `turn`, a turn in the world. */
function turnInWorld(bone: Bone, turn: Quaternion) {
    const { parent } = scratch;
    if (bone.parent) bone.parent.getWorldQuaternion(parent);
    else parent.identity();
    bone.quaternion.premultiply(parent).premultiply(turn);
    bone.quaternion.premultiply(parent.invert()).normalize();
    bone.updateMatrixWorld(true);
}

/** Closes each finger of `hand` toward its palm by `curls`, joint by joint
 *  from the knuckle, over whatever the clip left on them. */
export function closeFingers(hand: HandFingers, curls: HandGrip) {
    const s = scratch;
    hand.hand.updateWorldMatrix(true, true);
    //  The palm faced down in the bind pose, the root's -y.
    hand.hand.getWorldQuaternion(s.hand);
    s.palm
        .set(0, -1, 0)
        .applyQuaternion(s.turn.copy(hand.bind).invert())
        .applyQuaternion(s.hand);
    for (const key of fingerKeys) {
        const bones = hand.fingers[key];
        const bends = key === "thumb" ? thumbBends : fingerBends;
        for (let joint = 0; joint < bones.length; joint++) {
            const bone = bones[joint];
            bone.getWorldPosition(s.at);
            const child = bones[joint + 1];
            if (child) child.getWorldPosition(s.next);
            else
                bones[joint - 1]
                    .getWorldPosition(s.next)
                    .sub(s.at)
                    .negate()
                    .add(s.at);
            s.along.subVectors(s.next, s.at).normalize();
            s.axis.crossVectors(s.along, s.palm);
            if (s.axis.lengthSq() < 1e-8) continue;
            s.axis.normalize();
            turnInWorld(
                bone,
                s.turn.setFromAxisAngle(s.axis, bends[joint] * curls[key]),
            );
        }
    }
}
