import { Quaternion, type Object3D } from "three";

//  The lift's flame leaves its mount along -y. The mount sits on the car's
//  thruster and turns the flame to where the lift pushes from: the car's
//  floor when the lift pushes along the roof, or straight down in the
//  world when it pushes straight up.

//  Scratch, written before every read.
const parentTurn = new Quaternion();

/** Turns `mount` under its parent so its -y points out of the car's floor
 *  with `isAlongRoof`, else straight down in the world. */
export function aimLiftMount(mount: Object3D, isAlongRoof: boolean) {
    if (isAlongRoof || !mount.parent) {
        mount.quaternion.identity();
        return;
    }
    mount.parent.getWorldQuaternion(parentTurn);
    mount.quaternion.copy(parentTurn.invert());
}
