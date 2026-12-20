/*! The air step follows RocketSim's Car.cpp, https://github.com/ZealanL/RocketSim
 * at c2baacb. MIT License, Copyright (c) 2022 ZealanL. Permission is hereby
 * granted, free of charge, to any person obtaining a copy of this software and
 * associated documentation files (the "Software"), to deal in the Software
 * without restriction, including without limitation the rights to use, copy,
 * modify, merge, publish, distribute, sublicense, and/or sell copies of the
 * Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions: The above copyright notice and this
 * permission notice shall be included in all copies or substantial portions of
 * the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
 * EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
 * EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
 * OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
 * ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
 * DEALINGS IN THE SOFTWARE.
 */
import { arcCosine, cosine, sine } from "@spawnite/engine/core";
import { MathUtils, Quaternion, Vector2, Vector3 } from "three";
import type { Tuning } from "../tuning/defaults";
import { capSpeed } from "./boosters";
import { JumpPhase, noRoll, type CarState } from "./car";
import { readFlatFrame } from "./drive";
import {
    aimFlip,
    FlipMode,
    isClearStrike,
    type FlipAim,
    type FlipBall,
} from "./flipAssist";
import { isAirRollHeld, readTakeOffHold, type CarControls } from "./inputs";

//  The car off the floor: the jump and its hold, the double jump, the roll,
//  air control, the levelling and the turn of the car by its spin, in
//  Rocket League's order and at its 120 substeps a second, as RocketSim
//  steps it. Pure, so the room, the driver's page and a test step
//  it alike.

const worldUp: Readonly<Vector3> = new Vector3(0, 1, 0);
/** Slack on a timer's end, so a sum of ticks that falls short of it by
 *  rounding, the stream's 0.0001 on a timer a page resumes included, still
 *  ends it on its tick: far under a tick. */
const timerSlack = 1e-3;

//  Scratch, written before every read.
const up = new Vector3();
const forward = new Vector3();
const right = new Vector3();
const axis = new Vector3();
const turn = new Quaternion();
const inverse = new Quaternion();
const pull = new Vector3();
const asked = new Vector3();
const face = new Vector3();
const kick = new Vector3();
const aimed = new Vector3();
let kickForward = 0;
let kickSide = 0;
/** A forward roll's direction in the car's frame. */
const straightAhead: Readonly<Vector2> = new Vector2(0, 1);

/** The air's substeps a second: Rocket League's physics rate, two to each
 *  of the game's ticks. */
export const airSubstepsPerSecond = 120;

/** Whether `ticks` substeps have reached `seconds`. Seconds that fall
 *  between two substeps count from the later one. */
function isPast(ticks: number, seconds: number) {
    return ticks >= seconds * airSubstepsPerSecond - timerSlack;
}

/** The jump's first press, from the floor, at the game's `nowSeconds`:
 *  along the car's up. The roll and the second press are the car's for
 *  this airborne stretch. */
export function jump(car: CarState, tuning: Tuning, nowSeconds: number) {
    up.copy(worldUp).applyQuaternion(car.rotation);
    car.velocity.addScaledVector(up, tuning.jumpSpeed);
    car.isGrounded = false;
    car.jumpPhase = JumpPhase.Held;
    car.jumpSubsteps = 0;
    car.jumpStartSeconds = nowSeconds;
    car.isLiftedOff = false;
    car.airSubstepsSinceJump = 0;
    car.hasSecondJump = true;
    car.hasRoll = true;
}

/** One substep of `deltaSeconds` of a car off the floor, in Rocket
 *  League's order: the air's pushes, then gravity, the turn by the spin
 *  and the caps. `isPress` is a press of jump in this substep that did not
 *  jump from the floor. */
export function stepAir(
    car: CarState,
    controls: CarControls,
    isPress: boolean,
    tuning: Tuning,
    nowSeconds: number,
    deltaSeconds: number,
) {
    pull.set(0, 0, 0);
    pushAir(car, controls, tuning, nowSeconds, deltaSeconds, pull, {
        isPress,
        wheelsDown: 0,
        isRecovering: false,
    });
    pull.y -= tuning.carGravity;
    car.velocity.addScaledVector(pull, deltaSeconds);
    turnBySpin(car.rotation, car.angularVelocity, deltaSeconds);
    if (car.rollStartSeconds === noRoll) holdLiftLean(car, controls, tuning);
    capSpin(car, tuning);
    capSpeed(car, tuning);
}

