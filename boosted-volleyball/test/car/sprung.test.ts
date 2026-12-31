// @vitest-environment node
import { Quaternion, Vector2, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readArenaNumbers } from "../../src/arena/dimensions";
import {
    buildArenaSurface,
    buildOpenSurface,
    measureShell,
} from "../../src/arena/surface";
import { createCarState, noRoll, type CarState } from "../../src/car/car";
import {
    placeAtRest,
    readRestTravel,
    readWheelTravel,
    springTravel,
    traceWheel,
    wheels,
} from "../../src/car/sprung";
import { Side } from "../../src/rules/sides";
import { tuningDefaults, turnRadiusCurve } from "../../src/tuning/defaults";
import { referenceJump } from "./simulate";
import {
    runSprung,
    spawnHeight,
    startSprung,
    ticksIn,
    type SprungDrive,
} from "./sprungDrive";

//  The sprung car against Rocket League's numbers: each number beside the
//  value RocketSim's step gives, computed from RocketSim's constants, or
//  measured in Rocket League where a case says so.

const turnAbout = (axis: [number, number, number], angle: number) =>
    new Quaternion().setFromAxisAngle(new Vector3(...axis).normalize(), angle);
const readUp = (car: CarState) =>
    new Vector3(0, 1, 0).applyQuaternion(car.rotation);
const readNose = (car: CarState) =>
    new Vector3(0, 0, -1).applyQuaternion(car.rotation);
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

/** A sprung car settled on the floor at the middle of orange's half. */
function settle(
    tuning: Parameters<typeof startSprung>[0] = {},
    place: Parameters<typeof startSprung>[1] = {},
) {
    const drive = startSprung(tuning, place);
    runSprung(drive, ticksIn(1));
    return drive;
}

describe("at rest", () => {
    it("rests at 0.1703 m with the nose 0.55° down, as RocketSim's springs hold it", () => {
        const { car, position } = settle();
        expect(position.y).toBeCloseTo(0.1703, 3);
        expect(toDegrees(Math.asin(readNose(car).y))).toBeCloseTo(-0.55, 1);
        expect(car.isGrounded).toBe(true);
    });

    it("holds still to the bit once set down: rest is a fixed point", () => {
        const drive = settle();
        const rested = JSON.stringify(drive.car);
        runSprung(drive, ticksIn(2));
        expect(JSON.stringify(drive.car)).toBe(rested);
    });

    describe.each([
        { springStiffness: 50, damping: 0 },
        { springStiffness: 50, damping: 200 },
        { springStiffness: 500, damping: 0 },
        { springStiffness: 2000, damping: 0 },
        { springStiffness: 2000, damping: 200 },
    ])(
        "set down at rest with stiffness $springStiffness and damping $damping",
        ({ springStiffness, damping }) => {
            it.each([0, 1.1])(
                "holds still from a fresh record, turned %f",
                (yaw) => {
                    const drive = startSprung(
                        {
                            springStiffness,
                            springCompressionDamping: damping,
                            springReboundDamping: damping,
                        },
                        { yaw },
                    );
                    placeAtRest(drive.car, drive.tuning);
                    const placed = JSON.stringify([
                        drive.car.centre,
                        drive.car.rotation,
                    ]);
                    runSprung(drive, ticksIn(1), {}, ({ car }) => {
                        expect(JSON.stringify([car.centre, car.rotation])).toBe(
                            placed,
                        );
                        expect(car.velocity.length()).toBe(0);
                        expect(car.angularVelocity.length()).toBe(0);
                    });
                },
            );
        },
    );

    it("reads the springs' lengths at the defaults' rest as the drawn wheels' zero, the fronts about 2 cm under their free length", () => {
        const drive = startSprung();
        placeAtRest(drive.car, drive.tuning);
        const placed = readWheelTravel(drive.car, drive.court, []);
        const zero = readRestTravel();
        placed.forEach((length, index) =>
            expect(length).toBeCloseTo(zero[index] ?? 0, 3),
        );
        expect((wheels[0]?.rest ?? 0) - (zero[0] ?? 0)).toBeCloseTo(0.02, 2);
    });

    it("reads each wheel's spring under its rest at rest, and at full droop in the air", () => {
        const drive = settle();
        const lengths = readWheelTravel(drive.car, drive.court, []);
        //  The weight holds each spring a few centimetres short of its
        //  rest, the rear's lever share heavier than the front's.
        for (const [index, wheel] of wheels.entries()) {
            const length = lengths[index] ?? 0;
            expect(length).toBeLessThan(wheel.rest - 0.01);
            expect(length).toBeGreaterThan(wheel.rest - springTravel);
        }
        //  The pair either side alike, to the trace's millimetre.
        expect(lengths[0]).toBeCloseTo(lengths[1] ?? 0, 3);
        expect(lengths[2]).toBeCloseTo(lengths[3] ?? 0, 3);
        drive.car.centre.y += 1;
        expect(readWheelTravel(drive.car, drive.court, [])).toEqual(
            wheels.map((wheel) => wheel.rest + springTravel),
        );
    });
});

