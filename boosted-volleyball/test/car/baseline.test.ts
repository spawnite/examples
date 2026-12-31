// @vitest-environment node
import { Vector3 } from "three";
import { expect, it } from "vitest";
import {
    carProbeLength,
    createCarState,
    type CarState,
} from "../../src/car/car";
import { carRideHeight } from "../../src/car/rideHeight";
import {
    pitchWithThrottle,
    restingControls,
    type CarControls,
} from "../../src/car/inputs";
import { stepCar } from "../../src/car/step";
import {
    referenceJump,
    run,
    startDrive,
    tickSeconds,
    ticksIn,
    type Drive,
} from "./simulate";

//  The car against Rocket League's numbers: each row beside the value
//  RocketSim's step gives, computed from RocketSim's constants on a level
//  start with no springs. The springs and the pull of the sprung car take
//  about 3 cm off a jump's top, so the heights carry that slack.

/** The highest the car's centre rises over its start, and when. */
function readTop(controls: (tick: number) => Partial<CarControls>) {
    const drive = startDrive(referenceJump);
    const start = drive.position.y;
    let top = 0;
    let topAt = 0;
    run(drive, ticksIn(2), controls, ({ position, seconds }) => {
        if (position.y - start > top) {
            top = position.y - start;
            topAt = seconds;
        }
    });
    return { top, topAt };
}

it("adds the chosen speed along the car's up on the first press", () => {
    const slow = startDrive({ jumpSpeed: 2 });
    const fast = startDrive({ jumpSpeed: 3.2 });
    for (const drive of [slow, fast]) run(drive, 1, { jump: true });
    expect(fast.car.velocity.y - slow.car.velocity.y).toBeCloseTo(1.2, 6);
});

it("tops a tapped jump at 0.72 m, 0.475 s up", () => {
    const { top, topAt } = readTop((tick) => ({ jump: tick === 0 }));
    expect(top).toBeGreaterThan(0.7);
    expect(top).toBeLessThan(0.76);
    expect(topAt).toBeCloseTo(0.475, 1);
});

it("tops a fully held jump at 2.15 m, 0.867 s up", () => {
    const { top, topAt } = readTop((tick) => ({ jump: tick < ticksIn(0.2) }));
    expect(top).toBeGreaterThan(2.12);
    expect(top).toBeLessThan(2.21);
    expect(topAt).toBeCloseTo(0.867, 1);
});

/** The tick of the second press: the hold's 0.2 s, one tick let go, then
 *  the press, 0.2167 s after the first. */
const secondPress = ticksIn(0.2) + 1;

it("tops a held jump and a neutral second press at 4.69 m, 1.308 s up", () => {
    const { top, topAt } = readTop((tick) => ({
        jump: tick < ticksIn(0.2) || tick === secondPress,
    }));
    expect(top).toBeGreaterThan(4.63);
    expect(top).toBeLessThan(4.79);
    expect(topAt).toBeCloseTo(1.308, 1);
});

/** The car's nose-down pitch from level, degrees, unwrapped to a full
 *  turn either way: a forward flip turns about the car's -x alone. */
function readPitchDegrees(car: CarState) {
    const { x, w } = car.rotation;
    return (2 * Math.atan2(x, w) * 180) / Math.PI;
}

/** A held jump, then a second press with W at `secondPress`, W let go
 *  after it, stepped to `age` seconds past the press. */
function flipTo(age: number): Drive {
    const drive = startDrive(referenceJump);
    run(drive, secondPress + ticksIn(age), (tick) => ({
        jump: tick < ticksIn(0.2) || tick === secondPress,
        throttle: tick === secondPress ? 1 : 0,
    }));
    return drive;
}

//  The flip's timeline from the second press: pitch, the pitch's spin
//  and the vertical speed, as RocketSim's step gives them. The pitch
//  starts after the press's own tick, so the clock counts it.
const flipTimeline = [
    { age: 0.05, pitch: -12, spin: -5.5, climb: 3.96 },
    { age: 0.1, pitch: -33, spin: -5.5, climb: 3.64 },
    { age: 0.2, pitch: -76, spin: -5.5, climb: 0.02 },
    { age: 0.4, pitch: -160, spin: -5.5, climb: -0.155 },
    { age: 0.65, pitch: -266, spin: -5.5, climb: -0.155 },
    { age: 1, pitch: -337, spin: -2.03, climb: -2.43 },
] as const;

for (const row of flipTimeline)
    it(`turns a forward flip to ${row.pitch}° at ${row.age} s, ${row.spin} rad/s`, () => {
        const { car } = flipTo(row.age);
        expect(readPitchDegrees(car)).toBeGreaterThan(row.pitch - 4);
        expect(readPitchDegrees(car)).toBeLessThan(row.pitch + 4);
        expect(car.angularVelocity.x).toBeCloseTo(row.spin, 1);
        expect(car.velocity.y).toBeCloseTo(row.climb, 1);
    });

