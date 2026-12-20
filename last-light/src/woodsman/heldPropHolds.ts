import type { HeldItemPlacement } from "@spawnite/engine";
import { HeldProp } from "./heldProps";

//  Each held prop's model and its hold in the keeper's right hand, as
//  `spawnite model hold` fits them on his body, each with no finger past
//  4 mm off the item and none more than 3.4 mm into it. From this folder:
//  spawnite model hold public/assets/forest/build-hammer.glb --body lantern-keeper --start 0,-0.075,0 --end 0,0.14,0 --knuckles -0.04,0.03,0
//  spawnite model hold public/assets/forest/bandage-roll.glb --body lantern-keeper --start 0,-0.044,0 --end 0,0.044,0 --knuckles 0.06,0,0
//  spawnite model hold public/assets/forest/tonic-bottle.glb --body lantern-keeper --start 0,-0.052,0 --end 0,0,0 --knuckles -0.06,-0.026,0
//  spawnite model hold public/assets/forest/hand-flare.glb --body lantern-keeper --start 0,-0.055,0 --end 0,0.12,0 --knuckles -0.04,0.03,0
//  test/woodsman/heldPropHolds.test.ts measures each again on his hand.

/** Each prop's model: the flare's lit and unlit share one file. */
export const heldPropModels: Readonly<Record<HeldProp, string>> = {
    [HeldProp.Hammer]: "assets/forest/build-hammer.glb",
    [HeldProp.Bandage]: "assets/forest/bandage-roll.glb",
    [HeldProp.Tonic]: "assets/forest/tonic-bottle.glb",
    [HeldProp.Flare]: "assets/forest/hand-flare.glb",
    [HeldProp.LitFlare]: "assets/forest/hand-flare.glb",
};

type PropHold = Pick<
    HeldItemPlacement,
    "position" | "rotation" | "scale" | "grip" | "thumbPose"
>;

const hammer: PropHold = {
    position: [0, 0, -0.0103],
    rotation: [1.5708, 0, -3.1416],
    scale: 1,
    grip: { thumb: 0, index: 0.773, middle: 0.766, ring: 0.775, little: 0.795 },
    thumbPose: {
        baseRollRadians: 0.419,
        baseSpreadRadians: -0.244,
        baseBendRadians: 0.244,
        middleBendRadians: 0.524,
        tipBendRadians: 0.454,
    },
};

const bandage: PropHold = {
    position: [0, -0.0087, 0.0207],
    rotation: [-1.5708, 0, 0],
    scale: 1,
    grip: { thumb: 0, index: 0.662, middle: 0.634, ring: 0.665, little: 0.67 },
    thumbPose: {
        baseRollRadians: 0.419,
        baseSpreadRadians: -0.035,
        baseBendRadians: 0.314,
        middleBendRadians: 0.524,
        tipBendRadians: 0.733,
    },
};

const tonic: PropHold = {
    position: [0, -0.0058, 0.0127],
    rotation: [1.5708, 0, -3.1416],
    scale: 1,
    grip: { thumb: 0, index: 0.722, middle: 0.676, ring: 0.71, little: 0.716 },
    thumbPose: {
        baseRollRadians: 0.349,
        baseSpreadRadians: 0.035,
        baseBendRadians: 0.244,
        middleBendRadians: 0.524,
        tipBendRadians: 0.803,
    },
};

const flare: PropHold = {
    position: [0, 0, 0.0097],
    rotation: [1.5708, 0, -3.1416],
    scale: 1,
    grip: { thumb: 0, index: 0.818, middle: 0.779, ring: 0.817, little: 0.865 },
    thumbPose: {
        baseRollRadians: 0.506,
        baseSpreadRadians: -0.436,
        baseBendRadians: -0.017,
        middleBendRadians: 0.401,
        tipBendRadians: 1.344,
    },
};

/** Each prop's fitted hold in the keeper's right grip. */
export const heldPropHolds: Readonly<Record<HeldProp, PropHold>> = {
    [HeldProp.Hammer]: hammer,
    [HeldProp.Bandage]: bandage,
    [HeldProp.Tonic]: tonic,
    [HeldProp.Flare]: flare,
    [HeldProp.LitFlare]: flare,
};

/** The lit flare's head, in its file's axes: the middle of the cloth the
 *  resin soaks, 0.17 m up its length from the grip, where its glow
 *  stands. */
export const flareHead: readonly [number, number, number] = [0, 0.17, 0];

/** The height up the flare's length where its cloth starts, in its file's
 *  axes, from which the lit flare's head burns. */
export const flareClothFrom = 0.13;
