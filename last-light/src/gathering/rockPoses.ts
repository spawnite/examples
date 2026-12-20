import { hashNumbers, measureLength } from "@spawnite/engine/core";
import { Triangle, Vector3, type Vector3Like } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import {
    MinedState,
    minedStates,
    oreRockBrokenModel,
    oreRockModel,
    seatMineralRock,
    seatRubble,
    type MineralGround,
    type MineralPlacement,
    type MineralRockModel,
} from "../content/mineral-rock";
import {
    sulfurRockBrokenModel,
    sulfurRockModel,
} from "../content/mineral-rock";
import models from "../models.json";
import { NodeKind, nodeHealth } from "./kinds";
import { readStoneMatrix, type StoneHull } from "./stoneFace";

//  Last Light's mineable rocks, ore and sulfur, as the room's state stands
//  them: one pose for each stage of a site, from which a page draws the
//  rock, the pick's contact reads its face and the node's entity stands
//  its solid, so what a player sees, strikes and bumps into is one shape.
//  A rock is whole, half mined and its last piece while it has health
//  left, in thirds of a whole node's. A spent one is drawn as loose grey
//  stones of their own model, and its last piece's solid stays on the room
//  as a trigger, so it stops nobody and hides nobody until the dawn renews
//  it.

/** A kind of node the gathering stands as a mineable rock. */
export type MineralKind = NodeKind.OreOutcrop | NodeKind.SulfurVein;

/** Whether a node of `kind` stands as a mineable rock. */
export function isMineralKind(kind: NodeKind): kind is MineralKind {
    return kind === NodeKind.OreOutcrop || kind === NodeKind.SulfurVein;
}

/** Each kind's whole and broken block. */
const rockModels: Record<
    MineralKind,
    { whole: MineralRockModel; broken: MineralRockModel }
> = {
    [NodeKind.OreOutcrop]: { whole: oreRockModel, broken: oreRockBrokenModel },
    [NodeKind.SulfurVein]: {
        whole: sulfurRockModel,
        broken: sulfurRockBrokenModel,
    },
};

/** The stage a rock with `health` left stands in, by thirds of a whole
 *  node's health: whole over two thirds, half mined over one third, its
 *  last piece while any is left, and null once spent. No tier's hit takes
 *  more than a third, so every pick shows each stage: a first-tier pick's
 *  eight hits two or three to a stage, a third-tier pick's four one or two. */
export function readMinedState(health: number): MinedState | null {
    if (health <= 0) return null;
    if (health * 3 > nodeHealth * 2) return MinedState.Full;
    if (health * 3 > nodeHealth) return MinedState.Half;
    return MinedState.Last;
}

/** Where a page draws a copy of a model: its place, turn and scale. */
export type RockPlace = Pick<StoneHull, "position" | "rotation" | "scale">;

/** A site's rock in every stage, each a pose of its own: whole, half
 *  mined and its last piece, and the place its rubble is drawn at once
 *  spent. */
export type MineralRock = Record<MinedState, StoneHull> & {
    rubble: RockPlace;
};

/** A site's rock of `kind` at `x`, `z` on `ground`, turned `yawRadians`:
 *  each stage seated on the slope as `seatMineralRock` seats it. The same
 *  on the room and every page, from the site alone. */
export function poseMineralRock(
    ground: MineralGround,
    kind: MineralKind,
    x: number,
    z: number,
    yawRadians: number,
): MineralRock {
    const { whole, broken } = rockModels[kind];
    const readPlace = ({
        position,
        rotation: turn,
        scale,
    }: MineralPlacement): RockPlace => ({
        position,
        rotation: [turn.x, turn.y, turn.z, turn.w],
        scale,
    });
    const pose = (
        model: MineralRockModel,
        scale: readonly [number, number, number],
    ): StoneHull => ({
        model,
        ...readPlace(
            seatMineralRock(ground, { model, x, z, yawRadians, scale }),
        ),
    });
    const stage = (state: MinedState) =>
        pose(
            minedStates[state].isBroken ? broken : whole,
            minedStates[state].scale,
        );
    return {
        [MinedState.Full]: stage(MinedState.Full),
        [MinedState.Half]: stage(MinedState.Half),
        [MinedState.Last]: stage(MinedState.Last),
        rubble: readPlace(seatRubble(ground, x, z, yawRadians)),
    };
}

/** The pose `rock` stands in with `health` left, whose face a strike on it
 *  meets: its stage's, and for a spent one the last piece's, which its
 *  spending hit struck. */
export function readRockPose(rock: MineralRock, health: number): StoneHull {
    return rock[readMinedState(health) ?? MinedState.Last];
}

/** The pose the pick's reach on `rock` is judged against, at every
 *  stage: the whole rock's. Each strike draws the rock smaller, and its
 *  last piece a third smaller, so a reach judged on the drawn stage missed
 *  from where the rest of the rock was mined, and on a slope from the
 *  half-mined stage on (`test/gathering/lastStrike.test.ts`). The solid
 *  and the point's contact stay the drawn stage's. */
export function readStrikePose(rock: MineralRock): StoneHull {
    return rock[MinedState.Full];
}

/** The pose the crosshair aims at on `rock` with `health` left: its
 *  stage's, never smaller than the half-mined block, so the last piece
 *  stands as large a mark as the half block, while a ray over a mined
 *  rock still reaches a whole one behind it. */
export function readAimPose(rock: MineralRock, health: number): StoneHull {
    return readMinedState(health) === MinedState.Full
        ? rock[MinedState.Full]
        : rock[MinedState.Half];
}

