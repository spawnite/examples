import {
    InstancedModel,
    type DetailLevel,
    type InstancePlacement,
    type ModelMaterial,
} from "@spawnite/engine";
import { MeshStandardMaterial } from "three";

const treePaint = new MeshStandardMaterial();
const maps = ["map", "normalMap", "roughnessMap", "metalnessMap"] as const;

const wearTreePaint: ModelMaterial = (original) => {
    if (!(original instanceof MeshStandardMaterial) || !original.map)
        throw new Error("The tall tree needs its standard textured material.");
    if (treePaint.map === null) {
        treePaint.copy(original);
        treePaint.needsUpdate = true;
    } else if (maps.some((map) => treePaint[map] !== original[map])) {
        throw new Error(
            "The tall tree levels must share their material textures and samplers.",
        );
    }
    return treePaint;
};

const levels: DetailLevel[] = [
    {
        model: "tree-tall-far",
        distance: 32,
        material: wearTreePaint,
        castShadow: false,
    },
];

/** Draws both levels at the map's own tree placements. The map already
 *  holds the tree colliders. List the far model under the near model in
 *  package.json's models.detailLevels. */
export function RepeatedTrees({
    instances,
}: {
    instances: InstancePlacement[];
}) {
    return (
        <InstancedModel
            model="tree-tall"
            instances={instances}
            material={wearTreePaint}
            levels={levels}
            conceals
            collider={false}
        />
    );
}
