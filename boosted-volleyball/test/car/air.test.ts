// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";
import { isRollReady } from "../../src/car/air";
import { JumpPhase, noRoll } from "../../src/car/car";
import { carRideHeight } from "../../src/car/rideHeight";
import { readFlatFrame, readFlatFrameNear } from "../../src/car/drive";
import {
    readTilt,
    referenceJump,
    run,
    startDrive,
    tickSeconds,
    sprintBars,
    ticksIn,
    type Drive,
} from "./simulate";

//  The car in the air, against Rocket League's numbers and the keyframes'
//  timings: the jump's top, the double jump, the roll's turn, kick and
//  hold, air control, the levelling and the lift booster.

it("holds a tap's jump for 0.025 s at least, three substeps", () => {
    const tapTop = (tuning: Parameters<typeof startDrive>[0]) => {
        // At 0.5 m/s the car has already landed by the height sample.
        const drive = startDrive({ ...referenceJump, ...tuning });
        run(drive, ticksIn(0.4), (tick) => ({ jump: tick === 0 }));
        return drive.position.y;
    };
    //  The tap's tick holds two substeps, and the least hold a third.
    const gain = tapTop({}) - tapTop({ jumpMinSeconds: 2 / 120 });
    expect(gain).toBeGreaterThan(0.02);
    expect(gain).toBeLessThan(0.04);
});

/** Jumps, lets go, and presses again `pressAt` seconds after the jump with
 *  `held`: the keys' throttle and steering, or a stick's pitch. */
function jumpThenPress(
    pressAt: number,
    held: {
        throttle?: number;
        pitch?: number;
        stickPitch?: number;
        steer?: number;
    } = {},
) {
    // The second press must come before landing, even at half a second.
    const drive = startDrive(referenceJump);
    const press = ticksIn(pressAt);
    run(drive, press + 1, (tick) => ({
        jump: tick < ticksIn(0.1) || tick === press,
        ...(tick === press ? held : {}),
    }));
    return drive;
}

it("double jumps on a second press with no direction, which spends the roll", () => {
    const single = startDrive(referenceJump);
    run(single, ticksIn(0.3) + 1, (tick) => ({ jump: tick < ticksIn(0.1) }));
    const drive = jumpThenPress(0.3);
    expect(drive.car.velocity.y - single.car.velocity.y).toBeCloseTo(2.92, 1);
    expect(drive.car.hasSecondJump).toBe(false);
    expect(isRollReady(drive.car, drive.tuning)).toBe(false);
    expect(drive.car.rollStartSeconds).toBe(noRoll);
});

it("keeps the roll after a double jump with one second action off", () => {
    const drive = startDrive({ secondActionShared: 0 });
    const press = ticksIn(0.3);
    run(drive, press + 1, (tick) => ({
        jump: tick < ticksIn(0.1) || tick === press,
    }));
    expect(drive.car.hasSecondJump).toBe(false);
    expect(isRollReady(drive.car, drive.tuning)).toBe(true);
});

it("holds its height through the roll, from 0.15 s to 0.65 s", () => {
    const drive = jumpThenPress(0.5, { throttle: 1 });
    run(drive, ticksIn(0.15));
    const from = drive.position.y;
    run(drive, ticksIn(0.45));
    expect(Math.abs(drive.position.y - from)).toBeLessThan(0.1);
});

it("kicks a side roll harder with forward speed, and a back roll harder still", () => {
    const sideKick = (speed: number, steer: number, throttle: number) => {
        const drive = startDrive();
        drive.car.velocity.set(0, 0, -speed);
        const press = ticksIn(0.3);
        let before = new Vector3();
        run(drive, press + 1, (tick) => {
            if (tick === press) before = drive.car.velocity.clone();
            return {
                jump: tick < ticksIn(0.1) || tick === press,
                ...(tick === press ? { steer, throttle } : {}),
            };
        });
        return drive.car.velocity.clone().sub(before);
    };
    const restSide = sideKick(0, 1, 0);
    expect(restSide.x).toBeCloseTo(5, 1);
    //  1.9 times at top speed: at 14 m/s, under the speed cap, 1 + 0.9 ×
    //  14 / 23 times.
    expect(sideKick(14, 1, 0).x).toBeCloseTo(5 * (1 + (0.9 * 14) / 23), 1);
    //  Back: 5.33 at rest, and 1 + 1.5 × 6 / 23 times at 6 m/s.
    expect(sideKick(0, 0, -1).z).toBeCloseTo(5.33, 1);
    expect(sideKick(6, 0, -1).z).toBeCloseTo(5.33 * (1 + (1.5 * 6) / 23), 1);
});

