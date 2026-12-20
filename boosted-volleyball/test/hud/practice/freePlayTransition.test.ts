// @vitest-environment node
import {
    CommandStatus,
    isInputIgnored,
    readControlled,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- room test runs a real room
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import {
    isOnPrivateCourt,
    readEntityCourt,
    runInCourt,
    sharedCourt,
} from "../../../src/arena/courts";
import { findBall, readBallHold } from "../../../src/ball/ball";
import { CarTrait } from "../../../src/car/car";
import { Court } from "../../../src/scenes/Court";
import { game } from "../../../src/game";
import { TileExtra } from "../../../src/hud/practice/tileKind";
import { sendTrainingPick } from "../../../src/hud/practice/trainingPick";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    LobbyView,
} from "../../../src/lobby/lobby";
import { sendLeavePrivateCourt } from "../../../src/practice/courtSender";
import { isLobbyHome } from "../../../src/views/camera/lobbyCamera";
import {
    CourseAction,
    LessonAction,
    PracticeActivity,
    readPracticeActivity,
    readActivityStamp,
} from "../../../src/practice/activity";
import {
    DrillKind,
    DrillRefusal,
    drills,
    DrillTrait,
    readDrill,
} from "../../../src/practice/drills";
import { readAppliedTuning } from "../../../src/tuning/tuning";
import {
    createPlacementWatch,
    Placement,
    takePlacement,
} from "../../../src/views/camera/cameraPlacement";
import { createCarEyeHold } from "../../../src/views/camera/carEye";
import { createChaseHeadingHold } from "../../../src/views/camera/chaseHeading";
import { createChasePitch } from "../../../src/views/camera/chasePitch";
import { resetChaseRig } from "../../../src/views/camera/chaseReset";
import {
    createSwivel,
    turnMouseLook,
} from "../../../src/views/camera/stickLook";

const link = { latencyMilliseconds: 60, jitterMilliseconds: 10 };
let room: TestRoom | undefined;

afterEach(async () => {
    await room?.close();
    room = undefined;
});

