import { definePaintedSurface, type ModelMaterial } from "@spawnite/engine";
import { oreRockBrokenModel, oreRockModel } from "./mineral-rock";

//  The ore family: one mineable rock, `models/ore-rock-node.py`, the block
//  the sulfur family wears too, banded with rust, and its broken shape
//  `models/ore-rock-node-broken.py`. `src/models.ts` registers both models
//  with this family's material, and every placement spreads a kind's
//  props. The shape data every rule reads, the states and the seat, is in
//  `mineral-rock.ts`.

export {
    MinedState,
    minedStates,
    mineralRockRadius,
    oreRockBrokenModel,
    oreRockModel,
    seatMineralRock,
    type MineralGround,
    type MineralRockModel,
    type MineralSeat,
} from "./mineral-rock";

/** The ore family's one material: the rock's corner colours over the
 *  granite's painted map, its grain flattening from 30 to 160 m, as the
 *  boulders' (`forest/floorMaterials.ts`). */
export const oreRockMaterial: ModelMaterial = definePaintedSurface({
    grain: { contrast: 1, fadeNear: 30, fadeFar: 160 },
});

/** What a placement of a mineable rock spreads: it hides a character
 *  behind it and gives the resource away, so it draws at every quality
 *  level to the room's reach. */
export const mineralRockRoles = { conceals: true, cue: true } as const;

/** The ore's rock as a placement spreads it. */
export const oreRockKind = {
    model: oreRockModel,
    ...mineralRockRoles,
} as const;
/** The ore's broken rock as a placement spreads it. */
export const oreRockBrokenKind = {
    model: oreRockBrokenModel,
    ...mineralRockRoles,
} as const;