/** What the air's pushes read of the body under them this substep. */
export interface AirContact {
    /** A press of jump in this substep that did not jump from the floor:
     *  with fewer than three wheels down, or on a car the lift raises off
     *  the court. */
    isPress: boolean;
    /** Wheels touching the court: the roll's torque and the air throttle
     *  run under three, air control with none. A flip off the lift reads
     *  none. */
    wheelsDown: number;
    /** Whether the roof's recovery runs, which turns air control off and
     *  holds the second press. */
    isRecovering: boolean;
    /** The ball a flip pressed now may aim at, read only at the press:
     *  none for a car stepped with no ball, a bot's plan's. */
    ball?: FlipBall | null;
}

/** One substep of the air's pushes, Rocket League's, in its order: the
 *  roll's torque or air control, the air throttle, the jump's hold, the
 *  second press and the roll's height rule. Spin and impulses change the
 *  car's speeds at once, and the steady pushes add to `into`, metres a
 *  second squared, for the caller to integrate with gravity. */
export function pushAir(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    nowSeconds: number,
    deltaSeconds: number,
    into: Vector3,
    { isPress, wheelsDown, isRecovering, ball = null }: AirContact,
) {
    if (
        car.rollStartSeconds !== noRoll &&
        (wheelsDown >= 3 || isPast(car.rollSubsteps, tuning.rollTorqueSeconds))
    )
        car.rollStartSeconds = noRoll;
    if (wheelsDown < 3) {
        const isAirControl = turnByRoll(car, controls, tuning, deltaSeconds);
        if (isAirControl && wheelsDown === 0 && !isRecovering)
            steerInAir(car, controls, tuning, deltaSeconds);
        forward.set(0, 0, -1).applyQuaternion(car.rotation);
        into.addScaledVector(
            forward,
            clampAxis(controls.throttle) * tuning.airThrottleAcceleration,
        );
    }
    holdJump(car, controls, tuning, into);
    if (isPress && !isRecovering)
        pressInAir(car, controls, tuning, nowSeconds, ball);
    holdRollHeight(car, tuning);
}

/** Holds the car's spin under Rocket League's top spin. */
export function capSpin(car: CarState, tuning: Tuning) {
    const spin = car.angularVelocity;
    if (spin.length() > tuning.spinCap) spin.setLength(tuning.spinCap);
}

/** The jump's hold: along the car's up while the key stays down, up to
 *  `jumpHoldSeconds`, and for `jumpMinSeconds` at least at
 *  `jumpEarlyShare` of the hold. The count runs on to the landing, which
 *  the second action's window reads. */
function holdJump(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    into: Vector3,
) {
    if (car.jumpPhase === JumpPhase.Held) {
        const isEarly = !isPast(car.jumpSubsteps, tuning.jumpMinSeconds);
        const isHeld =
            isEarly ||
            (controls.jump &&
                !isPast(car.jumpSubsteps, tuning.jumpHoldSeconds));
        if (isHeld) {
            up.copy(worldUp).applyQuaternion(car.rotation);
            into.addScaledVector(
                up,
                tuning.jumpHoldAcceleration *
                    (isEarly ? tuning.jumpEarlyShare : 1),
            );
        } else car.jumpPhase = JumpPhase.Airborne;
    }
    const hasJumped = car.jumpPhase === JumpPhase.Held || car.jumpSubsteps > 0;
    if (hasJumped) car.jumpSubsteps += 1;
    car.airSubstepsSinceJump =
        hasJumped && car.jumpPhase !== JumpPhase.Held
            ? car.airSubstepsSinceJump + 1
            : 0;
}

/** The roll's direction in the car's frame from the held keys or the
 *  left stick, x to the right and y forward, 1 long, or zero where both
 *  parts fall under `rollDirectionCut`. Written into `into`. */
export function readRollDirection(
    controls: CarControls,
    tuning: Tuning,
    into: Vector2,
): Vector2 {
    into.set(clampAxis(controls.steer), readHeldPitch(controls));
    const cut = tuning.rollDirectionCut;
    if (Math.abs(into.x) < cut && Math.abs(into.y) < cut) return into.set(0, 0);
    return into.normalize();
}