describe("the jump", () => {
    /** The highest the centre rises over its rest, and when. */
    function readTop(controls: (tick: number) => object) {
        const drive = settle(referenceJump);
        const start = drive.position.y;
        let top = 0;
        let topAt = 0;
        runSprung(drive, ticksIn(2.5), controls, ({ position }, tick) => {
            if (position.y - start > top) {
                top = position.y - start;
                topAt = (tick + 1) / 60;
            }
        });
        return { top, topAt };
    }

    it("tops a tapped jump at 0.72 m, 0.475 s up", () => {
        const { top, topAt } = readTop((tick) => ({ jump: tick === 0 }));
        expect(top).toBeGreaterThan(0.7);
        expect(top).toBeLessThan(0.75);
        expect(topAt).toBeCloseTo(0.475, 1);
    });

    it("tops a fully held jump at 2.15 m, 0.867 s up", () => {
        const { top, topAt } = readTop((tick) => ({
            jump: tick < ticksIn(0.2),
        }));
        expect(top).toBeGreaterThan(2.12);
        expect(top).toBeLessThan(2.18);
        expect(topAt).toBeCloseTo(0.867, 1);
    });

    it("tops a held jump and a neutral second press at 4.69 m", () => {
        const { top } = readTop((tick) => ({
            jump: tick < ticksIn(0.2) || tick === ticksIn(0.2) + 1,
        }));
        expect(top).toBeGreaterThan(4.63);
        expect(top).toBeLessThan(4.75);
    });

    /** The car's path, tick by tick, under `controls` from rest. */
    function readPath(controls: (tick: number) => object) {
        const drive = settle(referenceJump);
        const path: number[] = [];
        runSprung(drive, ticksIn(2.5), controls, ({ position, car }) =>
            path.push(position.y, car.velocity.y, car.angularVelocity.x),
        );
        return path;
    }

    it.each([
        ["neutral", 0],
        ["forward", 1],
    ])(
        "takes no jump from a %s press while the landing pad keeps the car in the air",
        (_, throttle) => {
            //  The second press comes while the wheels still reach the court
            //  but the pad has not let the car land: RocketSim keeps its jump
            //  spent there, so the third press is the second jump.
            const first = (tick: number) => tick === 0 || tick === 4;
            const pressed = readPath((tick) => ({
                jump: first(tick) || tick === 2,
                throttle: tick === 2 ? throttle : 0,
            }));
            const skipped = readPath((tick) => ({
                jump: first(tick),
                throttle: tick === 2 ? throttle : 0,
            }));
            expect(pressed).toEqual(skipped);
            expect(
                Math.max(...pressed.filter((_, i) => i % 3 === 1)),
            ).toBeLessThan(6.5);
        },
    );

    it("jumps again from the floor once a jump has landed", () => {
        const drive = settle(referenceJump);
        const start = drive.position.y;
        let top = 0;
        runSprung(
            drive,
            ticksIn(3),
            (tick) => ({ jump: tick === 0 || tick === ticksIn(1.5) }),
            ({ position }, tick) => {
                if (tick >= ticksIn(1.5))
                    top = Math.max(top, position.y - start);
            },
        );
        expect(top).toBeGreaterThan(0.7);
        expect(top).toBeLessThan(0.75);
    });
});

