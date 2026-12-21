// @vitest-environment node
import {
    CommandStatus,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { it, runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { launchBall } from "../../src/ball/ball";
import { Vector3 } from "three";
import { expect } from "vitest";
import { readBots } from "../../src/bots/botDrivers";
import { findBotCar } from "../../src/bots/court";
import { BotRole } from "../../src/bots/roles";
import { CarTrait } from "../../src/car/car";
import {
    LessonAction,
    LessonId,
    lessonSequence,
    PracticeActivity,
    PracticePhase,
    readPracticeActivity,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import {
    boostGate,
    driveRingRadius,
    driveRings,
} from "../../src/practice/lessonPose";
import { readTuning } from "../../src/tuning/tuning";
import {
    driveInto,
    leaveOnJump,
    openLessonWorld,
    placeMoving,
    readBallAt,
    setTuningForTest,
    skipOpenFlip,
    type MadeWorld,
} from "./lessonWorld";

//  Learn to play's steps as the room runs them: controls first, then the
//  ball, each judged from the room's own car and ball.

/** The height a car's centre rides at on flat sand, near enough for a
 *  place the room judges on the ground's plane. */
const rideHeight = 0.6;

it("runs the six steps, the controls before the ball, and a point to finish on", () => {
    expect(lessonSequence).toEqual([
        LessonId.Drive,
        LessonId.Boost,
        LessonId.Flip,
        LessonId.Lift,
        LessonId.Set,
        LessonId.Smash,
    ]);
});

it("starts the drive 32 m from the net, facing it, with the ball at rest across the net", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start } = openLessonWorld(createTestWorld);
    await start(LessonId.Drive);
    made.step(2);
    expect(lesson()).toMatchObject({
        lessonId: LessonId.Drive,
        phase: PracticePhase.Running,
        beat: 0,
    });
    expect(readCar().get(TransformTrait)?.position.x).toBeCloseTo(-32, 0);
    const ball = readBallAt(made.world);
    expect(ball.position.x).toBeGreaterThan(20);
});

it("counts the drive's rings in order, and clears on the third", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start } = openLessonWorld(createTestWorld);
    await start(LessonId.Drive);
    made.step(2);
    const through = (ring: { x: number; z: number }) => {
        placeMoving(made, readCar(), {
            at: new Vector3(ring.x, rideHeight, ring.z),
            velocity: new Vector3(8, 0, 0),
        });
        made.step(2);
    };
    through(driveRings[0]);
    expect(lesson()?.beat).toBe(1);
    through(driveRings[1]);
    expect(lesson()).toMatchObject({ beat: 2, phase: PracticePhase.Running });
    through(driveRings[2]);
    expect(lesson()).toMatchObject({
        beat: 3,
        phase: PracticePhase.Result,
        outcome: RepOutcome.Clear,
        reason: RepReason.Crossed,
    });
});

it("puts a car that passes a ring by back behind it, and takes none out of turn", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start } = openLessonWorld(createTestWorld);
    await start(LessonId.Drive);
    made.step(2);
    const [, ring] = driveRings;
    placeMoving(made, readCar(), {
        at: new Vector3(ring.x, rideHeight, ring.z),
        velocity: new Vector3(8, 0, 0),
    });
    made.step(2);
    expect(lesson()).toMatchObject({
        beat: 0,
        phase: PracticePhase.Result,
        outcome: RepOutcome.Miss,
    });
});

it.for([
    { offset: driveRingRadius - 0.1, beat: 1 },
    { offset: driveRingRadius + 0.1, beat: 0 },
])(
    "takes a ring with the car's centre $offset m off the ring's: beat $beat",
    async ({ offset, beat }, { createTestWorld }) => {
        const { made, readCar, lesson, start } =
            openLessonWorld(createTestWorld);
        await start(LessonId.Drive);
        made.step(2);
        const [ring] = driveRings;
        placeMoving(made, readCar(), {
            at: new Vector3(ring.x, rideHeight, ring.z + offset),
            velocity: new Vector3(0.5, 0, 0),
        });
        made.step(2);
        expect(lesson()?.beat).toBe(beat);
    },
);

