import { MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import {
    findGroundHeight,
    solveTwoBoneIk,
    type PosedModel,
    type World,
} from "@spawnite/engine";
import { maxChopGroundOffset } from "../gathering/bite";

//  The feet under the chop's warp: each foot stands where the clip put it
//  until its step, then steps on a low arc to where the warp's whole turn
//  and slide put it, the first foot as the body starts to move and the
//  second as it arrives, so a warp toward or away from a trunk reads as
//  two steps rather than a slide over the ground. The steps follow the
//  warp's share, so a warp easing back steps the feet back the other way,
//  the second foot first.
//  ponytail: the game steps the feet itself, on arcs over the ground's
//  height at each end and with one step a foot whatever the distance. An
//  engine root warp that places the feet, as Unreal's motion warping does
//  with its foot placement, would lift it.

/** The steps overlap just enough for the second foot to lift as the
 *  first lands. A wider overlap lifts both feet together in a hop. */
const stepSpan = 0.55;

/** The most a foot lifts at a step's middle, in metres, and its lift for
 *  each metre it travels, so a short step lifts less. */
const stepLift = { most: 0.07, perMetre: 0.4 };

/** How far each foot has stepped at `share` of the warp: the first foot's,
 *  then the second's, each from 0, where the clip put it, to 1, where the
 *  whole warp puts it. */
export function readStepShares(share: number): [number, number] {
    //  The warp already eases, and stepFeet eases each foot's travel
    //  inside its lift. Easing here too snaps the foot across in midair.
    return [
        MathUtils.clamp(share / stepSpan, 0, 1),
        MathUtils.clamp((share - (1 - stepSpan)) / stepSpan, 0, 1),
    ];
}

/** Metres a foot that travels `travel` metres stands lifted at `stepped`
 *  of its step. */
export function readStepLift(stepped: number, travel: number) {
    return (
        Math.sin(Math.PI * MathUtils.clamp(stepped, 0, 1)) *
        Math.min(stepLift.most, travel * stepLift.perMetre)
    );
}

/** Seconds his feet take to ease between where the steps put them and
 *  where his legs do, as the stroke's legs ease in and out. */
const feetEaseSeconds = 0.2;

/** The weight his feet stand where the steps put them by, moved from
 *  `from` toward `to` over `seconds`, at most the whole way in
 *  `feetEaseSeconds`; `to` at once where `from` is null, as a warp starts. */
export function easeFeetWeight({
    from,
    to,
    seconds,
}: {
    from: number | null;
    to: number;
    seconds: number;
}) {
    if (from === null) return to;
    const most = Math.max(0, seconds) / feetEaseSeconds;
    return from + MathUtils.clamp(to - from, -most, most);
}

/** The warp a foot steps with: radians to his right and metres along the
 *  ground in the root's parent's axes, both whole. */
export interface StepWarp {
    turnRadians: number;
    slide: Vector3;
}

/** One leg's bones and where its foot stood before the warp, this frame. */
interface Leg {
    upper: "leftUpperLeg" | "rightUpperLeg";
    lower: "leftLowerLeg" | "rightLowerLeg";
    foot: "leftFoot" | "rightFoot";
    place: Vector3;
    turn: Quaternion;
}

/** The feet of one body as a page steps them. */
export interface ChopFeet {
    legs: [Leg, Leg];
    /** The leg that steps first, chosen as the warp starts; -1 before. */
    lead: -1 | 0 | 1;
}

export function createChopFeet(): ChopFeet {
    const leg = (side: "left" | "right"): Leg => ({
        upper: `${side}UpperLeg`,
        lower: `${side}LowerLeg`,
        foot: `${side}Foot`,
        place: new Vector3(),
        turn: new Quaternion(),
    });
    return { legs: [leg("left"), leg("right")], lead: -1 };
}

/** A model root's place and turn in its parent. */
export interface RootBase {
    position: Vector3;
    quaternion: Quaternion;
}

//  Scratch for the reads before the warp.
const fromRoot = new Matrix4();
const onBase = new Matrix4();
const rootTurn = new Quaternion();
const baseTurn = new Quaternion();

/** Reads into `feet` where `posed`'s feet stand, in the world, with its
 *  root on `base`, its own place before any warp: the root a warp wrote
 *  stays where it was written until the next write. */
export function readFeetBeforeWarp(
    posed: PosedModel,
    feet: ChopFeet,
    base: RootBase,
) {
    const root = posed.rawRoot;
    if (!root.parent) return false;
    root.updateWorldMatrix(true, false);
    fromRoot.copy(root.matrixWorld).invert();
    onBase
        .compose(base.position, base.quaternion, root.scale)
        .premultiply(root.parent.matrixWorld);
    root.getWorldQuaternion(rootTurn).invert();
    root.parent.getWorldQuaternion(baseTurn).multiply(base.quaternion);
    for (const leg of feet.legs) {
        const foot = posed.humanBone(leg.foot);
        if (!foot) return false;
        foot.readWorldPosition(leg.place)
            .applyMatrix4(fromRoot)
            .applyMatrix4(onBase);
        foot.readWorldRotation(leg.turn)
            .premultiply(rootTurn)
            .premultiply(baseTurn);
    }
    return true;
}

//  Scratch, written in place each frame.
const ends = [new Vector3(), new Vector3()];
const target = new Vector3();
const yaw = new Quaternion();
const parentTurn = new Quaternion();
const parentInverse = new Quaternion();
const footTurn = new Quaternion();
const up = new Vector3(0, 1, 0);

/** Writes into `out` where `place`, a point in the world under `parent`,
 *  stands once `stepped` of `warp` turns and slides it. */
function warpPlace(
    out: Vector3,
    place: Vector3,
    parent: Object3D,
    warp: StepWarp,
    stepped: number,
) {
    parent.worldToLocal(out.copy(place));
    yaw.setFromAxisAngle(up, -warp.turnRadians * stepped);
    out.applyQuaternion(yaw).addScaledVector(warp.slide, stepped);
    return parent.localToWorld(out);
}

/** The ground's height under `place` from `world`'s Landscape, or
 *  `place`'s own where it has none. */
function readGround(world: World, place: Vector3) {
    return findGroundHeight(world, { x: place.x, z: place.z }) ?? place.y;
}

/** Steps `posed`'s feet, read before the warp into `feet`, for `share` of
 *  `warp`, by `weight`, how far they stand where the steps put them, and,
 *  where `isRootOnGround`, lowers or raises the warped root onto the
 *  ground where it now stands. */
export function stepFeet({
    world,
    posed,
    feet,
    warp,
    share,
    weight,
    rootBefore,
    isRootOnGround,
}: {
    world: World;
    posed: PosedModel;
    feet: ChopFeet;
    warp: StepWarp;
    share: number;
    weight: number;
    /** The root's place in the world on its own base, before any warp. */
    rootBefore: Vector3;
    /** Whether the root follows the ground's height where the warp puts
     *  it, or keeps its own, as one whose warp was solved for it must. */
    isRootOnGround: boolean;
}) {
    const root = posed.rawRoot;
    const parent = root.parent;
    if (!parent || weight <= 0) return;
    // The root follows the slope without letting a cliff pull it far
    // from the character. The feet's pose weight only affects their IK.
    if (isRootOnGround) {
        root.getWorldPosition(target);
        const groundOffset =
            readGround(world, target) - readGround(world, rootBefore);
        root.position.y += MathUtils.clamp(
            groundOffset,
            -maxChopGroundOffset,
            maxChopGroundOffset,
        );
    }
    if (feet.lead === -1) {
        //  The foot that travels further steps first, as a man stepping
        //  back from a trunk moves the nearer foot first.
        const travel = feet.legs.map(({ place }, index) =>
            warpPlace(ends[index], place, parent, warp, 1).distanceTo(place),
        );
        feet.lead = travel[0] >= travel[1] ? 0 : 1;
    }
    const stepped = readStepShares(share);
    parent.getWorldQuaternion(parentTurn);
    parentInverse.copy(parentTurn).invert();
    root.updateMatrixWorld(true);
    for (const [order, index] of [feet.lead, 1 - feet.lead].entries()) {
        const leg = feet.legs[index];
        const upper = posed.humanBone(leg.upper);
        const lower = posed.humanBone(leg.lower);
        const foot = posed.humanBone(leg.foot);
        if (!upper || !lower || !foot) return;
        const travel = warpPlace(
            ends[0],
            leg.place,
            parent,
            warp,
            1,
        ).distanceTo(leg.place);
        //  The foot leaves the ground before it travels, and lands before
        //  it stops.
        const travelled = MathUtils.smoothstep(stepped[order], 0, 1);
        warpPlace(target, leg.place, parent, warp, travelled);
        target.y +=
            readGround(world, target) -
            readGround(world, leg.place) +
            readStepLift(stepped[order], travel);
        solveTwoBoneIk({
            root: upper,
            middle: lower,
            tip: foot,
            target,
            weight,
        });
        //  The foot turns with its step, from the clip's turn to the
        //  warp's, about the up of the root's parent.
        yaw.setFromAxisAngle(up, -warp.turnRadians * travelled);
        footTurn
            .copy(parentTurn)
            .multiply(yaw)
            .multiply(parentInverse)
            .multiply(leg.turn);
        foot.setWorldRotation(
            foot.readWorldRotation(yaw).slerp(footTurn, weight),
        );
    }
}
