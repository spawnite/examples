import {
    foliage,
    type InstancePlacement,
    type ModelMaterial,
} from "@spawnite/engine";
import { plateau, PlotCrop } from "../land/layout";
import { hashPoint } from "./scatter";

//  The orchards' trees, which the chain draws for each socket. They live
//  apart from the island's dressing, which imports the dock's buildings,
//  which import the chain's views, so the chain reads them at load
//  without a cycle.

/** Each crop's tree, generated for its kind, so a plot reads as its fruit from the tycoon camera. */
export const cropTrees = {
    [PlotCrop.Lime]: "lime-tree",
    [PlotCrop.Orange]: "orange-tree",
    [PlotCrop.Mango]: "mango-tree",
} as const satisfies Record<Exclude<PlotCrop, PlotCrop.Bare>, string>;

/** An orchard tree at `x`, `z`, turned and sized by its spot. */
export function layOrchardTree(x: number, z: number): InstancePlacement {
    return {
        position: [x, plateau, z],
        yawRadians: hashPoint(x, z, 1) * Math.PI * 2,
        //  A crown about 3.2 m across on trees 4 m apart, its fruit
        //  standing out of a 1.2 m model, so each stands round and apart
        //  with soil and trunk between, as the frame draws them.
        scale: [
            2.85 + hashPoint(x, z, 2) * 0.25,
            3.2 + hashPoint(x, z, 2) * 0.25,
            2.85 + hashPoint(x, z, 2) * 0.25,
        ],
    };
}

/** A bare tree: each fruit tree's fruit wears a material of its own,
 *  "fruit", which a picked tree hides until it grows again. */
export const bareTree: ModelMaterial = (original) => {
    const material = original.clone();
    material.visible = original.name !== "fruit";
    return material;
};

/** A bare tree that moves in the wind, as a bearing one does with
 *  `foliage`. */
export const bareSwayingTree: ModelMaterial = (original) =>
    foliage(bareTree(original));