/** Whether a second press with these keys is a roll rather than a double
 *  jump: the steering's and the pitch's sizes add to the dead zone. */
function isRollInput(controls: CarControls, tuning: Tuning) {
    return (
        Math.abs(clampAxis(controls.steer)) +
            Math.abs(readHeldPitch(controls)) >=
        tuning.rollDirectionThreshold
    );
}

/** The most a stick leans back or aside and still asks for no direction,
 *  of 1: past its noise, and under a lean the player means. */
const neutralLean = 0.2;

/** Whether a press with these keys asks for no direction: short of a
 *  roll's, and not leaned back or aside, which a strike ahead would go
 *  against. */
function isNeutral(controls: CarControls, tuning: Tuning) {
    return (
        !isRollInput(controls, tuning) &&
        readHeldPitch(controls) >= -neutralLean &&
        Math.abs(clampAxis(controls.steer)) <= neutralLean
    );
}

/** Whether a neutral press in Assisted could still strike on this climb:
 *  the lift took the car off and its flip is left. */
export function isStrikeOpen(
    car: Pick<CarState, "isLiftedOff"> & FlipReserve,
    tuning: Tuning,
) {
    return car.isLiftedOff && isRollReady(car, tuning);
}

/** Whether a neutral press in Assisted now strikes rather than double
 *  jumps: the lift took the car off, its flip is left, and a forward flip
 *  clearly reaches `ball` on the way to the net, with no fault in the
 *  touch. The press, the page's cue
 *  for it and a bot that shows it all read this one answer. */
export function isStrikeReady(
    car: CarState,
    tuning: Tuning,
    ball: FlipBall | null,
) {
    if (!ball || !isStrikeOpen(car, tuning)) return false;
    if (ball.isBarred()) return false;
    readRollKick(car, straightAhead, tuning);
    return isClearStrike(
        readFlipAim(car, {
            mode: FlipMode.Assisted,
            direction: straightAhead,
            isStickAsked: false,
            ball,
        }),
        ball,
        tuning,
    );
}

/** What says whether a car's flip is left in this stretch. */
type FlipReserve = Pick<
    CarState,
    | "hasRoll"
    | "flipsSpent"
    | "hasSecondJump"
    | "rollStartSeconds"
    | "airSubstepsSinceJump"
>;

/** Whether the second action's window is still open, when it has one. */
function isInSecondWindow(
    car: Pick<CarState, "airSubstepsSinceJump">,
    tuning: Tuning,
) {
    return (
        tuning.secondActionWindow !== 1 ||
        !isPast(car.airSubstepsSinceJump, tuning.secondActionWindowSeconds)
    );
}

//  The stretch keeps what it spent, each action on its own field:
//  `hasSecondJump` false once the double jump fired, `flipsSpent` the flips
//  started. One second action is read from them as the switch stands, so
//  turning it on or off mid-air never forgets an action.

/** Whether a second press could roll the car now: its flips the car's in
 *  this stretch, fewer spent than `airFlips`, under one second action no
 *  double jump fired, no roll's torque running, and inside the window. */
export function isRollReady(car: FlipReserve, tuning: Tuning) {
    return (
        car.hasRoll &&
        car.flipsSpent < tuning.airFlips &&
        (tuning.secondActionShared !== 1 || car.hasSecondJump) &&
        car.rollStartSeconds === noRoll &&
        isInSecondWindow(car, tuning)
    );
}

/** Whether a second press could double jump now: not fired yet in this
 *  stretch, under one second action no flip spent, and inside the
 *  window. */
export function isDoubleJumpReady(car: Readonly<CarState>, tuning: Tuning) {
    return (
        car.hasSecondJump &&
        (tuning.secondActionShared !== 1 || car.flipsSpent === 0) &&
        isInSecondWindow(car, tuning)
    );
}

/** A press of jump in the air: the roll with a direction held, or the
 *  double jump with none, inside the second action's window. With one
 *  second action, either spends both. A roll aims at `ball` in the
 *  player's Assisted mode, where a neutral press after the lift's take-off
 *  rolls ahead into a ball it clearly reaches. */