describe("the flip after a lift-off", () => {
    /** What a press of jump at tick `at` of a lift from rest does, with W
     *  held where `isForward`: a flip, a jump from the floor, a second jump
     *  in the air, or nothing, read on the tick it lands. */
    function pressOnLift(
        at: number,
        { isForward = true, liftTicks = Infinity, jumpTicks = 0 } = {},
    ) {
        const drive = settle();
        let outcome = "none";
        let jumpSubstepsBefore = 0;
        runSprung(
            drive,
            at + 1,
            (tick) => ({
                lift: tick < liftTicks,
                jump: tick < jumpTicks || tick === at,
                pitch: tick === at && isForward ? 1 : 0,
            }),
            ({ car }, tick) => {
                if (tick === at - 1) jumpSubstepsBefore = car.jumpSubsteps;
                if (tick !== at) return;
                if (car.rollStartSeconds !== noRoll) outcome = "flip";
                else if (
                    car.isGrounded ||
                    (jumpSubstepsBefore === 0 && car.jumpSubsteps > 0)
                )
                    outcome = "floor jump";
                else if (!car.hasSecondJump) outcome = "air jump";
            },
        );
        return outcome;
    }

    it("flips on a press with a direction from the lift's first tick, while the wheels still reach the sand", () => {
        for (let at = 1; at <= 20; at++)
            expect({ at, outcome: pressOnLift(at) }).toEqual({
                at,
                outcome: "flip",
            });
    });

    it("jumps again in the air on a press with no direction", () => {
        expect(pressOnLift(5, { isForward: false })).toBe("air jump");
        expect(pressOnLift(20, { isForward: false })).toBe("air jump");
    });

    it("keeps the flip untimed after a lift-off with no jump", () => {
        expect(pressOnLift(ticksIn(3.2), { liftTicks: ticksIn(2) })).toBe(
            "flip",
        );
    });

    it("keeps the flip 1.25 s after a jump's hold ends with the lift held", () => {
        const held = ticksIn(0.1);
        expect(pressOnLift(ticksIn(1.3), { jumpTicks: held })).toBe("flip");
        expect(pressOnLift(ticksIn(2), { jumpTicks: held })).not.toBe("flip");
    });

    it("spends the flip on a second jump in the air", () => {
        const drive = settle();
        let isFlip = false;
        runSprung(
            drive,
            41,
            (tick) => ({
                lift: true,
                jump: tick === 20 || tick === 40,
                pitch: tick === 40 ? 1 : 0,
            }),
            ({ car }, tick) => {
                if (tick === 40) isFlip = car.rollStartSeconds !== noRoll;
            },
        );
        expect(isFlip).toBe(false);
    });

    /** The car tick by tick after a press at tick 1 of a lift held for
     *  ticks 0 and 1 alone. */
    function releaseAfterPress(isForward: boolean, ticks = 12) {
        const drive = settle();
        const read: {
            isFlipping: boolean;
            isGrounded: boolean;
            flipsSpent: number;
            hasSecondJump: boolean;
        }[] = [];
        runSprung(
            drive,
            ticks,
            (tick) => ({
                lift: tick < 2,
                jump: tick === 1,
                pitch: tick === 1 && isForward ? 1 : 0,
            }),
            ({ car }) =>
                read.push({
                    isFlipping: car.rollStartSeconds !== noRoll,
                    isGrounded: car.isGrounded,
                    flipsSpent: car.flipsSpent,
                    hasSecondJump: car.hasSecondJump,
                }),
        );
        return read;
    }

    it("keeps a flip pressed off the lift running when the lift lets go at once", () => {
        const read = releaseAfterPress(true);
        expect(read[1].isFlipping).toBe(true);
        for (const tick of [2, 3, 4, 6, 8])
            expect({ tick, ...read[tick] }).toMatchObject({
                tick,
                isFlipping: true,
                isGrounded: false,
                flipsSpent: 1,
            });
    });

    it("keeps a second jump pressed off the lift in the air when the lift lets go at once", () => {
        const read = releaseAfterPress(false);
        for (const tick of [1, 2, 3, 4])
            expect({ tick, ...read[tick] }).toMatchObject({
                tick,
                isGrounded: false,
                hasSecondJump: false,
            });
    });

    /** What a press at tick 1 does after a lift held at tick 0 alone, or
     *  held on with its bar emptied after tick 0, and whether the car has
     *  landed again 2 s on. */
    function pressAsThrustStops(
        isForward: boolean,
        { isBarEmptied = false } = {},
    ) {
        const drive = settle();
        let outcome = "none";
        runSprung(
            drive,
            ticksIn(2),
            (tick) => ({
                lift: isBarEmptied || tick === 0,
                jump: tick === 1,
                pitch: tick === 1 && isForward ? 1 : 0,
            }),
            ({ car }, tick) => {
                if (isBarEmptied && tick === 0) car.liftLeftSeconds = 0;
                if (tick !== 1) return;
                if (car.rollStartSeconds !== noRoll) outcome = "flip";
                else if (car.isGrounded || car.jumpSubsteps > 0)
                    outcome = "floor jump";
                else if (!car.hasSecondJump) outcome = "air jump";
            },
        );
        return { outcome, isLanded: drive.car.isGrounded };
    }

    it("flips on a press on the tick the lift lets go, and lands after", () => {
        expect(pressAsThrustStops(true)).toEqual({
            outcome: "flip",
            isLanded: true,
        });
        expect(pressAsThrustStops(false)).toEqual({
            outcome: "air jump",
            isLanded: true,
        });
    });

    it("flips on a press on the tick the lift's bar runs dry, and lands after", () => {
        expect(pressAsThrustStops(true, { isBarEmptied: true })).toEqual({
            outcome: "flip",
            isLanded: true,
        });
    });

    it.each([
        [false, true],
        [true, false],
    ])(
        "lands a car rising on its wheels mid-flip unless the lift raised it: lifted off %s, lands %s",
        (isLiftedOff, isLanded) => {
            const drive = settle();
            const { car } = drive;
            car.isGrounded = false;
            car.isLiftedOff = isLiftedOff;
            car.hasSecondJump = false;
            car.rollStartSeconds = drive.seconds;
            car.velocity.y = 0.3;
            runSprung(drive, 1);
            expect(car.isGrounded).toBe(isLanded);
        },
    );

    it("lands a car held on the lift with an empty bar as one that let go", () => {
        /** The car's grounding over 12 ticks of a lift that stops pushing
         *  after tick 1, by an empty bar or by letting go. */
        const run = (isBarEmptied: boolean) => {
            const drive = settle();
            const path: boolean[] = [];
            runSprung(
                drive,
                12,
                (tick) => ({ lift: isBarEmptied || tick < 2 }),
                ({ car }, tick) => {
                    if (isBarEmptied && tick === 1) car.liftLeftSeconds = 0;
                    path.push(car.isGrounded);
                },
            );
            return path;
        };
        const released = run(false);
        expect(released.slice(2).some((isGrounded) => isGrounded)).toBe(true);
        expect(run(true)).toEqual(released);
    });

    it("comes back down and lands where the lift lets go", () => {
        const drive = settle();
        let isGrounded = false;
        runSprung(
            drive,
            ticksIn(2),
            (tick) => ({ lift: tick < 8 }),
            ({ car }) => {
                isGrounded = car.isGrounded;
            },
        );
        expect(isGrounded).toBe(true);
    });
});

