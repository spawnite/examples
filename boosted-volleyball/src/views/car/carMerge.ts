import {
    Bone,
    BufferAttribute,
    BufferGeometry,
    Matrix3,
    Matrix4,
    Mesh,
    type Material,
    type Object3D,
    Skeleton,
    SkinnedMesh,
    Vector3,
} from "three";

//  A car's moving parts each hang from a node of their own, and each part
//  draws once per material, so a body with four wheels, flaps, arms and
//  coils draws about thirty times. Skinned, the parts that share a
//  material draw together: every vertex rides a bone on the node that
//  carried it, so turning or hanging a node still moves its part.

/** Whether a quality level merges a car's coils with its other parts: a
 *  level with no live sun shadow, Minimum and Low. There a car's draws
 *  count most, and a coil's shading least: skinning carries a stretched
 *  coil's normals only roughly, so above Low each coil draws apart, four
 *  draws a car. */
export function areCoilsMerged(level: { shadowMapSize: number }): boolean {
    return level.shadowMapSize === 0;
}

//  A menu car and its match copies start in the same pose. Pack each
//  group once for the loaded scene, which changes when its file does.
//  The key lists the meshes' places in the file, including those skipped
//  in the count, so leaving out the coils cannot shift a later group.
const packed = new WeakMap<Object3D, Map<string, BufferGeometry>>();

/** Merges a car's meshes that share a material into one skinned mesh at
 *  the car's root, each part's vertices riding a bone on its own mesh,
 *  which stops drawing but keeps its place in the tree. Meshes merge only
 *  where their tangents and index agree, and a material only one mesh uses
 *  stays on that mesh. Meshes `keep` picks stay as they are: those painted
 *  per vertex after the merge, and those a node scales unevenly, whose
 *  normals skinning cannot carry. Call it after the car's materials are
 *  final, since the merged mesh takes the parts' material. Returns the
 *  meshes it made, whose geometry and skeleton the car disposes. Pass
 *  the loaded scene as `source` for copies still in its rest pose. */
export function mergeByMaterial(
    root: Object3D,
    keep: (mesh: Mesh) => boolean = () => false,
    source?: Object3D,
): SkinnedMesh[] {
    root.updateMatrixWorld(true);
    const shapes =
        (source && packed.get(source)) ?? new Map<string, BufferGeometry>();
    if (source) packed.set(source, shapes);
    const parts: Mesh[] = [];
    const groups = new Map<string, number[]>();
    root.traverse((item) => {
        if (!(item instanceof Mesh) || item instanceof SkinnedMesh) return;
        const slot = parts.length;
        parts.push(item);
        if (keep(item)) return;
        const material: unknown = item.material;
        if (Array.isArray(material)) return;
        const key = `${(material as Material).uuid} ${shapeOf(item.geometry)}`;
        const group = groups.get(key) ?? [];
        group.push(slot);
        groups.set(key, group);
    });
    const made: SkinnedMesh[] = [];
    for (const slots of groups.values()) {
        if (slots.length < 2) continue;
        const key = slots.join(",");
        const meshes = slots.map((slot) => parts[slot]);
        let shape = shapes.get(key);
        if (!shape) {
            shape = pack(root, meshes);
            shapes.set(key, shape);
        }
        made.push(skin(root, meshes, shape));
    }
    return made;
}

/** What must match for two geometries to merge: tangents, which a
 *  normal map reads where they exist, and an index. Any other attribute
 *  one part lacks, such as a second UV set the body carries for its trim,
 *  is filled with zeros. */
function shapeOf(geometry: BufferGeometry) {
    const tangent = geometry.hasAttribute("tangent") ? "tangent" : "";
    return `${tangent} ${geometry.index ? "indexed" : "flat"}`;
}

