import { Bone, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import type { HandGrip, PosedModel } from "@spawnite/engine";
import { readBindTurn } from "../woodsman/bindTurn";
import {
    clampLeftWrist,
    reachArm,
    readElbowHinge,
    splitForearmTwist,
    turnElbowToHinge,
} from "./armReach";
import { WeaponId } from "./arms";
import { drawSeconds, stowSeconds } from "./gunClips";
import {
    type Side,
    type Triple,
    type HandHold,
    type LeftPoint,
    type ActionKey,
    pivot,
    gunHolds,
    readKeyFrame,
    type GunMotion,
    smooth,
    sampleKeyPair,
    sampleKeys,
    lerpTriple,
    sideBones,
} from "./gunKeys";
import {
    readBoltKnob,
    readActionBoltTravel,
    readBoltTurn,
    bolt,
    placeOnBreak,
    readBreakShare,
} from "./gunParts";
import { raisedAfterShotSeconds } from "./keeperHolds";
import type { GunFamily } from "./gunFamily";

//  The view's action half: where the keeper's gun stands and where his
//  hands go through a reload, a top-up, the rechamber, the draw and the
//  stow, from `gunHolds.json`. The view
//  lays it over the clips on every page: the gun along the look's pitch,
//  each hand reaching for its point on the gun by a two-bone reach, as
//  Unity's Animation Rigging and Unreal's hand IK hold a weapon on the aim
//  over the animation. Outside these the engine's held pose holds the gun
//  (`readEngineHoldShare`).
//  ponytail: the engine places a pose-placed item from its held pose and
//  never from an action's clip, and the clips are keyed at a level look,
//  so the view keeps the gun's place and both reaches through an action;
//  Placing the item from the clip would settle the look's pitch.

/** Whether `gun` takes both hands. */
export const isHeldInBothHands = (gun: WeaponId) => gunHolds[gun].left !== null;

/** Whether the view poses the left arm while `gun` is shown: a gun in one
 *  hand, whose reload the free left hand loads. */
export const isLeftArmPosedByGun = (gun: WeaponId | null) =>
    gun !== null && !isHeldInBothHands(gun);

/** One arm's bones, and the hand's turn in the bind pose. */
interface ArmBones {
    upper: Bone;
    lower: Bone;
    hand: Bone;
    bind: Quaternion;
    /** The upper arm's and the forearm's turns in the bind pose, in the
     *  root's axes. */
    upperBind: Quaternion;
    lowerBind: Quaternion;
    /** The way the elbow folds about, in the upper arm's own axes and in
     *  the forearm's, from the bind pose. */
    upperHinge: Vector3;
    lowerHinge: Vector3;
}

/** A body's arms, read once a body. */
export interface ArmsRig {
    root: Object3D;
    chest: Bone;
    arms: Record<Side, ArmBones>;
    /** +1 where the body's left is its root's +x, -1 where it is -x. */
    leftSign: number;
}

/** The arms of `posed`, or null on a body that lacks a bone. */
export function readArmsRig(posed: PosedModel): ArmsRig | null {
    const chest = posed.rawBone("Spine");
    const leftLeg = posed.rawBone("LeftUpLeg");
    if (!chest || !leftLeg) return null;
    posed.rawRoot.updateWorldMatrix(true, true);
    const legAt = posed.rawRoot.worldToLocal(
        leftLeg.getWorldPosition(new Vector3()),
    );
    const leftSign = legAt.x >= 0 ? 1 : -1;
    const readArm = (side: Side): ArmBones | null => {
        const names = sideBones[side];
        const upper = posed.rawBone(names.upper);
        const lower = posed.rawBone(names.lower);
        const hand = posed.rawBone(names.hand);
        if (!upper || !lower || !hand) return null;
        const bind = readBindTurn(posed.rawRoot, hand) ?? new Quaternion();
        const upperBind =
            readBindTurn(posed.rawRoot, upper) ?? new Quaternion();
        const lowerBind =
            readBindTurn(posed.rawRoot, lower) ?? new Quaternion();
        const hinge = readElbowHinge(
            new Vector3(),
            upperBind,
            lower.position,
            leftSign,
        );
        return {
            upper,
            lower,
            hand,
            bind,
            upperBind: upperBind.clone(),
            lowerBind: lowerBind.clone(),
            upperHinge: hinge.clone().applyQuaternion(upperBind.invert()),
            lowerHinge: hinge.applyQuaternion(lowerBind.invert()),
        };
    };
    const right = readArm("right");
    const left = readArm("left");
    if (!right || !left) return null;
    const arms = { right, left };
    return { root: posed.rawRoot, chest, arms, leftSign };
}

/** His axes in the world: the upper chest, and his right, up and the way
 *  he aims, flat. */
export interface BodyAxes {
    chest: Vector3;
    right: Vector3;
    up: Vector3;
    ahead: Vector3;
}

/** Seconds the gun takes from its hold down to its low ready. */
export const lowerSeconds = 0.35;

/** What `isGunRaised` reads: the aim, the action playing, the seconds
 *  since the last shot and the gun's family. */
export type RaiseState = Pick<GunMotion, "action" | "sinceShotSeconds"> & {
    isAiming: boolean;
    family: GunFamily;
};

/** Whether the gun stands at its hold rather than its low ready: while
 *  the player aims, through a reload or a rechamber, and for a moment
 *  after a shot. */
export function isGunRaised({
    isAiming,
    action,
    sinceShotSeconds,
    family,
}: RaiseState) {
    return (
        isAiming ||
        action !== null ||
        sinceShotSeconds < raisedAfterShotSeconds[family]
    );
}

/** Whether the gun stands shouldered, as the clip script's pose() keys
 *  it: raised with no action playing, or through the rechamber, which
 *  plays over the shouldered rifle. A reload and a top-up key the support
 *  hand at its own place. */
export function isGunShouldered(action: string | null, isRaised: boolean) {
    return action === null ? isRaised : action === "blackwood-rifle-rechamber";
}

/** The shouldered share a frame on from `shoulder`: toward 1 while the
 *  gun is shouldered and toward 0 while it is not, over `seconds`, so the
 *  support hand moves between its places with no step. */
export function easeShoulder(
    shoulder: number,
    isShouldered: boolean,
    seconds: number,
    deltaSeconds: number,
) {
    const step = deltaSeconds / Math.max(1e-6, seconds);
    return isShouldered
        ? Math.min(1, shoulder + step)
        : Math.max(0, shoulder - step);
}

/** What `easeLowReady` takes: whether the gun is raised, whether a shot
 *  fires now, the gun's seconds to come up, and the frame's seconds. */
export interface EaseLowReadyOptions {
    isRaised: boolean;
    isShot: boolean;
    raiseSeconds: number;
    deltaSeconds: number;
}

/** The low ready's share a frame on from `low`: up over the gun's
 *  `raiseSeconds`, the aim's own blend, so the gun meets the eye at the
 *  shoulder; down over `lowerSeconds`; and up at once with a shot, which
 *  leaves from the hold. */
export function easeLowReady(
    low: number,
    { isRaised, isShot, raiseSeconds, deltaSeconds }: EaseLowReadyOptions,
) {
    if (isShot) return 0;
    if (isRaised)
        return Math.max(0, low - deltaSeconds / Math.max(1e-6, raiseSeconds));
    return Math.min(1, low + deltaSeconds / lowerSeconds);
}

/** A weapon's way between its holster and its hold: the share it stood
 *  at, from 0 to 1, as it last turned, the page's seconds then, and
 *  whether it is being put away. */
export interface DrawTravel {
    from: number;
    at: number;
    isStowing: boolean;
}

/** What `readEngineHoldShare` reads: how far the gun is drawn, and how
 *  far an action holds it, from `easeActionShare`. */
export interface EngineHoldShareOptions {
    draw: number;
    actionShare: number;
}

/** How much of the drawn gun and both arms the engine's held pose gives,
 *  from 0 to 1: whole once drawn, lowered and raised, where the engine
 *  places the gun from the gun's held pose and its hands reach it, and
 *  none through an action or the draw's first 70%, where the view's own
 *  arms hold it. Eased at both ends, so the hand-over between the two
 *  never steps.
 *  ponytail: the view keeps the gun through an action, since the engine
 *  places a pose-placed item from its held pose and never from an
 *  action's clip until the hand stage can place it there. */
export function readEngineHoldShare({
    draw,
    actionShare,
}: EngineHoldShareOptions) {
    return smooth(1 - actionShare) * smooth((draw - 0.7) / 0.3);
}

/** Seconds over which an action takes the gun from the engine's hold, or
 *  gives it back. */
export const actionHandOverSeconds = 0.2;

/** What `easeActionShare` reads: the action that plays and its seconds,
 *  the frame's seconds, and whether this is the gun's first placed frame,
 *  such as on a page that joins mid-reload. */
export interface EaseActionShareOptions {
    action: string | null;
    seconds: number;
    deltaSeconds: number;
    isFirstFrame?: boolean;
    /** Seconds since the gun's last shot. @defaultValue `Infinity` */
    sinceShotSeconds?: number;
}

/** Seconds after a shot that closes a reload the engine holds the gun,
 *  however long the room's reload clip stays: the recoil's 0.4 s. */
const shotHoldSeconds = 0.4;

/** Whether `action` holds the gun at `seconds`, `sinceShot` seconds after
 *  the gun's last shot: a reload throughout until a shot closes it, and
 *  the rechamber from just before its bolt's stroke, so every shot kicks
 *  on the engine's hold. */
const isActionHolding = (
    action: string | null,
    seconds: number,
    sinceShot: number,
) =>
    action === "blackwood-rifle-rechamber"
        ? seconds >= bolt.startSeconds - actionHandOverSeconds
        : action !== null && !(sinceShot < shotHoldSeconds);

/** How far an action holds the gun a frame on from `share`: toward 1 while
 *  it holds and toward 0 once it lets go, over `actionHandOverSeconds`,
 *  and where it stands on the gun's first placed frame. */
export function easeActionShare(
    share: number,
    {
        action,
        seconds,
        deltaSeconds,
        isFirstFrame = false,
        sinceShotSeconds = Infinity,
    }: EaseActionShareOptions,
) {
    const target = isActionHolding(action, seconds, sinceShotSeconds) ? 1 : 0;
    //  A shot hands the gun back at once, so its kick is whole.
    if (isFirstFrame || (target === 0 && sinceShotSeconds < shotHoldSeconds))
        return target;
    const step = deltaSeconds / actionHandOverSeconds;
    return target > share
        ? Math.min(target, share + step)
        : Math.max(target, share - step);
}

/** How far a weapon stands from its holster to its hold at `now`: drawn
 *  toward the hold over `drawSeconds`, or put away toward the holster over
 *  `stowSeconds`, from where it stood as its way turned. */
export function readDrawTravelShare(
    { from, at, isStowing }: DrawTravel,
    now: number,
) {
    const elapsed = Math.max(0, now - at);
    return isStowing
        ? Math.max(0, from - elapsed / stowSeconds)
        : Math.min(1, from + elapsed / drawSeconds);
}

/** How far the support hand holds on at `draw` of the way from the
 *  holster: none until `joins`, then on by the hold, so it takes the
 *  weapon once it is in front of him and never reaches across his chest
 *  for it. */
export function readSupportShare(draw: number, joins = 0.7) {
    if (joins >= 1) return draw >= 1 ? 1 : 0;
    return smooth((draw - joins) / (1 - joins));
}

//  Written in place each frame.
const scratch = {
    offset: new Vector3(),
    pivotAt: new Vector3(),
    shift: new Vector3(),
    degrees: new Vector3(),
    holster: new Vector3(),
    basis: new Matrix4(),
    pitch: new Quaternion(),
    turn: new Quaternion(),
    holsterTurn: new Quaternion(),
    viaTurn: new Quaternion(),
    heldTurn: new Quaternion(),
    hangingHand: new Quaternion(),
    yaw: new Quaternion(),
    roll: new Quaternion(),
    point: new Vector3(),
    other: new Vector3(),
    fingers: new Vector3(),
    palm: new Vector3(),
    across: new Vector3(),
    wrist: new Vector3(),
    pole: new Vector3(),
    bindBasis: new Matrix4(),
    wantedBasis: new Matrix4(),
    wanted: new Quaternion(),
    parent: new Quaternion(),
    rootTurn: new Quaternion(),
    inverseRoot: new Quaternion(),
    knob: new Vector3(),
    way: new Vector3(),
    /** The support hand's low place on the gun, between the lowered
     *  and the sprint's. */
    lowAt: [0, 0, 0] as [number, number, number],
    via: new Vector3(),
    restWrist: new Vector3(),
    place: new Vector3(),
    scale: new Vector3(),
    handFrom: new Quaternion(),
    handTo: new Quaternion(),
    upperReached: new Quaternion(),
    lowerReached: new Quaternion(),
    lowerUnsplit: new Quaternion(),
    handUnsplit: new Quaternion(),
};

/** A point `at` in his axes, from `from`, into `out`. */
function placeBody(out: Vector3, axes: BodyAxes, at: Triple, from: Vector3) {
    return out
        .copy(from)
        .addScaledVector(axes.right, at[0])
        .addScaledVector(axes.up, at[1])
        .addScaledVector(axes.ahead, at[2]);
}

/** A turn in his axes from pitch, yaw and roll in degrees. */
function turnFromDegrees(out: Quaternion, axes: BodyAxes, degrees: Vector3) {
    out.setFromAxisAngle(axes.up, MathUtils.degToRad(degrees.y));
    out.multiply(
        scratch.pitch.setFromAxisAngle(
            axes.right,
            MathUtils.degToRad(degrees.x),
        ),
    );
    return out.multiply(
        scratch.roll.setFromAxisAngle(
            axes.ahead,
            MathUtils.degToRad(degrees.z),
        ),
    );
}

/** The gun's place and turn in the world. */
export interface GunPose {
    position: Vector3;
    quaternion: Quaternion;
}

/** Places `gun` for `motion` along `pitch`, radians the look stands above
 *  level, into `out`: its hold, the action's shift and turn, its low
 *  ready, and the way from its holster through its draw.
 *  The look's pitch swings it about the shoulders as it comes out of the
 *  holster and up from the low ready, both of which stay on his body. */
export function placeGun(
    out: GunPose,
    gun: WeaponId,
    axes: BodyAxes,
    pitch: number,
    motion: GunMotion,
) {
    const s = scratch;
    const hold = gunHolds[gun];
    //  The level gun's axes: x his right, y up, z back.
    s.basis.makeBasis(axes.right, axes.up, s.other.copy(axes.ahead).negate());
    out.quaternion.setFromRotationMatrix(s.basis);
    placeBody(out.position, axes, hold.grip, axes.chest);
    if (motion.action) {
        const { keys, seconds } = readKeyFrame(motion);
        lerpTriple(s.shift, sampleKeys(keys, seconds, "shift"));
        lerpTriple(s.degrees, sampleKeys(keys, seconds, "turn"));
        out.position
            .addScaledVector(axes.right, s.shift.x)
            .addScaledVector(axes.up, s.shift.y)
            .addScaledVector(axes.ahead, s.shift.z);
        out.quaternion.premultiply(turnFromDegrees(s.turn, axes, s.degrees));
    }
    if (motion.lowReady > 0) {
        const low = smooth(motion.lowReady);
        placeBody(s.shift, axes, hold.lowReady.shift, s.other.set(0, 0, 0));
        out.position.addScaledVector(s.shift, low);
        s.degrees.set(...hold.lowReady.turn).multiplyScalar(low);
        out.quaternion.premultiply(turnFromDegrees(s.turn, axes, s.degrees));
    }
    const share = smooth(motion.draw);
    if (motion.draw < 1) {
        placeBody(s.holster, axes, hold.holster.at, axes.chest);
        s.degrees.set(...hold.holster.turn);
        turnFromDegrees(s.holsterTurn, axes, s.degrees);
        s.holsterTurn.multiply(s.wanted.setFromRotationMatrix(s.basis));
        if (hold.holster.via) {
            //  A curve from the holster to the hold through the via at its
            //  middle: its control point stands so the curve meets the via.
            placeBody(s.via, axes, hold.holster.via, axes.chest)
                .multiplyScalar(2)
                .addScaledVector(s.holster, -0.5)
                .addScaledVector(out.position, -0.5);
            out.position
                .multiplyScalar(share * share)
                .addScaledVector(s.via, 2 * share * (1 - share))
                .addScaledVector(s.holster, (1 - share) * (1 - share));
        } else out.position.lerpVectors(s.holster, out.position, share);
        //  The hold's turn, kept apart: a slerp copies its start over
        //  itself first, so it cannot read its end from `out`.
        s.heldTurn.copy(out.quaternion);
        if (hold.holster.viaTurn) {
            //  Turned onto the via's turn by its middle, then on to the
            //  hold's, so the hand's ways turn through a reachable wrist.
            s.degrees.set(...hold.holster.viaTurn);
            turnFromDegrees(s.viaTurn, axes, s.degrees);
            s.viaTurn.multiply(s.wanted.setFromRotationMatrix(s.basis));
            if (share < 0.5)
                out.quaternion.slerpQuaternions(
                    s.holsterTurn,
                    s.viaTurn,
                    share * 2,
                );
            else
                out.quaternion.slerpQuaternions(
                    s.viaTurn,
                    s.heldTurn,
                    share * 2 - 1,
                );
        } else
            out.quaternion.slerpQuaternions(s.holsterTurn, s.heldTurn, share);
    }
    placeBody(s.pivotAt, axes, pivot, axes.chest);
    s.pitch.setFromAxisAngle(axes.right, readPlacedPitch(pitch, motion));
    out.position.sub(s.pivotAt).applyQuaternion(s.pitch).add(s.pivotAt);
    out.quaternion.premultiply(s.pitch);
    return out;
}

/** The share of the look's `pitch` the gun takes about the shoulders, as
 *  it comes out of the holster and up from the low ready, which a relaxed
 *  carry holds whatever the look. */
function readPlacedPitch(pitch: number, motion: GunMotion) {
    return pitch * smooth(motion.draw) * (1 - smooth(motion.lowReady));
}

/** The frame `placeGun` stands the gun in: the pivot at his shoulders,
 *  and his level axes turned by the look's pitch about it. A place kept in
 *  it follows the look's heading and pitch, as the gun does. */
export interface HoldFrame {
    origin: Vector3;
    turn: Quaternion;
}

/** Writes into `out` the frame `placeGun` stands the gun in for `pitch`
 *  and `motion`. */
export function readHoldFrame(
    out: HoldFrame,
    axes: BodyAxes,
    pitch: number,
    motion: GunMotion,
) {
    const s = scratch;
    placeBody(out.origin, axes, pivot, axes.chest);
    s.basis.makeBasis(axes.right, axes.up, s.other.copy(axes.ahead).negate());
    s.pitch.setFromAxisAngle(axes.right, readPlacedPitch(pitch, motion));
    out.turn.setFromRotationMatrix(s.basis).premultiply(s.pitch);
    return out;
}

/** A gun point into the world on `pose`. */
function placeOnGun(out: Vector3, pose: GunPose, at: Triple | Vector3) {
    if (at instanceof Vector3) out.copy(at);
    else out.set(at[0], at[1], at[2]);
    return out.applyQuaternion(pose.quaternion).add(pose.position);
}

const boreAxis = new Vector3(0, 0, 1);

/** Radians the right hand turns about the bore from the ways its keys
 *  give it, which hold the lifted handle: the share of the handle's own
 *  turn from lifted that the keys around `motion` give, as far as they
 *  hold the knob. */
function readKnobTurn(
    motion: GunMotion,
    pair: { from: ActionKey; to: ActionKey; share: number },
) {
    const weight =
        (pair.from.right === "bolt"
            ? (1 - pair.share) * (pair.from.rightTurn ?? 1)
            : 0) +
        (pair.to.right === "bolt" ? pair.share * (pair.to.rightTurn ?? 1) : 0);
    if (weight === 0) return 0;
    const travel = readActionBoltTravel(
        motion.action,
        motion.seconds,
        motion.playSeconds,
    );
    return weight * (readBoltTurn(travel) - readBoltTurn(1));
}

/** How far a hand with a held grip has taken it where no action keys the
 *  hand: as far as the engine's hold has taken the gun over the draw's
 *  end, so the hand leaves the holster on its own ways. */
const readHeldShare = (motion: GunMotion) =>
    readEngineHoldShare({ draw: motion.draw, actionShare: 0 });

/** Where `side`'s hand holds on in the world for `motion`. */
function placeHand(
    out: Vector3,
    gun: WeaponId,
    side: Side,
    hand: HandHold,
    pose: GunPose,
    axes: BodyAxes,
    motion: GunMotion,
) {
    const s = scratch;
    if (side === "right" && motion.action) {
        const { keys, seconds } = readKeyFrame(motion);
        const pair = sampleKeyPair(
            keys,
            seconds,
            (key) => key.right !== undefined,
        );
        if (pair) {
            const { from, to, share } = pair;
            resolvePoint(out, from.right, gun, hand, pose, axes, motion);
            resolvePoint(s.other, to.right, gun, hand, pose, axes, motion);
            out.lerp(s.other, share);
            lerpTriple(s.way, {
                from: from.rightOffset,
                to: to.rightOffset,
                share,
            });
            s.way.applyAxisAngle(boreAxis, readKnobTurn(motion, pair));
            return out.add(s.way.applyQuaternion(pose.quaternion));
        }
    }
    if (hand.held)
        return placeOnGun(
            out,
            pose,
            lerpTriple(s.way, {
                from: hand.at,
                to: hand.held.at,
                share: readHeldShare(motion),
            }),
        );
    //  The left hand takes the lowered, the sprint's and the raised places
    //  the engine's states and the clips key, through an action too, so it
    //  never steps as one hands the gun back to the hold.
    const { raisedSupport, loweredSupport } = gunHolds[gun];
    let low = hand.at;
    if (side === "left" && loweredSupport) {
        const sprint = motion.sprint ?? 0;
        const at = s.lowAt;
        for (let axis = 0; axis < 3; axis++)
            at[axis] = MathUtils.lerp(
                loweredSupport[axis],
                hand.at[axis],
                sprint,
            );
        low = at;
    }
    const raised = side === "left" ? raisedSupport : undefined;
    if (!raised) return placeOnGun(out, pose, low);
    lerpTriple(s.way, {
        from: low,
        to: raised,
        share: motion.shoulder ?? 0,
    });
    return placeOnGun(out, pose, s.way);
}

function resolvePoint(
    out: Vector3,
    value: ActionKey["right"],
    gun: WeaponId,
    hand: HandHold,
    pose: GunPose,
    axes: BodyAxes,
    motion: GunMotion,
) {
    if (value === undefined || value === "grip")
        return placeOnGun(out, pose, (hand.held ?? hand).at);
    if (value === "bolt")
        return placeOnGun(
            out,
            pose,
            readBoltKnob(
                scratch.knob,
                readActionBoltTravel(
                    motion.action,
                    motion.seconds,
                    motion.playSeconds,
                ),
            ),
        );
    if ("body" in value) return placeBody(out, axes, value.body, axes.chest);
    return placeOnGun(out, pose, value);
}

/** Writes the ways `side`'s fingers point and its palm faces in the world
 *  at `pose` for `motion`: `hand`'s, or the right hand's own through an
 *  action, eased between the keys that move it. */
export function readHandWays(
    fingers: Vector3,
    palm: Vector3,
    hand: HandHold,
    side: Side,
    pose: GunPose,
    motion: GunMotion,
) {
    const frame = readKeyFrame(motion);
    const pair =
        side === "right" && motion.action
            ? sampleKeyPair(
                  frame.keys,
                  frame.seconds,
                  (key) => key.right !== undefined,
              )
            : null;
    //  An action's keys default to the engine's held grip, and with no
    //  action the hand eases onto it as the engine takes the gun.
    const held = hand.held ?? hand;
    const fingerFrom = pair
        ? (pair.from.rightFingers ?? held.fingers)
        : hand.fingers;
    const fingerTo = pair?.to.rightFingers ?? held.fingers;
    const palmFrom = pair ? (pair.from.rightPalm ?? held.palm) : hand.palm;
    const palmTo = pair?.to.rightPalm ?? held.palm;
    const share = pair?.share ?? (hand.held ? readHeldShare(motion) : 0);
    const knobTurn = pair ? readKnobTurn(motion, pair) : 0;
    lerpTriple(scratch.way, { from: fingerFrom, to: fingerTo, share });
    scratch.way.applyAxisAngle(boreAxis, knobTurn);
    placeOnGun(fingers, pose, scratch.way).sub(pose.position).normalize();
    lerpTriple(scratch.way, { from: palmFrom, to: palmTo, share });
    scratch.way.applyAxisAngle(boreAxis, knobTurn);
    placeOnGun(palm, pose, scratch.way).sub(pose.position);
    return palm.addScaledVector(fingers, -palm.dot(fingers)).normalize();
}

/** What `poseArms` takes beside the gun: which arms it poses, and where
 *  the right hand was, to ease from as an action changes. */
export interface PoseArmsOptions {
    /** The arms it poses; every arm the gun takes without it. */
    sides?: readonly Side[];
    /** Written with where the right hand holds on this frame. */
    right?: Vector3;
    /** Where the right hand held as the action changed, which it eases
     *  from by `fade`, from 0 to 1; null for no ease. */
    rightFrom?: Vector3 | null;
    fade?: number;
}

/** Metres ahead of the hanging wrist the support hand's way curves out
 *  as it joins, as `SUPPORT_CURVE` in scripts/woodsman/guns.py keys it. */
const supportCurve = 0.4;

/** Where a hanging arm's wrist rests, from the upper chest in his axes,
 *  and the way its elbow points: down his side, the elbow a little out and
 *  back. The wrists are where `rest_arm` in scripts/woodsman/guns.py hangs
 *  them on his rig, read in Blender (2026-10-31), so the support hand's way
 *  in the view is the clip's. */
const restArms = {
    right: { wrist: [0.289, -0.412, 0.063], pole: [0.5, 0, -1] },
    left: { wrist: [-0.282, -0.398, 0.062], pole: [-0.5, 0, -1] },
} as const satisfies Record<Side, { wrist: Triple; pole: Triple }>;

const bothSides: readonly Side[] = ["right", "left"];

/** Reaches `rig`'s arms onto `gun` at `pose` for `motion`: each hand to its
 *  point, its fingers and palm along the gun. Leaves an arm the gun does
 *  not take free. The support hand hangs at his side through the
 *  draw's first 70%, the view's own on every page however far the clip
 *  stands, and comes round his front to the weapon through the rest. */
export function poseArms(
    rig: ArmsRig,
    gun: WeaponId,
    pose: GunPose,
    axes: BodyAxes,
    motion: GunMotion,
    {
        sides = bothSides,
        right,
        rightFrom = null,
        fade = 1,
    }: PoseArmsOptions = {},
) {
    const s = scratch;
    //  Each reach brings its arm's chain up to date from the scene down,
    //  which catches a root a pose before this one moved, such as the
    //  chop's warp; the engine walks the rest of the body after the step.
    for (const side of sides) {
        const hand = gunHolds[gun][side];
        if (!hand) continue;
        const arm = rig.arms[side];
        const weight =
            side === gunHolds[gun].support
                ? readSupportShare(motion.draw, gunHolds[gun].supportJoins)
                : 1;
        if (weight < 1) {
            const rest = restArms[side];
            placeBody(s.restWrist, axes, rest.wrist, axes.chest);
            reachArm({
                upper: arm.upper,
                lower: arm.lower,
                hand: arm.hand,
                target: s.restWrist,
                pole: placeBody(s.pole, axes, rest.pole, s.via.set(0, 0, 0)),
            });
            if (weight <= 0) continue;
            arm.hand.getWorldQuaternion(s.hangingHand);
        }
        placeHand(s.point, gun, side, hand, pose, axes, motion);
        if (side === "right") {
            if (rightFrom) s.point.lerpVectors(rightFrom, s.point, fade);
            right?.copy(s.point);
        }
        readHandWays(s.fingers, s.palm, hand, side, pose, motion);
        //  The wrist a palm's length back from where the palm holds on.
        s.wrist
            .copy(s.point)
            .addScaledVector(s.fingers, -0.075)
            .addScaledVector(s.palm, -0.02);
        if (weight < 1) {
            //  A curve from where the wrist hangs, bowed out ahead of him,
            //  so the forearm comes round his front rather than through it.
            s.via.copy(s.restWrist).addScaledVector(axes.ahead, supportCurve);
            s.wrist
                .multiplyScalar(weight * weight)
                .addScaledVector(s.via, 2 * weight * (1 - weight))
                .addScaledVector(s.restWrist, (1 - weight) * (1 - weight));
        }
        placeBody(s.pole, axes, hand.pole, s.other.set(0, 0, 0)).normalize();
        if (weight < 1)
            //  A joining arm bends from the way it hangs with onto the
            //  grip's as it comes, so its first frame on the way keeps the
            //  elbow where the hanging reach left it.
            s.pole
                .lerp(
                    placeBody(
                        s.other,
                        axes,
                        restArms[side].pole,
                        s.via.set(0, 0, 0),
                    ).normalize(),
                    1 - weight,
                )
                .normalize();
        if (side === "right" && motion.action) {
            //  An action may bend the right elbow its own way, such as down
            //  under the bolt so the sleeve leaves the action in view.
            const { keys, seconds } = readKeyFrame(motion);
            const sample = sampleKeys(keys, seconds, "rightPole");
            if (sample) {
                const way = lerpTriple(s.other, sample);
                s.pole
                    .copy(axes.right)
                    .multiplyScalar(way.x)
                    .addScaledVector(axes.up, way.y)
                    .addScaledVector(axes.ahead, way.z)
                    .normalize();
            }
        }
        const { holster, lowPole } = gunHolds[gun];
        if (side === "right" && lowPole && !motion.action)
            s.pole
                .lerp(
                    placeBody(
                        s.other,
                        axes,
                        lowPole,
                        s.via.set(0, 0, 0),
                    ).normalize(),
                    smooth(motion.lowReady) * smooth(motion.draw),
                )
                .normalize();
        if (holster.pole && motion.draw < 1 && weight === 1)
            s.pole.lerp(
                placeBody(s.other, axes, holster.pole, s.via.set(0, 0, 0)),
                1 - smooth(motion.draw),
            );
        //  ponytail: a plain two-bone reach with no joint limits, where the
        //  engine's hands stage solves the same hand within the joint table.
        //  The draw's joining left arm stays in range only by its eased
        //  pole; a reach through the engine's limited arm would hold it.
        reachArm({
            upper: arm.upper,
            lower: arm.lower,
            hand: arm.hand,
            target: s.wrist,
            pole: s.pole,
        });
        //  Each elbow folds about its own hinge, so it never bends sideways
        //  and the sleeve does not wrap.
        turnElbowToHinge({
            upper: arm.upper,
            lower: arm.lower,
            hand: arm.hand,
            target: s.wrist,
            upperHinge: arm.upperHinge,
            lowerHinge: arm.lowerHinge,
        });
        turnHand(rig, side, s.fingers, s.palm);
        if (weight < 1) {
            //  A joining hand turns from the ways it hangs with onto the
            //  grip's as it comes, so the wrist never bends onto the grip
            //  from his side.
            arm.hand.parent!.getWorldQuaternion(s.parent);
            s.wanted.copy(s.parent).multiply(arm.hand.quaternion);
            s.hangingHand.slerp(s.wanted, weight);
            arm.hand.quaternion.copy(s.parent.invert().multiply(s.hangingHand));
            arm.hand.updateWorldMatrix(false, true);
        }
        splitTwist(rig, side);
    }
}

/** The forearm's twist range, the lower arm's `twistOutRadians` in the
 *  joint table (packages/schema/src/jointRanges.ts): 20 degrees out to
 *  170 in. */
const forearmTwistRange = [
    MathUtils.degToRad(-20),
    MathUtils.degToRad(170),
] as const;

/** Moves `side`'s hand twist into its forearm, up to the forearm's range,
 *  so the wrist only bends as a gun's hand turns over.
 *  ponytail: the view's own share of a hand's turn while its reach is
 *  game-side. The engine's stages would need the forearm's share and
 *  the keeper's actions before they can replace this solver. */
function splitTwist(rig: ArmsRig, side: Side, isNearestTurn = false) {
    const s = scratch;
    const arm = rig.arms[side];
    rig.root.matrixWorld.decompose(s.place, s.rootTurn, s.scale);
    splitForearmTwist({
        upper: arm.upper,
        lower: arm.lower,
        hand: arm.hand,
        upperBind: arm.upperBind,
        lowerBind: arm.lowerBind,
        handBind: arm.bind,
        rootTurn: s.rootTurn.normalize(),
        //  The arm's outward line at bind, as `turnHand` lays the fingers.
        outward: s.across.set(
            side === "left" ? rig.leftSign : -rig.leftSign,
            0,
            0,
        ),
        //  The table's forearm twist turns against the left arm's
        //  outward line and along the right's.
        twistSign: side === "left" ? -1 : 1,
        range: forearmTwistRange,
        isNearestTurn,
    });
}

/** Turns `side`'s hand so its fingers point along `fingers` and its palm
 *  faces `palm` in the world, from the bind pose's fingers along the arm
 *  and palm down. Reads the root's and the forearm's world matrices as the
 *  arm's reach left them. */
function turnHand(rig: ArmsRig, side: Side, fingers: Vector3, palm: Vector3) {
    const s = scratch;
    const { hand, bind } = rig.arms[side];
    const sign = side === "left" ? rig.leftSign : -rig.leftSign;
    //  The bind pose's axes in the root's.
    s.across.set(sign, 0, 0);
    s.other.set(0, -1, 0);
    s.bindBasis.makeBasis(
        s.across,
        s.other,
        s.knob.crossVectors(s.across, s.other),
    );
    rig.root.matrixWorld.decompose(s.place, s.rootTurn, s.scale);
    s.inverseRoot.copy(s.rootTurn).invert();
    s.across.copy(fingers).applyQuaternion(s.inverseRoot);
    s.other.copy(palm).applyQuaternion(s.inverseRoot);
    s.wantedBasis.makeBasis(
        s.across,
        s.other,
        s.knob.crossVectors(s.across, s.other),
    );
    s.wantedBasis.multiply(s.bindBasis.transpose());
    s.wanted.setFromRotationMatrix(s.wantedBasis).multiply(bind);
    s.wanted.premultiply(s.rootTurn);
    if (hand.parent)
        hand.parent.matrixWorld.decompose(s.place, s.parent, s.scale);
    else s.parent.identity();
    hand.quaternion.copy(s.parent.normalize().invert().multiply(s.wanted));
}

//  The revolver's loading hand. Through a reload the free left hand opens
//  the break, takes rounds from his coat and seats each at the open
//  cylinder's back, as `gunHolds.json` keys it: the play's opening over its
//  first 0.4 s, then a round each 0.4 s on the clip's own seconds, so each
//  seat lands as the room loads the round. No engine ships a loading hand;
//  each game keys it in the reload (from memory).

/** Where the left hand reaches on the gun: its point, the ways its fingers
 *  point and its palm faces, and the way its elbow bends, in the world. */
export interface LeftReach {
    point: Vector3;
    fingers: Vector3;
    palm: Vector3;
    pole: Vector3;
}

/** The left elbow's way through an action that names none, down and out to
 *  his left, and the left hand's ways, its fingers to the gun's right and
 *  its palm down, in the gun's axes. */
const leftPoleDefault: Triple = [-0.5, -1, 0];

const leftFingersDefault: Triple = [1, 0, 0];

const leftPalmDefault: Triple = [0, -1, 0];

/** Scratch turns for `readLeftReach`'s ways. */
const wayTurns = {
    from: new Quaternion(),
    to: new Quaternion(),
    basis: new Matrix4(),
    fingers: new Vector3(),
    palm: new Vector3(),
    across: new Vector3(),
};

/** Writes into `out` the rotation that carries x onto a key's left fingers
 *  way and y onto its left palm way, the palm squared to the fingers. */
function composeLoadingHandRotation(
    out: Quaternion,
    key: Pick<ActionKey, "leftFingers" | "leftPalm">,
) {
    const { basis, across } = wayTurns;
    const way = wayTurns.fingers
        .fromArray(key.leftFingers ?? leftFingersDefault)
        .normalize();
    const facing = wayTurns.palm.fromArray(key.leftPalm ?? leftPalmDefault);
    facing.addScaledVector(way, -facing.dot(way)).normalize();
    across.crossVectors(way, facing);
    return out.setFromRotationMatrix(basis.makeBasis(way, facing, across));
}

/** Writes into `reach` where the left hand reaches for `motion` on the gun
 *  at `pose`, and answers how far it has left its own pose for it, from 0
 *  free to 1 on the gun. A key that names the hand free leaves it to the
 *  body's pose, so the share eases from it to the next key's point. None outside
 *  an action that keys the left hand. */
export function readLeftReach(
    reach: LeftReach,
    pose: GunPose,
    axes: BodyAxes,
    motion: GunMotion,
) {
    if (!motion.action) return 0;
    const { keys, seconds } = readKeyFrame(motion);
    const pair = sampleKeyPair(keys, seconds, (key) => key.left !== undefined);
    const from = pair?.from.left;
    const to = pair?.to.left;
    if (!pair || from === undefined || to === undefined) return 0;
    const fromPoint = from === "free" ? null : from;
    const toPoint = to === "free" ? null : to;
    const isFromFree = fromPoint === null;
    const isToFree = toPoint === null;
    //  The point the hand leaves for, or comes back from, or between two.
    const onGun = fromPoint ?? toPoint;
    if (!onGun) return 0;
    const { share } = pair;
    const breakShare = readBreakShare(motion);
    placeLeftPoint(reach.point, onGun, pose, axes, breakShare);
    if (fromPoint && toPoint) {
        placeLeftPoint(scratch.knob, toPoint, pose, axes, breakShare);
        reach.point.lerp(scratch.knob, share);
    }
    //  The ways and the elbow's bend from the key on the gun where one end
    //  is free.
    const wayFrom = isFromFree ? pair.to : pair.from;
    const wayTo = isToFree ? pair.from : pair.to;
    //  The hand turns from one key's ways to the next as one turn: the
    //  cylinder's and the pouch's ways stand near opposite, and a lerp of
    //  each way alone passes near nothing and snaps the hand on one frame.
    composeLoadingHandRotation(wayTurns.from, wayFrom);
    composeLoadingHandRotation(wayTurns.to, wayTo);
    wayTurns.from.slerp(wayTurns.to, share);
    scratch.way.set(1, 0, 0).applyQuaternion(wayTurns.from);
    placeOnGun(reach.fingers, pose, scratch.way).sub(pose.position).normalize();
    scratch.way.set(0, 1, 0).applyQuaternion(wayTurns.from);
    placeOnGun(reach.palm, pose, scratch.way).sub(pose.position);
    reach.palm.addScaledVector(reach.fingers, -reach.palm.dot(reach.fingers));
    reach.palm.normalize();
    lerpTriple(scratch.way, {
        from: wayFrom.leftPole ?? leftPoleDefault,
        to: wayTo.leftPole ?? leftPoleDefault,
        share,
    });
    const way = scratch.way;
    reach.pole
        .copy(axes.right)
        .multiplyScalar(way.x)
        .addScaledVector(axes.up, way.y)
        .addScaledVector(axes.ahead, way.z)
        .normalize();
    if (isFromFree) return share;
    if (isToFree) return 1 - share;
    return 1;
}

/** A left point into the world on the gun at `pose`, its break standing
 *  `breakShare` open. */
function placeLeftPoint(
    out: Vector3,
    at: Exclude<LeftPoint, "free">,
    pose: GunPose,
    axes: BodyAxes,
    breakShare: number,
) {
    if ("break" in at)
        return placeOnGun(
            out,
            pose,
            placeOnBreak(scratch.place, at.break, breakShare),
        );
    if ("body" in at) return placeBody(out, axes, at.body, axes.chest);
    return placeOnGun(out, pose, at);
}

/** Writes into `out` how far the left hand's fingers close through
 *  `motion`'s action, as its `leftGrip` keys close them over the clip's;
 *  none outside one. */
export function readLeftGrip(out: HandGrip, motion: GunMotion) {
    const { keys, seconds } = motion.action
        ? readKeyFrame(motion)
        : { keys: [], seconds: 0 };
    const sample = sampleKeys(keys, seconds, "leftGrip");
    const from = sample?.from ?? noGrip;
    const to = sample?.to ?? noGrip;
    const share = sample?.share ?? 0;
    for (const [index, finger] of fingerKeys.entries())
        out[finger] = MathUtils.lerp(from[index] ?? 0, to[index] ?? 0, share);
    return out;
}

const noGrip: readonly number[] = [0, 0, 0, 0, 0];

/** The fingers in the order a key's grip names them, thumb first. */
const fingerKeys = ["thumb", "index", "middle", "ring", "little"] as const;

/** Seconds the left hand takes back to its own pose once a reload closes
 *  early, such as on a fire press. */
const leftReturnSeconds = 0.2;

/** How far the left hand still stands off its own pose `deltaSeconds`
 *  after `share`, on its way back. */
export const easeLeftReturn = (share: number, deltaSeconds: number) =>
    Math.max(0, share - deltaSeconds / leftReturnSeconds);

/** How far the left hand has left its own pose for its way in a reload the
 *  page first drew `sinceDrawnSeconds` ago, from 0 to 1. The player's own
 *  page first draws the room's play partway in, where the keys already hold
 *  the hand at his belt. */
export const easeLeftEntry = (sinceDrawnSeconds: number) =>
    smooth(Math.min(1, sinceDrawnSeconds / leftReturnSeconds));

/** Whether a shot this page heard at `shotAt` landed in the reload play
 *  the body draws at `now`, `seconds` into its clip from a play that
 *  started `start` into it at `speed`, and first drawn here at
 *  `playDrawnAt`. The clip's seconds since the start, at the play's rate,
 *  are the play's own. A page poses the body before it hears the frame's
 *  events, so a shot heard on the play's first frame here is an older
 *  one's. */
export function isShotInReloadPlay({
    shotAt,
    now,
    playDrawnAt,
    seconds,
    start,
    speed,
}: {
    shotAt: number;
    now: number;
    playDrawnAt: number;
    seconds: number;
    start: number;
    speed: number;
}) {
    return shotAt > playDrawnAt && now - shotAt <= (seconds - start) / speed;
}

/** The number of the reload play a shot closed, kept for the rest of that
 *  play from `closed`, the last frame's: `play`, the drawn reload play's
 *  number, null for none, and whether a shot lands in it this frame. A
 *  page's clock and its drawn play can part, as the pose stalls, so the
 *  shot's frame decides it once. */
export function latchShotClose({
    closed,
    play,
    isShotInPlay,
}: {
    closed: number | null;
    play: number | null;
    isShotInPlay: boolean;
}) {
    if (play === null) return null;
    return isShotInPlay || closed === play ? play : null;
}

/** The share of the arm's length the loading hand's wrist reaches out to
 *  at most, which bends the elbow about 35 degrees; `LOADING_REACH` in
 *  scripts/woodsman/guns.py keys the clip with the same. */
const loadingReachShare = 0.96;

/** How far the loading hand's fingers stand off the forearm's line at
 *  most before its twist is split, in radians. The split reads the twist
 *  as the joint table does, first of three angles, and that reading swings
 *  as the wrist's side bend nears a quarter turn; the wrist's clamp after
 *  the split takes it to the table's own ends. */
const maxWristBendRadians = 60 * MathUtils.DEG2RAD;

/** Reaches `rig`'s left arm `share` of the way from where it stands, the
 *  body's own pose, to `reach`: the wrist a palm's length back from the
 *  point, the elbow bowed from its own way toward the reach's, and the
 *  hand turned along the reach's ways. Leaves the arm as it stands at 0. */
export function poseLeftArm(rig: ArmsRig, reach: LeftReach, share: number) {
    if (share <= 0) return;
    const s = scratch;
    const arm = rig.arms.left;
    arm.hand.updateWorldMatrix(true, false);
    s.restWrist.setFromMatrixPosition(arm.hand.matrixWorld);
    //  Its own bend: the elbow off the line from the shoulder to the
    //  wrist.
    s.via.setFromMatrixPosition(arm.upper.matrixWorld);
    s.knob.setFromMatrixPosition(arm.lower.matrixWorld).sub(s.via);
    s.other.subVectors(s.restWrist, s.via).normalize();
    s.knob.addScaledVector(s.other, -s.knob.dot(s.other));
    if (s.knob.lengthSq() < 1e-10) s.knob.copy(reach.pole);
    s.pole.copy(s.knob.normalize()).lerp(reach.pole, share).normalize();
    s.wrist
        .copy(reach.point)
        .addScaledVector(reach.fingers, -0.075)
        .addScaledVector(reach.palm, -0.02);
    s.wrist.lerpVectors(s.restWrist, s.wrist, share);
    //  The elbow keeps a little bend: the reload's points stand at the
    //  arm's full stretch, where a straight elbow has no plane to fold in
    //  and the hinge's roll below would swing on each frame.
    s.place.setFromMatrixPosition(arm.lower.matrixWorld);
    //  Eased in with the share, so the arm leaves the body's pose with
    //  no step.
    const stretch =
        (1 - (1 - loadingReachShare) * share) *
        (s.place.distanceTo(s.via) + s.place.distanceTo(s.restWrist));
    s.other.subVectors(s.wrist, s.via);
    if (s.other.length() > stretch)
        s.wrist.copy(s.via).addScaledVector(s.other.normalize(), stretch);
    s.handFrom.copy(arm.hand.quaternion);
    reachArm({
        upper: arm.upper,
        lower: arm.lower,
        hand: arm.hand,
        target: s.wrist,
        pole: s.pole,
    });
    s.upperReached.copy(arm.upper.quaternion);
    s.lowerReached.copy(arm.lower.quaternion);
    //  The elbow on its hinge, as `poseArms` folds every gun arm's: the
    //  reach turns the arm least from where the body's pose left it, and a
    //  walk swings that pose each step, so without it the elbow's roll and
    //  the wrist's twist swing with the gait.
    turnElbowToHinge({
        upper: arm.upper,
        lower: arm.lower,
        hand: arm.hand,
        target: s.wrist,
        upperHinge: arm.upperHinge,
        lowerHinge: arm.lowerHinge,
    });
    //  The hinge's roll eased in with the share, as the reach is.
    if (share < 1) {
        arm.upper.quaternion.copy(
            s.upperReached.slerp(arm.upper.quaternion, share),
        );
        arm.lower.quaternion.copy(
            s.lowerReached.slerp(arm.lower.quaternion, share),
        );
        arm.upper.updateWorldMatrix(false, false);
        arm.lower.updateWorldMatrix(false, false);
    }
    //  The hand bent back toward the forearm's line where a key's turn, or
    //  the turn between two keys, asks past any wrist's: the twist split
    //  below reads the hand's roll about the forearm, which swings on each
    //  frame as the fingers turn back toward the elbow.
    arm.hand.updateWorldMatrix(true, false);
    s.other.setFromMatrixPosition(arm.hand.matrixWorld);
    s.knob.setFromMatrixPosition(arm.lower.matrixWorld);
    s.other.sub(s.knob).normalize();
    s.fingers.copy(reach.fingers);
    s.palm.copy(reach.palm);
    const bend = s.fingers.angleTo(s.other);
    if (bend > maxWristBendRadians) {
        s.knob.crossVectors(s.fingers, s.other);
        //  Fingers straight back along the forearm leave no way to bend
        //  them: bend toward the palm, as a wrist folds.
        if (s.knob.lengthSq() < 1e-10) s.knob.copy(s.palm);
        s.knob.normalize();
        s.handTo.setFromAxisAngle(s.knob, bend - maxWristBendRadians);
        s.fingers.applyQuaternion(s.handTo);
        s.palm.applyQuaternion(s.handTo);
    }
    turnHand(rig, "left", s.fingers, s.palm);
    if (share < 1) {
        s.handTo.copy(arm.hand.quaternion);
        arm.hand.quaternion.copy(s.handFrom).slerp(s.handTo, share);
        arm.hand.updateWorldMatrix(false, false);
    }
    s.lowerUnsplit.copy(arm.lower.quaternion);
    s.handUnsplit.copy(arm.hand.quaternion);
    splitTwist(rig, "left", true);
    //  The split eased in with the share too, so a twist the body's pose
    //  leaves in the wrist moves into the forearm with no step. The clamp
    //  stays whole: a pose already in the table passes it unchanged.
    if (share < 1) {
        arm.lower.quaternion.copy(
            s.lowerUnsplit.slerp(arm.lower.quaternion, share),
        );
        arm.hand.quaternion.copy(
            s.handUnsplit.slerp(arm.hand.quaternion, share),
        );
    }
    rig.root.matrixWorld.decompose(s.place, s.rootTurn, s.scale);
    clampLeftWrist({
        lower: arm.lower,
        hand: arm.hand,
        lowerBind: arm.lowerBind,
        handBind: arm.bind,
        rootTurn: s.rootTurn.normalize(),
        leftSign: rig.leftSign,
    });
}