it("rolls once in an airborne stretch, and landing gives the roll back", () => {
    const drive = jumpThenPress(0.3, { steer: -1 });
    expect(drive.car.rollStartSeconds).toBeGreaterThan(0);
    run(drive, ticksIn(0.7));
    run(drive, 2, (tick) => ({ jump: tick === 1, steer: -1 }));
    expect(drive.car.rollStartSeconds).toBe(noRoll);
    run(drive, ticksIn(3));
    expect(drive.car.isGrounded).toBe(true);
    const again = jumpThenPress(0.3, { steer: 1 });
    expect(again.car.rollStartSeconds).toBeGreaterThan(0);
});

it("rolls off the lift booster with no jump", () => {
    const drive = startDrive();
    run(drive, ticksIn(0.5), { lift: true });
    expect(drive.car.isGrounded).toBe(false);
    run(drive, 1, { lift: true, jump: true, throttle: 1 });
    expect(drive.car.rollStartSeconds).toBeGreaterThan(0);
});

it("pitches on W and S in the air, nose down on W", () => {
    const drive = startDrive();
    run(drive, ticksIn(0.4), (tick) => ({
        jump: tick < ticksIn(0.2),
        throttle: tick >= ticksIn(0.2) ? 1 : 0,
    }));
    const nose = new Vector3(0, 0, -1).applyQuaternion(drive.car.rotation);
    expect(nose.y).toBeLessThan(-0.2);
    expect(drive.car.angularVelocity.length()).toBeLessThanOrEqual(5.5);
});

it("pitches on a gamepad's left stick in the air, and not on its triggers", () => {
    const pitchedBy = (held: {
        throttle: number;
        stickPitch: number;
        pitch?: number;
    }) => {
        const drive = startDrive();
        run(drive, ticksIn(0.4), (tick) => ({
            jump: tick < ticksIn(0.2),
            ...(tick >= ticksIn(0.2) ? held : { throttle: 0, stickPitch: 0 }),
        }));
        return new Vector3(0, 0, -1).applyQuaternion(drive.car.rotation).y;
    };
    expect(pitchedBy({ throttle: 0, stickPitch: 1 })).toBeLessThan(-0.2);
    expect(
        Math.abs(pitchedBy({ throttle: 1, stickPitch: 0, pitch: 0 })),
    ).toBeLessThan(0.05);
});

it("aims the roll with the left stick's pitch, and double jumps on the triggers alone", () => {
    const front = jumpThenPress(0.5, { throttle: 0, stickPitch: 1 });
    expect(front.car.rollStartSeconds).not.toBe(noRoll);
    const trigger = jumpThenPress(0.5, {
        throttle: 1,
        stickPitch: 0,
        pitch: 0,
    });
    expect(trigger.car.rollStartSeconds).toBe(noRoll);
    expect(trigger.car.hasSecondJump).toBe(false);
});

it("rolls on a stick push past the roll's dead zone, 0.5, and double jumps under it", () => {
    const past = jumpThenPress(0.5, { stickPitch: 0.6, throttle: 0 });
    expect(past.car.rollStartSeconds).not.toBe(noRoll);
    const under = jumpThenPress(0.5, { stickPitch: 0.4, throttle: 0 });
    expect(under.car.rollStartSeconds).toBe(noRoll);
});

it("air rolls on a gamepad's left trigger with the stick across, as the powerslide does, and yaws without it", () => {
    const rollRate = (held: { slide?: boolean; airRoll?: boolean }) => {
        const drive = startDrive();
        run(drive, ticksIn(0.4), (tick) => ({
            jump: tick < ticksIn(0.2),
            ...(tick >= ticksIn(0.2) ? { steer: 1, ...held } : {}),
        }));
        const spin = drive.car.angularVelocity
            .clone()
            .applyQuaternion(drive.car.rotation.clone().invert());
        return { roll: Math.abs(spin.z), yaw: Math.abs(spin.y) };
    };
    const byTrigger = rollRate({ airRoll: true });
    const bySlide = rollRate({ slide: true });
    expect(byTrigger.roll).toBeCloseTo(bySlide.roll, 6);
    expect(byTrigger.roll).toBeGreaterThan(1);
    const yawing = rollRate({});
    expect(yawing.roll).toBeLessThan(0.01);
    expect(yawing.yaw).toBeGreaterThan(1);
});

