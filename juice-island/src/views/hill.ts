import type { GroundSurface, InstancePlacement } from "@spawnite/engine";
import { isInZone, waterfall, type Zone } from "../land/layout";
import models from "../models.json";
import { type Footprint, hillFaceTint } from "./rocks";
import { addPlacement, hashPoint, type Scatter } from "./scatter";

//  The hill above the waterfall: mossy rock terraces stepping up its face
//  with flowers along their upper edges, tree ferns on its crown and on its
//  steps, shrubs between, and the fall's channel clear, as Animal
//  Crossing's tiered cliffs frame a waterfall.

/** A model's name in the game's manifest. */
type ModelName = keyof typeof models;

/** A ledge model, built by its models/ledge-*.py, and its base's extent
 *  and height at scale 1, from the model manifest. */
interface LedgeModel {
    model: ModelName;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    height: number;
}

function readLedge(model: ModelName): LedgeModel {
    const { min, max } = models[model].bounds;
    return {
        model,
        minX: min[0],
        maxX: max[0],
        minZ: min[2],
        maxZ: max[2],
        height: max[1],
    };
}

const ledgeModels = [readLedge("ledge-terrace"), readLedge("ledge-a")];
/** A ledge's scale along the slope's contour and out from it. */
const ledgeScale: [along: number, out: number] = [4.6, 3.6];
/** Metres a ledge's base sinks below the lowest ground under it, and the
 *  most the ground may rise across it: the hill's steepest steps rise
 *  up to 6.7 m, and a taller ledge stands as a tower over the shore. */
const ledgeSink = 0.2;
const ledgeRise = 7;
/** The share a piece shrinks by each try to fit, and the smallest share of
 *  its size it may shrink to before it is left out. */
const shrinkStep = 0.85;
const smallestShare = 0.5;

/** A tree fern's scale at its smallest, before its draw adds a quarter. */
const fernScale = 1.15;

/** How far a model reaches across the ground from its origin at scale 1:
 *  its hull's farthest point, which bounds every vertex at any turn. */
function readReach(model: ModelName) {
    const points = models[model].hullPoints;
    let reach = 0;
    for (let index = 0; index < points.length; index += 3)
        reach = Math.max(reach, Math.hypot(points[index], points[index + 2]));
    return reach;
}

/** The fall's water from the crown's lip to its pool, which no fern or
 *  ledge reaches into. */
export const fallChannel: Zone = {
    centre: [waterfall.centre[0], -31],
    size: [4, 11],
};

/** The ground's rise per metre past which a cell is the hill's face, the
 *  height above which it is the crown, and the metres up the slope from a
 *  face cell's ledge to the step above it. */
const faceSlope = 0.7;
const crownHeight = 9;
const ledgeStep = 1.1;
/** The share of a face's ledges that carry flowers along their upper
 *  edge, as Animal Crossing's players line their cliff edges. */
const flowerShare = 0.35;

/** Where the hill's pieces go: its ledges among the island's rocks, its
 *  shrubs and flowers among the plants, and its tree ferns in a batch of
 *  their own; and the ground the island keeps clear, such as its paths. */
export interface HillDressing {
    rock: Scatter;
    plants: Scatter;
    ferns: InstancePlacement[];
    isKeptOut: (footprint: Footprint) => boolean;
}

/** A spot on the hill, and the ground it stands on. */
export interface HillCell {
    ground: Pick<GroundSurface, "readHeightAt">;
    x: number;
    z: number;
    height: number;
}

/** Dress one cell of the hill: on its face a ledge, with another ledge or
 *  a fern a step above it; on its crown and gentler ground a fern or a
 *  shrub. */
export function layHillCell(dressing: HillDressing, cell: HillCell) {
    const { ground, x, z, height } = cell;
    const heightAt = (atX: number, atZ: number) =>
        ground.readHeightAt({ x: atX, z: atZ });
    const slopeX = (heightAt(x + 1, z) - heightAt(x - 1, z)) / 2;
    const slopeZ = (heightAt(x, z + 1) - heightAt(x, z - 1)) / 2;
    const slope = Math.hypot(slopeX, slopeZ);
    const roll = hashPoint(x, z, 5);
    if (height < crownHeight && slope > faceSlope) {
        const downhill: Downhill = [-slopeX / slope, -slopeZ / slope];
        layLedge(dressing, cell, downhill);
        const upX = x - downhill[0] * ledgeStep;
        const upZ = z - downhill[1] * ledgeStep;
        const step = { ground, x: upX, z: upZ, height: heightAt(upX, upZ) };
        if (roll < 0.72) layLedge(dressing, step, downhill);
        else layFern(dressing, step);
        return;
    }
    const fernShare = height > crownHeight ? 0.6 : 0.45;
    if (roll < fernShare) layFern(dressing, cell);
    else if (roll < fernShare + 0.35) {
        const model = hashPoint(x, z, 8) < 0.7 ? "leafy-shrub" : "flower-bush";
        const scale = fitPlant(
            dressing,
            model,
            x,
            z,
            1.3 + hashPoint(x, z, 7) * 0.6,
        );
        if (scale)
            addPlacement(dressing.plants, model, {
                position: [x, height, z],
                yawRadians: hashPoint(x, z, 6) * Math.PI * 2,
                scale,
            });
    }
}

/** Whether a piece reaching `radius` from `x`, `z` would stand in the
 *  fall's channel or on ground the island keeps clear. */
function isBlocked(
    dressing: HillDressing,
    x: number,
    z: number,
    radius: number,
) {
    return (
        isInZone(fallChannel, x, z, radius) ||
        dressing.isKeptOut({ x, z, radius })
    );
}