export function pressInAir(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    nowSeconds: number,
    ball: FlipBall | null = null,
) {
    if (isRollInput(controls, tuning)) {
        if (isRollReady(car, tuning))
            startRoll(car, controls, tuning, nowSeconds, {
                direction: readRollDirection(
                    controls,
                    tuning,
                    car.rollDirection,
                ),
                isStickAsked: isStickAsked(controls),
                ball,
            });
        return;
    }
    if (
        controls.flipMode === FlipMode.Assisted &&
        isNeutral(controls, tuning) &&
        isStrikeReady(car, tuning, ball)
    ) {
        startRoll(car, controls, tuning, nowSeconds, {
            direction: car.rollDirection.copy(straightAhead),
            isStickAsked: false,
            ball,
        });
        return;
    }
    if (!isDoubleJumpReady(car, tuning)) return;
    up.copy(worldUp).applyQuaternion(car.rotation);
    car.velocity.addScaledVector(up, tuning.doubleJumpSpeed);
    car.hasSecondJump = false;
    car.secondJumpSeconds = nowSeconds;
}

/** What a roll is asked for: its direction in the car's frame, x right
 *  and y forward, whether a stick asked it, and the ball it may aim at. */
interface RollAsk {
    direction: Vector2;
    isStickAsked: boolean;
    ball: FlipBall | null;
}

/** The roll's start: its direction latched, and a kick along it,
 *  growing with forward speed, larger against the car's motion: level in
 *  Classic, turned toward the ball in Assisted, or tilted along the asked
 *  face in Manual, at the same size. Its turn is `turnByRoll`'s. */
function startRoll(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    nowSeconds: number,
    ask: RollAsk,
) {
    car.rollStartSeconds = nowSeconds;
    car.rollSubsteps = 0;
    car.flipsSpent += 1;
    readRollKick(car, ask.direction, tuning);
    car.rollHoldSpeed = 0;
    let isAimed = false;
    const mode = controls.flipMode;
    if (mode !== FlipMode.Classic) {
        const share = aimFlip(
            readFlipAim(car, { mode, ...ask }),
            tuning,
            aimed,
        );
        //  An Assisted flip with no share keeps today's sum, to the bit.
        if (share > 0 || mode === FlipMode.Manual) {
            const size = kick.length();
            kick.copy(aimed).multiplyScalar(size);
            asked.copy(aimed);
            car.rollHoldSpeed = kick.y;
            isAimed = true;
        }
    }
    if (isAimed) car.velocity.add(kick);
    else
        car.velocity
            .addScaledVector(forward, kickForward)
            .addScaledVector(right, kickSide);
    if (tuning.rollKickCapsSpeed === 1) capLevelSpeed(car, tuning);
    car.rollWorldDirection.copy(asked);
}

/** Writes the level kick a roll along `direction` gives the car into
 *  `kick`, its parts along the level frame into `kickForward` and
 *  `kickSide`, and the direction in world space into `asked`. */
function readRollKick(
    car: Readonly<CarState>,
    direction: Readonly<Vector2>,
    tuning: Tuning,
) {
    //  The speed along the nose itself sizes the kick, and the kick goes
    //  along the level frame.
    const forwardSpeed = car.velocity.dot(
        forward.set(0, 0, -1).applyQuaternion(car.rotation),
    );
    readFlatFrame(car.rotation, forward, right);
    const speedShare = Math.min(
        Math.abs(forwardSpeed) / tuning.boostTopSpeed,
        1,
    );
    const cut = tuning.rollDirectionCut;
    const ahead = Math.abs(direction.y) < cut ? 0 : direction.y;
    const side = Math.abs(direction.x) < cut ? 0 : direction.x;
    //  Backward is against the car's motion, or toward its tail when it
    //  barely moves.
    const isBackward =
        Math.abs(forwardSpeed) < 1
            ? ahead < 0
            : ahead >= 0 !== forwardSpeed >= 0;
    kickForward =
        ahead *
        tuning.rollKick *
        (1 +
            (isBackward ? tuning.rollBackGrowth : tuning.rollForwardGrowth) *
                speedShare);
    if (isBackward) kickForward *= tuning.rollBackShare;
    kickSide =
        side * tuning.rollKick * (1 + tuning.rollSideGrowth * speedShare);
    kick.copy(forward)
        .multiplyScalar(kickForward)
        .addScaledVector(right, kickSide);
    asked
        .copy(forward)
        .multiplyScalar(direction.y)
        .addScaledVector(right, direction.x);
}