it("levels itself in the air 0.15 s after the last pitch or roll input, with self-levelling on", () => {
    const drive = startDrive({ airLevelling: 1 });
    run(drive, ticksIn(0.5), { lift: true });
    drive.car.rotation.multiply(
        new Quaternion().setFromAxisAngle(
            new Vector3(1, 0, 1).normalize(),
            0.8,
        ),
    );
    run(drive, ticksIn(1.2));
    expect(drive.car.isGrounded).toBe(false);
    expect(readTilt(drive.car)).toBeLessThan(0.12);
});

it("climbs on the lift to 9 m/s at most, draining its bar a second each second, until the bar is empty", () => {
    const drive = startDrive(sprintBars);
    let fastest = 0;
    run(drive, ticksIn(1.9), { lift: true }, ({ car }) => {
        fastest = Math.max(fastest, car.velocity.y);
    });
    expect(fastest).toBeCloseTo(9, 1);
    expect(fastest).toBeLessThanOrEqual(9);
    expect(drive.car.liftLeftSeconds).toBeCloseTo(0.1, 3);
    expect(drive.car.isLifting).toBe(true);
    run(drive, ticksIn(0.2), { lift: true });
    expect(drive.car.isLifting).toBe(false);
    expect(drive.car.liftLeftSeconds).toBe(0);
});

it("reaches 6 m in under 1.3 s on a jump and the lift", () => {
    const drive = startDrive();
    let reachedAt = -1;
    run(
        drive,
        ticksIn(2),
        (tick) => ({ jump: tick < ticksIn(0.2), lift: true }),
        ({ position, seconds }) => {
            if (reachedAt < 0 && position.y >= 6) reachedAt = seconds;
        },
    );
    expect(reachedAt).toBeGreaterThan(0.6);
    expect(reachedAt).toBeLessThan(1.3);
});

it("sets a car that lands upside down upright within 0.3 s", () => {
    // An 8 m/s jump outlasts the two-second landing window.
    const drive = startDrive(referenceJump);
    run(drive, ticksIn(0.3), (tick) => ({ jump: tick < ticksIn(0.2) }));
    drive.car.rotation.multiply(
        new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI),
    );
    drive.car.angularVelocity.set(0, 0, 0);
    let landedAt = -1;
    run(drive, ticksIn(2), {}, ({ car, seconds }) => {
        if (landedAt < 0 && car.isGrounded) landedAt = seconds;
    });
    expect(landedAt).toBeGreaterThan(0);
    expect(readTilt(drive.car)).toBeLessThan(1e-3);
    void tickSeconds;
});

it("never spends the lift bar on boost, and refills the lift bar in the air 0.5 s after release, 4 s from empty", () => {
    //  No levelling, so the nose stays up.
    const drive = startDrive({ ...sprintBars, levelTorque: 0 });
    run(drive, ticksIn(0.5), { lift: true });
    drive.car.rotation.set(Math.SQRT1_2, 0, 0, Math.SQRT1_2);
    const before = drive.car.liftLeftSeconds;
    run(drive, ticksIn(0.4), { boost: true });
    expect(drive.car.liftLeftSeconds).toBe(before);

    const spent = startDrive(sprintBars);
    run(spent, ticksIn(2.1), { lift: true });
    expect(spent.car.liftLeftSeconds).toBe(0);
    run(spent, ticksIn(0.45));
    expect(spent.car.liftLeftSeconds).toBe(0);
    //  1 s past the delay, still in the air: a quarter of the bar.
    run(spent, ticksIn(1.05));
    expect(spent.car.isGrounded).toBe(false);
    expect(spent.car.liftLeftSeconds).toBeCloseTo(0.5, 1);
});