/** A plant's scale, shrunk from `scale` until no part of it reaches the
 *  channel or the ground kept clear; undefined below half of it, where
 *  the plant is left out. */
function fitPlant(
    dressing: HillDressing,
    model: ModelName,
    x: number,
    z: number,
    scale: number,
) {
    const reach = readReach(model);
    for (
        let fitted = scale;
        fitted >= scale * smallestShare;
        fitted *= shrinkStep
    )
        if (!isBlocked(dressing, x, z, reach * fitted)) return fitted;
    return undefined;
}

function layFern(dressing: HillDressing, { x, z, height }: HillCell) {
    const scale = fitPlant(
        dressing,
        "tree-fern",
        x,
        z,
        fernScale * (1 + hashPoint(x, z, 7) * 0.25),
    );
    if (scale)
        dressing.ferns.push({
            position: [x, height - 0.1, z],
            yawRadians: hashPoint(x, z, 6) * Math.PI * 2,
            scale,
        });
}

/** The ground's way down at a spot, a unit vector in x and z. */
type Downhill = [x: number, z: number];

/** A point of a ledge's base, `alongX` and `alongZ` in its model's
 *  metres, scaled and turned about y as the placement draws it. */
function placePoint(
    { x, z, turn }: { x: number; z: number; turn: number },
    [scaleX, scaleZ]: [number, number],
    alongX: number,
    alongZ: number,
): [number, number] {
    const localX = alongX * scaleX;
    const localZ = alongZ * scaleZ;
    return [
        x + localX * Math.cos(turn) + localZ * Math.sin(turn),
        z - localX * Math.sin(turn) + localZ * Math.cos(turn),
    ];
}

/** Metres between two points sampled over a ledge's base, and the reach
 *  each point checks, half the grid's diagonal, so no ground between them
 *  goes unchecked. */
const footprintSpacing = 0.5;
const footprintReach = footprintSpacing * Math.SQRT1_2;

/** Points over a ledge's whole base, `footprintSpacing` apart, edges
 *  included. */
function listBasePoints(
    place: { x: number; z: number; turn: number },
    size: [number, number],
    ledge: LedgeModel,
) {
    const points: [number, number][] = [];
    const stepsX = Math.ceil(
        ((ledge.maxX - ledge.minX) * size[0]) / footprintSpacing,
    );
    const stepsZ = Math.ceil(
        ((ledge.maxZ - ledge.minZ) * size[1]) / footprintSpacing,
    );
    for (let indexX = 0; indexX <= stepsX; indexX++)
        for (let indexZ = 0; indexZ <= stepsZ; indexZ++)
            points.push(
                placePoint(
                    place,
                    size,
                    ledge.minX + ((ledge.maxX - ledge.minX) * indexX) / stepsX,
                    ledge.minZ + ((ledge.maxZ - ledge.minZ) * indexZ) / stepsZ,
                ),
            );
    return points;
}

/** A ledge across the slope, its front turned downhill. Its base sinks
 *  below the lowest ground under it and its top meets the highest, so no
 *  edge stands in the air and it reads as a step out of the slope. One
 *  that reaches the channel or ground kept clear, or spans too steep a
 *  drop, shrinks until it fits, or is left out. */
function layLedge(
    dressing: HillDressing,
    { ground, x, z }: HillCell,
    [downX, downZ]: Downhill,
) {
    const ledge = ledgeModels[hashPoint(x, z, 8) < 0.5 ? 0 : 1];
    const place = { x, z, turn: Math.atan2(-downX, -downZ) };
    const stretch = 0.85 + hashPoint(x, z, 9) * 0.35;
    for (let share = 1; share >= smallestShare; share *= shrinkStep) {
        const size: [number, number] = [
            ledgeScale[0] * stretch * share,
            ledgeScale[1] * share,
        ];
        const points = listBasePoints(place, size, ledge);
        if (
            points.some(([atX, atZ]) =>
                isBlocked(dressing, atX, atZ, footprintReach),
            )
        )
            continue;
        const heights = points.map(([atX, atZ]) =>
            ground.readHeightAt({ x: atX, z: atZ }),
        );
        const lowest = Math.min(...heights);
        const highest = Math.max(...heights);
        if (highest - lowest > ledgeRise) continue;
        const base = lowest - ledgeSink;
        addPlacement(dressing.rock, ledge.model, {
            position: [x, base, z],
            yawRadians: place.turn,
            scale: [size[0], (highest - base) / ledge.height, size[1]],
            tint: hillFaceTint,
        });
        layEdgeFlowers(dressing, { ground, x, z }, place, size, ledge);
        return;
    }
}

/** Flowers along a ledge's upper edge, where its top meets the slope, on
 *  a share of the ledges. */
function layEdgeFlowers(
    dressing: HillDressing,
    { ground, x, z }: Pick<HillCell, "ground" | "x" | "z">,
    place: { x: number; z: number; turn: number },
    size: [number, number],
    ledge: LedgeModel,
) {
    if (hashPoint(x, z, 11) >= flowerShare) return;
    for (const alongX of [ledge.minX * 0.5, ledge.maxX * 0.5]) {
        const [atX, atZ] = placePoint(place, size, alongX, ledge.maxZ * 1.1);
        const scale = fitPlant(
            dressing,
            "flower-bush",
            atX,
            atZ,
            0.9 + hashPoint(atX, atZ, 13) * 0.4,
        );
        if (!scale) continue;
        addPlacement(dressing.plants, "flower-bush", {
            position: [atX, ground.readHeightAt({ x: atX, z: atZ }), atZ],
            yawRadians: hashPoint(atX, atZ, 12) * Math.PI * 2,
            scale,
        });
    }
}
