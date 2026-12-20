import { definePaintedSurface, type ModelMaterial } from "@spawnite/engine";

//  What a spent rock leaves until the dawn that renews it, ore and sulfur
//  alike: a low scatter of plain grey stones, `models/rock-rubble.py`. It
//  carries no vein, no yellow and no pale struck face, so a player never
//  takes it for a rock with hits left. `src/models.ts` registers it.

export { rockRubbleModel } from "./mineral-rock";

/** The rubble's one material: its corner colours over the granite's
 *  painted map, as the rocks it came from (`ore-rock.ts`). */
export const rockRubbleMaterial: ModelMaterial = definePaintedSurface({
    grain: { contrast: 1, fadeNear: 30, fadeFar: 160 },
});
