import { MathUtils, Vector3 } from "three";
import { GunFamily, keyByWeapon } from "./arms";
import holds from "./gunHolds.json";

//  The keeper's weapon holds and action keys from `gunHolds.json`, which
//  scripts/woodsman/guns.py keys his clips from too, and how a frame of an
//  action's keys is sampled: shared by the view's action half
//  (`gunActions.ts`) and the guns' moving parts (`gunParts.ts`).

/** The bones the view poses on the keeper's Meshy rig, by side. */
export const sideBones = {
    right: { upper: "RightArm", lower: "RightForeArm", hand: "RightHand" },
    left: { upper: "LeftArm", lower: "LeftForeArm", hand: "LeftHand" },
} as const;

/** A side of the body. */
export type Side = keyof typeof sideBones;

/** Three numbers, as the file writes a point, a way or a turn. */
export type Triple = readonly [number, number, number];

/** Where a hand holds on: a point in the gun's axes, the way its fingers
 *  point and its palm faces there, and the way its elbow bends, in his. */
export interface HandHold {
    at: Triple;
    fingers: Triple;
    palm: Triple;
    pole: Triple;
    /** Where the engine's held pose holds the hand, as the view reaches
     *  it, where that differs from `at` and the ways: the view's hand takes
     *  it wherever no action keys the hand, and an action's grip key puts
     *  the hand there, so the hand-over to the engine's hold moves nothing. */
    held?: HeldGrip;
}

/** A hand's point on the gun and the ways its fingers point and its palm
 *  faces there, in the gun's axes. */
export interface HeldGrip {
    at: Triple;
    fingers: Triple;
    palm: Triple;
}

/** Where a weapon rests before its draw, its turn there, and a point
 *  the grip passes halfway along its way to the hold, which carries a
 *  weapon round his body rather than through it. */
interface Holster {
    at: Triple;
    turn: Triple;
    via?: Triple;
    /** The weapon's turn at the via, which it turns onto by the draw's
     *  middle and on from to the hold's, where one straight turn would
     *  twist the wrist past its range. */
    viaTurn?: Triple;
    /** The way the carrying hand's elbow bends at the holster, which eases
     *  to the hold's through the draw. */
    pole?: Triple;
}

/** A shift in his axes and a turn in degrees, laid over the hold. */
interface HoldOffset {
    shift: Triple;
    turn: Triple;
}

/** One weapon's hold. */
interface GunHold {
    /** The grip's place at a level look, in his axes from the upper chest. */
    grip: Triple;
    holster: Holster;
    /** Laid over the hold while the gun is drawn and not raised. */
    lowReady: HoldOffset;
    right: HandHold | null;
    left: HandHold | null;
    /** The hand that joins the weapon late in its draw and lets go early
     *  in its stow, while the other carries it from the holster. */
    support?: Side;
    /** The share of the draw the support hand starts to join at, from 0
     *  to 1, 0.7 where left out; 1 joins it at the draw's end. */
    supportJoins?: number;
    /** The way the right elbow bends at the low ready where no action
     *  keys it, in his axes, eased in over the draw: the
     *  view's own reach toward the engine's held arm. */
    lowPole?: Triple;
    /** The support hand's place on the gun while it is raised, in the
     *  gun's axes, where it differs from the left hand's `at`: the support
     *  socket's `positionByState` for the raised state, and the shouldered
     *  clip's left hand in scripts/woodsman/guns.py. */
    raisedSupport?: Triple;
    /** The same while lowered or crouched: the support socket's
     *  `positionByState` for those states, and the lowered clip's left
     *  hand in scripts/woodsman/guns.py. */
    loweredSupport?: Triple;
}

/** A point on his body, in his axes from the upper chest. */
interface BodyPoint {
    body: Triple;
}

/** A point on the revolver's barrel and cylinder, in the gun's axes with
 *  the break shut, which turns down with it about the hinge. */
interface BreakPoint {
    break: Triple;
}

/** Where the left hand is through an action: free, where the body's own
 *  pose holds it, or at a gun point, a point on the break or one on his
 *  body. */
export type LeftPoint = "free" | Triple | BreakPoint | BodyPoint;

/** A key of an action: when, and any of the gun's shift and turn, the
 *  right hand's point, which is a gun point, `grip`, `bolt` or a point on
 *  his body, the way the right elbow bends, in his axes, and the ways the
 *  right hand's fingers point and its palm faces there, in the gun's. A key
 *  that moves the right hand and names no ways keeps the hold's. The left
 *  hand's fields read the same way, its `leftGrip` closing its fingers as
 *  `rightGrip` does, and `leftRounds` the rounds it carries from that key
 *  on. `hinge` is how far the revolver's break stands open, 0 shut and 1
 *  open. `rightOffset` moves the right hand's point off the point it
 *  names, in the gun's axes, such as below and ahead of the bolt's knob so
 *  the fingers close on it from under and the knob shows past them; a key
 *  that moves the right hand and names none holds it on the point. A key
 *  on the knob gives its offset and its ways as the lifted handle holds
 *  them, and the hand turns about the bore by `rightTurn` of the handle's
 *  turn from there: 1, unset, turns with the handle, and a negative share
 *  rolls the hand over the top of the knob as the handle goes down. */