describe("the drive", () => {
    /** A car at the back of orange's half, its nose toward the net. */
    const startRun = () =>
        settle({}, { at: new Vector3(-31, spawnHeight, 0), yaw: -Math.PI / 2 });

    it("reaches the drive's top of 14.1 m/s in about 2.5 s on throttle alone", () => {
        const drive = startRun();
        let reachedAt = 0;
        runSprung(drive, ticksIn(2.8), { throttle: 1 }, ({ car }, tick) => {
            if (!reachedAt && car.velocity.x > 14.05)
                reachedAt = (tick + 1) / 60;
        });
        expect(reachedAt).toBeGreaterThan(2.2);
        expect(reachedAt).toBeLessThan(2.7);
        expect(drive.car.velocity.x).toBeLessThan(14.11);
    });

    it("brakes from 14 m/s to a stop in about 2.8 m at 35 m/s²", () => {
        const drive = startRun();
        drive.car.velocity.set(14, 0, 0);
        const from = drive.position.x;
        let stoppedAt = 0;
        runSprung(drive, ticksIn(1), { throttle: -1 }, ({ car, position }) => {
            if (!stoppedAt && car.velocity.x < 0.25)
                stoppedAt = position.x - from;
        });
        //  Rocket League's 35 m/s²: 14² / 70.
        expect(stoppedAt).toBeGreaterThan(2.8 * 0.9);
        expect(stoppedAt).toBeLessThan(2.8 * 1.15);
    });

    it("boosts on to 23 m/s in about 1.7 s, and no faster", () => {
        //  RocketSim's drive and ground boost from rest: 16 m/s² tapering
        //  to 1.6 at 14 m/s, 0 past 14.1, plus 9.917, computed 1.69 s.
        const drive = settle(
            { boostUnlimited: 1 },
            { at: new Vector3(-31, spawnHeight, 0), yaw: -Math.PI / 2 },
        );
        let reachedAt = 0;
        runSprung(
            drive,
            ticksIn(2.4),
            { throttle: 1, boost: true },
            ({ car }, tick) => {
                if (!reachedAt && car.velocity.x > 22.95)
                    reachedAt = (tick + 1) / 60;
            },
        );
        expect(reachedAt).toBeGreaterThan(1.5);
        expect(reachedAt).toBeLessThan(1.9);
        expect(drive.car.velocity.length()).toBeLessThan(23.01);
    });

    it("powerslides at 10 m/s: the car turns faster than its grip turn while its path slides wider", () => {
        //  Measured 2026-12-03, over 1 s at full steer and throttle: the
        //  grip turn's path 4.6 m, the slide's yaw to 4.8 rad/s against
        //  2.2 and its path about 9 m. No Rocket League figure stands
        //  beside it.
        const turn = (slide: boolean) => {
            const drive = settle(
                {},
                { at: new Vector3(-16, spawnHeight, -12), yaw: -Math.PI / 2 },
            );
            drive.car.velocity.set(10, 0, 0);
            let yawRate = 0;
            let travelled = 0;
            const from = drive.position.clone();
            const heading = new Vector3(1, 0, 0);
            runSprung(
                drive,
                ticksIn(1),
                { steer: 1, slide, throttle: 1 },
                ({ car, position }) => {
                    yawRate = Math.max(
                        yawRate,
                        Math.abs(car.angularVelocity.y),
                    );
                    travelled += position.distanceTo(from);
                    from.copy(position);
                },
            );
            const swept = heading.angleTo(
                drive.car.velocity.clone().setY(0).normalize(),
            );
            return { yawRate, path: travelled / swept };
        };
        const grip = turn(false);
        const slid = turn(true);
        expect(slid.yawRate).toBeGreaterThan(grip.yawRate * 1.8);
        expect(slid.path).toBeGreaterThan(grip.path * 1.5);
    });

    //  RocketSim's turns, measured in Rocket League: the reference the
    //  bots steer by.
    for (const [speed, radius] of turnRadiusCurve.filter(([v]) => v > 0))
        it(`turns ${radius} m at ${speed} m/s with full steer`, () => {
            const drive = settle(
                { boostSeconds: 5 },
                { at: new Vector3(-16, spawnHeight, -12), yaw: -Math.PI / 2 },
            );
            drive.car.velocity.set(speed, 0, 0);
            let measured = 0;
            runSprung(
                drive,
                ticksIn(1.2),
                () => {
                    const error = speed - drive.car.velocity.length();
                    return {
                        steer: 1,
                        throttle: Math.max(-1, Math.min(1, error * 2)),
                        boost: error > 0.3 && speed > 14,
                    };
                },
                ({ car }) => {
                    const yaw = car.angularVelocity
                        .clone()
                        .applyQuaternion(car.rotation).y;
                    measured = car.velocity.length() / Math.abs(yaw);
                },
            );
            expect(measured).toBeGreaterThan(radius * 0.93);
            expect(measured).toBeLessThan(radius * 1.05);
        });
});

describe("the air", () => {
    //  RocketSim's air control from a still car: full pitch 12.46 rad/s²,
    //  yaw 9.11 and roll 38.35 with roll's damping 4.794 a second held on,
    //  then on release pitch damps at 2.876, yaw 1.917 and roll 4.794:
    //  computed from RocketSim's constants, stepped at its 120 Hz.
    it.each([
        ["pitch", { throttle: 1 }, 0.3, new Vector3(1, 0, 0), 3.738, 1.561],
        ["yaw", { steer: 1 }, 0.3, new Vector3(0, 1, 0), 2.733, 1.53],
        [
            "roll",
            { steer: 1, slide: true },
            0.2,
            new Vector3(0, 0, 1),
            4.993,
            1.877,
        ],
    ] as const)(
        "turns at Rocket League's %s rate held, and damps it let go",
        (_name, held, seconds, axis, heldRate, letGo) => {
            const drive = startSprung({}, { at: new Vector3(-8, 8, 0) });
            const readRate = () =>
                Math.abs(
                    drive.car.angularVelocity
                        .clone()
                        .applyQuaternion(drive.car.rotation.clone().invert())
                        .dot(axis),
                );
            runSprung(drive, ticksIn(seconds), held);
            expect(readRate()).toBeCloseTo(heldRate, 1);
            runSprung(drive, ticksIn(seconds));
            expect(readRate()).toBeCloseTo(letGo, 1);
            expect(drive.car.isGrounded).toBe(false);
        },
    );
    //  A gamepad's triggers drive and its left stick pitches: the triggers
    //  turn nothing in the air, and the stick alone pitches.
    it.each([
        ["the stick's pitch", { throttle: 0, stickPitch: 1 }, 3.738],
        ["the triggers alone", { throttle: 1, pitch: 0, stickPitch: 0 }, 0],
    ] as const)("pitches on %s in the air", (_name, held, heldRate) => {
        const drive = startSprung({}, { at: new Vector3(-8, 8, 0) });
        runSprung(drive, ticksIn(0.3), held);
        const rate = drive.car.angularVelocity
            .clone()
            .applyQuaternion(drive.car.rotation.clone().invert()).x;
        expect(Math.abs(rate)).toBeCloseTo(heldRate, 1);
    });
});