it.each([
    ["the lift", { lift: true }, {}],
    ["the nose-up boost", { boost: true }, { levelTorque: 0 }],
] as const)(
    "brings a car that pulses %s from a full bar back down with the sprint bars",
    (_name, held, tuning) => {
        for (const [period, on] of [
            [0.5, 0.5],
            [1, 0.7],
            [2, 0.6],
            [3, 0.8],
        ]) {
            const drive = startDrive({ ...sprintBars, ...tuning });
            run(drive, ticksIn(0.3), { lift: true });
            if ("boost" in held)
                drive.car.rotation.set(Math.SQRT1_2, 0, 0, Math.SQRT1_2);
            let landedAt = -1;
            run(
                drive,
                ticksIn(30),
                (tick) =>
                    (tick * tickSeconds) % period < period * on ? held : {},
                ({ car, seconds }) => {
                    if (landedAt < 0 && car.isGrounded) landedAt = seconds;
                },
            );
            expect(landedAt, `${period} s at ${on}`).toBeGreaterThan(0);
        }
    },
);

it("pitches and rolls past the lift's 20 degrees while W, S or the air roll is held, and leans back within them once let go", () => {
    for (const keys of [
        { throttle: 1 },
        { throttle: -1 },
        { slide: true, steer: 1 },
    ]) {
        //  Self-levelling off, so the return is the lift's help alone, and
        //  unlimited bars, so the lift outlasts its 3.8 s held here.
        const drive = startDrive({ airLevelling: 0, boostUnlimited: 1 });
        run(drive, ticksIn(0.3), { lift: true });
        let most = 0;
        run(drive, ticksIn(0.5), { lift: true, ...keys }, ({ car }) => {
            most = Math.max(most, readTilt(car));
        });
        expect(most, JSON.stringify(keys)).toBeGreaterThan(
            (60 * Math.PI) / 180,
        );
        //  Keys let go, the lift still held: the help leans it back into
        //  its soft range, at the levelling's own rate.
        run(drive, ticksIn(3), { lift: true });
        expect(drive.car.isGrounded, JSON.stringify(keys)).toBe(false);
        expect(readTilt(drive.car), JSON.stringify(keys)).toBeLessThan(
            (24 * Math.PI) / 180,
        );
    }
});

it("spends one press on one action: a jump with no hold keeps its second press", () => {
    const drive = startDrive({ jumpHoldSeconds: 0 });
    run(drive, 1, { jump: true });
    expect(drive.car.isGrounded).toBe(false);
    expect(drive.car.hasSecondJump).toBe(true);
    expect(drive.car.rollStartSeconds).toBe(noRoll);
});

it("jumps along the car's up while it is still righting itself on the floor", () => {
    // The sideways speed threshold assumes the measured jump impulse.
    const drive = startDrive(referenceJump);
    drive.car.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.3);
    run(drive, 1, { jump: true });
    //  Its up leans toward -x.
    expect(drive.car.velocity.x).toBeLessThan(-0.3);
});

it("lands only near the ride height, not where the probes first reach the floor", () => {
    const drive = startDrive();
    drive.car.isGrounded = false;
    drive.car.jumpPhase = JumpPhase.Airborne;
    drive.position.y = 0.58;
    drive.car.velocity.y = -1;
    run(drive, 3);
    expect(drive.car.isGrounded).toBe(false);
    run(drive, ticksIn(1));
    expect(drive.car.isGrounded).toBe(true);
});

it("leaves the car's tilt alone with self-levelling off", () => {
    const tilted = (levelling: number) => {
        // Landing early would let the floor right the car.
        const drive = startDrive({ ...referenceJump, airLevelling: levelling });
        run(drive, ticksIn(0.3), { jump: true });
        drive.car.rotation.setFromAxisAngle(new Vector3(1, 0, 0), 0.5);
        drive.car.angularVelocity.set(0, 0, 0);
        run(drive, ticksIn(0.5));
        return readTilt(drive.car);
    };
    expect(tilted(0)).toBeCloseTo(0.5, 3);
    expect(tilted(1)).toBeLessThan(0.4);
});

//  The drawn car's outermost points in its own frame: the rally hatch's
//  measured bounds in `models.json`, z -0.641 to 0.625, a front tyre at
//  full steer, x ±0.455, and the box's top, y 0.225, which both views
//  stay under.
const hullCorners = [-0.455, 0.455].flatMap((x) =>
    [-0.35, 0.225].flatMap((y) =>
        [-0.641, 0.625].map((z) => new Vector3(x, y, z)),
    ),
);
const corner = new Vector3();

