// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { isInsideCourt, readArenaNumbers } from "../../src/arena/dimensions";
import { readCurveRadius } from "../../src/arena/surface";
import {
    clampToFlatHalf,
    driveTo,
    estimateDriveSeconds,
    isArrived,
    readApproachAim,
    recover,
    rollToward,
    stop,
} from "../../src/bots/driving";
import { noRoll } from "../../src/car/car";
import { readFlatFrame } from "../../src/car/drive";
import {
    pitchWithThrottle,
    restingControls,
    type CarControls,
} from "../../src/car/inputs";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";
import { placeAtRest } from "../../src/car/sprung";
import { readGroundSpeed, readTilt } from "../car/simulate";
import {
    runSprung as run,
    spawnHeight,
    startSprung,
    tickSeconds,
    ticksIn,
    type SprungDrive as Drive,
} from "../car/sprungDrive";

//  Each primitive stepped against the real car's move, the pure step the
//  room runs, on a flat floor: the inputs a primitive writes are the only
//  thing that moves the car, as a page's keys are.

/** A sprung car at rest in the middle of a half, its nose along -z. */
function startDrive(tuning: Partial<Tuning> = {}) {
    const drive = startSprung(tuning, {
        at: new Vector3(-19, spawnHeight, 0),
    });
    placeAtRest(drive.car, drive.tuning);
    return drive;
}

/** Steps the drive one tick on what `decide` writes, as a bot's room
 *  system writes its input each tick. */
function steer(
    drive: Drive,
    ticks: number,
    decide: (drive: Drive, into: CarControls) => void,
    until?: (drive: Drive) => boolean,
) {
    const controls: CarControls = { ...restingControls };
    for (let tick = 0; tick < ticks; tick++) {
        Object.assign(controls, restingControls);
        decide(drive, controls);
        run(drive, 1, pitchWithThrottle({ ...controls }));
        if (until?.(drive)) return tick + 1;
    }
    return ticks;
}

function readFacing(drive: Drive) {
    const forward = new Vector3();
    readFlatFrame(drive.car.rotation, forward, new Vector3());
    return forward;
}

describe("driving to a point", () => {
    //  Within 1 m of the point, slower than 0.5 m/s, and the nose within
    //  45 degrees of the facing asked for: the planner then plans from
    //  where the car really stands and which way it really faces, and
    //  rolls toward its target in the car's own frame.
    const arrivals = [
        { name: "straight ahead", x: 0, z: -12, faceX: 0, faceZ: -1 },
        { name: "behind it", x: 0, z: 16, faceX: 0, faceZ: 1 },
        {
            name: "to the side, facing across",
            x: 14,
            z: -6,
            faceX: 1,
            faceZ: 0,
        },
    ];
    it.each(arrivals)(
        "arrives $name, stopped and facing the way asked",
        ({ x, z, faceX, faceZ }) => {
            const drive = startDrive();
            const goal = { x: x - 19, z, faceX, faceZ };
            steer(drive, ticksIn(8), (each, into) =>
                driveTo(each.car, each.position, goal, each.tuning, into),
            );
            const { position, car } = drive;
            expect(
                Math.hypot(position.x - goal.x, position.z - goal.z),
            ).toBeLessThan(1);
            expect(readGroundSpeed(car)).toBeLessThan(0.5);
            const facing = readFacing(drive);
            const angle = Math.acos(
                Math.min(1, facing.x * faceX + facing.z * faceZ),
            );
            expect(angle).toBeLessThan(Math.PI / 4);
        },
    );

    //  The planner sends a car only where this estimate says it arrives in
    //  time, so the estimate may not be short by more than it settles in.
    it.each(
        [3, 6, 10, 15].flatMap((distance) =>
            [0, 45, 90, 135, 180]
                //  A goal this close off the side or behind the shoulder is a
                //  loop round, which the planner never sends a car on.
                .filter((off) => distance > 5 || off < 60 || off === 180)
                .map((off) => ({ distance, off })),
        ),
    )(
        "is at rest $distance m away, $off degrees off its nose, about when the estimate says",
        ({ distance, off }) => {
            const drive = startDrive();
            const angle = (off * Math.PI) / 180;
            const goal = {
                x: -19 + Math.sin(angle) * distance,
                z: -Math.cos(angle) * distance,
            };
            const ticks = steer(
                drive,
                ticksIn(5),
                (each, into) =>
                    driveTo(each.car, each.position, goal, each.tuning, into),
                (each) =>
                    readGroundSpeed(each.car) < 0.06 &&
                    isArrived(each.car, each.position, goal),
            );
            const isBacking = off === 180 && distance < 12;
            const turn = isBacking ? 0 : (1 - Math.cos(angle)) * 1.6;
            expect(
                Math.hypot(
                    drive.position.x - goal.x,
                    drive.position.z - goal.z,
                ),
            ).toBeLessThan(0.5);
            expect(ticks * tickSeconds).toBeLessThan(
                estimateDriveSeconds(distance, { turn, isBacking }) + 0.25,
            );
        },
    );

    it("closes the last gap to a set just off its shoulder", () => {
        //  A metre off, with a second to move. A car waiting for a pass
        //  could stop here, but the falling ball would miss its set dome.
        const drive = startDrive();
        const goal = { x: -19 + 0.7, z: 0.66, slack: 0.9 };
        expect(isArrived(drive.car, drive.position, goal)).toBe(false);
        steer(drive, ticksIn(1), (each, into) =>
            driveTo(each.car, each.position, goal, each.tuning, into),
        );
        const { x, z } = drive.position;
        expect(Math.hypot(x - goal.x, z - goal.z)).toBeLessThan(goal.slack);
    });

    it.each([
        { name: "a waiting spot", goal: { x: -19 + 1.2, z: 0.2 } },
        {
            name: "a set beyond reach along its line",
            goal: { x: -19 + 1.2, z: 0.2, slack: 0.9 },
        },
    ])("stops beside $name without circling it", ({ goal }) => {
        const drive = startDrive();
        steer(drive, ticksIn(2), (each, into) =>
            driveTo(each.car, each.position, goal, each.tuning, into),
        );
        expect(readGroundSpeed(drive.car)).toBe(0);
        expect(isArrived(drive.car, drive.position, goal)).toBe(true);
    });
});

