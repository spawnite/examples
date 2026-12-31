import { Vector3 } from "three";
import {
    carProbeLength,
    carSize,
    createCarState,
    type CarState,
} from "../../src/car/car";
import { restingControls, type CarControls } from "../../src/car/inputs";
import { stepCar } from "../../src/car/step";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";

//  The car's verbs on a flat floor at y = 0 with nothing else in the
//  world: the position integrates the velocity each tick, as moveAndSlide
//  does with nothing to meet, and the floor's distance under the car is
//  its height.

export const tickSeconds = 1 / 60;

/** Launch speed for the measured jump heights and landing frames. */
export const referenceJump = { jumpSpeed: 2.9167 } as const;

/** A car at rest at the ride height, on the floor, with its clock. */
export interface Drive {
    car: CarState;
    position: Vector3;
    seconds: number;
    tuning: Tuning;
}

/** The bars the bar tests are written against: boost 4 s and lift 2 s,
 *  each refilling 0.5 s after release, full from empty in 4 s. The
 *  defaults are more generous, and the tests read the rules apart from
 *  them. */
export const sprintBars = {
    boostSeconds: 4,
    liftSeconds: 2,
    boostRefillDelaySeconds: 0.5,
    liftRefillDelaySeconds: 0.5,
    boostRefillSeconds: 4,
    liftRefillSeconds: 4,
} as const;

/** A car at rest on the floor, its nose along -z. */
export function startDrive(tuning: Partial<Tuning> = {}): Drive {
    const record = { ...tuningDefaults, ...tuning };
    return {
        car: createCarState(0, { bars: record }),
        position: new Vector3(0, 0.35, 0),
        seconds: 0,
        tuning: record,
    };
}

/** The controls the keys hold for `held`: W and S pitch with the throttle,
 *  unless `held` gives a pitch of its own, as a gamepad's stick does. */
export function readKeys(held: Partial<CarControls>): CarControls {
    return {
        ...restingControls,
        ...held,
        pitch: held.pitch ?? held.throttle ?? 0,
    };
}

/** Steps the car `ticks` times, holding `controls`, or what `controls`
 *  gives for each tick. */
export function run(
    drive: Drive,
    ticks: number,
    controls:
        Partial<CarControls> | ((tick: number) => Partial<CarControls>) = {},
    onTick?: (drive: Drive, tick: number) => void,
) {
    for (let tick = 0; tick < ticks; tick++) {
        const held = typeof controls === "function" ? controls(tick) : controls;
        const height = drive.position.y;
        const move = stepCar(
            drive.car,
            readKeys(held),
            { touches: height <= carProbeLength, distance: height },
            drive.tuning,
            drive.seconds,
            tickSeconds,
        );
        drive.position.addScaledVector(move, tickSeconds);
        //  The floor stops the box's bottom, half its height below its
        //  centre.
        if (drive.position.y < carSize[1] / 2) {
            drive.position.y = carSize[1] / 2;
            drive.car.velocity.y = Math.max(drive.car.velocity.y, 0);
        }
        drive.seconds += tickSeconds;
        onTick?.(drive, tick);
    }
}

/** The ticks in `seconds`, rounded. */
export function ticksIn(seconds: number) {
    return Math.round(seconds / tickSeconds);
}

/** The horizontal speed. */
export function readGroundSpeed(car: CarState) {
    return Math.hypot(car.velocity.x, car.velocity.z);
}

/** The angle between the car's up and world up, radians. */
export function readTilt(car: CarState) {
    const up = new Vector3(0, 1, 0).applyQuaternion(car.rotation);
    return Math.acos(Math.min(1, Math.max(-1, up.y)));
}