/** The drawn car's lowest point above the floor. */
function readLowestPoint({ car, position }: Drive) {
    let lowest = Infinity;
    for (const each of hullCorners)
        lowest = Math.min(
            lowest,
            corner.copy(each).applyQuaternion(car.rotation).add(position).y,
        );
    return lowest;
}

it.each([
    ["tail first", new Vector3(1, 0, 0), 0.6],
    ["tail first, steep", new Vector3(1, 0, 0), 1.1],
    ["nose first", new Vector3(1, 0, 0), -0.8],
    ["nose straight down", new Vector3(1, 0, 0), -Math.PI / 2],
    ["on its side", new Vector3(0, 0, 1), 0.9],
    ["flat on its side", new Vector3(0, 0, 1), Math.PI / 2],
    ["tail and side", new Vector3(1, 0, 1).normalize(), 0.8],
])(
    "lands %s with no part of the car below the floor, then stands level at the ride height",
    (_name, axis, angle) => {
        const drive = startDrive();
        drive.car.isGrounded = false;
        drive.car.jumpPhase = JumpPhase.Airborne;
        drive.car.rotation.setFromAxisAngle(axis, angle);
        drive.position.y = 2.5;
        drive.car.velocity.y = -7;
        let lowest = Infinity;
        run(drive, ticksIn(2), {}, (each) => {
            lowest = Math.min(lowest, readLowestPoint(each));
        });
        expect(lowest).toBeGreaterThan(-1e-3);
        expect(drive.car.isGrounded).toBe(true);
        expect(readTilt(drive.car)).toBeLessThan(0.01);
        expect(drive.position.y).toBeCloseTo(carRideHeight, 2);
    },
);

it("keeps the level heading on its side through a front flip, where the nose alone turns it round", () => {
    const drive = jumpThenPress(0.5, { throttle: 1 });
    const near = new Vector3(0, 0, -1);
    const plain = new Vector3();
    const right = new Vector3();
    let plainTurns = 0;
    let mostTurn = 0;
    const last = new Vector3(0, 0, -1);
    run(drive, ticksIn(0.7), {}, ({ car }) => {
        readFlatFrame(car.rotation, plain, right);
        if (plain.dot(last) < 0) plainTurns++;
        last.copy(plain);
        const before = near.clone();
        readFlatFrameNear(car.rotation, { near, forward: near, right });
        mostTurn = Math.max(mostTurn, before.angleTo(near));
    });
    //  The nose passes straight down and straight up: the plain heading
    //  turns round at each.
    expect(plainTurns).toBeGreaterThanOrEqual(1);
    expect(mostTurn).toBeLessThan(0.05);
    expect(near.z).toBeLessThan(-0.99);
});

//  Keyboard aerial safety: a jump from the floor with W held holds W's
//  pitch back until W is let go, S is pressed or the car air rolls.

/** The nose's height on a unit nose: below zero is down. */
function readNoseY({ car }: Drive) {
    return new Vector3(0, 0, -1).applyQuaternion(car.rotation).y;
}

/** Jumps with W held for 0.2 s, then holds W `seconds` more, with the
 *  safety's bit `aerialSafety`. */
function jumpHoldingW(seconds: number, aerialSafety: boolean) {
    // The held-key sequence includes a landing within 2.2 seconds.
    const drive = startDrive(referenceJump);
    run(drive, ticksIn(0.2 + seconds), (tick) => ({
        jump: tick < ticksIn(0.2),
        throttle: 1,
        aerialSafety,
    }));
    return drive;
}

it("holds W's pitch back after a jump with W held, with the safety on, and tips the nose with it off", () => {
    const safe = jumpHoldingW(0.3, true);
    expect(safe.car.isGrounded).toBe(false);
    expect(safe.car.isPitchHeldBack).toBe(true);
    expect(Math.abs(readNoseY(safe))).toBeLessThan(0.02);
    const plain = jumpHoldingW(0.3, false);
    expect(plain.car.isPitchHeldBack).toBe(false);
    expect(readNoseY(plain)).toBeLessThan(-0.2);
});

