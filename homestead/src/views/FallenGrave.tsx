import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { Matrix4, Quaternion, Vector3, type Group } from "three";
import { KitStillContext } from "../kits/diorama-village/kitMesh";
import { GraveMarker } from "./GraveMarker";

/** The name of the grave's group, as a test finds it. */
export const fallenGraveName = "fallen-grave";

const up = new Vector3(0, 1, 0);
const fallenAt = new Vector3();
const toCamera = new Vector3();
const facing = new Quaternion();
const unit = new Vector3(1, 1, 1);

//  The grave stands where the body fell until the return, as Diablo III
//  marks a fallen player with a tombstone (from memory). It is set in the
//  world on its first frame, its stone toward the camera, and stays there
//  as any placed object does, while the body's group it is drawn in can
//  still slide to rest or turn.
/** Gatewick's grave, drawn at the fallen character's feet in place of the
 *  body. */
export function FallenGrave() {
    const ref = useRef<Group>(null);
    const placed = useRef<Matrix4 | null>(null);
    useFrame(({ camera }) => {
        const group = ref.current;
        const parent = group?.parent;
        if (!group || !parent) return;
        parent.updateWorldMatrix(true, false);
        if (!placed.current) {
            fallenAt.setFromMatrixPosition(parent.matrixWorld);
            toCamera.subVectors(camera.position, fallenAt);
            facing.setFromAxisAngle(up, Math.atan2(toCamera.x, toCamera.z));
            placed.current = new Matrix4().compose(fallenAt, facing, unit);
            group.matrixAutoUpdate = false;
        }
        group.matrix.copy(parent.matrixWorld).invert().multiply(placed.current);
        group.matrixWorldNeedsUpdate = true;
    });
    return (
        <group ref={ref} name={fallenGraveName}>
            {/*  It comes and goes, so its shadow is drawn live rather than
                 held in the sun's cache. */}
            <KitStillContext value={false}>
                <GraveMarker ground={0} flowers />
            </KitStillContext>
        </group>
    );
}
