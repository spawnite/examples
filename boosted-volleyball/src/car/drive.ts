import { arcCosine, turnTowards, yawToQuaternion } from "@spawnite/engine/core";
import { MathUtils, Quaternion, Vector3 } from "three";
import { turnRadiusCurve, type Tuning } from "../tuning/defaults";
import type { CarState } from "./car";
import type { CarControls } from "./inputs";

//  The car on the ground: Rocket League's throttle curve, brake and coast,
//  the steering curve, side grip and the powerslide, and the ride height
//  held over the floor. Pure, so the room, the driver's page and a test
//  step it alike.

const worldUp: Readonly<Vector3> = new Vector3(0, 1, 0);
/** Metres off the ride height the suspension lets be: the physics measures
 *  the floor in single precision, so a car at rest reads a few tenths of a
 *  micrometre off it. */
const rideHeightSlack = 1e-3;

//  Scratch, written before every read.
const nose = new Vector3();
const roof = new Vector3();
const level = new Quaternion();
const steering = new Quaternion();

/** Writes the car's level forward and right into `forward` and `right`:
 *  its nose flattened onto the floor, or its roof where the nose points
 *  straight up or down. No angle is taken, so no trigonometry differs
 *  between the room and a page. */
export function readFlatFrame(
    rotation: Quaternion,
    forward: Vector3,
    right: Vector3,
) {
    forward.set(0, 0, -1).applyQuaternion(rotation);
    if (forward.x * forward.x + forward.z * forward.z < 1e-6) {
        //  Nose up, the roof faces back; nose down, it faces forward.
        const sign = forward.y > 0 ? -1 : 1;
        forward.copy(worldUp).applyQuaternion(rotation).multiplyScalar(sign);
    }
    forward.y = 0;
    forward.normalize();
    right.set(-forward.z, 0, forward.x);
}

/** What `readFlatFrameNear` reads beside the rotation: the heading to
 *  stay near, and the two vectors it writes. */
export interface FlatFrameNear {
    near: Readonly<Vector3>;
    forward: Vector3;
    right: Vector3;
}

/** As `readFlatFrame`, on the side of `near`, a level unit vector: a car
 *  whose nose passes straight up or down in a flip keeps its heading,
 *  where the nose alone would turn it round in one tick. `near` may be
 *  `forward` itself. */
export function readFlatFrameNear(
    rotation: Quaternion,
    { near, forward, right }: FlatFrameNear,
) {
    const nearX = near.x;
    const nearZ = near.z;
    readFlatFrame(rotation, forward, right);
    if (forward.x * nearX + forward.z * nearZ < 0) {
        forward.negate();
        right.negate();
    }
}

/** Writes into `into` the turn about +y alone that faces the nose along
 *  `forward`, a level unit vector, from its half angle's cosine and sine,
 *  square roots alone. */
export function readHeadingTurn(forward: Vector3, into: Quaternion) {
    //  The nose at -z turned by an angle a about +y faces (-sin a, 0,
    //  -cos a), and the turn's quaternion is (0, sin a/2, 0, cos a/2).
    const cos = MathUtils.clamp(-forward.z, -1, 1);
    const halfSine = Math.sqrt((1 - cos) / 2);
    return into.set(
        0,
        -forward.x < 0 ? -halfSine : halfSine,
        0,
        Math.sqrt((1 + cos) / 2),
    );
}

/** The car's heading as a turn about +y alone, into `into`: what the
 *  mover's box takes. */
export function readHeading(rotation: Quaternion, into: Quaternion) {
    readFlatFrame(rotation, nose, roof);
    return readHeadingTurn(nose, into);
}

/** Moves `value` toward `target` by at most `step`. */
export function approach(value: number, target: number, step: number) {
    return value < target
        ? Math.min(target, value + step)
        : Math.max(target, value - step);
}

/** The throttle's push at `speed` along its own way, m/s²: 16 at rest,
 *  falling to 1.6 at 14 m/s, and none from 14.1 (RL). */
export function readThrottleAcceleration(speed: number, tuning: Tuning) {
    const {
        throttleAcceleration: atRest,
        throttleTaperSpeed: taper,
        throttleTaperAcceleration: atTaper,
        throttleTopSpeed: top,
    } = tuning;
    if (speed >= top) return 0;
    if (speed <= taper) return MathUtils.lerp(atRest, atTaper, speed / taper);
    return MathUtils.lerp(atTaper, 0, (speed - taper) / (top - taper));
}

/** The full-lock turn radius at `speed`, linear along the curve and held
 *  past its ends. */