it("lets W pitch again once it is let go", () => {
    const drive = jumpHoldingW(0.1, true);
    run(drive, 2, { aerialSafety: true });
    expect(drive.car.isPitchHeldBack).toBe(false);
    run(drive, ticksIn(0.3), { throttle: 1, aerialSafety: true });
    expect(drive.car.isGrounded).toBe(false);
    expect(readNoseY(drive)).toBeLessThan(-0.2);
});

it("pitches the nose up on S at once, and lets W go with it", () => {
    const drive = jumpHoldingW(0.1, true);
    run(drive, ticksIn(0.1), { throttle: -1, aerialSafety: true });
    expect(drive.car.isPitchHeldBack).toBe(false);
    const upped = readNoseY(drive);
    expect(upped).toBeGreaterThan(0.05);
    run(drive, ticksIn(0.3), { throttle: 1, aerialSafety: true });
    expect(drive.car.isGrounded).toBe(false);
    expect(readNoseY(drive)).toBeLessThan(upped - 0.2);
});

it("air rolls at once with W held back, and the roll lets W go", () => {
    const drive = jumpHoldingW(0.1, true);
    run(drive, ticksIn(0.1), {
        throttle: 1,
        slide: true,
        steer: 1,
        aerialSafety: true,
    });
    expect(drive.car.isPitchHeldBack).toBe(false);
    const right = new Vector3(1, 0, 0).applyQuaternion(drive.car.rotation);
    expect(Math.abs(right.y)).toBeGreaterThan(0.1);
});

it("pitches on W pressed only after the jump, with the safety on", () => {
    const drive = startDrive();
    run(drive, ticksIn(0.4), (tick) => ({
        jump: tick < ticksIn(0.2),
        throttle: tick >= ticksIn(0.2) ? 1 : 0,
        aerialSafety: true,
    }));
    expect(drive.car.isPitchHeldBack).toBe(false);
    expect(readNoseY(drive)).toBeLessThan(-0.2);
});

it("front flips on a second press with W held back", () => {
    const drive = jumpHoldingW(0.1, true);
    run(drive, ticksIn(0.1), { throttle: 1, aerialSafety: true });
    run(drive, 1, { throttle: 1, jump: true, aerialSafety: true });
    expect(drive.car.rollStartSeconds).not.toBe(noRoll);
    expect(drive.car.rollDirection.y).toBeCloseTo(1, 6);
});

it("lets the hold go on landing", () => {
    const drive = jumpHoldingW(2, true);
    expect(drive.car.isGrounded).toBe(true);
    expect(drive.car.isPitchHeldBack).toBe(false);
});

it("lets W go when it is let go during a front flip", () => {
    const drive = jumpHoldingW(0.1, true);
    run(drive, 1, { throttle: 1, jump: true, aerialSafety: true });
    run(drive, ticksIn(0.1), { aerialSafety: true });
    expect(drive.car.rollStartSeconds).not.toBe(noRoll);
    expect(drive.car.isPitchHeldBack).toBe(false);
});

it.each([
    [1, 1],
    [-1, 1],
    [1, 2],
    [-1, 2],
])(
    "never holds W back when the air roll is held on the takeoff, steer %d for %d ticks",
    (steer, rollTicks) => {
        const drive = startDrive();
        run(drive, ticksIn(0.2), (tick) => ({
            jump: true,
            throttle: 1,
            slide: tick < rollTicks,
            steer: tick < rollTicks ? steer : 0,
            aerialSafety: true,
        }));
        expect(drive.car.isGrounded).toBe(false);
        expect(drive.car.isPitchHeldBack).toBe(false);
    },
);

it("keeps the stick's pitch while the aerial safety holds W back", () => {
    const noseAfter = (stickPitch: number) => {
        const drive = startDrive();
        run(drive, ticksIn(0.1), { throttle: 1, aerialSafety: true });
        run(drive, ticksIn(0.2), {
            throttle: 1,
            jump: true,
            aerialSafety: true,
        });
        run(drive, ticksIn(0.3), {
            throttle: 1,
            stickPitch,
            aerialSafety: true,
        });
        return new Vector3(0, 0, -1).applyQuaternion(drive.car.rotation).y;
    };
    //  W alone is held back, and the stick pitches either way past it.
    expect(Math.abs(noseAfter(0))).toBeLessThan(0.05);
    expect(noseAfter(1)).toBeLessThan(-0.2);
    expect(noseAfter(-1)).toBeGreaterThan(0.2);
});
