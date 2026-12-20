import { useMemo } from "react";
import { Box3, Matrix4, Vector3 } from "three";
import {
    composeScatterMatrix,
    ScatterTrait,
    useLandscapeEntity,
    useTrait,
    type InstancePlacement,
    type ModelMaterial,
} from "@spawnite/engine";
import { ScatterKind } from "@spawnite/schema";
import { RepeatedTrees } from "./RepeatedTrees";
import models from "../models.json";

const tallTreeMaterialName =
    "tripo_material_0f6b822e-d422-491f-ab3e-b5b94ce678a4";
const { bounds, hullPoints } = models["tree-tall"];
const treeBounds = new Box3(
    new Vector3().fromArray(bounds.min),
    new Vector3().fromArray(bounds.max),
);

/** The scatter view passes us a material copy. Hide only the tall tree
 *  so the original scatter still owns its placements and solids. */
export const hideStockTallTree: ModelMaterial = (material) => {
    if (material.name === tallTreeMaterialName) material.visible = false;
    return material;
};

/** Preserve the seeded scale, turn and lean. The scatter seats the tree
 *  before leaning it. InstancedModel seats it after, so pass the height
 *  of the original rotated hull's foot. */
export function LobbyTrees() {
    const ground = useLandscapeEntity();
    const scatter = useTrait(ground, ScatterTrait);
    const at = scatter?.placements;
    const instances = useMemo(() => {
        const matrix = new Matrix4();
        const seatPoint = new Vector3();
        const trees: InstancePlacement[] = [];
        for (const placement of at ?? []) {
            if (placement.kind !== ScatterKind.TreeTall) continue;
            composeScatterMatrix({
                placement,
                bounds: treeBounds,
                target: matrix,
            });
            let foot = Infinity;
            for (let corner = 0; corner < hullPoints.length; corner += 3)
                foot = Math.min(
                    foot,
                    seatPoint.fromArray(hullPoints, corner).applyMatrix4(matrix)
                        .y,
                );
            trees.push({
                position: [placement.position.x, foot, placement.position.z],
                rotation: [placement.tilt, 0, 0],
                yawRadians: placement.rotationY,
                scale: placement.height / (bounds.max[1] - bounds.min[1]),
            });
        }
        return trees;
    }, [at]);
    return instances.length > 0 ? (
        <RepeatedTrees instances={instances} />
    ) : null;
}