export interface ActionKey {
    t: number;
    shift?: Triple;
    turn?: Triple;
    right?: Triple | "grip" | "bolt" | BodyPoint;
    rightOffset?: Triple;
    rightTurn?: number;
    rightPole?: Triple;
    rightFingers?: Triple;
    rightPalm?: Triple;
    left?: LeftPoint;
    leftPole?: Triple;
    leftFingers?: Triple;
    leftPalm?: Triple;
    leftGrip?: readonly number[];
    leftRounds?: number;
    hinge?: number;
    /** Degrees the chest leans to the work, read by the clip script. */
    lean?: number;
    /** Degrees the head drops to the work, read by the clip script, so
     *  the clip carries the drop on every page. */
    headDown?: number;
}

//  JSON reads every array as number[], so the file's tuples are cast to
//  their shapes here; test/weapons/gunActions.test.ts reads the file's points.
export const pivot = holds.pivot as unknown as Triple;

//  Each family's hold, which a refit takes from its gun.
export const gunHolds = keyByWeapon(
    holds.guns as unknown as Record<GunFamily, GunHold>,
);

export const actionKeys = holds.actions as unknown as Record<
    string,
    ActionKey[]
>;

/** The keys `motion` reads and the seconds into them: an action's opening
 *  over its play's first seconds where it has one, else the clip's own.
 *  An opening names every field its clip's keys name. */
export function readKeyFrame(motion: GunMotion): {
    keys: readonly ActionKey[];
    seconds: number;
} {
    const action = motion.action ?? "";
    //  The keys a play opens with, whatever second of the clip it starts at.
    const opening = actionKeys[`${action}-opening`];
    const play = Math.max(0, motion.playSeconds ?? motion.seconds);
    if (opening && play < (opening.at(-1)?.t ?? 0))
        return { keys: opening, seconds: play };
    return { keys: actionKeys[action] ?? [], seconds: motion.seconds };
}

/** What the gun is doing: its action's clip and the seconds into it, and
 *  how far its draw has come, from 0 to 1. */
export interface GunMotion {
    action: string | null;
    seconds: number;
    draw: number;
    /** How far the gun stands at its low ready: 0 at the hold, 1 low. */
    lowReady: number;
    /** How far the support hand stands at the gun's `raisedSupport`
     *  rather than its own `at`: 1 shouldered, 0 elsewhere. Left out, 0. */
    shoulder?: number;
    /** How far the support hand stands at its own `at`, which the
     *  sprint's hold keeps, rather than the gun's `loweredSupport`: 1
     *  sprinting, 0 elsewhere. Left out, 0. */
    sprint?: number;
    /** Seconds since the gun's last shot; Infinity for none. */
    sinceShotSeconds: number;
    /** Seconds since the action's play started, which a clip played from
     *  partway in, such as a reload of fewer rounds, reads its opening by;
     *  the clip's own seconds where left out. */
    playSeconds?: number;
    /** How far the revolver's break stands open where the page opened it
     *  ahead of the room's clip, from 0 to 1; none where left out. */
    breakShare?: number;
}

/** A field sampled between two keys: theirs, and the eased share from
 *  the first to the second. */
interface KeySample<Value> {
    from: Value;
    to: Value;
    share: number;
}

export const smooth = (share: number) => MathUtils.smoothstep(share, 0, 1);

/** The keys of `keys` around `seconds` that `isKey` picks, and the eased
 *  share from the first to the second. */
export function sampleKeyPair(
    keys: readonly ActionKey[],
    seconds: number,
    isKey: (key: ActionKey) => boolean,
): KeySample<ActionKey> | null {
    let before: ActionKey | null = null;
    for (const key of keys) {
        if (!isKey(key)) continue;
        if (key.t >= seconds)
            return before
                ? {
                      from: before,
                      to: key,
                      share: smooth(
                          (seconds - before.t) /
                              Math.max(1e-6, key.t - before.t),
                      ),
                  }
                : { from: key, to: key, share: 0 };
        before = key;
    }
    return before ? { from: before, to: before, share: 0 } : null;
}

/** `field` of `keys` at `seconds`, eased between the keys around it that
 *  name it: the two and the share between them. */
export function sampleKeys<Field extends keyof ActionKey>(
    keys: readonly ActionKey[],
    seconds: number,
    field: Field,
): KeySample<ActionKey[Field]> | null {
    const pair = sampleKeyPair(
        keys,
        seconds,
        (key) => key[field] !== undefined,
    );
    return pair
        ? { from: pair.from[field], to: pair.to[field], share: pair.share }
        : null;
}

const noShift: Triple = [0, 0, 0];

export function lerpTriple(
    out: Vector3,
    sample: KeySample<Triple | undefined> | null,
) {
    if (!sample) return out.set(0, 0, 0);
    const from = sample.from ?? noShift;
    const to = sample.to ?? noShift;
    return out.set(
        MathUtils.lerp(from[0], to[0], sample.share),
        MathUtils.lerp(from[1], to[1], sample.share),
        MathUtils.lerp(from[2], to[2], sample.share),
    );
}
