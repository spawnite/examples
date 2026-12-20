import { Vector3 } from "three";
import type { Tuning } from "../tuning/defaults";
import {
    airSubstepsPerSecond,
    endRoll,
    holdPitchBack,
    jump,
    stepAir,
} from "./air";
import { capSpeed, fireBoosters } from "./boosters";
import { JumpPhase, landingTicks, readHullDepth, type CarState } from "./car";
import { carRideHeight } from "./rideHeight";
import { driveOnGround, holdRideHeight, standUpright } from "./drive";
import type { CarControls } from "./inputs";

//  One tick of a car's verbs, in order: the floor met or left, driving or
//  the air's substeps, then the boosters and the speed cap. The velocity it
//  answers is what moveAndSlide moves the car by this tick. Pure: the room
//  and the driver's page run it on the same input and agree to the bit.

/** Metres above the ride height a probe's floor still holds the car up: a
 *  landing counts only there, not where the probes first reach the floor. */
const supportSlack = 0.05;

/** Metres a corner may sit below the floor before the floor stops it:
 *  past the rounding of a level car's depth, far under what shows. */
const hullSlack = 1e-4;

//  Scratch, written before every read.
const move = new Vector3();
const before = new Vector3();

/** What the ground probes found under the car this tick. */
export interface CarGround {
    /** Whether any probe met the floor within its length. */
    touches: boolean;
    /** Metres from the car's centre down to the court's floor, at y = 0,
     *  probe or no probe: what a probe that meets the floor reads. */
    distance: number;
}

/** Steps `car` one tick on `controls`, over `ground`, at the game's
 *  `nowSeconds`, and answers the velocity that moves its box this tick:
 *  the mean of the air's substeps, so the box goes where they took it. A
 *  scratch vector, read before the next call. */
export function stepCar(
    car: CarState,
    controls: CarControls,
    ground: CarGround,
    tuning: Tuning,
    nowSeconds: number,
    deltaSeconds: number,
): Readonly<Vector3> {
    const isJumpPress =
        (controls.jump && !car.isJumpDown) || controls.wasJumpPressed;
    car.isJumpDown = controls.jump;
    car.velocity.y -= car.floorPushSpeed;
    car.floorPushSpeed = 0;
    //  A car tilted on the floor rests on its lowest corner, out past
    //  where the probes reach: that holds it up too.
    const depth = readHullDepth(car.rotation);
    const isOnHull = ground.distance <= depth + supportSlack;
    const isSupported =
        isOnHull ||
        (ground.touches && ground.distance <= carRideHeight + supportSlack);
    car.floorTicks = isSupported
        ? Math.min(car.floorTicks + 1, landingTicks)
        : 0;
    if (car.isGrounded && !ground.touches && !isOnHull) leaveGround(car);
    else if (
        !car.isGrounded &&
        car.floorTicks >= landingTicks &&
        car.velocity.y <= 0
    )
        land(car);
    if (car.isGrounded) {
        const yaw = driveOnGround(car, controls, tuning, deltaSeconds);
        standUpright(car, yaw, tuning, deltaSeconds);
        holdRideHeight(
            car,
            ground.distance,
            Math.max(carRideHeight, depth),
            tuning,
        );
    }
    //  One press, one action: a press that jumps from the floor is not also
    //  the second press.
    const isFirstJump = isJumpPress && car.isGrounded;
    if (isFirstJump) jump(car, tuning, nowSeconds);
    if (car.isGrounded) move.copy(car.velocity);
    else {
        holdPitchBack(car, controls, isFirstJump);
        const substeps = Math.max(
            1,
            Math.round(deltaSeconds * airSubstepsPerSecond),
        );
        move.set(0, 0, 0);
        for (let substep = 0; substep < substeps; substep++) {
            stepAir(
                car,
                controls,
                isJumpPress && !isFirstJump && substep === 0,
                tuning,
                nowSeconds,
                deltaSeconds / substeps,
            );
            move.addScaledVector(car.velocity, 1 / substeps);
        }
    }
    before.copy(car.velocity);
    fireBoosters(car, controls, tuning, nowSeconds, deltaSeconds);
    capSpeed(car, tuning);
    move.add(car.velocity).sub(before);
    stopAtFloor(car, ground.distance, deltaSeconds);
    return move;
}

/** Stops the car where its drawn lowest corner, at the attitude it ends
 *  the tick at, would pass below the floor: the mover's box is level, and
 *  a tilted car reaches past it. A fall stops at the floor. A turn that
 *  would take a corner into it lifts the car for this tick alone, and the
 *  next takes the lift back. */
function stopAtFloor(car: CarState, distance: number, deltaSeconds: number) {
    const floorAt = readHullDepth(car.rotation) - hullSlack;
    if (distance + move.y * deltaSeconds >= floorAt) return;
    const stopped = (floorAt - distance) / deltaSeconds;
    car.floorPushSpeed = Math.max(0, stopped) - Math.max(0, car.velocity.y);
    car.velocity.y = stopped;
    move.y = stopped;
}

/** The car drove off the floor: the roll and the second press are its for
 *  this airborne stretch. */
export function leaveGround(car: CarState) {
    car.isGrounded = false;
    car.isLiftedOff = false;
    car.jumpSubsteps = 0;
    car.airSubstepsSinceJump = 0;
    car.jumpPhase = JumpPhase.Airborne;
    car.hasRoll = true;
    car.hasSecondJump = true;
    car.tiltIdleSeconds = 0;
}

/** The car came down on the floor: a running roll ends, and the roll comes
 *  back with the next airborne stretch. The sprung car keeps its spin. */
export function land(car: CarState, isSpinKept = false) {
    car.isGrounded = true;
    car.isLiftedOff = false;
    car.jumpSubsteps = 0;
    car.airSubstepsSinceJump = 0;
    car.jumpPhase = JumpPhase.Ground;
    car.hasRoll = false;
    car.flipsSpent = 0;
    car.hasSecondJump = false;
    car.tiltIdleSeconds = 0;
    car.isPitchHeldBack = false;
    car.isNoseUpHeldBack = false;
    endRoll(car, isSpinKept);
}
