// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { pushBoosters, readBoosterShares } from "../../src/car/boosters";
import { isDoubleJumpReady, isRollReady } from "../../src/car/air";
import { createCarState, noRoll } from "../../src/car/car";
import { restingControls } from "../../src/car/inputs";
import {
    findTuningRecordProblems,
    findTuningValueProblem,
    tuningDefaults,
    type Tuning,
} from "../../src/tuning/defaults";
import { readKeys, referenceJump } from "./simulate";
import {
    runSprung,
    spawnHeight,
    startSprung,
    ticksIn,
    type SprungDrive,
} from "./sprungDrive";

//  The air's trial switches on the sprung car: the keyboard aerial safety
//  on a lift from the floor, the lift's axis, and more than one flip in
//  the air.

/** The nose's height on a unit nose: below zero is down. */
function readNoseY({ car }: SprungDrive) {
    return new Vector3(0, 0, -1).applyQuaternion(car.rotation).y;
}

describe("the aerial safety on a lift", () => {
    /** Settles, then lifts off the floor with W held, `seconds` more. */
    function liftHoldingW(
        seconds: number,
        tuning: Partial<Tuning>,
        aerialSafety: boolean,
    ) {
        const drive = startSprung(tuning);
        runSprung(drive, ticksIn(0.5));
        runSprung(drive, ticksIn(seconds), {
            lift: true,
            throttle: 1,
            aerialSafety,
        });
        return drive;
    }

    it("holds W's pitch back on a lift from the floor with W held", () => {
        const safe = liftHoldingW(0.6, {}, true);
        expect(safe.car.isGrounded).toBe(false);
        expect(safe.car.isPitchHeldBack).toBe(true);
        expect(Math.abs(readNoseY(safe))).toBeLessThan(0.05);
    });

    it.each([
        ["the trial's switch off", { liftPitchSafety: 0 }, true],
        ["the player's safety off", {}, false],
    ] as const)("tips the nose on W with %s", (_, tuning, aerialSafety) => {
        const plain = liftHoldingW(0.6, tuning, aerialSafety);
        expect(plain.car.isGrounded).toBe(false);
        expect(plain.car.isPitchHeldBack).toBe(false);
        expect(readNoseY(plain)).toBeLessThan(-0.2);
    });

    it("lets W pitch again once it is let go and pressed again", () => {
        const drive = liftHoldingW(0.3, {}, true);
        runSprung(drive, 2, { lift: true, aerialSafety: true });
        expect(drive.car.isPitchHeldBack).toBe(false);
        runSprung(drive, ticksIn(0.4), {
            lift: true,
            throttle: 1,
            aerialSafety: true,
        });
        expect(readNoseY(drive)).toBeLessThan(-0.2);
    });

    /** Settles, then lifts off the floor with S held, `seconds` more. */
    function liftHoldingS(seconds: number, tuning: Partial<Tuning>) {
        const drive = startSprung(tuning);
        runSprung(drive, ticksIn(0.5));
        runSprung(drive, ticksIn(seconds), {
            lift: true,
            throttle: -1,
            aerialSafety: true,
        });
        return drive;
    }

    it("holds S's pitch back on a lift from the floor with S held, and tips the nose up with the trial off", () => {
        const safe = liftHoldingS(0.6, {});
        expect(safe.car.isGrounded).toBe(false);
        expect(safe.car.isNoseUpHeldBack).toBe(true);
        expect(Math.abs(readNoseY(safe))).toBeLessThan(0.05);
        const plain = liftHoldingS(0.6, { liftPitchSafety: 0 });
        expect(plain.car.isNoseUpHeldBack).toBe(false);
        expect(readNoseY(plain)).toBeGreaterThan(0.2);
    });

    it("lets S's hold go on W, which pitches at once", () => {
        const drive = liftHoldingS(0.3, {});
        runSprung(drive, ticksIn(0.4), {
            lift: true,
            throttle: 1,
            aerialSafety: true,
        });
        expect(drive.car.isNoseUpHeldBack).toBe(false);
        expect(drive.car.isPitchHeldBack).toBe(false);
        expect(readNoseY(drive)).toBeLessThan(-0.2);
    });

    it("keeps the stick's pitch while a lift holds S back", () => {
        const drive = liftHoldingS(0.3, {});
        runSprung(drive, ticksIn(0.3), {
            lift: true,
            throttle: -1,
            stickPitch: 1,
            aerialSafety: true,
        });
        expect(drive.car.isNoseUpHeldBack).toBe(true);
        expect(readNoseY(drive)).toBeLessThan(-0.2);
    });

    it("holds nothing of S on a jump, as before", () => {
        const drive = startSprung({});
        runSprung(drive, ticksIn(0.5));
        runSprung(drive, ticksIn(0.4), (tick) => ({
            jump: tick < ticksIn(0.2),
            throttle: -1,
            aerialSafety: true,
        }));
        expect(drive.car.isGrounded).toBe(false);
        expect(drive.car.isNoseUpHeldBack).toBe(false);
        expect(readNoseY(drive)).toBeGreaterThan(0.1);
    });

    it("holds nothing on a lift already in the air", () => {
        const drive = startSprung({}, { at: new Vector3(-8, 8, 0) });
        runSprung(drive, ticksIn(0.2));
        expect(drive.car.isGrounded).toBe(false);
        runSprung(drive, ticksIn(0.5), {
            lift: true,
            throttle: 1,
            aerialSafety: true,
        });
        expect(drive.car.isPitchHeldBack).toBe(false);
        expect(readNoseY(drive)).toBeLessThan(-0.2);
    });
});