describe("a wall in its way", () => {
    //  Full tilt at each wall for two thirds of a second, on the flat court
    //  and on the curved one, whose curve sends the car up the wall.
    const runs = [
        { name: "the end wall", x: -30, z: 0, yaw: 90 },
        { name: "the end wall at a slant", x: -30, z: 0, yaw: 60 },
        { name: "the side wall", x: -15, z: -18, yaw: 0 },
        { name: "a corner", x: -28, z: -15, yaw: 45 },
        { name: "the net wall", x: -8, z: 0, yaw: -90 },
    ];
    it.each(
        [0, 2.56].flatMap((curveRadius) =>
            runs.map((each) => ({ ...each, curveRadius })),
        ),
    )(
        "comes back from $name to mid-half within 5 s, with a curve of $curveRadius m",
        ({ x, z, yaw, curveRadius }) => {
            const turn = (yaw * Math.PI) / 180;
            const drive = startSprung(
                { curveRadius },
                { at: new Vector3(x, spawnHeight, z), yaw: turn },
            );
            drive.car.velocity.set(
                -Math.sin(turn) * 18,
                0,
                -Math.cos(turn) * 18,
            );
            run(drive, 40, { throttle: 1, pitch: 1 });
            const goal = { x: -15, z: 0 };
            const ticks = steer(
                drive,
                ticksIn(8),
                (each, into) => {
                    if (!each.car.isGrounded)
                        recover(each.car, each.tuning, into);
                    else
                        driveTo(
                            each.car,
                            each.position,
                            goal,
                            each.tuning,
                            into,
                        );
                },
                (each) =>
                    Math.hypot(each.position.x - goal.x, each.position.z) < 1,
            );
            expect(ticks * tickSeconds).toBeLessThan(5);
        },
    );
});

describe("stopping", () => {
    it("brings a car at full boost to rest within a second", () => {
        // The braking check needs a full second of boost to reach 15 m/s.
        const drive = startDrive({ boostSeconds: 5 });
        run(drive, ticksIn(1), { boost: true, throttle: 1 });
        expect(readGroundSpeed(drive.car)).toBeGreaterThan(15);
        steer(drive, ticksIn(1), (each, into) =>
            stop(each.car, each.tuning, into),
        );
        //  At rest, not rocking about it on the brake: a kept move starts
        //  from a still car.
        expect(readGroundSpeed(drive.car)).toBe(0);
    });
});

