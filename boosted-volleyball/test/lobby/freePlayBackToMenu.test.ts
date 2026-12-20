// @vitest-environment node
import {
    CommandStatus,
    isInputIgnored,
    readControlled,
    readTrait,
    sendCommand,
    TransformTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- room test runs a real room
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import {
    CourtSwitch,
    readEntityCourt,
    runInCourt,
    setCourtSwitch,
    sharedCourt,
} from "../../src/arena/courts";
import { findBall, launchBall, readBallHold } from "../../src/ball/ball";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    LobbyView,
    readMenuSpot,
} from "../../src/lobby/lobby";
import {
    LessonId,
    LessonTrait,
    PracticePhase,
    readActivityStamp,
} from "../../src/practice/activity";
import { DrillKind, drills } from "../../src/practice/drills";
import { Court } from "../../src/scenes/Court";
import { readAppliedTuning } from "../../src/tuning/tuning";

const link = { latencyMilliseconds: 60, jitterMilliseconds: 10 };
let room: TestRoom | undefined;

afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("holds the incoming ball before it reaches the car parked on Home", async () => {
    room = await startTestRoom({ game, scene: Court, seed: 1 });
    const started = room;
    const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
    await started.play(0.5);

    // Enter Practice -> Free Play.
    const enter = await started.playUntil(
        sendCommand(ada.world, lobbies.commands.practice, {}),
    );
    expect(enter.status).toBe(CommandStatus.Accepted);
    const startFree = await started.playUntil(
        sendCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.FreePlay,
            ...readActivityStamp(ada.world),
        }),
    );
    expect(startFree.status).toBe(CommandStatus.Accepted);

    const tuning = readAppliedTuning(started.world);
    const menuSpot = readMenuSpot(tuning, 0, 1);

    // Leave enough flight time for the round trip to finish before the hit.
    await started.runAuthoritativeSystem((step) => {
        runInCourt(step.world, sharedCourt, () => {
            launchBall(step, {
                position: { x: menuSpot.x + 9, y: 1.55, z: menuSpot.z },
                velocity: { x: -24, y: 0, z: 0 },
            });
        });
    });

    const back = await started.playUntil(
        sendCommand(ada.world, lobbies.commands.backToMenu, {}),
    );
    expect(back.status).toBe(CommandStatus.Accepted);
    await started.play(0.6);

    const lobby = findLobby(started.world);
    expect(lobby ? readTrait(lobby, LobbyTrait)?.view : undefined).toBe(
        LobbyView.Menu,
    );

    // Ball must be held at the Free Play hold spot, not flying or bouncing.
    const expectedBall = readBallHold(tuning);
    const ball = runInCourt(started.world, sharedCourt, () =>
        findBall(started.world),
    );
    const ballPos = ball
        ? readTrait(ball, TransformTrait)?.position
        : undefined;
    expect(ballPos).toBeDefined();
    expect.soft(ballPos!.x).toBeCloseTo(expectedBall.x, 1);
    expect.soft(ballPos!.y).toBeCloseTo(expectedBall.y, 1);
    expect.soft(ballPos!.z).toBeCloseTo(expectedBall.z, 1);

    const [car] = readControlled(started.world, ada.player, CarTrait);
    const carPos = car ? readTrait(car, TransformTrait)?.position : undefined;
    expect(carPos).toBeDefined();
    expect(carPos!.x).toBeCloseTo(menuSpot.x, 2);
    expect(carPos!.z).toBeCloseTo(menuSpot.z, 2);
}, 120_000);

