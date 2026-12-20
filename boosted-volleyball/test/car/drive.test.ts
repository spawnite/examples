// @vitest-environment node
import { Vector3 } from "three";
import { expect, it } from "vitest";
import {
    readGroundSpeed,
    run,
    sprintBars,
    startDrive,
    tickSeconds,
    ticksIn,
} from "./simulate";

//  The car on the ground, against Rocket League's numbers: its
//  throttle curve, boost and its cap, the meter, the coast and the
//  steering curve.

it("tops out at 14.1 m/s on throttle alone, and reaches 10 m/s in about 1.2 s", () => {
    const drive = startDrive();
    let atTen = -1;
    run(drive, ticksIn(8), { throttle: 1 }, ({ car, seconds }) => {
        if (atTen < 0 && readGroundSpeed(car) >= 10) atTen = seconds;
    });
    expect(readGroundSpeed(drive.car)).toBeCloseTo(14.1, 1);
    expect(readGroundSpeed(drive.car)).toBeLessThanOrEqual(14.1);
    //  16 m/s² falling to 1.6 at 14 m/s: about 1.17 s to 10 m/s.
    expect(atTen).toBeGreaterThan(1);
    expect(atTen).toBeLessThan(1.4);
    //  Driven along the nose, -z, and level on the floor.
    expect(drive.car.velocity.z).toBeLessThan(0);
    expect(drive.position.y).toBeCloseTo(0.35, 3);
    expect(drive.car.isGrounded).toBe(true);
});

it("boosts on to 23 m/s and no faster", () => {
    const drive = startDrive({ boostUnlimited: 1 });
    run(drive, ticksIn(6), { throttle: 1, boost: true });
    expect(readGroundSpeed(drive.car)).toBeCloseTo(23, 3);
    expect(drive.car.isBoosting).toBe(true);
});

it("boosts for Rocket League's shortest 0.1 s on a one-tick press, and as long as the press past it", () => {
    const tapped = startDrive();
    let ticks = 0;
    run(
        tapped,
        ticksIn(0.5),
        (tick) => ({ boost: tick === 0 }),
        (drive) => {
            if (drive.car.isBoosting) ticks++;
        },
    );
    expect(ticks).toBe(ticksIn(0.1));
    const held = startDrive();
    ticks = 0;
    run(
        held,
        ticksIn(0.5),
        (tick) => ({ boost: tick < ticksIn(0.25) }),
        (drive) => {
            if (drive.car.isBoosting) ticks++;
        },
    );
    expect(ticks).toBe(ticksIn(0.25));
});

it("drains a full boost bar in 4 s, then refills it 0.5 s after release, 4 s from empty", () => {
    const drive = startDrive(sprintBars);
    run(drive, ticksIn(2), { boost: true });
    expect(drive.car.boostLeftSeconds).toBeCloseTo(2, 3);
    run(drive, ticksIn(2.1), { boost: true });
    expect(drive.car.boostLeftSeconds).toBe(0);
    expect(drive.car.isBoosting).toBe(false);
    run(drive, ticksIn(0.45));
    expect(drive.car.boostLeftSeconds).toBe(0);
    //  1 s past the delay: a quarter of the bar.
    run(drive, ticksIn(1.05));
    expect(drive.car.boostLeftSeconds).toBeCloseTo(1, 1);
    run(drive, ticksIn(4));
    expect(drive.car.boostLeftSeconds).toBe(4);
});

it("holds each bar's refill wait while the bar is full, so a car standing with full bars changes nothing from tick to tick", () => {
    const drive = startDrive(sprintBars);
    const before = structuredClone(drive.car);
    run(drive, ticksIn(1));
    expect(drive.car).toEqual(before);
    //  Drained, the wait counts from the release as before.
    run(drive, ticksIn(0.2), { boost: true, lift: true });
    run(drive, ticksIn(0.25));
    expect(drive.car.boostRestSeconds).toBeCloseTo(0.25, 3);
    expect(drive.car.liftRestSeconds).toBeCloseTo(0.25, 3);
});

it("refills at once when the tuning raises a full bar's size, after a standing second or a smaller size first", () => {
    for (const lowerFirst of [false, true]) {
        const drive = startDrive(sprintBars);
        run(drive, ticksIn(1));
        if (lowerFirst) {
            drive.tuning = { ...drive.tuning, boostSeconds: 3, liftSeconds: 1 };
            run(drive, 1);
        }
        drive.tuning = { ...drive.tuning, boostSeconds: 5, liftSeconds: 3 };
        run(drive, 1);
        expect(drive.car.boostLeftSeconds).toBeGreaterThan(lowerFirst ? 3 : 4);
        expect(drive.car.liftLeftSeconds).toBeGreaterThan(lowerFirst ? 1 : 2);
    }
});