describe("the roll", () => {
    it("rolls toward a world direction from the car's own frame", () => {
        const drive = startDrive();
        run(drive, ticksIn(0.25), { jump: true });
        run(drive, 1, {});
        //  The car faces -z: a roll toward +x is to its right.
        const into: CarControls = { ...restingControls };
        rollToward(drive.car, { x: 1, z: 0 }, drive.tuning, into);
        expect(into.jump).toBe(true);
        run(drive, 1, { ...into });
        expect(drive.car.rollWorldDirection.x).toBeCloseTo(1, 5);
        expect(drive.car.rollWorldDirection.z).toBeCloseTo(0, 5);
    });

    it("rolls a direction between the keys, as a stick holds it", () => {
        const drive = startDrive();
        run(drive, ticksIn(0.25), { jump: true });
        run(drive, 1, {});
        const into: CarControls = { ...restingControls };
        //  Ten degrees right of the nose.
        rollToward(
            drive.car,
            { x: Math.sin(0.17), z: -Math.cos(0.17) },
            drive.tuning,
            into,
        );
        run(drive, 1, { ...into });
        //  On the stream's grid of 0.0001, as the record settles it.
        expect(drive.car.rollWorldDirection.x).toBeCloseTo(Math.sin(0.17), 4);
        expect(drive.car.rollWorldDirection.z).toBeCloseTo(-Math.cos(0.17), 4);
    });

    it("presses no roll where the keys fall under the dead zone", () => {
        const drive = startDrive({ rollDirectionThreshold: 1.25 });
        run(drive, ticksIn(0.25), { jump: true });
        run(drive, 1, {});
        const into: CarControls = { ...restingControls };
        expect(rollToward(drive.car, { x: 1, z: 0 }, drive.tuning, into)).toBe(
            false,
        );
        expect(into.jump).toBe(false);
        expect(rollToward(drive.car, { x: 1, z: -1 }, drive.tuning, into)).toBe(
            true,
        );
    });

    it("presses a roll the car takes though one part falls under the cut", () => {
        const drive = startDrive({
            rollDirectionThreshold: 1.25,
            rollDirectionCut: 0.5,
        });
        run(drive, ticksIn(0.25), { jump: true });
        run(drive, 1, {});
        const into: CarControls = { ...restingControls };
        //  The keys add to 1.3, a roll, and the car drops the 0.3 from its
        //  kick itself.
        expect(
            rollToward(drive.car, { x: 0.3, z: -1 }, drive.tuning, into),
        ).toBe(true);
        run(drive, 1, { ...into });
        expect(drive.car.rollStartSeconds).not.toBe(noRoll);
        expect(drive.car.velocity.x).toBeCloseTo(0, 5);
        expect(-drive.car.velocity.z).toBeGreaterThan(4.5);
    });
});

describe("recovering", () => {
    it("comes down from a roll level and on its wheels", () => {
        const drive = startDrive();
        run(drive, ticksIn(0.2), { jump: true });
        run(drive, 6, {});
        run(drive, 1, { jump: true, steer: 1 });
        steer(drive, ticksIn(3), (each, into) =>
            recover(each.car, each.tuning, into),
        );
        expect(drive.car.isGrounded).toBe(true);
        expect(readTilt(drive.car)).toBeLessThan(0.05);
    });

    it.each([
        { name: "its roof", roll: Math.PI, height: 0.7 },
        { name: "its left side", roll: Math.PI / 2, height: 0.8 },
        { name: "its right side", roll: -Math.PI / 2, height: 0.8 },
        { name: "a fall on its roof", roll: Math.PI * 0.9, height: 4 },
    ])("gets back on its wheels from $name", ({ roll, height }) => {
        const drive = startSprung(
            {},
            {
                at: new Vector3(-19, height, 0),
                rotation: new Quaternion().setFromAxisAngle(
                    new Vector3(0, 0, 1),
                    roll,
                ),
            },
        );
        drive.car.isGrounded = false;
        const ticks = steer(
            drive,
            ticksIn(6),
            (each, into) => recover(each.car, each.tuning, into),
            (each) => each.car.isGrounded && readTilt(each.car) < 0.1,
        );
        expect(ticks * tickSeconds).toBeLessThan(4);
    });
});

