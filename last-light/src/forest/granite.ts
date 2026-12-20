import type { InstancePlacement } from "@spawnite/engine";
import { Quaternion, Vector3 } from "three";
import type { GranitePiece } from "./biome";

//  Where the forest stands each granite boulder of its rules: its model,
//  place, turn and scale, from the piece alone, so the dressing draws it
//  and the gathering reads a rock's face from one placement, on the room
//  and on every page.

/** The granite's models, by a piece's `Math.floor(pick * 3)`. */
export const graniteModels = [
    "assets/rock-painted-b.glb",
    "assets/rock-painted-c.glb",
    "assets/rock-painted-a.glb",
] as const;
/** Each granite model's height at scale 1, which a boulder's sink is a
 *  share of. */
export const graniteHeights = [1.3, 1.9, 1.6];
/** Each granite model's footprint, metres from its middle to its edge at
 *  scale 1: the mean of its half widths, from `models.json`'s bounds. */
export const graniteRadii = [1.05, 1.62, 1.02];
/** Metres from `piece`'s middle to its footprint's edge, by its model. */
export function readGraniteRadius(piece: Pick<GranitePiece, "pick" | "scale">) {
    return (
        graniteRadii[Math.floor(piece.pick * graniteModels.length)] *
        piece.scale
    );
}
/** The share of a boulder's height sunk below the ground at its middle. */
export const graniteSink = 0.35;
/** The share of a stone by new homes' height sunk, deeper than the
 *  scattered granite's, so its foot sits in the floor. */
export const homeStoneSink = 0.5;
/** A face's boulder: the share of the way it leans from upright to the
 *  face's normal, and the share of its height sunk below the lowest ground
 *  under it. */
export const graniteFaceLean = 0.75;
export const graniteFaceSink = 0.1;

/** The ground a boulder stands on. */
export interface GraniteGround {
    readHeight(x: number, z: number): number;
    /** The ground's up at a point, written into `out`. */
    readNormal(x: number, z: number, out: Vector3): Vector3;
}

/** One boulder as the dressing draws it. */
export interface GranitePlacement {
    /** Its model's index in `graniteModels`. */
    kind: number;
    position: [number, number, number];
    /** Across, up and across: a boulder stands taller or lower than its
     *  model by its own share. */
    scale: [number, number, number];
    /** Radians about its up, for a boulder that stands upright. */
    yawRadians: number;
    /** Its whole turn, leaned into a face, for a face's boulder; none for
     *  an upright one. */
    rotation?: [number, number, number, number];
}

const up = new Vector3(0, 1, 0);
const normal = new Vector3();

/** The lowest ground at `x`, `z` and on a ring of `radius` round it. */
function readLowestUnder(
    ground: GraniteGround,
    x: number,
    z: number,
    radius: number,
) {
    let lowest = ground.readHeight(x, z);
    for (let index = 0; index < 8; index++) {
        const angle = (index / 8) * Math.PI * 2;
        lowest = Math.min(
            lowest,
            ground.readHeight(
                x + Math.cos(angle) * radius,
                z + Math.sin(angle) * radius,
            ),
        );
    }
    return lowest;
}

/** Where `piece` stands on `ground`, sunk `sinkShare` of its height: an
 *  upright boulder at its middle's ground, or, on a face, leaned into the
 *  face and stood on the lowest ground under it, so it reads as rock
 *  breaking out of the face rather than hanging over its downhill side. */
export function placeGranite(
    piece: GranitePiece,
    sinkShare: number,
    ground: GraniteGround,
): GranitePlacement {
    const kind = Math.floor(piece.pick * graniteModels.length);
    //  A face's boulders lie lower, as ledges breaking out of the slope
    //  rather than stones standing on it.
    const tall =
        (piece.isFace ? 0.5 : 0.7) +
        (piece.isFace ? 0.3 : 0.5) * ((piece.pick * 11) % 1);
    const scale: [number, number, number] = [
        piece.scale,
        piece.scale * tall,
        piece.scale,
    ];
    const yawRadians = piece.pick * 983 * Math.PI * 2;
    if (!piece.isFace) {
        const sink = sinkShare * graniteHeights[kind] * piece.scale * tall;
        return {
            kind,
            position: [
                piece.x,
                ground.readHeight(piece.x, piece.z) - sink,
                piece.z,
            ],
            scale,
            yawRadians,
        };
    }
    const radius = graniteRadii[kind] * piece.scale;
    ground.readNormal(piece.x, piece.z, normal);
    const lean = new Quaternion().slerp(
        new Quaternion().setFromUnitVectors(up, normal),
        graniteFaceLean,
    );
    lean.multiply(new Quaternion().setFromAxisAngle(up, yawRadians));
    return {
        kind,
        position: [
            piece.x,
            readLowestUnder(ground, piece.x, piece.z, radius) -
                graniteFaceSink * graniteHeights[kind] * scale[1],
            piece.z,
        ],
        scale,
        yawRadians,
        rotation: [lean.x, lean.y, lean.z, lean.w],
    };
}

/** The three stock sizes in planting order, in the new shape's units. */
const sizeByKind = [
    [1, 1, 1],
    [3.3 / 1.8, 1.9 / 1.3, 3.2 / 2.4],
    [2.3 / 1.8, 1.6 / 1.3, 1.8 / 2.4],
] as const;
const tintByKind = ["#ffffff", "#f3f2ed", "#ededf1"] as const;

interface GranitePlacements {
    granitePlacements: InstancePlacement[][];
}

/** Pools the Valley's scenery into one model, each seeded seat kept. */
export function listValleyGranite({
    granitePlacements,
}: GranitePlacements): InstancePlacement[] {
    return granitePlacements.flatMap((placements, kind) => {
        const [width, height, depth] = sizeByKind[kind];
        return placements.map((placement): InstancePlacement => {
            const scale = placement.scale ?? 1;
            const [x, y, z] =
                typeof scale === "number" ? [scale, scale, scale] : scale;
            return {
                ...placement,
                scale: [x * width, y * height, z * depth],
                tint: tintByKind[kind],
            };
        });
    });
}