describe("the lift's axis", () => {
    const tick = 1 / 60;

    /** One tick of the lift's thrust on a car in the air turned `rotation`,
     *  climbing `climb` along its roof: the change in its velocity. */
    function liftOnce(
        rotation: Quaternion,
        tuning: Partial<Tuning>,
        climb = 0,
    ) {
        const record = { ...tuningDefaults, ...tuning };
        const car = createCarState(0, { bars: record });
        car.isGrounded = false;
        car.rotation.copy(rotation);
        const roof = new Vector3(0, 1, 0).applyQuaternion(rotation);
        car.velocity.copy(roof).multiplyScalar(climb);
        const before = car.velocity.clone();
        readBoosterShares(
            car,
            { ...restingControls, lift: true },
            record,
            0,
            tick,
        );
        pushBoosters(car, record, tick, record.boostAcceleration);
        return { change: car.velocity.clone().sub(before), roof };
    }

    const onItsSide = new Quaternion().setFromAxisAngle(
        new Vector3(0, 0, 1),
        Math.PI / 2,
    );
    const upsideDown = new Quaternion().setFromAxisAngle(
        new Vector3(0, 0, 1),
        Math.PI,
    );
    const noseUp = new Quaternion().setFromAxisAngle(
        new Vector3(1, 0, 0),
        (40 * Math.PI) / 180,
    );
    const step = tuningDefaults.liftAcceleration * tick;

    it.each([
        ["level", new Quaternion()],
        ["40° nose up", noseUp],
        ["on its side", onItsSide],
    ] as const)("pushes along the car's roof by default, %s", (_, rotation) => {
        const { change, roof } = liftOnce(rotation, {});
        expect(change.distanceTo(roof.multiplyScalar(step))).toBeLessThan(1e-6);
    });

    it("pushes nose up partly back, square to the rear boost", () => {
        const { change } = liftOnce(noseUp, {});
        const nose = new Vector3(0, 0, -1).applyQuaternion(noseUp);
        expect(change.dot(nose)).toBeCloseTo(0, 6);
        expect(change.z).toBeGreaterThan(0.5 * step);
        expect(change.y).toBeCloseTo(step * Math.cos((40 * Math.PI) / 180), 6);
    });

    it("pushes toward the floor upside down", () => {
        const { change } = liftOnce(upsideDown, {});
        expect(change.y).toBeCloseTo(-step, 6);
    });

    it("pushes straight up whatever the tilt with the switch off", () => {
        for (const rotation of [noseUp, onItsSide, upsideDown]) {
            const { change } = liftOnce(rotation, { liftAlongRoof: 0 });
            expect(change.x).toBeCloseTo(0, 6);
            expect(change.y).toBeCloseTo(step, 6);
            expect(change.z).toBeCloseTo(0, 6);
        }
    });

    it("caps the climb along the roof", () => {
        const cap = tuningDefaults.liftClimbCap;
        const { change, roof } = liftOnce(onItsSide, {}, cap - 0.05);
        expect(change.dot(roof)).toBeCloseTo(0.05, 6);
        const capped = liftOnce(onItsSide, {}, cap + 1);
        expect(capped.change.length()).toBe(0);
    });

    /** A sprung car driven up the side wall at -z on its wheels, at 10 m/s
     *  from 3 m short of the wall's curve, until it rides the wall 4 m up:
     *  its roof toward the court. */
    function startOnWall(tuning: Partial<Tuning>) {
        const wall = -tuningDefaults.arenaWidth / 2;
        const curveStart = wall + tuningDefaults.curveRadius;
        const drive = startSprung(tuning, {
            at: new Vector3(-20, spawnHeight, curveStart + 3),
        });
        runSprung(drive, ticksIn(1));
        drive.car.velocity.set(0, 0, -10);
        for (let tick = 0; tick < ticksIn(3); tick++) {
            if (drive.position.y > 4) break;
            runSprung(drive, 1, { throttle: 1 });
        }
        return { drive, wall };
    }

    it("pushes a car on the wall off it, as a jump from the wall does", () => {
        const { drive, wall } = startOnWall({});
        expect(drive.car.isGrounded).toBe(true);
        expect(drive.position.y).toBeGreaterThan(4);
        expect(drive.position.z).toBeLessThan(wall + 1);
        const before = drive.position.z;
        runSprung(drive, ticksIn(0.5), { lift: true, throttle: 1 });
        expect(drive.car.isGrounded).toBe(false);
        expect(drive.car.velocity.z).toBeGreaterThan(2);
        expect(drive.position.z - before).toBeGreaterThan(0.2);
        expect(drive.position.z).toBeGreaterThan(wall + 1);
    });

    it("keeps a car on the wall riding it with the switch off", () => {
        const { drive, wall } = startOnWall({ liftAlongRoof: 0 });
        expect(drive.car.isGrounded).toBe(true);
        runSprung(drive, ticksIn(0.5), { lift: true, throttle: 1 });
        expect(drive.position.z).toBeLessThan(wall + 1);
    });
});

