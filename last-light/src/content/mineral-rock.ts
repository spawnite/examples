import { Quaternion, Vector3 } from "three";
import models from "../models.json";

//  The mineable rocks' shape data, which the gathering's rules read on the
//  room, every page and the sites' worker alike: each family's model ids,
//  the states a rock stands in as it is mined and how a rock is seated on
//  the ground. It imports no page code, so the worker may import it. Each
//  family's material and placement props are in `ore-rock.ts` and
//  `sulfur-rock.ts`.

/** The ore's rock's model id. */
export const oreRockModel = "ore-rock-node";
/** The ore's rock mined: the block with its top struck off. */
export const oreRockBrokenModel = "ore-rock-node-broken";

/** The states a mineable rock stands in as the pick takes it: whole, half
 *  mined and its last piece. */
export enum MinedState {
    Full = "full",
    Half = "half",
    Last = "last",
}

/** Each state's shape: the whole block or the broken one, and its scale,
 *  across, up and across. A mined rock is the broken block, its top struck
 *  off, so it reads as broken down and not as a smaller whole rock; the
 *  last piece is the broken block lower and narrower still, 0.432 m over
 *  the ground and 1.05 by 0.84 m across, so the pick's point, 0.31 m over
 *  the feet, meets its face without a bend on flat ground
 *  (`test/content/ore-rock-contact.test.ts`). */
export const minedStates: Record<
    MinedState,
    { isBroken: boolean; scale: readonly [number, number, number] }
> = {
    [MinedState.Full]: { isBroken: false, scale: [1, 1, 1] },
    [MinedState.Half]: { isBroken: true, scale: [1, 1, 1] },
    [MinedState.Last]: { isBroken: true, scale: [0.62, 0.6, 0.62] },
};

/** Metres from a mineable rock's middle to its footprint's edge at scale
 *  1, the mean of its half widths (`models.json`'s bounds: 0.85 and
 *  0.675). */
export const mineralRockRadius = 0.76;
/** The share of the way a rock on a slope leans from upright into the
 *  ground's normal, as a face's granite boulder does
 *  (`forest/granite.ts`), so it sits in the slope and not on a point. */
const slopeLean = 0.75;

/** The ground a mineable rock stands on. */
export interface MineralGround {
    readHeightAt(point: { x: number; z: number }): number;
}

const up = new Vector3(0, 1, 0);
const normal = new Vector3();
const lean = new Quaternion();
const yaw = new Quaternion();

/** The sulfur's rock's model id. */
export const sulfurRockModel = "sulfur-rock-node";
/** The sulfur's rock mined: the block with its top struck off. */
export const sulfurRockBrokenModel = "sulfur-rock-node-broken";

/** The rubble a spent rock of either family is drawn as. */
export const rockRubbleModel = "rock-rubble";

/** The mineable rocks' models: each family's whole and broken block. */
export type MineralRockModel =
    | typeof oreRockModel
    | typeof oreRockBrokenModel
    | typeof sulfurRockModel
    | typeof sulfurRockBrokenModel;

/** A seated rock as an instanced draw takes it: the point its lowest
 *  corner stands on, its turn and its scale. */
export interface MineralPlacement {
    position: [number, number, number];
    rotation: Quaternion;
    scale: [number, number, number];
}

/** Where a mineable rock stands, by its model's id. */
export interface MineralSeat {
    model: MineralRockModel;
    x: number;
    z: number;
    yawRadians: number;
    scale: readonly [number, number, number];
}

/** Where a mineable rock of `seat` stands: leaned into the ground's slope and its lowest corner
 *  bedded its file's depth under the ground line under the lowest ground
 *  round its footprint, so it sits in a slope with neither side hanging,
 *  uphill or down. On flat ground it stands upright on its ground line. */
export function seatMineralRock(
    ground: MineralGround,
    { model, x, z, yawRadians, scale }: MineralSeat,
): MineralPlacement {
    lean.setFromUnitVectors(up, readGroundNormal(ground, x, z));
    lean.slerp(new Quaternion(), 1 - slopeLean);
    lean.multiply(yaw.setFromAxisAngle(up, yawRadians));
    const radius = mineralRockRadius * scale[0];
    let lowest = ground.readHeightAt({ x, z });
    for (let index = 0; index < 8; index++) {
        const angle = (index / 8) * Math.PI * 2;
        lowest = Math.min(
            lowest,
            ground.readHeightAt({
                x: x + Math.cos(angle) * radius,
                z: z + Math.sin(angle) * radius,
            }),
        );
    }
    return {
        position: [x, lowest - readDepth(model) * scale[1], z],
        rotation: lean.clone(),
        scale: [...scale],
    };
}

/** Where the rubble of a rock spent at `x`, `z` lies, turned `yawRadians`:
 *  flat on the ground's own slope, its file's ground line on the ground at
 *  its middle, so a slope buries none of its stones and lifts none. Its
 *  height is the turned stones' lowest corner's, which the engine seats a
 *  turned copy on. */
export function seatRubble(
    ground: MineralGround,
    x: number,
    z: number,
    yawRadians: number,
): MineralPlacement {
    const rotation = new Quaternion()
        .setFromUnitVectors(up, readGroundNormal(ground, x, z))
        .multiply(yaw.setFromAxisAngle(up, yawRadians));
    const { hullPoints } = models[rockRubbleModel];
    const corner = new Vector3();
    let lowest = Infinity;
    for (let index = 0; index < hullPoints.length; index += 3)
        lowest = Math.min(
            lowest,
            corner.fromArray(hullPoints, index).applyQuaternion(rotation).y,
        );
    return {
        position: [x, ground.readHeightAt({ x, z }) + lowest, z],
        rotation,
        scale: [1, 1, 1],
    };
}

/** The way out of `ground` at `x`, `z`, over a metre across, in a vector
 *  the next read writes again. */
function readGroundNormal(ground: MineralGround, x: number, z: number) {
    const step = 0.5;
    return normal
        .set(
            ground.readHeightAt({ x: x - step, z }) -
                ground.readHeightAt({ x: x + step, z }),
            2 * step,
            ground.readHeightAt({ x, z: z - step }) -
                ground.readHeightAt({ x, z: z + step }),
        )
        .normalize();
}

/** Metres of `model` under the ground line its file stands on. */
function readDepth(model: MineralRockModel) {
    return -models[model].bounds.min[1];
}
