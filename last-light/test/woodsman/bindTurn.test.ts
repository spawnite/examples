// @vitest-environment node
import {
    Bone,
    BufferGeometry,
    Group,
    MeshBasicMaterial,
    Quaternion,
    Skeleton,
    SkinnedMesh,
    Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { readBindTurn } from "../../src/woodsman/bindTurn";

/** An arm whose forearm the skin does not bind, as when its weights all
 *  moved onto twist nodes and the loader dropped it from the skeleton. */
function buildArm() {
    const root = new Group();
    const upper = new Bone();
    upper.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const forearm = new Bone();
    forearm.name = "ForeArm";
    forearm.position.set(0, 0.3, 0);
    forearm.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -0.4);
    //  A bound helper at the forearm's origin, turned at bind, ahead of
    //  the twist node: sharing the origin does not share the turn.
    const helper = new Bone();
    helper.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    const twist = new Bone();
    twist.name = "ForeArmTwist0";
    const hand = new Bone();
    hand.position.set(0, 0.25, 0);
    hand.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.3);
    root.add(upper);
    upper.add(forearm);
    forearm.add(hand, helper, twist);
    root.updateMatrixWorld(true);
    const mesh = new SkinnedMesh(new BufferGeometry(), new MeshBasicMaterial());
    root.add(mesh);
    const bound = forearm.getWorldQuaternion(new Quaternion());
    return { root, upper, forearm, helper, twist, hand, mesh, bound };
}

describe("readBindTurn", () => {
    it("reads a bone's turn from its skin's inverse bind matrix", () => {
        const { root, forearm, mesh, bound } = buildArm();
        mesh.bind(new Skeleton([forearm]));
        expect(readBindTurn(root, forearm)!.angleTo(bound)).toBeLessThan(1e-6);
    });

    it("reads a bone no skin binds from its first twist node", () => {
        const { root, upper, forearm, helper, twist, hand, mesh, bound } =
            buildArm();
        mesh.bind(new Skeleton([upper, hand, helper, twist]));
        //  The twist node turns about the forearm's line as the pose runs,
        //  which leaves its bind as it was.
        twist.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 1.2);
        expect(readBindTurn(root, forearm)!.angleTo(bound)).toBeLessThan(1e-6);
    });

    it("reads nothing for a bone with no twist node bound", () => {
        const { root, upper, forearm, helper, hand, mesh } = buildArm();
        mesh.bind(new Skeleton([upper, hand, helper]));
        expect(readBindTurn(root, forearm)).toBeUndefined();
    });
});