describe("flips in the air", () => {
    /** A car falling from high over the court, which drove off no floor:
     *  its flips are its own from the first tick in the air. */
    function startHigh(tuning: Partial<Tuning>) {
        const drive = startSprung(tuning, { at: new Vector3(-8, 20, 0) });
        runSprung(drive, 2);
        return drive;
    }

    /** Presses jump once with W held, then waits out the flip's torque:
     *  whether the press started a flip. */
    function flip(drive: SprungDrive) {
        runSprung(drive, 1, { throttle: 1, jump: true });
        const isFlip = drive.car.rollStartSeconds !== noRoll;
        runSprung(drive, ticksIn(0.7));
        expect(drive.car.rollStartSeconds).toBe(noRoll);
        return isFlip;
    }

    it("flips once with one flip", () => {
        const drive = startHigh({});
        expect(drive.car.isGrounded).toBe(false);
        expect(flip(drive)).toBe(true);
        expect(flip(drive)).toBe(false);
    });

    it("flips twice with two, and no third time", () => {
        const drive = startHigh({ airFlips: 2 });
        expect(flip(drive)).toBe(true);
        expect(flip(drive)).toBe(true);
        expect(flip(drive)).toBe(false);
    });

    it("gives the flips back on landing, both spent again on the next lift", () => {
        //  Two flips carry the car about 23 m, to the side wall's foot: a
        //  flat court lands it on the floor there.
        const drive = startSprung({
            airFlips: 2,
            secondActionWindow: 0,
            curveRadius: 0,
        });
        runSprung(drive, ticksIn(0.5));
        for (let stretch = 0; stretch < 2; stretch++) {
            runSprung(drive, ticksIn(0.4), { lift: true });
            expect(drive.car.isGrounded).toBe(false);
            expect(flip(drive)).toBe(true);
            expect(flip(drive)).toBe(true);
            expect(flip(drive)).toBe(false);
            runSprung(drive, ticksIn(4));
            expect(drive.car.isGrounded).toBe(true);
            expect(drive.car.flipsSpent).toBe(0);
        }
    });

    it.each([
        [2, 1, false],
        [1, 2, true],
    ])(
        "reads the limit as it stands: one spent under %d, a second under %d is %s",
        (before, after, isSecond) => {
            const drive = startHigh({ airFlips: before });
            expect(flip(drive)).toBe(true);
            drive.tuning = { ...drive.tuning, airFlips: after };
            expect(flip(drive)).toBe(isSecond);
        },
    );

    it.each([1, 2])("takes %d flips as a setting", (value) => {
        expect(findTuningValueProblem("airFlips", value)).toBeFalsy();
    });

    it.each([1.5, 0, 3])("refuses %d flips", (value) => {
        expect(findTuningValueProblem("airFlips", value)).toBeTruthy();
    });

    /** One press of jump with no direction: whether it spent the double
     *  jump. */
    function pressPlain(drive: SprungDrive) {
        const isReady = drive.car.hasSecondJump;
        runSprung(drive, 1, readKeys({ jump: true }));
        runSprung(drive, 1);
        return isReady && !drive.car.hasSecondJump;
    }

    it("gives no double jump after a flip once one second action is switched on mid-air", () => {
        const drive = startHigh({
            secondActionShared: 0,
            secondActionWindow: 0,
        });
        expect(flip(drive)).toBe(true);
        expect(drive.car.hasSecondJump).toBe(true);
        drive.tuning = { ...drive.tuning, secondActionShared: 1 };
        expect(pressPlain(drive)).toBe(false);
    });

    it("gives no flip after a double jump once one second action is switched on mid-air", () => {
        const drive = startHigh({
            secondActionShared: 0,
            secondActionWindow: 0,
        });
        expect(pressPlain(drive)).toBe(true);
        runSprung(drive, ticksIn(0.3));
        drive.tuning = { ...drive.tuning, secondActionShared: 1 };
        expect(flip(drive)).toBe(false);
    });

    it("gives no flip once one second action is switched on after a double jump and a flip, in either order", () => {
        for (const isJumpFirst of [true, false]) {
            const drive = startHigh({
                airFlips: 2,
                secondActionShared: 0,
                secondActionWindow: 0,
            });
            if (isJumpFirst) expect(pressPlain(drive)).toBe(true);
            expect(flip(drive)).toBe(true);
            if (!isJumpFirst) expect(pressPlain(drive)).toBe(true);
            runSprung(drive, ticksIn(0.3));
            drive.tuning = { ...drive.tuning, secondActionShared: 1 };
            expect(flip(drive)).toBe(false);
            //  Switched off again, the second flip is the car's.
            drive.tuning = { ...drive.tuning, secondActionShared: 0 };
            expect(flip(drive)).toBe(true);
        }
    });

    it("flips twice with two under one second action", () => {
        const drive = startHigh({
            airFlips: 2,
            secondActionShared: 1,
            secondActionWindow: 0,
        });
        expect(flip(drive)).toBe(true);
        expect(flip(drive)).toBe(true);
        expect(flip(drive)).toBe(false);
    });

    it("double jumps on a press with no direction, as with one flip", () => {
        // At 0.5 m/s the car can land before the second press.
        const drive = startSprung({
            ...referenceJump,
            airFlips: 2,
            secondActionWindow: 0,
        });
        runSprung(drive, ticksIn(0.5));
        runSprung(drive, ticksIn(0.1), { jump: true });
        runSprung(drive, ticksIn(0.1));
        const before = drive.car.velocity.y;
        runSprung(drive, 1, readKeys({ jump: true }));
        expect(drive.car.rollStartSeconds).toBe(noRoll);
        expect(drive.car.velocity.y - before).toBeGreaterThan(2);
    });
});

