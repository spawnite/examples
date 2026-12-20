import type { GroundSurface } from "@spawnite/engine";
import { Color } from "three";
import { addPlacement, hashPoint, pickModel, type Scatter } from "./scatter";

//  The island's rock: rounded faceted domes in tight clusters, as the core
//  frame draws them, from the boulder and pebble models in models/.

/** The faceted domes, a metre across, of models/boulder-*.py, which wear
 *  the stone's colour and roughness themselves. */
const boulderModels = ["boulder-a", "boulder-b", "boulder-e"] as const;
const pebbleModel = "pebble";
/** The hill's stone over the fall: the sun at hour 17 stands behind the
 *  hill, so its face is in shade, which the frame lights from the right
 *  as pale rock. A tint over 1 lifts the shore's stone to it there. */
export const hillFaceTint = new Color(1.4, 1.33, 1.25);

/** How far a rock reaches from its middle, as a share of its size: the
 *  hull's widest point, half a metre stretched 1.15 times and pushed out
 *  6%, at any turn. */
const reachShare = 0.62;
/** The lowest ground a pebble lies on: the sea's edge, a worker under it. */
const pebbleLowest = -0.3;

/** A rock's footprint: its middle and its reach. */
export interface Footprint {
    x: number;
    z: number;
    radius: number;
}

/** The lowest ground under a footprint: a rock set there sits in the
 *  slope with no side in the air. */
export function readFootHeight(
    ground: Pick<GroundSurface, "readHeightAt">,
    { x, z, radius }: Footprint,
) {
    let lowest = ground.readHeightAt({ x, z });
    for (const [alongX, alongZ] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
    ])
        lowest = Math.min(
            lowest,
            ground.readHeightAt({
                x: x + alongX * radius,
                z: z + alongZ * radius,
            }),
        );
    return lowest;
}

export interface RockClusterOptions {
    ground: GroundSurface;
    x: number;
    z: number;
    /** Metres the cluster's middle boulder is sunk below the lowest ground
     *  under it, so it reads as bedrock rather than set down. */
    sink: number;
    /** The middle boulder's metres across; its height varies about it. */
    size: number;
    /** Whether a rock or a pebble at a footprint would stand on ground
     *  kept clear, such as a path: a smaller rock or a pebble is left out,
     *  and the middle boulder shrinks the whole cluster until it fits. */
    isKeptOut?: (footprint: Footprint) => boolean;
}

/** A cluster round the spot `x`, `z`: its middle boulder there, a
 *  smaller one leaning on it, and a pebble or two at their feet, all within
 *  the middle boulder's reach, as the frame groups its rocks. A cluster whose
 *  middle boulder reaches ground kept clear shrinks until it fits, and is
 *  left out below half its size. */
export function layRockCluster(scatter: Scatter, options: RockClusterOptions) {
    const { ground, x, z, sink, isKeptOut } = options;
    let { size } = options;
    while (isKeptOut?.({ x, z, radius: size * reachShare })) {
        size *= 0.85;
        if (size < options.size / 2) return;
    }
    layRock(scatter, { ground, x, z, sink, size, salt: 0 });
    const companions = 1;
    const firstAngle = hashPoint(x, z, 21) * Math.PI * 2;
    for (let index = 0; index < companions; index++) {
        const angle = firstAngle + index * 2.1 + hashPoint(x, z, 22 + index);
        const share = 0.4 + hashPoint(x, z, 25 + index) * 0.25;
        const reach = size * (0.38 + share * 0.3);
        const rockX = x + Math.cos(angle) * reach;
        const rockZ = z + Math.sin(angle) * reach;
        const footprint = {
            x: rockX,
            z: rockZ,
            radius: size * share * reachShare,
        };
        if (isKeptOut?.(footprint)) continue;
        layRock(scatter, {
            ground,
            x: rockX,
            z: rockZ,
            sink: sink * share,
            size: size * share,
            salt: index + 1,
        });
    }
    const pebbles = 1 + Math.floor(hashPoint(x, z, 30) * 2);
    for (let index = 0; index < pebbles; index++) {
        const angle = hashPoint(x, z, 31 + index) * Math.PI * 2;
        const reach = size * (0.55 + hashPoint(x, z, 36 + index) * 0.3);
        const pebbleX = x + Math.cos(angle) * reach;
        const pebbleZ = z + Math.sin(angle) * reach;
        const scale = 0.8 + hashPoint(x, z, 46 + index) * 0.7;
        if (isKeptOut?.({ x: pebbleX, z: pebbleZ, radius: scale * reachShare }))
            continue;
        const pebbleFoot = ground.readHeightAt({ x: pebbleX, z: pebbleZ });
        //  A pebble under the sea reads as nothing from the camera.
        if (pebbleFoot < pebbleLowest) continue;
        addPlacement(scatter, pebbleModel, {
            position: [pebbleX, pebbleFoot - 0.05, pebbleZ],
            yawRadians: hashPoint(x, z, 41 + index) * Math.PI * 2,
            scale,
        });
    }
}

export interface RockOptions extends Omit<RockClusterOptions, "isKeptOut"> {
    /** Which rock of its cluster, so each draws its own model and turn. */
    salt: number;
}

/** Which boulder model a rock at `x`, `z` draws, and its height as a
 *  share of its size: squat rather than tall, so none reads as stood on
 *  end. */
export function readRockShape({
    x,
    z,
    salt,
}: Pick<RockOptions, "x" | "z" | "salt">) {
    return {
        model: pickModel(boulderModels, hashPoint(x, z, 8 + salt * 3)),
        heightShare: 0.85 + hashPoint(x, z, 9 + salt * 3) * 0.3,
    };
}

/** One boulder at `x`, `z`, set in the lowest ground under it. */
export function layRock(scatter: Scatter, options: RockOptions) {
    const { ground, x, z, sink, size, salt } = options;
    const { model, heightShare } = readRockShape({ x, z, salt });
    addPlacement(scatter, model, {
        position: [
            x,
            readFootHeight(ground, { x, z, radius: size * 0.4 }) - sink,
            z,
        ],
        yawRadians: hashPoint(x, z, 6 + salt * 3) * Math.PI * 2,
        scale: [size, size * heightShare, size],
    });
}
