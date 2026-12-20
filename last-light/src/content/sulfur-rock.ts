import { definePaintedSurface, type ModelMaterial } from "@spawnite/engine";
import { sulfurRockBrokenModel, sulfurRockModel } from "./mineral-rock";
import { mineralRockRoles } from "./ore-rock";

//  The sulfur family: the ore's block, `models/sulfur-rock-node.py`, and
//  its broken shape, `models/sulfur-rock-node-broken.py`, wholly yellow, in
//  the ore's three states (`minedStates`).

/** The sulfur family's one material: the rock's corner colours over the
 *  granite's grit at half the ore's contrast, so the grit reads as a
 *  mineral's grain and not an olive mottle, turning toward a deep yellow
 *  in the sun, so the warm day's light keeps it yellow on the straw field
 *  rather than bleaching it to cream. */
export const sulfurRockMaterial: ModelMaterial = definePaintedSurface({
    grain: { contrast: 0.5, fadeNear: 30, fadeFar: 160 },
    sunlit: { color: "#a89a00", share: 0.7 },
});

export { sulfurRockBrokenModel, sulfurRockModel } from "./mineral-rock";

/** The sulfur's rock as a placement spreads it. */
export const sulfurRockKind = {
    model: sulfurRockModel,
    ...mineralRockRoles,
} as const;

/** The sulfur's broken rock as a placement spreads it. */
export const sulfurRockBrokenKind = {
    model: sulfurRockBrokenModel,
    ...mineralRockRoles,
} as const;