describe("atomic same-step Free Play and drill entry from Home", () => {
    it.each(["before", "with", "after"] as const)(
        "keeps Home open when a retry arrives %s Leave",
        async (arrival) => {
            room = await startTestRoom({ game, scene: () => null, seed: 1 });
            const started = room;
            const ada = await started.joinPage({
                name: "Ada",
                link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
                seed: 1,
            });
            await started.play(0.4);
            const start = () => sendTrainingPick(ada.world, DrillKind.Serve);
            const readSetup = () => {
                const [car] = readControlled(
                    started.world,
                    ada.player,
                    CarTrait,
                );
                const ball = runInCourt(
                    started.world,
                    readEntityCourt(ada.player),
                    () => findBall(started.world),
                );
                if (!car || !ball) throw new Error("Missing Serve setup");
                return [car, ball].map((entity) => {
                    const position = readTrait(
                        entity,
                        TransformTrait,
                    )?.position;
                    if (!position) throw new Error("Missing court position");
                    return [position.x, position.z];
                });
            };
            expect((await started.playUntil(start())).status).toBe(
                CommandStatus.Accepted,
            );
            await started.play(0.2);
            const setup = readSetup();
            const stamp = readActivityStamp(ada.world);
            const retry = () =>
                sendCommand(ada.world, drills.commands.startDrill, {
                    ...stamp,
                    drill: DrillKind.Serve,
                });
            const first = arrival === "before" ? retry() : null;
            const leave = sendLeavePrivateCourt(ada.world);
            // Both are now court commands, processed in send order.
            const early = arrival === "with" ? retry() : null;
            await started.play(0.2);
            expect((await leave).status).toBe(CommandStatus.Accepted);
            expect(isLobbyHome(ada.world)).toBe(true);
            const answer = first ?? early ?? retry();
            await started.play(0.2);
            if (first)
                expect((await answer).status).toBe(CommandStatus.Accepted);
            else
                expect(await answer).toMatchObject({
                    status: CommandStatus.Refused,
                    reason: DrillRefusal.StaleActivity,
                });
            for (const world of [started.world, ada.world])
                expect(findLobby(world)?.get(LobbyTrait)?.view).toBe(
                    LobbyView.Menu,
                );
            const parked = readSetup();
            expect(parked[0]).not.toEqual(setup[0]);
            expect(parked[1]).not.toEqual(setup[1]);
            expect((await started.playUntil(start())).status).toBe(
                CommandStatus.Accepted,
            );
            await started.play(0.2);
            expect(readSetup()).toEqual(setup);
        },
        60_000,
    );

    it("opens Free Play on the first frame for the leader alone", async () => {
        room = await startTestRoom({
            game,
            scene: () => null,
            seed: 1,
        });
        const started = room;
        const ada = await started.joinPage({
            name: "Ada",
            link,
            seed: 1,
        });
        await started.play(0.4);
        const bo = await started.joinPage({
            name: "Bo",
            link,
            seed: 2,
        });
        await started.play(0.4);

        // Seed an earlier drill kind on sharedCourt while on Home to prove
        // neither player ever sees the stale drill after entering Free Play.
        await started.runAuthoritativeSystem((step) => {
            runInCourt(step.world, sharedCourt, () => {
                const record = step.world.queryFirst(DrillTrait);
                if (record)
                    setTrait(step, record, DrillTrait, {
                        drill: DrillKind.Smash,
                    });
            });
        });
        await started.play(0.2);

        for (const page of [ada, bo])
            expect(readDrill(page.world).drill).toBe(DrillKind.Smash);
        const answer = sendTrainingPick(ada.world, DrillKind.FreePlay);
        // The first frame of Practice can arrive before the command
        // answer. Inspect both pages while the pick is in flight.
        await started.playUntil(
            () => {
                expect(isLobbyHome(bo.world)).toBe(true);
                expect(readDrill(bo.world).drill).toBe(DrillKind.Smash);
                if (!isOnPrivateCourt(ada.world)) return false;
                expect(readDrill(ada.world).drill).toBe(DrillKind.FreePlay);
                return true;
            },
            { maxSeconds: 1 },
        );
        expect((await started.playUntil(answer)).status).toBe(
            CommandStatus.Accepted,
        );
        expect(isLobbyHome(ada.world)).toBe(false);
        expect(isLobbyHome(bo.world)).toBe(true);
        expect(isInputIgnored(ada.player)).toBe(false);
        expect(isInputIgnored(bo.player)).toBe(true);

        const expectedBall = readBallHold(readAppliedTuning(started.world));
        const ball = runInCourt(
            started.world,
            readEntityCourt(ada.player),
            () => findBall(started.world),
        );
        const ballPos = ball
            ? readTrait(ball, TransformTrait)?.position
            : undefined;
        expect(ballPos).toBeDefined();
        expect(ballPos?.x).toBeCloseTo(expectedBall.x, 1);
        expect(ballPos?.y).toBeCloseTo(expectedBall.y, 1);
        expect(ballPos?.z).toBeCloseTo(expectedBall.z, 1);
    }, 120_000);

    it("lets both members practice independently until private setup takes the party", async () => {
        room = await startTestRoom({
            game,
            scene: Court,
            seed: 1,
        });
        const started = room;
        const ada = await started.joinPage({
            name: "Ada",
            link,
            seed: 1,
        });
        await started.play(0.4);
        const bo = await started.joinPage({
            name: "Bo",
            link,
            seed: 2,
        });
        await started.play(0.4);

        expect(
            (
                await started.playUntil(
                    sendTrainingPick(bo.world, DrillKind.FreePlay),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
        await started.play(0.2);
        expect(isLobbyHome(ada.world)).toBe(true);
        expect(isLobbyHome(bo.world)).toBe(false);
        expect(
            (
                await started.playUntil(
                    sendTrainingPick(ada.world, DrillKind.Dig),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
        await started.play(0.2);
        expect(readEntityCourt(ada.player)).not.toBe(
            readEntityCourt(bo.player),
        );
        expect(readDrill(ada.world).drill).toBe(DrillKind.Dig);
        expect(readDrill(bo.world).drill).toBe(DrillKind.FreePlay);
        expect(isInputIgnored(ada.player)).toBe(false);
        expect(isInputIgnored(bo.player)).toBe(false);
        expect(
            (await started.playUntil(sendLeavePrivateCourt(ada.world))).status,
        ).toBe(CommandStatus.Accepted);
        await started.play(0.2);
        expect(isLobbyHome(ada.world)).toBe(true);
        expect(isOnPrivateCourt(bo.world)).toBe(true);
        expect(isInputIgnored(bo.player)).toBe(false);

        // Entering PrivateSetup blocks startDrill with Busy without intruding.
        const setup = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.openPrivateMatchSetup, {}),
        );
        expect(setup.status).toBe(CommandStatus.Accepted);
        await started.play(0.15);
        expect(isOnPrivateCourt(bo.world)).toBe(false);
        const duringSetup = await started.playUntil(
            sendCommand(ada.world, drills.commands.startDrill, {
                ...readActivityStamp(ada.world),
                drill: DrillKind.FreePlay,
            }),
        );
        expect(duringSetup).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.Busy,
        });
        expect(findLobby(started.world)?.get(LobbyTrait)?.view).toBe(
            LobbyView.PrivateSetup,
        );
    }, 120_000);

    it("keeps a lesson running when a friend joins and opens the flight course", async () => {
        room = await startTestRoom({ game, scene: () => null, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(0.4);
        expect(
            (
                await started.playUntil(
                    sendTrainingPick(ada.world, TileExtra.Learn),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
        await started.play(0.3);
        const lesson = { ...readPracticeActivity(ada.world) };
        expect(lesson.activity).toBe(PracticeActivity.Lesson);
        const bo = await started.joinPage({ name: "Bo", link, seed: 2 });
        await started.play(0.4);
        expect(isLobbyHome(bo.world)).toBe(true);
        expect(isLobbyHome(ada.world)).toBe(false);
        expect(
            (
                await started.playUntil(
                    sendTrainingPick(bo.world, TileExtra.Course),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
        await started.play(0.3);
        expect(readPracticeActivity(ada.world)).toMatchObject({
            activity: PracticeActivity.Lesson,
            activityId: lesson.activityId,
        });
        expect(readPracticeActivity(bo.world).activity).toBe(
            PracticeActivity.FlightCourse,
        );
        const exitLesson = sendCommand(
            ada.world,
            drills.commands.lessonAction,
            {
                ...readActivityStamp(ada.world),
                expectedEpoch: readPracticeActivity(ada.world).repEpoch,
                action: LessonAction.Exit,
            },
        );
        expect((await started.playUntil(exitLesson)).status).toBe(
            CommandStatus.Accepted,
        );
        await started.play(0.3);
        expect(isLobbyHome(ada.world)).toBe(true);
        expect(readPracticeActivity(bo.world).activity).toBe(
            PracticeActivity.FlightCourse,
        );
        const exitCourse = sendCommand(bo.world, drills.commands.courseAction, {
            ...readActivityStamp(bo.world),
            expectedEpoch: readPracticeActivity(bo.world).repEpoch,
            action: CourseAction.Exit,
        });
        expect((await started.playUntil(exitCourse)).status).toBe(
            CommandStatus.Accepted,
        );
        await started.play(0.3);
        expect(isLobbyHome(bo.world)).toBe(true);
        expect(isLobbyHome(ada.world)).toBe(true);
    }, 120_000);

    it("handles repeated solo switches between Home, Smash, and Free Play cleanly", async () => {
        room = await startTestRoom({
            game,
            scene: () => null,
            seed: 1,
        });
        const started = room;
        const ada = await started.joinPage({
            name: "Ada",
            link,
            seed: 1,
        });
        await started.play(0.4);

        // Solo leader enters Smash directly from Home.
        const smash = await started.playUntil(
            sendCommand(ada.world, drills.commands.startDrill, {
                ...readActivityStamp(ada.world),
                drill: DrillKind.Smash,
            }),
        );
        expect(smash.status).toBe(CommandStatus.Accepted);
        await started.play(0.2);
        expect(isOnPrivateCourt(ada.world)).toBe(true);
        expect(readDrill(ada.world).drill).toBe(DrillKind.Smash);

        // Return Home, then enter Free Play directly from Home twice.
        for (let visit = 0; visit < 2; visit++) {
            const back = await started.playUntil(
                sendLeavePrivateCourt(ada.world),
            );
            expect(back.status).toBe(CommandStatus.Accepted);
            await started.play(0.2);
            expect(findLobby(ada.world)?.get(LobbyTrait)?.view).toBe(
                LobbyView.Menu,
            );

            const freePlay = sendTrainingPick(ada.world, DrillKind.FreePlay);
            await started.playUntil(() => isOnPrivateCourt(ada.world), {
                maxSeconds: 1,
            });
            expect(readDrill(ada.world).drill).toBe(DrillKind.FreePlay);
            expect((await started.playUntil(freePlay)).status).toBe(
                CommandStatus.Accepted,
            );
            await started.play(0.2);
            expect(isOnPrivateCourt(ada.world)).toBe(true);
            expect(readDrill(ada.world).drill).toBe(DrillKind.FreePlay);
        }
    }, 120_000);
});

describe("CarCamera chase reset helper (resetChaseRig)", () => {
    it("clears stale prior-round sky ball placement while keeping the held middle-button look object alive", () => {
        const car = { id: 1 } as never;
        const ball = { id: 2 } as never;
        const skyBallPos = new Vector3(0, 14, 0);
        const freePlayBallPos = new Vector3(-6, 1.5, 0);

        const lookRef = { current: createSwivel() };
        const listenerCapturedLook = lookRef.current;
        turnMouseLook(listenerCapturedLook, { x: 80, y: -30 }, false);
        expect(lookRef.current.yaw).not.toBe(0);

        const watchRef = { current: createPlacementWatch() };
        takePlacement(watchRef.current, {
            car: { entity: car, teleports: 1 },
            ball: {
                entity: ball,
                drawnAt: skyBallPos,
                placedAtSeconds: [10],
                drawnAtSeconds: 10.5,
            },
            isBallCam: true,
            stepSeconds: 1 / 60,
        });
        expect(watchRef.current.ballStands).toEqual(skyBallPos);

        const refs = {
            follow: { current: { eased: 0.15 } },
            hold: { current: createCarEyeHold() },
            aim: { current: new Vector3(1, 0, 0) },
            pitch: { current: createChasePitch() },
            heading: { current: createChaseHeadingHold() },
            watch: watchRef,
            blend: { current: 0.4 },
            look: lookRef,
        };

        resetChaseRig(refs, true);

        // Stale sky ball watch is cleared so an in-between cut frame cannot
        // aim at the previous round's sky ball.
        const freshResult = takePlacement(refs.watch.current, {
            car: { entity: car, teleports: 2 },
            ball: {
                entity: ball,
                drawnAt: freePlayBallPos,
                placedAtSeconds: [12],
                drawnAtSeconds: 12 - 1 / 120,
            },
            isBallCam: true,
            stepSeconds: 1 / 60,
        });
        expect(freshResult).toBe(Placement.Car);
        expect(refs.watch.current.isBallBetween).toBe(false);
        expect(refs.watch.current.ballStands).toEqual(freePlayBallPos);
        expect(refs.blend.current).toBe(1);
        expect(refs.follow.current.eased).toBeNull();
        expect(refs.aim.current).toBeNull();

        // Held middle-button mouse look listener retains the exact same Swivel
        // reference, zeroed in place and still responsive to pointermove.
        expect(refs.look.current).toBe(listenerCapturedLook);
        expect(refs.look.current.yaw).toBe(0);
        expect(refs.look.current.pitch).toBe(0);
        turnMouseLook(listenerCapturedLook, { x: 60, y: 15 }, false);
        expect(refs.look.current.yaw).not.toBe(0);
    });
});
