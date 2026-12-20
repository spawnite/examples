import { type Object3D, Vector3 } from "three";

/** Where each drawn model's origin stands in the gun's axes, by the
 *  `model:<name>` marker a test's stand-in `ModelView` mounts. */
export function readPlaces(root: Object3D) {
    root.updateWorldMatrix(true, true);
    const places = new Map<string, Vector3>();
    root.traverse((node) => {
        if (node.name.startsWith("model:"))
            places.set(
                node.name.slice("model:".length),
                node.getWorldPosition(new Vector3()),
            );
    });
    return places;
}
