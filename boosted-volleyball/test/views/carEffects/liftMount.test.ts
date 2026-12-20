// @vitest-environment node
import { Group, Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";
import { aimLiftMount } from "../../../src/views/carEffects/liftMount";

//  The lift's flame leaves its mount along -y: the mount turns it to where
//  the lift pushes from, the car's floor or straight down in the world.

/** The mount's -y in the world, under a car turned `turn`. */
function readFlame(turn: Quaternion, isAlongRoof: boolean) {
    const car = new Group();
    car.quaternion.copy(turn);
    const mount = new Group();
    car.add(mount);
    aimLiftMount(mount, isAlongRoof);
    mount.updateWorldMatrix(true, false);
    return new Vector3()
        .setFromMatrixColumn(mount.matrixWorld, 1)
        .negate()
        .normalize();
}

const tilted = new Quaternion().setFromAxisAngle(
    new Vector3(1, 0.4, 0.2).normalize(),
    1.1,
);

it("points the flame straight down whatever the tilt with the lift straight up", () => {
    expect(
        readFlame(tilted, false).distanceTo(new Vector3(0, -1, 0)),
    ).toBeLessThan(1e-6);
});

it("points the flame out of the car's floor with the lift along the roof", () => {
    const floor = new Vector3(0, -1, 0).applyQuaternion(tilted);
    expect(readFlame(tilted, true).distanceTo(floor)).toBeLessThan(1e-6);
});
