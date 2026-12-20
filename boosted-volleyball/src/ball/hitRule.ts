import {
    Quaternion,
    Vector3,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import { inverseInertia } from "../car/sprung";
import type { Tuning } from "../tuning/defaults";
import {
    findTouch,
    measureCarGap,
    partedGap,
    type CarBox,
    type Touch,
    type TouchInput,
} from "./contact";

//  The hit: one tick's touch of a car on the ball and the launch it gives,
//  pure, so the hitter's page, the room and a bot's plan compute it alike.
//  Two responses run on the same touch: the collision, the default, which
//  bounces the ball off the car's moving, turning body and adds Rocket
//  League's push, and the timed rule, behind the `hitResponse` switch. Every
//  sum is `+ - * /` and `Math.sqrt`, which every engine computes to the
//  bit.

/** What a contact grades as: the grade picks the sound, the effects and
 *  the readout's word. The collision grades by the speed out, the timed
 *  rule by its timing and centrality. */
export enum HitGrade {
    /** A fast hit, or a timed roll at the peak on the ball's centre line. */
    Clean = "clean",
    /** A hit between, or a timed roll that is not clean. */
    Good = "good",
    /** A timed roll under the weak timing, early or late. */
    Weak = "weak",
    /** A slow hit, or a contact with no roll in its window. */
    Touch = "touch",
    /** A set press's lift, not a hit: `set.ts`'s rule. */
    Set = "set",
}

/** A roll in its window at the contact. */
export interface HitRoll {
    /** Seconds from the roll's press to the contact. */
    ageSeconds: number;
    /** The roll's direction in world space, flat on the floor, unit
     *  length. */
    direction: Vector3Like;
}

/** The car and the ball at the contact, for the timed rule. */
export interface HitInput {
    carPosition: Vector3Like;
    carVelocity: Vector3Like;
    ballPosition: Vector3Like;
    ballVelocity: Vector3Like;
    /** The roll in its window, or null for a touch. */
    roll: HitRoll | null;
    /** Net crossings in this rally, which rally heat multiplies by.
     *  @defaultValue 0 */
    crossings?: number;
    /** The sprung car's own speed and spin about the world's axes, from
     *  its record, which the touch reads rather than the two poses'
     *  difference. */
    carMotion?: TouchInput["carMotion"];
    /** The sprung car's strike box, off its centre of mass. */
    carBox?: TouchInput["carBox"];
    /** The car pushed the ball in a contact the two have not parted from:
     *  the collision bounces the ball alone.
     *  @defaultValue false */
    isPushSpent?: boolean;
}

/** A contact's launch and the numbers the readout shows. */
export interface Hit {
    /** The ball's launch, metres a second. */
    velocity: Vector3;
    speed: number;
    grade: HitGrade;
    /** The timed rule's `T`, 0 for a touch and 1 at the peak; 0 under
     *  the collision. */
    timing: number;
    /** `C`, 0 to 1. */
    centrality: number;
    /** Metres a second the car and the ball closed at along the contact
     *  line. */
    closingSpeed: number;
    /** Seconds the contact came after the roll's peak, negative before
     *  it, 0 for a touch or under the collision. */
    offsetSeconds: number;
    /** The part of the closing speed the car's spin gave, under the
     *  collision. */
    spinClosingSpeed: number;
    /** The car's recoil under the collision, null under the timed rule. */
    recoil: Recoil | null;
    /** Whether the collision bounced the ball alone, off a car whose push
     *  the contact already spent: no push, and no grade a player earned. */
    isPlain: boolean;
}

/** The car's recoil from a collision: the bounce's impulse on the ball,
 *  turned back on the car at the contact point, so the pair keeps its
 *  momentum along the normal. Rocket League's extra push, the slam's gain,
 *  the leave speed and the cap act on the ball alone. */
export interface Recoil {
    /** The car's change in velocity, metres a second, world. */
    velocity: Vector3;
    /** The car's change in spin, radians a second about the world's axes:
     *  the impulse's lever from its centre over the sprung car's inertia,
     *  resolved at its attitude at the touch. */
    spin: Vector3;
}

/** The roll's timing `T` at `ageSeconds` after its press: 1 across the
 *  sweet window about the peak, and linear from each sweet edge to its
 *  window edge, where it reads the open's or the close's timing. */
export function readTiming(ageSeconds: number, tuning: Readonly<Tuning>) {
    const open = tuning.hitOpenSeconds;
    const close = tuning.hitCloseSeconds;
    const early = tuning.hitPeakSeconds - tuning.sweetWindowSeconds;
    const late = tuning.hitPeakSeconds + tuning.sweetWindowSeconds;
    if (ageSeconds >= early && ageSeconds <= late) return 1;
    if (ageSeconds < early) {
        if (ageSeconds <= open || early <= open) return tuning.timingAtOpen;
        return (
            tuning.timingAtOpen +
            ((1 - tuning.timingAtOpen) * (ageSeconds - open)) / (early - open)
        );
    }
    if (ageSeconds >= close || close <= late) return tuning.timingAtClose;
    return (
        1 - ((1 - tuning.timingAtClose) * (ageSeconds - late)) / (close - late)
    );
}

/** The centrality `C` of a contact whose line meets the attack at
 *  `cosine`: 0 at or below the cone's open cosine, 1 at or above its full
 *  one, linear between. */
export function readCentrality(cosine: number, tuning: Readonly<Tuning>) {
    return clamp01(
        (cosine - tuning.centralityFrom) /
            (tuning.centralityFull - tuning.centralityFrom),
    );
}

//  Scratch, written in place.
const line = new Vector3();
const relative = new Vector3();
const attack = new Vector3();

/** The launch `input`'s contact gives the ball by the timed rule at
 *  `tuning`. */
export function computeTimedHit(
    input: HitInput,
    tuning: Readonly<Tuning>,
): Hit {
    const { carPosition, carVelocity, ballPosition, ballVelocity, roll } =
        input;
    //  1. The contact line, from the car through the ball.
    line.set(
        ballPosition.x - carPosition.x,
        ballPosition.y - carPosition.y,
        ballPosition.z - carPosition.z,
    );
    if (line.lengthSq() === 0) line.set(0, 1, 0);
    line.normalize();
    //  2. The closing speed along it: a fast ball coming in adds to it.
    relative.set(
        carVelocity.x - ballVelocity.x,
        carVelocity.y - ballVelocity.y,
        carVelocity.z - ballVelocity.z,
    );
    const closingSpeed = Math.max(0, relative.dot(line));
    //  3. Timing.
    const timing = roll ? readTiming(roll.ageSeconds, tuning) : 0;
    //  4. Centrality: how near the attack's line the ball sits.
    if (relative.length() > tuning.attackSpeed)
        attack.copy(relative).normalize();
    else if (roll) attack.copy(roll.direction);
    else attack.copy(line);
    const centrality = readCentrality(line.dot(attack), tuning);
    //  5. Direction: the roll bends it, and the less timed a contact, the
    //  more it rises, so a weak first touch stays playable.
    const velocity = new Vector3().copy(line);
    if (roll)
        velocity.addScaledVector(roll.direction, tuning.rollPush * timing);
    velocity.y += tuning.weakLift * (1 - timing);
    if (velocity.lengthSq() === 0) velocity.set(0, 1, 0);
    velocity.normalize();
    //  6. Speed: the closing gain blends from a touch's to a timed roll's.
    const share = 0.4 + 0.6 * centrality;
    const closingGain =
        tuning.bodyClosingGain +
        (tuning.rollClosingGain - tuning.bodyClosingGain) * timing;
    let speed =
        tuning.touchFloorSpeed +
        (tuning.rollPower * timing + closingGain * closingSpeed) * share;
    speed *= 1 + tuning.rallyHeat * (input.crossings ?? 0);
    speed = Math.min(speed, tuning.ballSpeedCap);
    velocity.multiplyScalar(speed);
    return {
        velocity,
        speed,
        grade: readGrade({ isRoll: roll !== null, timing, centrality }, tuning),
        timing,
        centrality,
        closingSpeed,
        offsetSeconds: roll ? roll.ageSeconds - tuning.hitPeakSeconds : 0,
        spinClosingSpeed: 0,
        recoil: null,
        isPlain: false,
    };
}

/** The timed rule's grade of a contact: a Touch with no roll in its
 *  window, Clean on timing and centrality, Weak below the weak timing,
 *  and Good otherwise. */
export function readGrade(
    {
        isRoll,
        timing,
        centrality,
    }: { isRoll: boolean; timing: number; centrality: number },
    tuning: Readonly<Tuning>,
) {
    if (!isRoll) return HitGrade.Touch;
    if (timing >= tuning.cleanTiming && centrality >= tuning.cleanCentrality)
        return HitGrade.Clean;
    if (timing < tuning.weakTiming) return HitGrade.Weak;
    return HitGrade.Good;
}

//  Scratch for the collision, written in place.
const bounce = new Vector3();
const toCarFrame = new Quaternion();
const push = new Vector3();
const forward = new Vector3();
const across = new Vector3();

/** Rocket League's push gain at `speed`, the ball's speed relative to the
 *  car: flat to the slow speed, then linear to the middle and to the cap. */
export function readPushGain(speed: number, tuning: Readonly<Tuning>) {
    const { pushSlowSpeed, pushMidSpeed, pushSpeedCap } = tuning;
    if (speed <= pushSlowSpeed) return tuning.pushGainSlow;
    if (speed <= pushMidSpeed)
        return (
            tuning.pushGainSlow +
            ((tuning.pushGainMid - tuning.pushGainSlow) *
                (speed - pushSlowSpeed)) /
                (pushMidSpeed - pushSlowSpeed)
        );
    if (speed >= pushSpeedCap) return tuning.pushGainFast;
    return (
        tuning.pushGainMid +
        ((tuning.pushGainFast - tuning.pushGainMid) * (speed - pushMidSpeed)) /
            (pushSpeedCap - pushMidSpeed)
    );
}

/** The collision's grade, by the speed out. */
export function readCollisionGrade(speed: number, tuning: Readonly<Tuning>) {
    if (speed >= tuning.cleanHitSpeed) return HitGrade.Clean;
    if (speed >= tuning.goodHitSpeed) return HitGrade.Good;
    return HitGrade.Touch;
}

/** The launch `touch` gives the ball as a collision at `tuning`: the
 *  bounce off the car's body at the contact point, as a ball of the ball's
 *  mass off a car of the car's, then Rocket League's push from the car's
 *  centre through the ball's, and at least the leave speed off the
 *  contact point. `crossings` multiply by rally heat before the cap. */
export function computeCollisionHit(
    touch: Touch,
    tuning: Readonly<Tuning>,
    crossings = 0,
    isPlain = false,
): Hit {
    const { normal, closingSpeed, ballVelocity, carVelocity } = touch;
    //  1. The bounce off the body, and the car's recoil from it: the
    //  impulse `ballMass` times the bounce, back along the normal.
    const share = tuning.carMass / (tuning.carMass + tuning.ballMass);
    bounce
        .copy(normal)
        .multiplyScalar((1 + tuning.hitRestitution) * closingSpeed * share);
    const recoil: Recoil = {
        velocity: new Vector3()
            .copy(bounce)
            .multiplyScalar(
                (-tuning.ballMass / tuning.carMass) * tuning.carRecoil,
            ),
        spin: new Vector3(),
    };
    toCarFrame.copy(touch.carRotation).invert();
    recoil.spin
        .copy(touch.point)
        .sub(touch.carPosition)
        .cross(recoil.velocity)
        .applyQuaternion(toCarFrame)
        .multiply(inverseInertia)
        .applyQuaternion(touch.carRotation);
    //  A car that pushed the ball in a contact not yet parted bounces it
    //  alone, so a contact that lasts, a ball the car carries or one two
    //  cars meet at once, takes the push once rather than each tick.
    if (isPlain) {
        const velocity = new Vector3().copy(ballVelocity).add(bounce);
        const speed = Math.min(velocity.length(), tuning.ballSpeedCap);
        velocity.setLength(speed);
        return {
            velocity,
            speed,
            grade: readCollisionGrade(speed, tuning),
            timing: 0,
            centrality: 0,
            closingSpeed,
            offsetSeconds: 0,
            spinClosingSpeed: touch.spinClosingSpeed,
            recoil,
            isPlain: true,
        };
    }
    //  2. The push, along the line from the car's centre to the ball's,
    //  flattened toward the floor and less along the car's nose.
    const rx = ballVelocity.x - carVelocity.x;
    const ry = ballVelocity.y - carVelocity.y;
    const rz = ballVelocity.z - carVelocity.z;
    const relative = Math.sqrt(rx * rx + ry * ry + rz * rz);
    const pushSpeed = Math.min(relative, tuning.pushSpeedCap);
    push.copy(touch.ballPosition).sub(touch.carPosition);
    push.y *= tuning.pushVertical;
    forward.set(0, 0, -1).applyQuaternion(touch.carRotation);
    push.addScaledVector(forward, -push.dot(forward) * tuning.pushForwardCut);
    if (push.lengthSq() === 0) push.copy(normal);
    push.normalize().multiplyScalar(
        pushSpeed * readPushGain(pushSpeed, tuning),
    );
    const velocity = new Vector3().copy(ballVelocity).add(bounce).add(push);
    //  3. The ball leaves the contact point at the leave speed at least.
    const leaving =
        (velocity.x - touch.pointVelocity.x) * normal.x +
        (velocity.y - touch.pointVelocity.y) * normal.y +
        (velocity.z - touch.pointVelocity.z) * normal.z;
    if (leaving < tuning.hitLeaveSpeed)
        velocity.addScaledVector(normal, tuning.hitLeaveSpeed - leaving);
    let speed = velocity.length();
    const heated = speed * (1 + tuning.rallyHeat * crossings);
    const capped = Math.min(heated, tuning.ballSpeedCap);
    if (speed > 0) velocity.multiplyScalar(capped / speed);
    speed = capped;
    return {
        velocity,
        speed,
        grade: readCollisionGrade(speed, tuning),
        timing: 0,
        centrality: 0,
        closingSpeed,
        offsetSeconds: 0,
        spinClosingSpeed: touch.spinClosingSpeed,
        recoil,
        isPlain: false,
    };
}

/** One tick of a car and the ball, as the hit reads it: the car's two
 *  poses, the ball's two flight samples and the roll the timed rule
 *  reads. */
export interface HitTick {
    carFrom: Vector3Like;
    carTo: Vector3Like;
    carRotationFrom: QuaternionLike;
    carRotationTo: QuaternionLike;
    ballFrom: Vector3Like;
    ballTo: Vector3Like;
    tickSeconds: number;
    /** The roll: its age at the tick's start, seconds, and its direction
     *  in world space, flat on the floor; null with no roll. */
    roll: { ageAtStartSeconds: number; direction: Vector3Like } | null;
    /** The share of the tick from which the rules allow a touch.
     *  @defaultValue 0 */
    legalFrom?: number;
    /** The share of the tick at which the ball met the floor.
     *  @defaultValue Infinity */
    floorFraction?: number;
    /** Net crossings in this rally, which rally heat multiplies by.
     *  @defaultValue 0 */
    crossings?: number;
    /** The sprung car's own speed and spin, which the touch reads. */
    carMotion?: TouchInput["carMotion"];
    /** The sprung car's strike box, off its centre of mass. */
    carBox?: TouchInput["carBox"];
    /** The car pushed the ball in a contact the two have not parted from:
     *  the collision bounces the ball alone.
     *  @defaultValue false */
    isPushSpent?: boolean;
}

/** A hit and where in the tick it came. */
export interface TickHit extends Hit {
    /** The share of the tick, 0 to 1, of the touch. */
    fraction: number;
    /** The ball's centre at the touch: the point the rules read. */
    position: Vector3;
    /** The touch moved out to the box's surface where the car stood at
     *  the touch: where the rest of the tick's flight starts. */
    start: Vector3;
    /** From the ball's surface to the box at the touch, 0 or less. */
    gap: number;
}

/** The hit of one tick, pure: the touch of `tick`'s car on the ball and
 *  its launch, by the collision or, with `hitResponse` on, by the timed
 *  rule. Null with no touch. */
export function computeHit(
    tick: HitTick,
    tuning: Readonly<Tuning>,
): TickHit | null {
    const touch = findTouch({
        ...tick,
        ballRadius: tuning.ballRadius,
        substeps: tuning.hitSubsteps,
    });
    if (!touch) return null;
    const crossings = tick.crossings ?? 0;
    const hit =
        tuning.hitResponse === 1
            ? computeTimedHit(
                  {
                      carPosition: touch.carPosition,
                      carVelocity: touch.carVelocity,
                      ballPosition: touch.ballPosition,
                      ballVelocity: touch.ballVelocity,
                      roll: readRollAt(tick, touch.fraction, tuning),
                      crossings,
                  },
                  tuning,
              )
            : computeCollisionHit(touch, tuning, crossings, tick.isPushSpent);
    //  Under the collision, the slam and the leave speed are the push's,
    //  given once a contact. A plain bounce still parts the two: the ball
    //  leaves no slower along the normal than the car's face moves on over
    //  the rest of the tick, which the recoil reaches only on the next.
    const isCollision = tuning.hitResponse !== 1;
    const isPlain = isCollision && tick.isPushSpent === true;
    if (isCollision && !isPlain) slam(hit, tick, touch.fraction, tuning);
    if (!isPlain) keepAcross(hit, touch.closingSpeed, tuning);
    const needed =
        readFaceSpeed(touch, tick) +
        (isPlain ? readPlainLeaveSpeed(tuning) : tuning.hitLeaveSpeed);
    if (keepLeaving(hit, touch.normal, needed, tuning) && isCollision)
        hit.grade = readCollisionGrade(hit.speed, tuning);
    const start = touch.ballPosition.clone();
    clearBox(start, touch, tick.carBox, tuning.ballRadius);
    return {
        ...hit,
        fraction: touch.fraction,
        position: touch.ballPosition.clone(),
        start,
        gap: touch.gap,
    };
}

//  Scratch, written in place.
const facePoint = new Vector3();
const faceEnd = new Vector3();
const toTouchFrame = new Quaternion();

/** How fast the car's face at `touch` moves along its normal over the rest
 *  of the tick: the contact point carried from the car's pose at the touch
 *  to its pose at the tick's end, which holds the sprung car's repair, its
 *  cap and its turn. A touch at the tick's end reads the point's velocity. */
function readFaceSpeed(touch: Touch, tick: HitTick) {
    const restSeconds = (1 - touch.fraction) * tick.tickSeconds;
    if (restSeconds <= 1e-6) return touch.pointVelocity.dot(touch.normal);
    toTouchFrame.copy(touch.carRotation).invert();
    facePoint
        .copy(touch.point)
        .sub(touch.carPosition)
        .applyQuaternion(toTouchFrame);
    faceEnd
        .copy(facePoint)
        .applyQuaternion(tick.carRotationTo)
        .add(tick.carTo)
        .sub(touch.point);
    return faceEnd.dot(touch.normal) / restSeconds;
}

/** Moves `position` along `touch`'s normal until a ball there stands clear
 *  of the car's box where the car stood at the touch. A few passes, since
 *  off a face the normal reaches the box's surface at a slant. */
function clearBox(
    position: Vector3,
    touch: Touch,
    carBox: CarBox | undefined,
    ballRadius: number,
) {
    for (let pass = 0; pass < 3; pass++) {
        const gap = measureCarGap(
            touch.carPosition,
            touch.carRotation,
            position,
            ballRadius,
            carBox,
        );
        if (gap >= 0) return;
        position.addScaledVector(touch.normal, -gap);
    }
}

/** Keeps `hitAcrossShare` of `hit`'s speed across the sand and all of
 *  its speed up, after the flip's slam and its cap, so a hard hit climbs as
 *  before and carries less far. A soft touch, whose contact point closes on
 *  the ball along the face's normal at most at `hitAcrossSoftSpeed`, keeps
 *  all of it, so a ball riding a roof keeps the car's pace, and the share
 *  eases in up to `hitAcrossFirmSpeed`. Both responses read that one
 *  closing speed. The separation after it still parts the ball from the
 *  car, and wins where the two disagree. */
function keepAcross(hit: Hit, closingSpeed: number, tuning: Readonly<Tuning>) {
    const share = readAcrossShare(closingSpeed, tuning);
    if (share === 1) return;
    hit.velocity.x *= share;
    hit.velocity.z *= share;
    hit.speed = hit.velocity.length();
    if (tuning.hitResponse !== 1)
        hit.grade = readCollisionGrade(hit.speed, tuning);
}

/** The share of its speed across a hit closing at `closingSpeed` keeps:
 *  whole at the soft speed and under, `hitAcrossShare` from the firm speed,
 *  and a straight line between. */
export function readAcrossShare(
    closingSpeed: number,
    tuning: Readonly<Tuning>,
) {
    const { hitAcrossShare: share } = tuning;
    const soft = tuning.hitAcrossSoftSpeed;
    const firm = tuning.hitAcrossFirmSpeed;
    if (closingSpeed <= soft) return 1;
    if (closingSpeed >= firm) return share;
    return 1 + ((share - 1) * (closingSpeed - soft)) / (firm - soft);
}

/** The flip's slam: a flip's touch inside its strike window, from
 *  `rollStrikeFromSeconds` to `rollStrikeToSeconds` after its press, leaves
 *  `flipHitGain` times faster along the same line, to the cap. A gain of 1
 *  is Rocket League's, where a flip hits by its speed and spin alone. */
function slam(
    hit: Hit,
    tick: HitTick,
    fraction: number,
    tuning: Readonly<Tuning>,
) {
    if (!tick.roll || tuning.flipHitGain === 1 || hit.speed === 0) return;
    const ageSeconds =
        tick.roll.ageAtStartSeconds + fraction * tick.tickSeconds;
    if (
        ageSeconds < tuning.rollStrikeFromSeconds ||
        ageSeconds > tuning.rollStrikeToSeconds
    )
        return;
    const speed = Math.min(hit.speed * tuning.flipHitGain, tuning.ballSpeedCap);
    hit.velocity.multiplyScalar(speed / hit.speed);
    hit.speed = speed;
    hit.grade = readCollisionGrade(speed, tuning);
}

/** How fast a plain bounce leaves the car's face: enough that the ball
 *  hops clear for a few ticks under its gravity, rising half the gap that
 *  parts a contact so the contact holds. A ball carried on a roof touches
 *  a few times a second rather than every tick. */
function readPlainLeaveSpeed(tuning: Readonly<Tuning>) {
    return Math.sqrt(tuning.ballGravity * partedGap);
}

/** Makes `hit` leave along `normal` at `needed` metres a second at least,
 *  after the speed cap, so the same overlap is never touched again on the
 *  next tick: the speed along the normal rises to what that needs, and
 *  the speed across it shrinks to keep the cap. Where the normal speed
 *  alone passes the cap, the separation wins and the launch goes along
 *  the normal past it. */
function keepLeaving(
    hit: Hit,
    normal: Vector3,
    needed: number,
    tuning: Readonly<Tuning>,
) {
    const { velocity } = hit;
    const along = velocity.dot(normal);
    if (along >= needed) return false;
    across.copy(velocity).addScaledVector(normal, -along);
    const cap = tuning.ballSpeedCap;
    const room = cap * cap - needed * needed;
    const acrossSpeed = across.length();
    const kept = room <= 0 ? 0 : Math.min(acrossSpeed, Math.sqrt(room));
    velocity.copy(normal).multiplyScalar(needed);
    if (acrossSpeed > 0) velocity.addScaledVector(across, kept / acrossSpeed);
    hit.speed = velocity.length();
    return true;
}

/** The roll the timed rule reads at `fraction` of `tick`: its age there,
 *  or null outside its window. */
function readRollAt(
    tick: HitTick,
    fraction: number,
    tuning: Readonly<Tuning>,
): HitRoll | null {
    if (!tick.roll) return null;
    const ageSeconds =
        tick.roll.ageAtStartSeconds + fraction * tick.tickSeconds;
    if (
        ageSeconds < tuning.hitOpenSeconds ||
        ageSeconds > tuning.hitCloseSeconds
    )
        return null;
    return { ageSeconds, direction: tick.roll.direction };
}

function clamp01(value: number) {
    return value < 0 ? 0 : value > 1 ? 1 : value;
}