/** The roll `readRollKick` last read, as the flip's aim reads it. */
function readFlipAim(
    car: Readonly<CarState>,
    { mode, direction, isStickAsked, ball }: RollAsk & { mode: FlipMode },
): FlipAim {
    return {
        mode,
        centre: car.centre,
        velocity: car.velocity,
        rotation: car.rotation,
        asked,
        isStickAsked,
        face: face
            .set(direction.x, 0, -direction.y)
            .applyQuaternion(car.rotation),
        kick,
        ball,
        substepSeconds: 1 / airSubstepsPerSecond,
    };
}

/** Holds the car's level speed to the boost's top speed, keeping its
 *  vertical speed. */
function capLevelSpeed(car: CarState, tuning: Tuning) {
    const { x, z } = car.velocity;
    const level = Math.sqrt(x * x + z * z);
    if (level <= tuning.boostTopSpeed) return;
    const share = tuning.boostTopSpeed / level;
    car.velocity.x = x * share;
    car.velocity.z = z * share;
}

/** The roll's torque for one substep, along its direction in the car's
 *  frame, while it runs: S on a forward roll, or W on a back roll, takes
 *  its pitch away by the key's share. Answers whether air control runs
 *  this substep: with no roll, on a roll with no direction, or while the
 *  pitch is cancelled. */
function turnByRoll(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    deltaSeconds: number,
) {
    if (car.rollStartSeconds === noRoll) return true;
    const { x, y } = car.rollDirection;
    if (x === 0 && y === 0) return true;
    //  W tips the nose down, as a forward roll does.
    const pitch = readPitchInput(car, controls);
    const isCancel =
        y !== 0 && pitch !== 0 && Math.sign(y) !== Math.sign(pitch);
    const pitchShare = isCancel ? 1 - Math.min(Math.abs(pitch), 1) : 1;
    //  Forward turns the nose down about -x, right the right side down
    //  about -z.
    car.angularVelocity.x -=
        y * tuning.rollPitchTorque * pitchShare * deltaSeconds;
    car.angularVelocity.z -= x * tuning.rollSideTorque * deltaSeconds;
    return isCancel;
}

/** The roll's count and its height rule for one substep: the vertical
 *  speed's part past the kick's own, `rollHoldSpeed`, keeps
 *  `rollVerticalKeep` from `rollDampFromSeconds`, rising or falling until
 *  `rollDampToSeconds`, falling alone until the torque ends. The count
 *  runs on to the landing, for the pitch lock. */
function holdRollHeight(car: CarState, tuning: Tuning) {
    if (car.rollStartSeconds === noRoll) {
        if (car.rollSubsteps > 0) car.rollSubsteps += 1;
        return;
    }
    car.rollSubsteps += 1;
    const hold = car.rollHoldSpeed;
    if (
        isPast(car.rollSubsteps, tuning.rollDampFromSeconds) &&
        (car.velocity.y < hold ||
            !isPast(car.rollSubsteps, tuning.rollDampToSeconds))
    )
        car.velocity.y =
            hold + (car.velocity.y - hold) * tuning.rollVerticalKeep;
}

/** Whether the pitch lock after a roll is over, or no roll ran. */
function isPitchLockOver(car: CarState, tuning: Tuning) {
    return (
        car.rollSubsteps === 0 ||
        isPast(
            car.rollSubsteps,
            tuning.rollTorqueSeconds + tuning.rollPitchLockSeconds,
        )
    );
}

/** The running roll's direction in world space, latched at its press:
 *  on the floor, or tilted and turned as its kick was. Written into
 *  `into`, 1 long, or zero for no roll. */
export function readRollWorldDirection(car: CarState, into: Vector3) {
    if (car.rollStartSeconds === noRoll) return into.set(0, 0, 0);
    return into.copy(car.rollWorldDirection);
}

/** Ends a roll on landing, its spin with it on today's car: the sprung
 *  car's wheels and hull take its spin themselves. */