describe("the hull and the springs", () => {
    /** Drops a car from `height` at `rotation`, holding `controls`. */
    function drop(
        rotation: Quaternion,
        height: number,
        controls: (tick: number) => object = () => ({}),
        seconds = 3,
    ) {
        const drive = startSprung(
            {},
            { at: new Vector3(-16, height, 0), rotation },
        );
        runSprung(drive, ticksIn(seconds), controls);
        return drive;
    }

    const isOnWheels = ({ car, position }: SprungDrive) =>
        car.isGrounded &&
        readUp(car).y > 0.999 &&
        Math.abs(position.y - 0.1703) < 0.001;

    it("lands a nose drop on its wheels", () => {
        expect(isOnWheels(drop(turnAbout([1, 0, 0], -1.2), 1.5))).toBe(true);
    });

    it("lands a corner drop on its wheels", () => {
        expect(isOnWheels(drop(turnAbout([1, 0, 1], 0.9), 1.5))).toBe(true);
    });

    it("lands on its roof and stays there, its strike box on the floor", () => {
        const drive = drop(turnAbout([0, 0, 1], Math.PI), 1.2);
        expect(readUp(drive.car).y).toBeLessThan(-0.999);
        //  The box's top, 0.401 m over the centre, on the floor.
        expect(drive.position.y).toBeCloseTo(0.4009, 2);
        expect(drive.car.isHullTouching).toBe(true);
    });

    it("rights itself from the roof on a jump press, by the roof's recovery", () => {
        const drive = drop(turnAbout([0, 0, 1], Math.PI), 1.2, (tick) => ({
            jump: tick === ticksIn(1.5),
        }));
        expect(isOnWheels(drive)).toBe(true);
    });

    it("rights itself from its side with throttle, by the side's recovery", () => {
        const drive = drop(turnAbout([0, 0, 1], Math.PI / 2), 0.8, (tick) => ({
            throttle: tick > ticksIn(1) ? 1 : 0,
        }));
        expect(readUp(drive.car).y).toBeGreaterThan(0.999);
    });

    it("turns an oblique drop and its mirror the same, with no bias from the wheels' order", () => {
        const left = drop(turnAbout([0, 0, 1], 0.35), 1.2, () => ({}), 1);
        const right = drop(turnAbout([0, 0, 1], -0.35), 1.2, () => ({}), 1);
        //  To the record's grid of 0.0001.
        expect(left.position.x + 16).toBeCloseTo(-(right.position.x + 16), 4);
        expect(left.position.y).toBeCloseTo(right.position.y, 4);
        expect(readUp(left.car).x).toBeCloseTo(-readUp(right.car).x, 3);
    });

    it("turns a forward flip as RocketSim's computed timeline: -266° at 0.65 s, -337° at 1.0 s", () => {
        //  A held jump, a tick's release, then forward with the press:
        //  its pitch unwrapped and its rate from the
        //  press.
        const drive = settle(referenceJump);
        const press = ticksIn(0.2) + 1;
        const sampled = new Map<number, { pitch: number; rate: number }>();
        let pitch = 0;
        let last = 0;
        runSprung(
            drive,
            press + ticksIn(1) + 1,
            (tick) => ({
                jump: tick < ticksIn(0.2) || tick === press,
                throttle: tick === press ? 1 : 0,
            }),
            ({ car }, tick) => {
                const nose = readNose(car);
                //  The flip turns about the car's right, +x: the nose stays
                //  in the y, z plane.
                const angle = Math.atan2(nose.y, -nose.z);
                let turned = angle - last;
                if (turned > Math.PI) turned -= 2 * Math.PI;
                if (turned < -Math.PI) turned += 2 * Math.PI;
                pitch += turned;
                last = angle;
                const right = new Vector3(1, 0, 0).applyQuaternion(
                    car.rotation,
                );
                sampled.set(tick - press, {
                    pitch: toDegrees(pitch),
                    rate: car.angularVelocity.dot(right),
                });
            },
        );
        const at = (seconds: number) => sampled.get(ticksIn(seconds));
        expect(at(0.65)?.pitch).toBeGreaterThan(-276);
        expect(at(0.65)?.pitch).toBeLessThan(-256);
        expect(at(0.65)?.rate).toBeCloseTo(-5.5, 0);
        expect(at(1)?.pitch).toBeGreaterThan(-345);
        expect(at(1)?.pitch).toBeLessThan(-329);
        expect(at(1)?.rate).toBeCloseTo(-2.03, 0);
    });

    it("takes the 1.6 m curve at 23 m/s on its stops, up the end wall upright", () => {
        //  Measured 2026-12-03: the stops engage for 18 ticks, the hull
        //  grazes for 6, and the car leaves the curve at 14.1 m/s. A 3 m
        //  curve keeps 21.3 m/s, and the square corner stops it dead.
        const drive = settle(
            { curveRadius: 1.6, boostUnlimited: 1 },
            { at: new Vector3(-12, spawnHeight, 0), yaw: Math.PI / 2 },
        );
        drive.car.velocity.set(-23, 0, 0);
        const lengths: number[] = [];
        let onStops = 0;
        let hullTicks = 0;
        let slowest = Infinity;
        runSprung(
            drive,
            ticksIn(1.5),
            { throttle: 1, boost: true },
            ({ car }, tick) => {
                readWheelTravel(car, drive.court, lengths);
                if (
                    lengths.some(
                        (length, i) => length < (wheels[i]?.rest ?? 0) - 0.025,
                    )
                )
                    onStops++;
                if (car.isHullTouching) hullTicks++;
                if (tick > ticksIn(0.7))
                    slowest = Math.min(slowest, car.velocity.length());
            },
        );
        expect(onStops).toBeGreaterThan(10);
        expect(hullTicks).toBeLessThan(10);
        expect(slowest).toBeGreaterThan(13);
        expect(readUp(drive.car).x).toBeGreaterThan(0.95);
        expect(drive.car.isGrounded).toBe(true);
        expect(drive.position.y).toBeGreaterThan(5);
    });

    /** A sprung car settled on Rocket League's 2.56 m curves, 3 m short of
     *  where the orange end wall's or the near side wall's curve starts,
     *  driving at `speed` toward it. `toe` reads how far past that start
     *  the car's centre is. */
    const driveAtWall = (wall: "end" | "side", speed: number) => {
        const radius = 2.56;
        const start = wall === "end" ? 38 - radius : 25 - radius;
        const drive = settle(
            { curveRadius: radius, boostUnlimited: 1 },
            wall === "end"
                ? {
                      at: new Vector3(-start + 3, spawnHeight, 0),
                      yaw: Math.PI / 2,
                  }
                : {
                      at: new Vector3(-20, spawnHeight, start - 3),
                      yaw: Math.PI,
                  },
        );
        if (wall === "end") drive.car.velocity.set(-speed, 0, 0);
        else drive.car.velocity.set(0, 0, speed);
        const toe = () =>
            (wall === "end" ? -drive.position.x : drive.position.z) - start;
        return { drive, toe };
    };

    /** `approach` once read, else `speed` from the tick the car's centre
     *  comes within 1 m of the curve. */
    const readApproach = (toe: number, speed: number, approach: number) =>
        approach > 0 || toe < -1 ? approach : speed;

    it.each(["end", "side"] as const)(
        "climbs the %s wall's 2.56 m curve from 10 m/s on its wheels alone",
        (wall) => {
            //  Measured 2026-12-03: 10.8 m/s as it comes within 1 m, and
            //  the throttle takes it 21.5 m up either wall on its wheels.
            const { drive, toe } = driveAtWall(wall, 10);
            let approach = 0;
            let hullTicks = 0;
            let offWheels = 0;
            let top = 0;
            runSprung(drive, ticksIn(2.5), { throttle: 1 }, ({ car }) => {
                approach = readApproach(toe(), car.velocity.length(), approach);
                if (car.isHullTouching) hullTicks++;
                if (drive.position.y > 0.6 && !car.isGrounded) offWheels++;
                top = Math.max(top, drive.position.y);
            });
            expect(approach).toBeGreaterThan(9.5);
            expect(approach).toBeLessThan(11);
            expect(hullTicks).toBe(0);
            expect(offWheels).toBe(0);
            expect(top).toBeGreaterThan(15);
        },
    );

    it.each(["end", "side"] as const)(
        "climbs the %s wall's 2.56 m curve from 23 m/s with no boost on its wheels",
        (wall) => {
            //  Measured 2026-12-03: 22.7 m/s as it comes within 1 m, the hull
            //  grazes the curves for 8 ticks, and the car drives onto the
            //  roof for 18 ticks on either wall.
            const { drive, toe } = driveAtWall(wall, 23);
            let approach = 0;
            let hullTicks = 0;
            let offWheels = 0;
            let top = 0;
            let roofTicks = 0;
            runSprung(drive, ticksIn(2.5), { throttle: 1 }, ({ car }) => {
                approach = readApproach(toe(), car.velocity.length(), approach);
                if (car.isHullTouching) hullTicks++;
                const y = drive.position.y;
                if (y > 0.6 && y < 20 && !car.isGrounded && top < 20)
                    offWheels++;
                if (car.isGrounded && readUp(car).y < -0.95 && y > 23)
                    roofTicks++;
                top = Math.max(top, y);
            });
            expect(approach).toBeGreaterThan(22);
            expect(hullTicks).toBeLessThan(15);
            expect(offWheels).toBe(0);
            expect(roofTicks).toBeGreaterThan(5);
        },
    );

    it.each(["end", "side"] as const)(
        "rides the %s wall's 2.56 m curves at boost speed onto the roof, its wheels on the curve into it",
        (wall) => {
            //  Measured 2026-12-03: the hull grazes the curves for 10 ticks,
            //  the car leaves the foot curve at 20.3 m/s, and it holds the
            //  top edge's curve for 11 ticks and the roof for 13.
            const { drive, toe } = driveAtWall(wall, 23);
            let approach = 0;
            let hullTicks = 0;
            let roofTicks = 0;
            let upperTicks = 0;
            let upWall = 0;
            runSprung(
                drive,
                ticksIn(2.5),
                { throttle: 1, boost: true },
                ({ car }) => {
                    approach = readApproach(
                        toe(),
                        car.velocity.length(),
                        approach,
                    );
                    if (car.isHullTouching) hullTicks++;
                    if (!upWall && drive.position.y > 3)
                        upWall = car.velocity.length();
                    const y = drive.position.y;
                    if (car.isGrounded && y > 20 && y < 23) upperTicks++;
                    if (car.isGrounded && readUp(car).y < -0.95 && y > 23)
                        roofTicks++;
                },
            );
            expect(approach).toBeGreaterThan(22.5);
            expect(upWall).toBeGreaterThan(19.5);
            expect(hullTicks).toBeLessThan(15);
            expect(upperTicks).toBeGreaterThan(3);
            expect(roofTicks).toBeGreaterThan(5);
        },
    );

    it("lands a forward flip from the floor on its wheels, facing on", () => {
        const drive = settle();
        runSprung(drive, ticksIn(2.5), (tick) => ({
            jump: tick < 12 || tick === 13,
            throttle: tick === 13 ? 1 : 0,
        }));
        expect(isOnWheels(drive)).toBe(true);
        expect(readNose(drive.car).z).toBeLessThan(-0.99);
    });
});

