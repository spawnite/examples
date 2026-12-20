import { MeshStandardMaterial, type Material } from "three";
import type { ModelMaterial } from "@spawnite/engine";
import { holdNightGlow } from "../effects/heldGlow";
import { PremiumTrunk } from "./standTrees";

//  What the Deep's premium trunks wear: each family's one material, its
//  file's own maps, with its glow held through the frame's exposure, so
//  Blackwood's embers and Heartwood's veins read alike by day and at
//  night and at every quality level. Apart from `standTrees.ts`, so the
//  forest's worker places them with none of the page's materials loaded.

/** How each family's file material is drawn: how bright its emissive map
 *  glows, and how glossy its bark is. */
const trunkLooks: Readonly<
    Record<PremiumTrunk, { glow: number; roughness: number }>
> = {
    //  Glossy black, so a moving lantern slides highlights along its
    //  ridges, and embers bright enough to carry from every side.
    [PremiumTrunk.Blackwood]: { glow: 0.95, roughness: 0.22 },
    //  Pale dry wood, matte, its veins a steady red glow.
    [PremiumTrunk.Heartwood]: { glow: 1.4, roughness: 0.78 },
};

/** The material `trunk` wears, made from its file's once. */
function createTrunkMaterial(trunk: PremiumTrunk): ModelMaterial {
    let made: Material | null = null;
    return (original) => {
        if (made) return made;
        if (!(original instanceof MeshStandardMaterial)) return original;
        const { glow, roughness } = trunkLooks[trunk];
        const material = original.clone();
        material.name = trunk;
        material.roughness = roughness;
        material.metalness = 0;
        material.emissive.setScalar(glow);
        material.emissiveIntensity = 1;
        return (made = holdNightGlow(material));
    };
}

/** Each premium trunk's one material, by its model. */
export const premiumTrunkMaterials: Readonly<
    Record<PremiumTrunk, ModelMaterial>
> = {
    [PremiumTrunk.Blackwood]: createTrunkMaterial(PremiumTrunk.Blackwood),
    [PremiumTrunk.Heartwood]: createTrunkMaterial(PremiumTrunk.Heartwood),
};