it("keeps a refill's delay after use when the tuning lowers a bar's size, then raises it", () => {
    const drive = startDrive(sprintBars);
    run(drive, ticksIn(0.2), { boost: true, lift: true });
    run(drive, 6);
    drive.tuning = { ...drive.tuning, boostSeconds: 3, liftSeconds: 1 };
    run(drive, 1);
    drive.tuning = { ...drive.tuning, boostSeconds: 5, liftSeconds: 3 };
    //  Seven ticks of the 30 the delay takes have passed.
    run(drive, 20);
    expect(drive.car.boostLeftSeconds).toBe(3);
    expect(drive.car.liftLeftSeconds).toBe(1);
    run(drive, 5);
    expect(drive.car.boostLeftSeconds).toBeGreaterThan(3);
    expect(drive.car.liftLeftSeconds).toBeGreaterThan(1);
});

it("scales the thrust on a bar's last tick to what is left", () => {
    const drive = startDrive();
    drive.car.boostLeftSeconds = tickSeconds / 2;
    run(drive, 1, { boost: true });
    //  The throttle's full 16 m/s² and half the ground boost's 9.917.
    expect(readGroundSpeed(drive.car)).toBeCloseTo(
        (16 + 9.917 / 2) * tickSeconds,
        4,
    );
    expect(drive.car.boostLeftSeconds).toBe(0);
});

it("keeps both bars full while the bars are unlimited", () => {
    const drive = startDrive({ boostUnlimited: 1 });
    run(drive, ticksIn(5), { boost: true, lift: true });
    expect(drive.car.boostLeftSeconds).toBe(drive.tuning.boostSeconds);
    expect(drive.car.liftLeftSeconds).toBe(drive.tuning.liftSeconds);
});

it("coasts down at 5.25 m/s² and brakes at 35", () => {
    const coast = startDrive();
    run(coast, ticksIn(1), { throttle: 1 });
    const before = readGroundSpeed(coast.car);
    run(coast, ticksIn(0.5));
    expect(before - readGroundSpeed(coast.car)).toBeCloseTo(5.25 * 0.5, 1);

    const brake = startDrive();
    run(brake, ticksIn(1), { throttle: 1 });
    const moving = readGroundSpeed(brake.car);
    run(brake, ticksIn(0.1), { throttle: -1 });
    expect(moving - readGroundSpeed(brake.car)).toBeCloseTo(3.5, 1);
});

it("reverses to 7 m/s at most", () => {
    const drive = startDrive();
    run(drive, ticksIn(5), { throttle: -1 });
    expect(drive.car.velocity.z).toBeGreaterThan(0);
    expect(readGroundSpeed(drive.car)).toBeCloseTo(7, 1);
});

it("turns at speed over the curve's radius at full lock, right on D, and not at rest", () => {
    const still = startDrive();
    run(still, ticksIn(1), { steer: 1 });
    expect(still.car.rotation.angleTo(startDrive().car.rotation)).toBe(0);

    //  To 10 m/s, then full lock with the throttle holding the speed: a
    //  yaw rate of about 10 / 4.35 rad/s.
    const drive = startDrive();
    run(drive, ticksIn(1.2), { throttle: 1 });
    const speed = readGroundSpeed(drive.car);
    const nose = () =>
        new Vector3(0, 0, -1).applyQuaternion(drive.car.rotation);
    run(drive, ticksIn(0.2), { throttle: 1, steer: 1 });
    const from = nose();
    run(drive, 6, { throttle: 1, steer: 1 });
    const to = nose();
    const rate = from.angleTo(to) / (6 * tickSeconds);
    const radius = 2.5 + ((4.35 - 2.5) * (speed - 5)) / 5;
    expect(rate).toBeGreaterThan((0.85 * speed) / radius);
    expect(rate).toBeLessThan((1.25 * speed) / radius);
    //  Right of a nose along -z is +x.
    expect(to.x).toBeGreaterThan(from.x);
});

it("slides on Shift: the sideways speed outlasts the grip's", () => {
    const sideways = (slide: boolean) => {
        const drive = startDrive();
        run(drive, ticksIn(1.5), { throttle: 1 });
        run(drive, ticksIn(0.5), { throttle: 1, steer: 1, slide });
        const side = new Vector3(1, 0, 0).applyQuaternion(drive.car.rotation);
        return Math.abs(drive.car.velocity.dot(side));
    };
    expect(sideways(true)).toBeGreaterThan(2 * sideways(false));
});

it("lets reverse take over when J is held on an empty boost bar", () => {
    const drive = startDrive();
    drive.car.boostLeftSeconds = 0;
    run(drive, ticksIn(0.5), { boost: true, throttle: -1 });
    expect(drive.car.isBoosting).toBe(false);
    //  The nose faces -z: reversing moves the car toward +z.
    expect(drive.car.velocity.z).toBeGreaterThan(0);
});

it("holds a bar inside a smaller full bar the tuning sets, held or not", () => {
    const drive = startDrive({ boostSeconds: 1, liftSeconds: 0.5 });
    drive.car.boostLeftSeconds = 4;
    drive.car.liftLeftSeconds = 2;
    run(drive, 1, { boost: true });
    expect(drive.car.boostLeftSeconds).toBeLessThanOrEqual(1);
    expect(drive.car.liftLeftSeconds).toBeLessThanOrEqual(0.5);
});