describe("the wheel's trace", () => {
    //  A seeded walk, so a failure replays.
    let seed = 7;
    const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };

    /** The trace's length by bisection on the shell's clearance along the
     *  car's down: the first crossing, sampled every half millimetre. */
    function bisect(
        car: CarState,
        position: Vector3,
        surface: ReturnType<typeof buildArenaSurface>,
        index: number,
    ) {
        const wheel = wheels[index];
        if (!wheel) throw new Error("no wheel");
        const start = wheel.hardpoint
            .clone()
            .applyQuaternion(car.rotation)
            .add(position);
        const down = new Vector3(0, -1, 0).applyQuaternion(car.rotation);
        const reach = wheel.rest + 0.12 + wheel.radius - 0.025;
        const clearance = (t: number) =>
            measureShell(surface, start.clone().addScaledVector(down, t))
                .clearance;
        if (clearance(0) <= 0) return -1;
        const samples = Math.ceil(reach / 0.0005);
        for (let sample = 1; sample <= samples; sample++) {
            const t = Math.min(sample * 0.0005, reach);
            if (clearance(t) > 0) continue;
            let [low, high] = [(sample - 1) * 0.0005, t];
            for (let step = 0; step < 40; step++) {
                const middle = (low + high) / 2;
                if (clearance(middle) > 0) low = middle;
                else high = middle;
            }
            return (low + high) / 2;
        }
        return -1;
    }

    it("meets the 1.6 m curve within 1 mm of a bisection, over random poses", () => {
        const numbers = {
            ...readArenaNumbers(tuningDefaults),
            curveRadius: 1.6,
        };
        const surface = buildArenaSurface(numbers);
        const court = { surface, side: Side.Orange };
        const contact = { point: new Vector3(), normal: new Vector3() };
        let compared = 0;
        let grazing = 0;
        for (let pose = 0; pose < 600; pose++) {
            const car = createCarState(0);
            //  Near the end wall's foot curve, tilted any way toward it.
            car.rotation.setFromAxisAngle(
                new Vector3(
                    random() - 0.5,
                    random() - 0.5,
                    random() - 0.5,
                ).normalize(),
                random() * 2.4,
            );
            const position = new Vector3(
                -numbers.length / 2 + 0.2 + random() * 2,
                0.2 + random() * 1.8,
                (random() - 0.5) * 10,
            );
            for (let index = 0; index < wheels.length; index++) {
                const wheel = wheels[index];
                if (!wheel) continue;
                //  The hardpoints sit inside the strike box, which the
                //  hull keeps in the court.
                const hardpoint = wheel.hardpoint
                    .clone()
                    .applyQuaternion(car.rotation)
                    .add(position);
                if (measureShell(surface, hardpoint).clearance <= 0) continue;
                const expected = bisect(car, position, surface, index);
                const found = traceWheel(car, position, wheel, court, contact);
                if (expected < 0 && found < 0) continue;
                const up = new Vector3(0, 1, 0).applyQuaternion(car.rotation);
                if (found >= 0 && contact.normal.dot(up) < 0.15) grazing++;
                compared++;
                expect(found).toBeGreaterThanOrEqual(0);
                expect(Math.abs(found - expected)).toBeLessThan(0.001);
            }
        }
        expect(compared).toBeGreaterThan(150);
        expect(grazing).toBeGreaterThan(0);
    }, 20_000);

    it.each([0, Math.PI / 2, Math.PI / 5])(
        "meets an outdoor deck's top to its very edge, the first crossing along the trace, at yaw %f",
        (yaw) => {
            const numbers = readArenaNumbers(tuningDefaults);
            const deck = { min: [-48, -12, -46], max: [-32, 1, -30] } as const;
            const surface = buildOpenSurface(numbers, {
                floorAt: () => 0,
                floorTop: 0,
                boxes: [deck],
            });
            const court = { surface, side: Side.Orange };
            const contact = { point: new Vector3(), normal: new Vector3() };
            const car = createCarState(yaw);
            let onDeck = 0;
            for (let x = -34; x <= -30; x += 0.05) {
                const position = new Vector3(x, 1 + spawnHeight, -38);
                for (const wheel of wheels) {
                    const hardpoint = wheel.hardpoint
                        .clone()
                        .applyQuaternion(car.rotation)
                        .add(position);
                    const found = traceWheel(
                        car,
                        position,
                        wheel,
                        court,
                        contact,
                    );
                    if (hardpoint.x > deck.max[0]) {
                        //  Past the edge: the sand a metre lower, or nothing.
                        if (found >= 0)
                            expect(found).toBeCloseTo(hardpoint.y, 6);
                        continue;
                    }
                    onDeck++;
                    expect(found).toBeCloseTo(hardpoint.y - 1, 6);
                    expect(contact.normal.y).toBe(1);
                }
            }
            expect(onDeck).toBeGreaterThan(100);
        },
    );

    it("meets an outdoor deck's side where the trace enters it there", () => {
        const numbers = readArenaNumbers(tuningDefaults);
        const deck = { min: [-48, -12, -46], max: [-32, 1, -30] } as const;
        const surface = buildOpenSurface(numbers, {
            floorAt: () => 0,
            floorTop: 0,
            boxes: [deck],
        });
        const court = { surface, side: Side.Orange };
        const contact = { point: new Vector3(), normal: new Vector3() };
        //  On its side against the deck's face, its wheels toward it.
        const car = createCarState(0);
        car.rotation.premultiply(
            new Quaternion().setFromAxisAngle(
                new Vector3(0, 0, 1),
                -Math.PI / 2,
            ),
        );
        const up = new Vector3(0, 1, 0).applyQuaternion(car.rotation);
        expect(up.x).toBeCloseTo(1, 6);
        const position = new Vector3(-32 + spawnHeight, -4, -38);
        let met = 0;
        for (const wheel of wheels) {
            const hardpoint = wheel.hardpoint
                .clone()
                .applyQuaternion(car.rotation)
                .add(position);
            const found = traceWheel(car, position, wheel, court, contact);
            expect(found).toBeCloseTo(hardpoint.x + 32, 6);
            expect(contact.normal.x).toBe(1);
            met++;
        }
        expect(met).toBe(wheels.length);
    });

    it("meets the floor beside the net, where the net holds no wheel", () => {
        const numbers = readArenaNumbers(tuningDefaults);
        const surface = buildArenaSurface(numbers);
        const court = { surface, side: Side.Orange };
        const contact = { point: new Vector3(), normal: new Vector3() };
        const car = createCarState(-Math.PI / 2);
        //  The nose a few centimetres short of the net's face.
        const position = new Vector3(
            -numbers.netThickness / 2 - 0.55,
            spawnHeight,
            0,
        );
        for (const wheel of wheels) {
            const found = traceWheel(car, position, wheel, court, contact);
            expect(found).toBeCloseTo(wheel.hardpoint.y + spawnHeight, 6);
            expect(contact.normal.y).toBe(1);
        }
    });
});

