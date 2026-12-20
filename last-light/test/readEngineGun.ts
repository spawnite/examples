import { Vector3, type Object3D } from "three";
import { expect } from "vitest";
import type { GunPose } from "../src/weapons/gunActions";

/** Where the engine's hold stands the gun: the anchor it hangs a
 *  pose-placed item from, which stands on the gun's origin, as `HeldGun`
 *  draws the gun under it. The engine hangs one anchor a hand under the
 *  body's root; the right's is the one nearest his right hand. */
export function readEngineGun(scene: Object3D, hand: Object3D, out: GunPose) {
    const handAt = hand.getWorldPosition(new Vector3());
    const anchors = scene.children.filter(
        (child) => child.type === "Group" && !child.matrixAutoUpdate,
    );
    expect(anchors).toHaveLength(2);
    const [anchor] = anchors.sort(
        (a, b) =>
            a.getWorldPosition(new Vector3()).distanceTo(handAt) -
            b.getWorldPosition(new Vector3()).distanceTo(handAt),
    );
    anchor.getWorldQuaternion(out.quaternion);
    anchor.getWorldPosition(out.position);
    return out;
}