export function readTurnRadius(speed: number) {
    const [first] = turnRadiusCurve;
    if (!first || speed <= first[0]) return first?.[1] ?? 1;
    for (let index = 1; index < turnRadiusCurve.length; index++) {
        const [toSpeed, toRadius] = turnRadiusCurve[index] ?? first;
        const [fromSpeed, fromRadius] = turnRadiusCurve[index - 1] ?? first;
        if (speed <= toSpeed)
            return MathUtils.lerp(
                fromRadius,
                toRadius,
                (speed - fromSpeed) / (toSpeed - fromSpeed),
            );
    }
    return turnRadiusCurve[turnRadiusCurve.length - 1]?.[1] ?? first[1];
}

/** The forward speed after one tick of `throttle`: the brake where it
 *  opposes the motion, the coast where none, and the curve's push up to
 *  the top speed or the reverse cap. A speed past the cap, from boost,
 *  keeps itself. */
function readThrottledSpeed(
    speed: number,
    throttle: number,
    tuning: Tuning,
    deltaSeconds: number,
) {
    if (throttle === 0)
        return approach(speed, 0, tuning.coastDeceleration * deltaSeconds);
    if (speed * throttle < 0)
        return approach(
            speed,
            0,
            tuning.brakeDeceleration * Math.abs(throttle) * deltaSeconds,
        );
    const sign = Math.sign(throttle);
    const along = speed * sign;
    const cap = sign > 0 ? tuning.throttleTopSpeed : tuning.reverseTopSpeed;
    if (along >= cap) return speed;
    const push =
        readThrottleAcceleration(along, tuning) *
        Math.abs(throttle) *
        deltaSeconds;
    return sign * Math.min(cap, along + push);
}

/** One tick of driving on the floor: the throttle, the grip and the
 *  powerslide change the level velocity, and the steering turns the
 *  heading. Returns the turn of the heading this tick, radians about +y. */
export function driveOnGround(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    deltaSeconds: number,
): number {
    const forward = nose;
    const right = roof;
    readFlatFrame(car.rotation, forward, right);
    //  A boost the bar can pay for counts as full throttle, so a boost with
    //  no key never coasts, as Rocket League's does; an empty bar leaves
    //  the throttle to the keys.
    const canBoost =
        controls.boost &&
        (tuning.boostUnlimited === 1 || car.boostLeftSeconds > 0);
    const throttle = canBoost ? 1 : controls.throttle;
    const speed = readThrottledSpeed(
        car.velocity.dot(forward),
        throttle,
        tuning,
        deltaSeconds,
    );
    car.slide = approach(
        car.slide,
        controls.slide ? 1 : 0,
        (controls.slide ? tuning.powerslideRampIn : tuning.powerslideRampOut) *
            deltaSeconds,
    );
    const grip = MathUtils.lerp(
        tuning.sideGrip,
        tuning.powerslideGrip,
        car.slide,
    );
    const side = car.velocity.dot(right) * Math.max(0, 1 - grip * deltaSeconds);
    car.steer =
        tuning.steeringRampSeconds > 0
            ? approach(
                  car.steer,
                  controls.steer,
                  deltaSeconds / tuning.steeringRampSeconds,
              )
            : controls.steer;
    const radius = readTurnRadius(Math.abs(speed)) / tuning.steeringScale;
    //  Right is a turn clockwise from above, against +y; reverse turns the
    //  nose the other way, as a car's does.
    const yawRate = (-car.steer * speed) / radius;
    const y = car.velocity.y;
    car.velocity
        .copy(forward)
        .multiplyScalar(speed)
        .addScaledVector(right, side);
    car.velocity.y = y;
    return yawRate * deltaSeconds;
}

/** Turns the car on the floor toward level, its heading turned by `turn`
 *  radians about +y: a car landed within `uprightAngleDegrees` of level
 *  settles in proportion, and one past it, upside down included, is set
 *  upright within `uprightSeconds`. */
export function standUpright(
    car: CarState,
    turn: number,
    tuning: Tuning,
    deltaSeconds: number,
) {
    readHeading(car.rotation, level);
    level.premultiply(yawToQuaternion(turn, steering));
    roof.copy(worldUp).applyQuaternion(car.rotation);
    const tilt = arcCosine(MathUtils.clamp(roof.y, -1, 1));
    const limit = MathUtils.degToRad(tuning.uprightAngleDegrees);
    const rate = (tilt > limit ? Math.PI : limit) / tuning.uprightSeconds;
    //  At least the steering's turn, so a level car follows its heading.
    turnTowards(car.rotation, level, rate * deltaSeconds + Math.abs(turn));
    car.angularVelocity.set(0, 0, 0);
}

/** Holds the car's centre at `height` over the floor `distance` below it,
 *  as a stiff spring: the vertical speed closes the gap at
 *  `suspensionRate` of it a second. The ride height on its wheels, more
 *  while the car rights itself on a corner. */
export function holdRideHeight(
    car: CarState,
    distance: number,
    height: number,
    tuning: Tuning,
) {
    const gap = height - distance;
    car.velocity.y =
        Math.abs(gap) < rideHeightSlack ? 0 : gap * tuning.suspensionRate;
}