describe("backing up", () => {
    it("backs straight onto a goal behind a car already facing its way", () => {
        const drive = startDrive();
        //  The car faces -z; the goal is 6 m behind it and a metre aside.
        const ticks = steer(
            drive,
            ticksIn(4),
            (each, into) =>
                driveTo(
                    each.car,
                    each.position,
                    { x: -18, z: 6, faceX: 0, faceZ: -1 },
                    each.tuning,
                    into,
                ),
            (each) =>
                Math.hypot(each.position.x + 18, each.position.z - 6) < 1 &&
                readGroundSpeed(each.car) < 0.5,
        );
        expect(ticks * tickSeconds).toBeLessThan(2.5);
        expect(readFacing(drive).z).toBeLessThan(-0.9);
    });
});

it("aims an approach into a curved court's corner on the flat floor, off the corner cut's curve", () => {
    const tuning = { ...tuningDefaults, curveRadius: 2.5 };
    const arena = readArenaNumbers(tuning);
    const root = Math.SQRT1_2;
    for (const [sx, sz] of [
        [1, 1],
        [-1, -1],
        [1, -1],
        [-1, 1],
    ] as const) {
        //  A legal stand by the corner, come at from along the end wall
        //  with the nose toward the court's middle: the lead behind it
        //  points into the corner cut.
        const goal = {
            x: sx * 23,
            z: sz * 13.5,
            faceX: -sx * root,
            faceZ: -sz * root,
        };
        expect(isInsideCourt(arena, goal.x, goal.z, 1)).toBe(true);
        const aim = readApproachAim(goal, 7.4, tuning);
        expect(isInsideCourt(arena, aim.x, aim.z, 1.5 - 1e-9)).toBe(true);
    }
});

it("aims an approach on a small curved court's flat floor where two corner cuts meet, on the axis and beside it", () => {
    //  32 by 30 m with 14 m cuts: the 6 m curve clamps to about 4.6 m, and
    //  the cuts' curves meet on the middle line.
    const tuning = {
        ...tuningDefaults,
        arenaLength: 32,
        arenaWidth: 30,
        cornerCut: 14,
        curveRadius: 6,
    };
    const arena = readArenaNumbers(tuning);
    for (const sx of [1, -1])
        for (const z of [0, 0.3, -0.3]) {
            const goal = { x: sx * 7.5, z, faceX: -sx, faceZ: 0 };
            expect(isInsideCourt(arena, goal.x, goal.z, 1)).toBe(true);
            const aim = readApproachAim(goal, 7.4, tuning);
            expect(isInsideCourt(arena, aim.x, aim.z, 1.5 - 1e-9)).toBe(true);
        }
});

it("holds a small curved court's stand on its own half where the net's clearance meets a corner cut", () => {
    //  32 by 30 m with 14 m cuts and a 6 m curve: near the net the flat
    //  floor narrows to the cuts' join, so the nearest floor point to a
    //  spot by the side wall lies across the net's clearance.
    const arena = readArenaNumbers({
        ...tuningDefaults,
        arenaLength: 32,
        arenaWidth: 30,
        cornerCut: 14,
        curveRadius: 6,
    });
    //  The nearest legal point is where the net's clearance line meets the
    //  cut's inset line, |x| + |z| = 16 + 15 - 14 - inset·√2.
    const inset = 1.2 + readCurveRadius(arena);
    const cornerZ = 17 - inset * Math.SQRT2 - 1.2;
    for (const sign of [1, -1] as const)
        for (const z of [12, -12]) {
            const held = clampToFlatHalf(0, z, sign, 1.2, arena);
            expect(sign * held.x).toBeGreaterThanOrEqual(1.2 - 1e-9);
            expect(isInsideCourt(arena, held.x, held.z, 1.2 - 1e-9)).toBe(true);
            expect(held.x).toBeCloseTo(sign * 1.2, 6);
            expect(held.z).toBeCloseTo(Math.sign(z) * cornerZ, 6);
        }
});