//  Each pose's solid corners, about the foot they were read from.
const colliderPoints = new WeakMap<StoneHull, Map<string, number[]>>();
const corner = new Vector3();

/** The corners of `pose`'s solid, its model's baked collision hull as the
 *  engine stands the drawn copy, in the axes of a node entity standing
 *  upright at `foot`: what the node's collider is shaped of. */
export function readRockColliderPoints(
    pose: StoneHull,
    foot: Vector3Like,
): readonly number[] {
    const key = `${foot.x},${foot.y},${foot.z}`;
    let byFoot = colliderPoints.get(pose);
    const kept = byFoot?.get(key);
    if (kept) return kept;
    const matrix = readStoneMatrix(pose);
    const hull = models[pose.model].collider.hull;
    const points: number[] = [];
    for (let index = 0; index < hull.length; index += 3) {
        corner.fromArray(hull, index).applyMatrix4(matrix);
        points.push(corner.x - foot.x, corner.y - foot.y, corner.z - foot.z);
    }
    if (!byFoot) colliderPoints.set(pose, (byFoot = new Map()));
    byFoot.set(key, points);
    return points;
}

//  Each triangular face has a normal, a plane constant and three vertices.
const faceSize = 13;
const colliderHulls = new WeakMap<readonly number[], Float64Array>();

/** Packs the hull of a rock solid for capsule distance queries. The
 *  vertices keep the distance exact around edges and corners, and double
 *  precision preserves the contact boundary. */
export function readColliderHull(points: readonly number[]): Float64Array {
    const kept = colliderHulls.get(points);
    if (kept) return kept;
    const corners: Vector3[] = [];
    for (let index = 0; index < points.length; index += 3)
        corners.push(
            new Vector3(points[index], points[index + 1], points[index + 2]),
        );
    const { faces } = new ConvexHull().setFromPoints(corners);
    const packed = new Float64Array(faces.length * faceSize);
    let offset = 0;
    for (const { normal, constant, edge } of faces) {
        normal.toArray(packed, offset);
        packed[offset + 3] = constant;
        edge.tail().point.toArray(packed, offset + 4);
        edge.head().point.toArray(packed, offset + 7);
        edge.next.head().point.toArray(packed, offset + 10);
        offset += faceSize;
    }
    colliderHulls.set(points, packed);
    return packed;
}

/** Metres apart a capsule and a solid still touch: the engine reads two
 *  bodies as touching within twice the character controller's 1 cm
 *  offset. */
const touchingDistance = 0.02;
/** Metres along a capsule's axis its nearest point is found to. */
const axisTolerance = 1e-4;
const sample = new Vector3();
const nearest = new Vector3();
const facet = new Triangle();

/** Metres from `point` to `hull`, 0 inside it: the nearest of the faces
 *  it stands in front of, since only those face it. */
function measureHullDistance(hull: Float64Array, point: Vector3) {
    let least = Infinity;
    for (let offset = 0; offset < hull.length; offset += faceSize) {
        const dot =
            hull[offset] * point.x +
            hull[offset + 1] * point.y +
            hull[offset + 2] * point.z;
        if (dot - hull[offset + 3] <= 0) continue;
        facet.a.fromArray(hull, offset + 4);
        facet.b.fromArray(hull, offset + 7);
        facet.c.fromArray(hull, offset + 10);
        facet.closestPointToPoint(point, nearest);
        least = Math.min(least, nearest.distanceTo(point));
    }
    return least === Infinity ? 0 : least;
}

/** Whether a capsule of `radius` round the segment from `bottom` to
 *  `top` touches `hull`, in the hull's own axes, as the physics' overlap
 *  reads it. The distance from a point on the axis to a convex hull is
 *  convex along the axis, so a golden-section search finds its least. */
export function isCapsuleNearHull(
    hull: Float64Array,
    bottom: Vector3Like,
    top: Vector3Like,
    radius: number,
): boolean {
    const reach = radius + touchingDistance;
    const measure = (share: number) =>
        measureHullDistance(
            hull,
            sample.set(
                bottom.x + (top.x - bottom.x) * share,
                bottom.y + (top.y - bottom.y) * share,
                bottom.z + (top.z - bottom.z) * share,
            ),
        );
    const length = measureLength(
        top.x - bottom.x,
        top.y - bottom.y,
        top.z - bottom.z,
    );
    const golden = (Math.sqrt(5) - 1) / 2;
    let low = 0;
    let high = 1;
    let left = high - golden;
    let right = low + golden;
    let atLeft = measure(left);
    let atRight = measure(right);
    while ((high - low) * length > axisTolerance) {
        if (Math.min(atLeft, atRight) <= reach) return true;
        if (atLeft <= atRight) {
            high = right;
            right = left;
            atRight = atLeft;
            left = high - golden * (high - low);
            atLeft = measure(left);
        } else {
            low = left;
            left = right;
            atLeft = atRight;
            right = low + golden * (high - low);
            atRight = measure(right);
        }
    }
    return Math.min(atLeft, atRight, measure(0), measure(1)) <= reach;
}

/** Radians a sulfur rock at `x`, `z` is turned, the same on every page:
 *  its centimetres hashed, as a placed rock with no piece of its own. */
export function readRockYaw(x: number, z: number) {
    return (
        hashNumbers(Math.round(x * 100), Math.round(z * 100), 7) * Math.PI * 2
    );
}