it("kicks a forward flip 5 m/s along the nose from rest", () => {
    const { car } = flipTo(tickSeconds);
    //  And the air throttle's push for the tick W is held.
    expect(-car.velocity.z).toBeCloseTo(5 + 0.6667 * tickSeconds, 3);
});

it("cancels a forward flip's pitch with S held after the press, and keeps its kick", () => {
    const drive = startDrive();
    run(drive, secondPress + ticksIn(0.3), (tick) => ({
        jump: tick < ticksIn(0.2) || tick === secondPress,
        throttle: tick === secondPress ? 1 : tick > secondPress ? -1 : 0,
    }));
    //  The press's own substep turns it before S is read: about 22°
    //  where the flip alone turns 115°, the spin then damped.
    expect(readPitchDegrees(drive.car)).toBeGreaterThan(-30);
    expect(-drive.car.velocity.z).toBeCloseTo(5, 0);
});

it("spends one second action: no double jump after a flip", () => {
    const drive = flipTo(0.1);
    const climb = drive.car.velocity.y;
    run(drive, 2, (tick) => ({ jump: tick === 1 }));
    expect(drive.car.velocity.y).toBeLessThan(climb);
});

it("kicks a flip by the speed along the nose, even pitched up and climbing", () => {
    const drive = startDrive();
    run(drive, ticksIn(0.3), (tick) => ({ jump: tick < ticksIn(0.2) }));
    //  Nose 45° up, climbing 12 m/s straight up: 8.49 m/s along the nose.
    drive.car.rotation.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 4);
    drive.car.angularVelocity.set(0, 0, 0);
    drive.car.velocity.set(0, 12, 0);
    run(drive, 1, { jump: true, steer: 1 });
    const share = (12 * Math.SQRT1_2) / 23;
    expect(drive.car.velocity.x).toBeCloseTo(5 * (1 + 0.9 * share), 1);
});

it("refuses the second action 1.25 s after the jump's hold ends", () => {
    const late = startDrive(referenceJump);
    const press = ticksIn(0.2 + 1.3);
    run(late, press + 2, (tick) => ({
        jump: tick < ticksIn(0.2) || tick === press,
    }));
    const none = startDrive(referenceJump);
    run(none, press + 2, (tick) => ({ jump: tick < ticksIn(0.2) }));
    expect(late.car.velocity.y).toBeCloseTo(none.car.velocity.y, 6);
});

it("replays from a copy of its record at every tick to the bit", () => {
    const controls = (tick: number): CarControls =>
        pitchWithThrottle({
            ...restingControls,
            jump: tick < ticksIn(0.2) || tick === secondPress,
            throttle: tick === secondPress ? 1 : tick > 20 ? -0.5 : 0,
            steer: tick > 22 ? 1 : 0,
            slide: tick > 25,
        });
    const ticks = 30;
    const tuning = startDrive().tuning;
    /** One tick from the floor at the ride height, the height moving by
     *  the step's move. */
    const step = (state: { car: CarState; height: number }, tick: number) => {
        const move = stepCar(
            state.car,
            controls(tick),
            {
                touches: state.height <= carProbeLength,
                distance: state.height,
            },
            tuning,
            tick * tickSeconds,
            tickSeconds,
        );
        state.height += move.y * tickSeconds;
    };
    const copies: { car: CarState; height: number }[] = [];
    const run = { car: createCarState(0), height: carRideHeight };
    const most = { jumpSubsteps: 0, airSubstepsSinceJump: 0, rollSubsteps: 0 };
    for (let tick = 0; tick < ticks; tick++) {
        copies.push({ car: copyCar(run.car), height: run.height });
        step(run, tick);
        for (const key of Object.keys(most) as (keyof typeof most)[])
            most[key] = Math.max(most[key], run.car[key]);
    }
    //  The trace holds the jump, waits in the second action's window and
    //  flips.
    expect(most.jumpSubsteps).toBeGreaterThan(24);
    expect(most.airSubstepsSinceJump).toBeGreaterThan(0);
    expect(most.rollSubsteps).toBeGreaterThan(24);
    for (let from = 0; from < ticks; from++) {
        const copy = copies[from];
        const replay = { car: copyCar(copy.car), height: copy.height };
        for (let tick = from; tick < ticks; tick++) step(replay, tick);
        expect(JSON.stringify(replay)).toBe(JSON.stringify(run));
    }
});

/** A deep copy of a car's record, its vectors and rotations cloned. */
function copyCar(car: CarState): CarState {
    const copy: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(car))
        copy[key] =
            value instanceof Object && "clone" in value
                ? (value as Vector3).clone()
                : value;
    return copy as unknown as CarState;
}