/** A deep copy of a car's record, its vectors and rotations cloned. */
function copyCar(car: CarState): CarState {
    const copy: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(car))
        copy[key] =
            value instanceof Vector3 ||
            value instanceof Vector2 ||
            value instanceof Quaternion
                ? value.clone()
                : value;
    return copy as unknown as CarState;
}

describe("the record", () => {
    it("replays from a copy of its record at every tick to the bit", () => {
        const controls = (tick: number) => ({
            throttle: tick < 20 ? 1 : -0.5,
            steer: tick > 8 ? 1 : 0,
            jump: (tick > 12 && tick < 18) || tick === 20,
            slide: tick > 24,
            boost: tick > 4 && tick < 14,
        });
        const run = settle();
        const ticks = 30;
        const copies: {
            car: CarState;
            position: Vector3;
            seconds: number;
        }[] = [];
        for (let tick = 0; tick < ticks; tick++) {
            copies.push({
                car: copyCar(run.car),
                position: run.position.clone(),
                seconds: run.seconds,
            });
            runSprung(run, 1, controls(tick));
        }
        for (let from = 0; from < ticks; from++) {
            const copy = copies[from];
            if (!copy) continue;
            const car = copyCar(copy.car);
            const replay: SprungDrive = {
                ...run,
                car,
                position: car.centre,
                seconds: copy.seconds,
            };
            for (let tick = from; tick < ticks; tick++)
                runSprung(replay, 1, controls(tick));
            expect(JSON.stringify(replay.car)).toBe(JSON.stringify(run.car));
        }
    });

    it("replays the climb of a 2.56 m curve from a copy of its record to the bit", () => {
        //  The foot curve, the wall and the top edge's curve on the stops
        //  and the hull: from a copy every fifth tick to the end.
        const run = settle(
            { curveRadius: 2.56, boostUnlimited: 1 },
            { at: new Vector3(-12, spawnHeight, 0), yaw: Math.PI / 2 },
        );
        run.car.velocity.set(-23, 0, 0);
        const controls = { throttle: 1, boost: true };
        const ticks = 140;
        const copies = new Map<number, { car: CarState; seconds: number }>();
        for (let tick = 0; tick < ticks; tick++) {
            if (tick % 5 === 0)
                copies.set(tick, {
                    car: copyCar(run.car),
                    seconds: run.seconds,
                });
            runSprung(run, 1, controls);
        }
        expect(run.position.y).toBeGreaterThan(20);
        for (const [from, copy] of copies) {
            const car = copyCar(copy.car);
            const replay: SprungDrive = {
                ...run,
                car,
                position: car.centre,
                seconds: copy.seconds,
            };
            runSprung(replay, ticks - from, controls);
            expect(JSON.stringify(replay.car)).toBe(JSON.stringify(run.car));
        }
    });
});