/** The group's vertices and bone numbers in the car's rest pose. */
function pack(root: Object3D, meshes: Mesh[]) {
    const toRoot = new Matrix4().copy(root.matrixWorld).invert();
    const first = meshes[0];
    const geometry = new BufferGeometry();
    const sizes = new Map<string, number>();
    for (const mesh of meshes)
        for (const [name, attribute] of Object.entries(
            mesh.geometry.attributes,
        ))
            sizes.set(name, attribute.itemSize);
    const names = [...sizes.keys()];
    const counts = meshes.map(
        (mesh) => mesh.geometry.getAttribute("position").count,
    );
    const total = counts.reduce((sum, count) => sum + count, 0);
    const values = new Map(
        names.map((name) => [
            name,
            new Float32Array(total * (sizes.get(name) ?? 1)),
        ]),
    );
    const skinIndex = new Uint16Array(total * 4);
    const skinWeight = new Float32Array(total * 4);
    const indices: number[] = [];
    const place = new Matrix4();
    const turn = new Matrix3();
    const point = new Vector3();
    let start = 0;
    meshes.forEach((mesh, part) => {
        place.multiplyMatrices(toRoot, mesh.matrixWorld);
        turn.getNormalMatrix(place);
        for (const name of names) {
            if (!mesh.geometry.hasAttribute(name)) continue;
            const from = mesh.geometry.getAttribute(name);
            const into = values.get(name) as Float32Array;
            const size = from.itemSize;
            for (let vertex = 0; vertex < from.count; vertex++) {
                const offset = (start + vertex) * size;
                if (name === "position") {
                    point.fromBufferAttribute(from, vertex).applyMatrix4(place);
                    point.toArray(into, offset);
                } else if (name === "normal" || name === "tangent") {
                    point.set(
                        from.getX(vertex),
                        from.getY(vertex),
                        from.getZ(vertex),
                    );
                    if (name === "normal") point.applyMatrix3(turn);
                    else point.transformDirection(place);
                    point.normalize().toArray(into, offset);
                    if (size === 4) into[offset + 3] = from.getW(vertex);
                } else {
                    for (let component = 0; component < size; component++)
                        into[offset + component] = from.getComponent(
                            vertex,
                            component,
                        );
                }
            }
        }
        for (let vertex = 0; vertex < counts[part]; vertex++) {
            skinIndex[(start + vertex) * 4] = part;
            skinWeight[(start + vertex) * 4] = 1;
        }
        const index = mesh.geometry.index;
        if (index)
            for (let corner = 0; corner < index.count; corner++)
                indices.push(index.getX(corner) + start);
        start += counts[part];
    });
    for (const name of names)
        geometry.setAttribute(
            name,
            new BufferAttribute(
                values.get(name) as Float32Array,
                sizes.get(name) ?? 1,
            ),
        );
    geometry.setAttribute("skinIndex", new BufferAttribute(skinIndex, 4));
    geometry.setAttribute("skinWeight", new BufferAttribute(skinWeight, 4));
    if (first.geometry.index) geometry.setIndex(indices);
    return geometry;
}

/** Only the packed arrays are shared. Each car owns the attributes
 *  three uses to track and release GPU buffers, and moves its own bones. */
function skin(root: Object3D, meshes: Mesh[], shape: BufferGeometry) {
    const first = meshes[0];
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(shape.attributes))
        geometry.setAttribute(
            name,
            new BufferAttribute(attribute.array, attribute.itemSize),
        );
    if (shape.index)
        geometry.setIndex(new BufferAttribute(shape.index.array, 1));
    const bones = meshes.map((mesh) => {
        const bone = new Bone();
        mesh.add(bone);
        bone.updateMatrixWorld(true);
        //  The node keeps moving its bone, so it stays in the tree.
        mesh.layers.disableAll();
        return bone;
    });
    const merged = new SkinnedMesh(geometry, first.material);
    merged.name = `merged ${(first.material as Material).name}`;
    merged.castShadow = meshes.some((mesh) => mesh.castShadow);
    merged.receiveShadow = meshes.some((mesh) => mesh.receiveShadow);
    //  three measures a skinned mesh's bounds once, and a steered, hanging
    //  wheel leaves them; a car is small and near enough to draw whole.
    merged.frustumCulled = false;
    root.add(merged);
    merged.updateMatrixWorld(true);
    merged.bind(new Skeleton(bones));
    return merged;
}