it("puts a Serve back on its tee when Practice reopens from Home", async () => {
    room = await startTestRoom({ game, scene: Court, seed: 1 });
    const started = room;
    const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
    await started.play(0.5);
    const enter = () =>
        started.playUntil(
            sendCommand(ada.world, lobbies.commands.practice, {}),
        );
    const readSpot = () =>
        runInCourt(started.world, sharedCourt, () => {
            const ball = findBall(started.world);
            if (!ball) throw new Error("The shared court has no ball.");
            return readTrait(ball, TransformTrait)!.position.clone();
        });
    expect((await enter()).status).toBe(CommandStatus.Accepted);
    const serve = await started.playUntil(
        sendCommand(ada.world, drills.commands.startDrill, {
            drill: DrillKind.Serve,
            ...readActivityStamp(ada.world),
        }),
    );
    expect(serve.status).toBe(CommandStatus.Accepted);
    const tee = readSpot();
    const back = await started.playUntil(
        sendCommand(ada.world, lobbies.commands.backToMenu, {}),
    );
    expect(back.status).toBe(CommandStatus.Accepted);
    expect(readSpot().distanceTo(tee)).toBeGreaterThan(1);
    expect((await enter()).status).toBe(CommandStatus.Accepted);
    expect(readSpot().distanceTo(tee)).toBeLessThan(0.01);
}, 120_000);

it("leaves a party member playing on their own practice court unaffected when the leader returns to Home", async () => {
    room = await startTestRoom({ game, scene: () => null, seed: 1 });
    const started = room;
    const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
    await started.play(0.5);
    const bo = await started.joinPage({ name: "Bo", link, seed: 2 });
    await started.play(0.5);

    // Enable private lesson courts for party members, as lessonCourts.test.ts does.
    await started.runAuthoritativeSystem((step) => {
        setCourtSwitch(step, { which: CourtSwitch.Lesson, isOn: true });
    });
    await started.play(0.1);

    // Leader Ada opens Practice so party members can practice.
    const enter = await started.playUntil(
        sendCommand(ada.world, lobbies.commands.practice, {}),
    );
    expect(enter.status).toBe(CommandStatus.Accepted);
    await started.play(0.25);

    // Bo starts their own lesson on a separate private practice court.
    const startLesson = await started.playUntil(
        sendCommand(bo.world, drills.commands.startLesson, {
            lessonId: LessonId.Drive,
            ...readActivityStamp(bo.world),
        }),
    );
    expect(startLesson.status).toBe(CommandStatus.Accepted);
    await started.play(0.25);

    const boCourt = readEntityCourt(bo.player);
    expect(boCourt).not.toBe(sharedCourt);
    expect(isInputIgnored(bo.player)).toBe(false);

    // Launch Bo's private-court ball away from readBallHold to verify Ada's backToMenu
    // only holds sharedCourt's ball and never resets Bo's private court ball.
    await started.runAuthoritativeSystem((step) => {
        runInCourt(step.world, boCourt, () => {
            launchBall(step, {
                position: { x: 4, y: 3, z: 2 },
                velocity: { x: 8, y: 2, z: 0 },
            });
        });
    });

    // Leader Ada returns to Home via backToMenu while Bo stays on their private court.
    const back = await started.playUntil(
        sendCommand(ada.world, lobbies.commands.backToMenu, {}),
    );
    expect(back.status).toBe(CommandStatus.Accepted);
    await started.play(0.25);

    // Shared court is cleanly back on Menu with Ada parked.
    const lobby = findLobby(started.world);
    expect(lobby ? readTrait(lobby, LobbyTrait)?.view : undefined).toBe(
        LobbyView.Menu,
    );
    expect(isInputIgnored(ada.player)).toBe(true);

    // Bo's private court is completely unaffected: still playing, input live,
    // lesson still running, and Bo's ball is NOT snapped to readBallHold.
    expect(readEntityCourt(bo.player)).toBe(boCourt);
    expect(isInputIgnored(bo.player)).toBe(false);
    const boLesson = runInCourt(started.world, boCourt, () =>
        started.world.queryFirst(LessonTrait)?.get(LessonTrait),
    );
    expect(boLesson?.phase).toBe(PracticePhase.Running);
    const boBallAfter = runInCourt(started.world, boCourt, () => {
        const ball = findBall(started.world);
        return ball
            ? readTrait(ball, TransformTrait)?.position.clone()
            : undefined;
    });
    expect(boBallAfter).toBeDefined();
    expect(boBallAfter!.x).toBeGreaterThan(4.5);
}, 120_000);
