import { Vector3 } from "three";
import type { Tuning } from "../tuning/defaults";
import { JumpPhase, type CarState } from "./car";
import { readTakeOffHold, type CarControls } from "./inputs";

//  The rear boost along the nose and the lift booster along the roof, each
//  with its own bar: it drains while its key is held, and refills at a
//  steady rate once its key has rested a moment, on the floor or in the
//  air, like a sprint bar. Pure, so the room, the driver's page and a test
//  step them alike.

//  Scratch, written before every read.
const nose = new Vector3();
const roof = new Vector3();

/** One tick of both boosters and their bars. A lift from the floor takes
 *  the car off it, with its roll and second press to come. */
export function fireBoosters(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    nowSeconds: number,
    deltaSeconds: number,
) {
    readBoosterShares(car, controls, tuning, nowSeconds, deltaSeconds);
    pushBoosters(
        car,
        tuning,
        deltaSeconds,
        car.isGrounded ? tuning.boostAcceleration : tuning.airBoostAcceleration,
    );
    drainBoosters(car, controls, tuning, deltaSeconds);
}

/** The share of this tick each bar pays for, and the keys' pitch a lift
 *  from the floor holds back, as `readBoosterShares` last read them. */
const shares = { boost: 0, lift: 0, pitchHold: 0 };

/** Reads which boosters fire this tick, at the game's `nowSeconds`, and
 *  the share of the tick each bar pays for: on its last tick the thrust is
 *  scaled to what is left. */
export function readBoosterShares(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    nowSeconds: number,
    deltaSeconds: number,
) {
    const isUnlimited = tuning.boostUnlimited === 1;
    //  A bar the tuning has made smaller holds no more than it at once.
    car.boostLeftSeconds = Math.min(car.boostLeftSeconds, tuning.boostSeconds);
    car.liftLeftSeconds = Math.min(car.liftLeftSeconds, tuning.liftSeconds);
    shares.boost = isUnlimited
        ? 1
        : readShare(car.boostLeftSeconds, deltaSeconds);
    shares.lift = isUnlimited
        ? 1
        : readShare(car.liftLeftSeconds, deltaSeconds);
    //  A boost runs at least its shortest time once it fires, a press alone
    //  included: a tap that reached the room late, whose held state reads up.
    const isRunning =
        car.boostTicks > 0 &&
        car.boostTicks < Math.round(tuning.boostShortestSeconds / deltaSeconds);
    car.isBoosting =
        (controls.boost || controls.wasBoostPressed || isRunning) &&
        shares.boost > 0;
    car.boostTicks = car.isBoosting ? car.boostTicks + 1 : 0;
    if (car.boostTicks === 1) car.boostStartSeconds = nowSeconds;
    car.isLifting = controls.lift && shares.lift > 0;
    shares.pitchHold =
        tuning.liftPitchSafety === 1 ? readTakeOffHold(controls) : 0;
}

/** The boosters' thrust for `deltaSeconds`, a tick or a substep of it,
 *  on the shares `readBoosterShares` read: the boost along the nose at
 *  `boostAcceleration`, the lift along the roof, upside down toward the
 *  floor, or straight up with `liftAlongRoof` off. */
export function pushBoosters(
    car: CarState,
    tuning: Tuning,
    deltaSeconds: number,
    boostAcceleration: number,
) {
    if (car.isBoosting) {
        nose.set(0, 0, -1).applyQuaternion(car.rotation);
        car.velocity.addScaledVector(
            nose,
            boostAcceleration * deltaSeconds * shares.boost,
        );
    }
    if (car.isLifting) {
        //  Along its axis to the climb cap and no faster: along the roof,
        //  or straight up whatever the tilt.
        if (tuning.liftAlongRoof === 1)
            roof.set(0, 1, 0).applyQuaternion(car.rotation);
        else roof.set(0, 1, 0);
        const climb = car.velocity.dot(roof);
        if (climb < tuning.liftClimbCap) {
            const next = Math.min(
                tuning.liftClimbCap,
                climb + tuning.liftAcceleration * deltaSeconds * shares.lift,
            );
            car.velocity.addScaledVector(roof, next - climb);
        }
        if (car.isGrounded) {
            car.isGrounded = false;
            car.isLiftedOff = true;
            car.jumpPhase = JumpPhase.Airborne;
            car.hasRoll = true;
            car.hasSecondJump = true;
            //  A lift from the floor holds W or S back, as a jump holds W.
            car.isPitchHeldBack = shares.pitchHold > 0;
            car.isNoseUpHeldBack = shares.pitchHold < 0;
        }
    }
}

/** One tick of both bars: each drains while its key is held, and refills
 *  once its key has rested. */
export function drainBoosters(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    deltaSeconds: number,
) {
    const isUnlimited = tuning.boostUnlimited === 1;
    if (isUnlimited) {
        car.boostLeftSeconds = tuning.boostSeconds;
        car.liftLeftSeconds = tuning.liftSeconds;
        return;
    }
    const boost = stepBar(
        car.boostLeftSeconds,
        car.boostRestSeconds,
        controls.boost || car.isBoosting,
        tuning.boostSeconds,
        tuning.boostRefillDelaySeconds,
        tuning.boostRefillSeconds,
        deltaSeconds,
    );
    car.boostLeftSeconds = boost.left;
    car.boostRestSeconds = boost.rest;
    const lift = stepBar(
        car.liftLeftSeconds,
        car.liftRestSeconds,
        controls.lift,
        tuning.liftSeconds,
        tuning.liftRefillDelaySeconds,
        tuning.liftRefillSeconds,
        deltaSeconds,
    );
    car.liftLeftSeconds = lift.left;
    car.liftRestSeconds = lift.rest;
}

/** The share of a tick of thrust a bar with `left` seconds pays for. */
function readShare(left: number, deltaSeconds: number) {
    return Math.min(1, left / deltaSeconds);
}

//  Slack on the rest's timer against its delay: past the stream's
//  rounding of a resumed timer, 0.0001, and far under a tick.
const restSlack = 1e-3;

/** One tick of a bar: drained while `isHeld`, its rest restarted; after
 *  `delay` seconds of rest, refilled at a steady rate, full over
 *  `refillSeconds` from empty. An empty bar with its key held stays
 *  empty. Never past `full`, so a record's smaller bar holds at once. A
 *  new car's bars start rested, at their delay, where the rest stops: a
 *  car standing with full bars changes nothing from tick to tick, as the
 *  room's join steps it before the page's first move. */
function stepBar(
    left: number,
    rest: number,
    isHeld: boolean,
    full: number,
    delay: number,
    refillSeconds: number,
    deltaSeconds: number,
) {
    if (isHeld) return { left: Math.max(0, left - deltaSeconds), rest: 0 };
    //  The rest stops at the delay, so a long rest holds one number.
    const rested = Math.min(rest + deltaSeconds, delay);
    const refill =
        rested + restSlack >= delay ? (full / refillSeconds) * deltaSeconds : 0;
    return { left: Math.min(full, left + refill), rest: rested };
}

/** Holds the car's speed under the boost's top speed, as Rocket League
 *  caps every car's. */
export function capSpeed(car: CarState, tuning: Tuning) {
    if (car.velocity.length() > tuning.boostTopSpeed)
        car.velocity.setLength(tuning.boostTopSpeed);
}
