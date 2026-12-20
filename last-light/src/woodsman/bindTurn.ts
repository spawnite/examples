import {
    Matrix4,
    Quaternion,
    SkinnedMesh,
    type Bone,
    type Object3D,
} from "three";

/** `bone`'s turn in its skin's bind space, the root's axes, from the
 *  skin's inverse bind matrix, or undefined where no skin binds it: the
 *  T-pose turn a pose laid over the clips measures a hand from. A forearm
 *  whose weights all moved onto its twist nodes leaves the skeleton when
 *  the body loads, so it takes the bind of its first twist node,
 *  `<bone>Twist0`, which `scripts/woodsman/twist.ts` puts at its origin
 *  with no turn of its own. */
export function readBindTurn(root: Object3D, bone: Bone) {
    const bound = readJointBind(root, bone);
    if (bound) return bound;
    const twist = bone.children.find(
        (child) => child.name === `${bone.name}Twist0`,
    );
    return twist && readJointBind(root, twist);
}

function readJointBind(root: Object3D, bone: Object3D) {
    let found: Quaternion | undefined;
    root.traverse((part) => {
        if (found || !(part instanceof SkinnedMesh)) return;
        const index = part.skeleton.bones.indexOf(bone as Bone);
        if (index < 0) return;
        found = new Quaternion().setFromRotationMatrix(
            new Matrix4().extractRotation(
                part.skeleton.boneInverses[index].clone().invert(),
            ),
        );
    });
    return found;
}
