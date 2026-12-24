import {
    AnimationClip,
    Euler,
    MathUtils,
    Quaternion,
    QuaternionKeyframeTrack,
    Vector3,
} from "three";
import type { PosedModel } from "@spawnite/engine";

const up = new Vector3(0, 1, 0);
const ahead = new Vector3();
const turn = new Quaternion();
const twist = new Quaternion();
const chest = new Quaternion();
const look = new Quaternion();
const angles = new Euler(0, 0, 0, "YXZ");

/** The shortest way round from one heading to another. */
export function wrapTurn(angle: number) {
    return MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI;
}

/** The way a body faces, 0 toward the camera and growing to the east. */
export function readYaw(rotation: Quaternion) {
    ahead.set(0, 0, 1).applyQuaternion(rotation);
    return Math.atan2(ahead.x, ahead.z);
}

/** The heading a body shows. A thumb's small corrections fade out of it,
 *  and a turn it means comes through in a few frames. */
export function createHeading() {
    let yaw: number | undefined;
    return (target: number, seconds: number, cut: boolean) => {
        const left = yaw === undefined || cut ? 0 : wrapTurn(target - yaw);
        const rate = 5 + 13 * Math.min(1, Math.abs(left) / 1.1);
        yaw = target - left * Math.exp(-rate * seconds);
        return yaw;
    };
}

// The run clip swings the chest 23 degrees each way under a still head.
// On these stout trunks the whole body seems to rock, so keep a third of it.
const swing = 0.34;

const quiet = new WeakMap<AnimationClip, AnimationClip>();
const middle = new Quaternion();
const key = new Quaternion();
/** The run clip with the same share of its swing, for the crowd. The head
 *  turned against the chest to stay still, so it gives up as much. */
export function quietRun(clip: AnimationClip) {
    const known = quiet.get(clip);
    if (known) return known;
    const calm = clip.clone();
    for (const track of calm.tracks) {
        if (
            !/^(Torso|Chest|Head)\./.test(track.name) ||
            !(track instanceof QuaternionKeyframeTrack)
        )
            continue;
        const { values } = track;
        middle.set(0, 0, 0, 0);
        for (let at = 0; at < values.length; at += 4) {
            key.fromArray(values, at);
            const sign = key.dot(middle) < 0 ? -1 : 1;
            middle.x += key.x * sign;
            middle.y += key.y * sign;
            middle.z += key.z * sign;
            middle.w += key.w * sign;
        }
        middle.normalize();
        for (let at = 0; at < values.length; at += 4)
            key.fromArray(values, at)
                .slerp(middle, 1 - swing)
                .toArray(values, at);
    }
    quiet.set(clip, calm);
    return calm;
}

/** Turns the drawn body to its shown heading and quiets its chest. */
export function steadyBody(
    posed: PosedModel,
    showHeading: ReturnType<typeof createHeading>,
    { seconds, cut }: { seconds: number; cut: boolean },
) {
    posed.root.readWorldRotation(turn);
    const target = readYaw(turn);
    twist.setFromAxisAngle(up, showHeading(target, seconds, cut) - target);
    turn.premultiply(twist);
    posed.root.setWorldRotation(turn);

    const torso = posed.bone("Torso");
    const head = posed.bone("Head");
    if (!torso || !head) return;
    head.readWorldRotation(look);
    twist.copy(turn).invert();
    angles.setFromQuaternion(torso.readWorldRotation(chest).premultiply(twist));
    angles.y *= swing;
    angles.z *= swing;
    torso.setWorldRotation(chest.setFromEuler(angles).premultiply(turn));
    head.setWorldRotation(look);
}