export function endRoll(car: CarState, isSpinKept = false) {
    car.rollStartSeconds = noRoll;
    car.rollSubsteps = 0;
    if (!isSpinKept) car.angularVelocity.set(0, 0, 0);
}

/** Whether A or D rolls the car with Shift held. */
function isAirRolling(controls: CarControls) {
    return isAirRollHeld(controls) && controls.steer !== 0;
}

/** The keyboard aerial safety's hold, read every tick in the air, a
 *  roll's spin included, so a release during it counts. A jump from the
 *  floor with W held and the safety on holds W back; a lift from the floor
 *  holds W or S, which `pushBoosters` sets. Each lets go once its key is
 *  let go or the other pressed, with the safety off, or as the car air
 *  rolls. */
export function holdPitchBack(
    car: CarState,
    controls: CarControls,
    isFirstJump: boolean,
) {
    if (isFirstJump) {
        car.isPitchHeldBack = readTakeOffHold(controls) > 0;
        car.isNoseUpHeldBack = false;
        return;
    }
    const isLetGo = !controls.aerialSafety || isAirRolling(controls);
    if (isLetGo || controls.pitch <= 0) car.isPitchHeldBack = false;
    if (isLetGo || controls.pitch >= 0) car.isNoseUpHeldBack = false;
}

/** Air control: W and S pitch, A and D yaw, and with Shift A and D roll,
 *  each a torque with damping, Rocket League's, the pitch's and yaw's
 *  damping eased off by their own input. The levelling follows once no
 *  pitch or roll has been held for `levelDelaySeconds`. W held back by
 *  the keyboard aerial safety pitches nothing, as Rocket League's
 *  setting of that name holds it. */
function steerInAir(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    deltaSeconds: number,
) {
    const spin = car.angularVelocity;
    //  W tips the nose down: about -x in the car's frame. Locked through
    //  a roll and `rollPitchLockSeconds` after its torque.
    const pitchShare =
        car.rollStartSeconds === noRoll && isPitchLockOver(car, tuning) ? 1 : 0;
    const pitch = -readPitchInput(car, controls) * pitchShare;
    const isRollHeld = isAirRollHeld(controls);
    const yaw = isRollHeld ? 0 : -controls.steer;
    const roll = isRollHeld ? -controls.steer : 0;
    spin.x +=
        (tuning.pitchTorque * pitch -
            tuning.pitchDamping * spin.x * (1 - Math.abs(pitch))) *
        deltaSeconds;
    spin.y +=
        (tuning.yawTorque * yaw -
            tuning.yawDamping * spin.y * (1 - Math.abs(yaw))) *
        deltaSeconds;
    spin.z +=
        (tuning.rollTorque * roll - tuning.rollDamping * spin.z) * deltaSeconds;
    //  Held at the delay, so a long idle holds one number.
    const isTilting = isTiltHeld(car, controls);
    car.tiltIdleSeconds = isTilting
        ? 0
        : Math.min(
              car.tiltIdleSeconds + deltaSeconds,
              tuning.levelDelaySeconds,
          );
    //  The help while lifting turns the car toward the nearest attitude
    //  inside its range while no key tilts it; otherwise idle keys level
    //  it, behind its own switch.
    if (isHelpingLift(car, controls, tuning))
        levelInAir(
            car,
            tuning,
            deltaSeconds,
            MathUtils.degToRad(tuning.liftHelpAngleDegrees),
        );
    else if (
        tuning.airLevelling === 1 &&
        car.tiltIdleSeconds + timerSlack >= tuning.levelDelaySeconds
    )
        levelInAir(car, tuning, deltaSeconds, 0);
}

/** Whether a stick asks the roll's direction: either of its axes held. */
function isStickAsked(controls: CarControls) {
    return controls.stickPitch !== 0 || controls.stickSteer !== 0;
}

/** The pitch the keys and a stick hold together, -1 to 1, nose down
 *  forward. */
function readHeldPitch(controls: CarControls) {
    return clampAxis(controls.pitch + controls.stickPitch);
}

/** The pitch air control reads, -1 to 1, W forward: the keys' W none while
 *  the keyboard aerial safety holds it back, and a stick's always. */
