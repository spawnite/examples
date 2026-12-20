import type { HeldItemPlacement } from "@spawnite/engine";
import { Tool } from "../gathering/tool";

//  The hatchet's and the pick's holds in the keeper's right hand, as
//  `spawnite model hold` fits them on his body. The equipped tools use
//  these holds, and the pick's strokes use pickHold.json,
//  which Blender keys them from. The chop's strokes are fitted to the
//  hatchet's hold below, and its equip, carry and stow are still keyed
//  from axeHold.json's hand, square across his palm, 25 degrees from that
//  hold. A fitted hold fits the keeper's hand alone. From this folder:
//  spawnite model hold public/assets/forest/wood-axe.glb --body lantern-keeper --start 0.064,0.05,0 --end 0.064,0.33,0 --knuckles -0.04,0.2,0
//  spawnite model hold public/assets/forest/pick.glb --body lantern-keeper --start 0.083,0.08,0 --end 0.083,0.36,0 --knuckles -0.02,0.22,0
//  test/woodsman/fittedHolds.test.ts measures each again on his hand.
//  The hatchet's haft is about 50 mm thick where he holds it. Its hold is
//  the fit seated 14 mm toward the finger roots and 4 mm into the palm,
//  then turned 25 degrees across the palm about the grip, its
//  head leaning toward the fingertips, with each finger's curl searched
//  until its tip stands in the contact band.

/** Each tool's fitted hold in the keeper's right grip. */
export const keeperToolHolds: Record<
    Tool,
    Pick<
        HeldItemPlacement,
        "position" | "rotation" | "scale" | "grip" | "thumbPose"
    >
> = {
    //  Diagonal, the hold the chop's strokes are fitted to, so the blade
    //  meets the bark with the wrist in its range.
    [Tool.Axe]: {
        position: [0.0235, -0.01, 0.131],
        rotation: [1.5708, 0, -2.7053],
        scale: 1,
        grip: {
            thumb: 0,
            index: 0.52,
            middle: 0.58,
            ring: 0.628,
            little: 0.698,
        },
        thumbPose: {
            baseRollRadians: 0.628,
            baseSpreadRadians: -0.524,
            baseBendRadians: -0.035,
            middleBendRadians: 0.524,
            tipBendRadians: 0.803,
        },
    },
    [Tool.Pick]: {
        position: [0.083, -0.0085, 0.1447],
        rotation: [1.5708, 0, -3.1416],
        scale: 1,
        grip: {
            thumb: 0,
            index: 0.689,
            middle: 0.657,
            ring: 0.689,
            little: 0.695,
        },
        thumbPose: {
            baseRollRadians: 0.349,
            baseSpreadRadians: -0.105,
            baseBendRadians: -0.035,
            middleBendRadians: 0.663,
            tipBendRadians: 0.244,
        },
    },
};