it("starts the boost straight in line with its gate", async ({
    createTestWorld,
}) => {
    const { made, readCar, start } = openLessonWorld(createTestWorld);
    await start(LessonId.Boost);
    made.step(2);
    const at = readCar().get(TransformTrait)?.position;
    expect(at?.z).toBeCloseTo(boostGate.z, 1);
    expect((at?.x ?? 0) - boostGate.x).toBeLessThan(-18);
});

it.for([
    ["beside the gate's posts", boostGate.z + boostGate.width, RepReason.None],
    ["through them with no boost", boostGate.z, RepReason.Crossed],
] as const)(
    "misses the boost on a pass %s, however fast",
    async ([, z, reason], { createTestWorld }) => {
        const { made, readCar, lesson, start } =
            openLessonWorld(createTestWorld);
        await start(LessonId.Boost);
        made.step(2);
        placeMoving(made, readCar(), {
            at: new Vector3(boostGate.x - 0.4, rideHeight, z),
            velocity: new Vector3(22, 0, 0),
        });
        made.step(8);
        expect(lesson()).toMatchObject({
            phase: PracticePhase.Result,
            outcome: RepOutcome.Miss,
            reason,
        });
    },
);

it("asks for a forward flip alone first: a jump, or a roll aside, is not it", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start } = openLessonWorld(createTestWorld);
    await start(LessonId.Flip);
    made.step(2);
    leaveOnJump(made, readCar());
    made.step(90);
    expect(readCar().get(CarTrait)?.isGrounded).toBe(true);
    expect(lesson()).toMatchObject({ beat: 0, phase: PracticePhase.Running });
    skipOpenFlip(made, readCar());
    expect(lesson()).toMatchObject({
        lessonId: LessonId.Flip,
        beat: 1,
        attempt: 1,
        phase: PracticePhase.Running,
    });
    expect(readBallAt(made.world).position.x).toBeLessThan(0);
});

it("keeps the flip on open sand done on a retry", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start, press } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Flip);
    made.step(2);
    skipOpenFlip(made, readCar());
    await press(LessonAction.Retry);
    expect(lesson()).toMatchObject({ beat: 1, attempt: 2 });
    expect(readBallAt(made.world).position.x).toBeLessThan(0);
});

it("lets the flipped ball fly until it lands, and only then clears", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start, stepToResult } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Flip);
    made.step(2);
    skipOpenFlip(made, readCar());
    driveInto(made, readCar(), { speed: 14, rise: 1, flips: 1 });
    made.step(20);
    //  The ball is in the air from the flip: no result cuts it short.
    expect(readBallAt(made.world).isHeld).toBe(false);
    expect(lesson()?.phase).toBe(PracticePhase.Running);
    stepToResult();
    expect(lesson()?.outcome).toBe(RepOutcome.Clear);
    expect(readBallAt(made.world).position.y).toBeLessThan(2);
});

it.for([LessonId.Flip, LessonId.Lift, LessonId.Set, LessonId.Smash])(
    "never times out the %s's held ball",
    //  Thirty seconds of a room's ticks, about 5 s alone on a loaded host.
    { timeout: 20_000 },
    async (lessonId, { createTestWorld }) => {
        const { made, lesson, start } = openLessonWorld(createTestWorld);
        await start(lessonId);
        made.step(30 * 60);
        expect(lesson()).toMatchObject({
            lessonId,
            phase: PracticePhase.Running,
            attempt: 1,
        });
        expect(readBallAt(made.world).isHeld).toBe(true);
    },
);

//  The fly and the smash start the car back from the held ball, where the
//  ball camera frames the car, the ball and the net
//  (test/practice/lessonFraming.test.ts).
it.for([
    [LessonId.Lift, { x: -8, y: 5.3, back: 4.8 }],
    [LessonId.Smash, { x: -1.5, y: 8, back: 9 }],
] as const)(
    "holds the %s step's ball high, with the car back from it",
    async ([lessonId, held], { createTestWorld }) => {
        const { made, readCar, start } = openLessonWorld(createTestWorld);
        await start(lessonId);
        made.step(2);
        const ball = readBallAt(made.world).position;
        expect(ball.x).toBeCloseTo(held.x, 1);
        expect(ball.y).toBeCloseTo(held.y, 1);
        expect(readCar().get(TransformTrait)?.position.x).toBeCloseTo(
            held.x - held.back,
            1,
        );
    },
);