describe("the second actions, from what the stretch spent", () => {
    //  Each row: one second action, the double jump fired, the flips
    //  spent, the limit, then whether a double jump and a flip are left.
    it.each([
        [false, false, 0, 1, true, true],
        [false, true, 0, 1, false, true],
        [false, false, 1, 1, true, false],
        [false, true, 1, 2, false, true],
        [true, false, 0, 1, true, true],
        [true, true, 0, 1, false, false],
        [true, false, 1, 1, false, false],
        [true, false, 1, 2, false, true],
        [true, true, 1, 2, false, false],
    ] as const)(
        "shared %s, double jumped %s, %d of %d flips spent: double jump %s, flip %s",
        (isShared, isDoubleJumped, flipsSpent, airFlips, isJump, isFlip) => {
            const record: Tuning = {
                ...tuningDefaults,
                secondActionShared: isShared ? 1 : 0,
                secondActionWindow: 0,
                airFlips,
            };
            const car = createCarState(0, { bars: record });
            car.isGrounded = false;
            car.hasRoll = true;
            car.hasSecondJump = !isDoubleJumped;
            car.flipsSpent = flipsSpent;
            expect(isDoubleJumpReady(car, record)).toBe(isJump);
            expect(isRollReady(car, record)).toBe(isFlip);
        },
    );
});

describe("the slam's window and the flip's torque", () => {
    /** The shortest torque the record takes with the window closing at
     *  `strikeTo`, on the key's 0.01 s steps. */
    function readShortestTorque(strikeTo: number) {
        for (let hundredths = 10; hundredths <= 150; hundredths++) {
            const torque = hundredths / 100;
            const problems = findTuningRecordProblems({
                ...tuningDefaults,
                rollStrikeToSeconds: strikeTo,
                rollTorqueSeconds: torque,
            });
            if (problems.length === 0) return torque;
        }
        throw new Error("No torque fits.");
    }

    it.each([0.4, 0.3, 0.25])(
        "keeps the flip for the hit through every tick that starts inside a window closing at %d s",
        (strikeTo) => {
            const torque = readShortestTorque(strikeTo);
            const drive = startSprung(
                { rollStrikeToSeconds: strikeTo, rollTorqueSeconds: torque },
                { at: new Vector3(-8, 20, 0) },
            );
            runSprung(drive, 2);
            runSprung(drive, 1, { throttle: 1, jump: true });
            const start = drive.car.rollStartSeconds;
            expect(start).not.toBe(noRoll);
            while (drive.seconds - start <= strikeTo) {
                runSprung(drive, 1);
                expect(drive.car.rollStartSeconds).toBe(start);
            }
        },
    );
});
