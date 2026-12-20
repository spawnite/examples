import { BufferGeometry, Mesh, type Object3D } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** `root`'s meshes as one shape, positions and normals only, in `root`'s
 *  frame. Each part's attributes are copied before they move, since a
 *  model's meshes share them with every car drawn from the model. */
export function mergeGhostShape(root: Object3D): BufferGeometry {
    root.updateMatrixWorld(true);
    const parts: BufferGeometry[] = [];
    root.traverse((item) => {
        if (!(item instanceof Mesh)) return;
        const part = new BufferGeometry();
        const geometry: BufferGeometry = item.geometry;
        part.setAttribute(
            "position",
            geometry.getAttribute("position").clone(),
        );
        part.setAttribute("normal", geometry.getAttribute("normal").clone());
        if (geometry.index) part.setIndex(geometry.index.clone());
        parts.push(part.applyMatrix4(item.matrixWorld));
    });
    return mergeGeometries(parts.map((part) => part.toNonIndexed()));
}