it("clears the smash when a flip sends the ball over", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start, stepToResult } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Smash);
    made.step(2);
    driveInto(made, readCar(), {
        speed: 14,
        rise: -2,
        flips: 1,
        above: 0.6,
    });
    stepToResult();
    expect(lesson()).toMatchObject({
        outcome: RepOutcome.Clear,
        reason: RepReason.Crossed,
    });
});

it("switches to another step, and refuses a start of the step under way", async ({
    createTestWorld,
}) => {
    const { made, lesson, start, press } = openLessonWorld(createTestWorld);
    await start(LessonId.Drive);
    const activityId = readPracticeActivity(made.world).activityId;
    expect(await start(LessonId.Drive)).toMatchObject({
        status: CommandStatus.Refused,
        reason: "busy",
    });
    //  Past the commands' pace, as a player opens the menu again.
    made.step(60);
    expect(await start(LessonId.Smash)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(lesson()).toMatchObject({
        lessonId: LessonId.Smash,
        phase: PracticePhase.Running,
        attempt: 1,
    });
    expect(readPracticeActivity(made.world)).toMatchObject({
        activity: PracticeActivity.Lesson,
        activityId,
    });
    expect((await press(LessonAction.Exit)).status).toBe(
        CommandStatus.Accepted,
    );
    expect(readPracticeActivity(made.world).activity).toBe(
        PracticeActivity.Open,
    );
});

/** The partner bots on the court, Kai among them. */
function readPartners(world: World) {
    return readBots(world).filter(({ role }) => role === BotRole.Partner);
}

it("seats Kai for the set alone, right of the player's way to the ball, and sends Kai home as the lesson moves on", async ({
    createTestWorld,
}) => {
    const { made, lesson, start, press, readCar } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Set);
    made.step(10);
    const [kai] = readPartners(made.world);
    expect(readPartners(made.world)).toHaveLength(1);
    //  The player faces the net, +x, so the court's +z is the player's
    //  right. Kai waits beside the ball, 6 m from it and 50 degrees off
    //  the player's line, facing the ball.
    const ball = readBallAt(made.world).position;
    const car = readCar().get(TransformTrait)?.position;
    const kaiAt = kai && findBotCar(made.world, kai.bot)?.get(CarTrait)?.centre;
    if (!car || !kaiAt) throw new Error("No car or no Kai.");
    expect(ball.x).toBeCloseTo(-5, 1);
    expect(car.x).toBeCloseTo(-24, 1);
    const kaiAngle = (50 * Math.PI) / 180;
    expect(kaiAt.z).toBeCloseTo(6 * Math.sin(kaiAngle), 0);
    expect(kaiAt.x).toBeCloseTo(-5 - 6 * Math.cos(kaiAngle), 0);
    expect(kaiAt.x).toBeGreaterThan(car.x);
    expect((await press(LessonAction.Retry)).status).toBe(
        CommandStatus.Accepted,
    );
    made.step(3);
    expect(lesson()).toMatchObject({ lessonId: LessonId.Set, attempt: 2 });
    expect(readPartners(made.world).map(({ bot }) => bot)).toEqual([kai?.bot]);
    made.step(60);
    await press(LessonAction.Skip);
    made.step(3);
    expect(lesson()?.lessonId).toBe(LessonId.Smash);
    expect(readPartners(made.world)).toEqual([]);
});

/** Puts the ball at rest on the top of the net, as a ball the player's
 *  touch rolled there comes to stop. */