function readPitchInput(car: CarState, controls: CarControls) {
    let keys = controls.pitch;
    if (car.isPitchHeldBack) keys = Math.min(keys, 0);
    if (car.isNoseUpHeldBack) keys = Math.max(keys, 0);
    return clampAxis(keys + controls.stickPitch);
}

/** Whether the player tilts the car: a pitch held, or the air roll. */
function isTiltHeld(car: CarState, controls: CarControls) {
    return readPitchInput(car, controls) !== 0 || isAirRolling(controls);
}

/** Whether the help while lifting holds this tick: the lift's key held
 *  with the help's switch on, thrust left in the reserve and no key
 *  tilting the car, since the player's pitch and roll win over it. */
function isHelpingLift(car: CarState, controls: CarControls, tuning: Tuning) {
    return (
        controls.lift &&
        !isTiltHeld(car, controls) &&
        tuning.liftHelp === 1 &&
        (tuning.boostUnlimited === 1 || car.liftLeftSeconds > 0)
    );
}

/** Whether the help while lifting holds and the car leans past its range,
 *  where the levelling turns it back. */
function isPastLiftLean(car: CarState, controls: CarControls, tuning: Tuning) {
    if (!isHelpingLift(car, controls, tuning)) return false;
    up.copy(worldUp).applyQuaternion(car.rotation);
    return (
        arcCosine(MathUtils.clamp(up.y, -1, 1)) >
        MathUtils.degToRad(tuning.liftHelpAngleDegrees)
    );
}

/** The help while lifting: past `liftHelpAngleDegrees` of level, the spin
 *  that leans the car further out is taken away, so the levelling turns it
 *  back to the range at its own rate and the attitude never snaps. */
export function holdLiftLean(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
) {
    if (!isPastLiftLean(car, controls, tuning)) return;
    //  The axis that turns the roof up, in world space.
    axis.crossVectors(up, worldUp);
    if (axis.lengthSq() < 1e-12) return;
    axis.normalize();
    const spin = car.angularVelocity.applyQuaternion(car.rotation);
    const inward = spin.dot(axis);
    if (inward < 0) spin.addScaledVector(axis, -inward);
    spin.applyQuaternion(inverse.copy(car.rotation).invert());
}

/** The levelling: a torque that turns the car's roof toward `range`
 *  radians of world up, `levelTorque` at a radian past it and more, in
 *  proportion below it, with its pitch and roll damped, keeping the car's
 *  yaw. */
function levelInAir(
    car: CarState,
    tuning: Tuning,
    deltaSeconds: number,
    range: number,
) {
    up.copy(worldUp).applyQuaternion(car.rotation);
    axis.crossVectors(up, worldUp);
    const lean = axis.length();
    const angle = arcCosine(MathUtils.clamp(up.y, -1, 1)) - range;
    if (angle > 1e-6) {
        //  Upside down any level axis turns it: the nose's.
        if (lean < 1e-6) axis.set(0, 0, -1).applyQuaternion(car.rotation);
        axis.normalize().multiplyScalar(
            tuning.levelTorque * Math.min(angle, 1),
        );
        //  Into the car's own frame.
        axis.applyQuaternion(inverse.copy(car.rotation).invert());
        car.angularVelocity.addScaledVector(axis, deltaSeconds);
    }
    const spin = car.angularVelocity;
    spin.x -= tuning.levelDamping * spin.x * deltaSeconds;
    spin.z -= tuning.levelDamping * spin.z * deltaSeconds;
}

/** Turns `rotation` by `spin`, radians a second about the car's own axes,
 *  for one tick. */
export function turnBySpin(
    rotation: Quaternion,
    spin: Vector3,
    deltaSeconds: number,
) {
    const rate = spin.length();
    if (rate === 0) return;
    axis.copy(spin).divideScalar(rate);
    const half = (rate * deltaSeconds) / 2;
    const halfSine = sine(half);
    turn.set(
        axis.x * halfSine,
        axis.y * halfSine,
        axis.z * halfSine,
        cosine(half),
    );
    rotation.multiply(turn).normalize();
}

/** Clamps a share of a tick's input to its range, for a value from a pad
 *  or a bot. */
export function clampAxis(value: number) {
    return MathUtils.clamp(value, -1, 1);
}
