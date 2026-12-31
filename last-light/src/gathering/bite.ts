import { MathUtils, type Vector3 } from "three";
import axeHold from "../woodsman/axeHold.json";
import pickHold from "../woodsman/pickHold.json";
import { NodeKind, nodeGathers, Tool } from "./kinds";

//  Where the chop's blade meets a trunk and the pick's point meets a stone,
//  and how far from the bark or the face a swing reaches. The chop's keys put the edge at one place in front of the
//  woodsman; a page turns and slides his drawn body toward the trunk he
//  swings at so the edge meets its bark, within a bound, as Unreal's motion
//  warping lands a melee strike on its target. The camera and the room's
//  character stay where they are. The reach a swing takes is the clip's
//  edge plus that slide, so the blade meets the bark from every stance a
//  swing is taken from.

/** Where the chop's keys put the blade's edge while it holds in the wood,
 *  metres from his feet: to his right, up and ahead
 *  (scripts/woodsman/chop.py). */
export const chopBite = {
    right: axeHold.bite[0],
    up: axeHold.bite[1],
    ahead: axeHold.bite[2],
} as const;

/** Where the pick's keys put its point while it holds in the stone,
 *  metres from his feet: to his right, up and ahead, low into a boulder's
 *  face (scripts/woodsman/pick.py). */
export const pickBite = {
    right: pickHold.bite[0],
    up: pickHold.bite[1],
    ahead: pickHold.bite[2],
} as const;

/** Where each swung tool's keys put the part that bites. */
export const toolBites = {
    [Tool.Axe]: chopBite,
    [Tool.Pick]: pickBite,
} as const;

/** Metres a page slides the drawn body toward or away from a trunk for the
 *  chop: a body detached further reads as sliding over the ground. */
export const maxWarpSlide = 0.5;
/** Metres the chop may rise or fall over its slide. A 0.5 m slide on
 *  the controller's 50-degree walking slope changes height by about 0.6 m. */
export const maxChopGroundOffset = 0.6;
/** Radians a page turns the drawn body toward a trunk for the chop. */
export const maxWarpTurnRadians = Math.PI / 3;

/** Metres across the ground from a trunk's bark to the chopper's feet
 *  within which his blade meets it: the clip's edge and the warp's
 *  slide. */
export const swingReachPastBark =
    Math.hypot(chopBite.right, chopBite.ahead) + maxWarpSlide;
/** Metres across the ground from a stone's face to the striker's feet
 *  within which his pick's point meets it: the clip's point and the warp's
 *  slide. */
export const pickReachPastFace =
    Math.hypot(pickBite.right, pickBite.ahead) + maxWarpSlide;

/** A point across the ground in the world, metres along x and z. */
export interface GroundPoint {
    x: number;
    z: number;
}

/** A point across the ground in the chopper's axes, metres to his right
 *  and ahead. */
export interface BodyPoint {
    right: number;
    ahead: number;
}

/** How a page turns and slides the drawn body for the chop. */
export interface ChopWarpResult {
    /** Radians toward his right. */
    turnRadians: number;
    /** Metres toward the bite, back where below 0. */
    slide: number;
}

/** The turn and the slide that carry the clip's biting part, at
 *  `clipBite`, the chop's edge by default, onto `bite`, the bark's or the
 *  face's point in the striker's axes, each within its bound. */
export function measureChopWarp(
    bite: BodyPoint,
    clipBite: BodyPoint = chopBite,
): ChopWarpResult {
    const turn =
        Math.atan2(bite.right, bite.ahead) -
        Math.atan2(clipBite.right, clipBite.ahead);
    const slide =
        Math.hypot(bite.right, bite.ahead) -
        Math.hypot(clipBite.right, clipBite.ahead);
    return {
        turnRadians: MathUtils.clamp(
            turn,
            -maxWarpTurnRadians,
            maxWarpTurnRadians,
        ),
        slide: MathUtils.clamp(slide, -maxWarpSlide, maxWarpSlide),
    };
}

/** What `placeBite` reads. */
export interface PlaceBiteOptions {
    /** The trunk's axis across the ground. */
    trunk: GroundPoint;
    barkRadius: number;
    /** The way across the ground from the trunk toward its chopper, a unit
     *  vector. */
    toward: GroundPoint;
    /** The world height the edge bites at. */
    height: number;
}

/** Writes into `out` the point on the bark that faces the chopper, at the
 *  edge's height: where his blade bites and its chips leave. */
export function placeBite(
    out: Vector3,
    { trunk, barkRadius, toward, height }: PlaceBiteOptions,
) {
    return out.set(
        trunk.x + toward.x * barkRadius,
        height,
        trunk.z + toward.z * barkRadius,
    );
}

/** Whether feet at `at` stand within a swing's reach of the trunk at
 *  `trunk` whose bark stands `barkRadius` from its axis, across the
 *  ground: the hatchet's reach past the bark, or `reachPast` for another
 *  tool, such as the pick's past a stone's face. */
export function isWithinSwingReach(
    at: GroundPoint,
    trunk: GroundPoint,
    barkRadius: number,
    reachPast = swingReachPastBark,
) {
    return Math.hypot(at.x - trunk.x, at.z - trunk.z) - barkRadius <= reachPast;
}

/** Seconds into the chop or the pick's stroke the warp is whole by, holds
 *  to and lets go by: it turns him over the wind-up, holds while the edge
 *  or the point is in, and eases back as he comes to the ready
 *  (scripts/woodsman/chop.py and pick.py, which keep one beat). */
const warpTimes = { from: 0.05, whole: 0.4, holdTo: 0.7, gone: 1.15 };

/** Seconds into a stroke the warp of one that no swing follows lets go
 *  from: the last stroke's, which lowers the tool past the strike. */
export const lastStrokeLetGoSeconds = warpTimes.holdTo;

/** The share of the warp a stroke takes `seconds` in where his stand-off
 *  holds from one swing to the next on the same node, as a man chopping
 *  sets his feet once: from `carried`, the share the swing before left
 *  him at, up to whole over the wind-up, held until `letGoSeconds`, where
 *  a swing that follows takes it on, then eased back as he comes to the
 *  ready. */
export function readHeldWarpShare(
    seconds: number,
    carried: number,
    letGoSeconds: number,
) {
    const { from, whole, holdTo, gone } = warpTimes;
    if (seconds <= letGoSeconds)
        return (
            carried + (1 - carried) * MathUtils.smoothstep(seconds, from, whole)
        );
    const easeSeconds = gone - holdTo;
    return (
        1 -
        MathUtils.smoothstep(seconds, letGoSeconds, letGoSeconds + easeSeconds)
    );
}

/** The tool a swing at `kind` strikes with: the hatchet at a trunk, the
 *  pick at a stone. */
export function readSwingTool(kind: NodeKind): Tool {
    return nodeGathers[kind].tool;
}

/** Whether the hatchet's chop bites `kind`: a trunk felled with the axe. */
export function isChoppedTrunk(kind: NodeKind) {
    return readSwingTool(kind) === Tool.Axe;
}

/** Whether the pick's stroke strikes `kind`: a rock or a sulfur vein,
 *  broken with the pick. */
export function isStruckStone(kind: NodeKind) {
    return readSwingTool(kind) === Tool.Pick;
}