function restBallOnNet(made: MadeWorld) {
    runAuthoritativeSystemForTest(made, (step) => {
        const tuning = readTuning(step.world);
        launchBall(step, {
            position: {
                x: 0,
                y: tuning.netHeight + tuning.ballRadius + 0.02,
                z: 0,
            },
            velocity: { x: 0, y: 0, z: 0 },
        });
    });
}

it("judges a flipped ball only once it lands, at the shortest wait too", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start, stepToResult } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Flip);
    made.step(2);
    skipOpenFlip(made, readCar());
    setTuningForTest(made, { lessonNetRestSeconds: 0.5 });
    driveInto(made, readCar(), { speed: 14, rise: 1, flips: 1 });
    stepToResult();
    expect(lesson()?.outcome).toBe(RepOutcome.Clear);
    expect(readBallAt(made.world).position.y).toBeLessThan(2);
});

it.for([
    //  Its apex at the net, 0.85 m clear of the top.
    { case: "a lob whose apex is over the net", x: -0.3, y: 7 },
    //  Inside the net's band, its bottom 0.24 m over the top, falling
    //  clear of the wall as it goes.
    { case: "a low ball passing over the net", x: 1.1, y: 6.39 },
])(
    "never takes $case for a ball stopped on it",
    async ({ x, y }, { createTestWorld }) => {
        const { made, readCar, lesson, start, stepToResult } =
            openLessonWorld(createTestWorld);
        await start(LessonId.Flip);
        made.step(2);
        skipOpenFlip(made, readCar());
        setTuningForTest(made, { lessonNetRestSeconds: 0.5 });
        driveInto(made, readCar(), { speed: 14, rise: 1, flips: 1 });
        //  Past the wait from the car's last touch, a few ticks after the
        //  first.
        made.step(60);
        expect(lesson()?.phase).toBe(PracticePhase.Running);
        runAuthoritativeSystemForTest(made, (step) => {
            launchBall(step, {
                position: { x, y, z: 0 },
                velocity: { x: 2.5, y: 0, z: 0 },
            });
        });
        made.step(6);
        expect(lesson()?.phase).toBe(PracticePhase.Running);
        stepToResult();
        expect(lesson()).toMatchObject({
            outcome: RepOutcome.Clear,
            reason: RepReason.Crossed,
        });
    },
);

it("judges a ball stopped on the net the wait after the last touch, never as over", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start } = openLessonWorld(createTestWorld);
    await start(LessonId.Flip);
    made.step(2);
    skipOpenFlip(made, readCar());
    setTuningForTest(made, { lessonNetRestSeconds: 1 });
    driveInto(made, readCar(), { speed: 14, rise: 1, flips: 1 });
    made.step(48);
    //  A second touch, late in the wait, starts it again.
    driveInto(made, readCar(), { speed: 6, flips: 1 });
    made.step(2);
    restBallOnNet(made);
    made.step(30);
    expect(lesson()?.phase).toBe(PracticePhase.Running);
    made.step(36);
    expect(lesson()).toMatchObject({
        phase: PracticePhase.Result,
        outcome: RepOutcome.Clear,
        reason: RepReason.Contact,
    });
});

it("misses the smash on a bump with no flip, though it crosses the net", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start, stepToResult } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Smash);
    made.step(2);
    driveInto(made, readCar(), { speed: 16, rise: 4, flips: 0, above: -0.7 });
    stepToResult();
    expect(readBallAt(made.world).position.x).toBeGreaterThan(0);
    expect(lesson()).toMatchObject({
        outcome: RepOutcome.Miss,
        reason: RepReason.Contact,
    });
});

it("misses the smash on a flip that lands short, and says so", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start, stepToResult } =
        openLessonWorld(createTestWorld);
    //  Too low to clear the net on a hit down.
    setTuningForTest(made, { lessonSmashHeight: 4 });
    await start(LessonId.Smash);
    made.step(2);
    driveInto(made, readCar(), { speed: 4, rise: -8, flips: 1, above: 1 });
    stepToResult();
    expect(readBallAt(made.world).position.x).toBeLessThan(0);
    expect(lesson()).toMatchObject({
        outcome: RepOutcome.Miss,
        reason: RepReason.Landed,
    });
});
