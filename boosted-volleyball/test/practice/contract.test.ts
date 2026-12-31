// @vitest-environment node
import {
    CommandStatus,
    FlightTrait,
    sendCommand,
    TransformTrait,
    readFlight,
    readGameSeconds,
    readTrait,
    definePlugin,
    defineSystem,
    Phase,
    readEvents,
    readControlled,
    readPlayerId,
    type Entity,
    setTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    test as engineIt,
} from "@spawnite/engine/testing";
import { room as roomDescriptor } from "../../src/room";
import { readActivityStamp } from "../../src/practice/activity";
import { Vector3 } from "three";
import { placeCar as placeContactCar } from "../ball/hitRoom";
import { afterEach, expect, it } from "vitest";
import { setPracticeTuning, startPracticeRoom } from "./practiceRoom";
import { game } from "../../src/game";
import { CarTrait, resetCar } from "../../src/car/car";
import { Onboarding, PracticeProgressTrait } from "../../src/practice/progress";
import { botDrivers } from "../../src/bots/botDrivers";
import { LitBallStrength } from "../../src/practice/litBall";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    LobbyView,
} from "../../src/lobby/lobby";
import { findMatchEntity, MatchPhase, MatchTrait } from "../../src/rules/match";
import { startMatch } from "../../src/rules/rally";
import { rallies } from "../../src/rules/rallies";
import {
    TuningTrait,
    findTuningEntity,
    readAppliedTuning,
} from "../../src/tuning/tuning";
import { balls } from "../../src/ball/balls";
import { BallHitEvent } from "../../src/ball/hits";
import { beginPracticeBallFeed } from "../../src/practice/activityRoom";
import { Side } from "../../src/rules/sides";
import { readTouchPlace } from "../../src/ball/accepted";
import {
    findBall,
    holdBall,
    launchBall,
    readBallHold,
} from "../../src/ball/ball";
import {
    drills,
    DrillKind,
    DrillTrait,
    resolveLessonRep,
    resolveDrillRep,
    beginFlightCourseRun,
    resolveFlightCourse,
} from "../../src/practice/drills";
import {
    PracticeActivity,
    CourseId,
    CourseAction,
    LessonAction,
    PracticeBallKind,
    LessonId,
    lessonSequence,
    LessonTrait,
    FlightCourseTrait,
    PracticeRepResolvedEvent,
    PracticeSessionTrait,
    PracticePhase,
    RepOutcome,
    RepReason,
    readPracticeActivity,
} from "../../src/practice/activity";

const timeout = 90_000;

interface CourtOpenOptions {
    latencyMilliseconds: number;
    testPlugins?: NonNullable<
        Parameters<typeof startPracticeRoom>[0]["testPlugins"]
    >;
}

/** The contract needs the real room, the physics and pages, not the scenery. */
async function openCourt(
    names: string[],
    connection: number | CourtOpenOptions,
) {
    const options: CourtOpenOptions =
        typeof connection === "number"
            ? { latencyMilliseconds: connection }
            : connection;
    const room = await startPracticeRoom({
        game,
        scene: () => null,
        seed: 1,
        testPlugins: options.testPlugins,
    });
    const pages = [];
    for (const [index, name] of names.entries())
        pages.push(
            await room.joinPage({
                name,
                seed: index + 1,
                link: {
                    latencyMilliseconds: options.latencyMilliseconds,
                    jitterMilliseconds: 0,
                },
            }),
        );
    await room.play(1);
    const cars = pages.map((page) => {
        const [car] = readControlled(room.world, page.player, CarTrait);
        if (!car) throw new Error("Page has no car.");
        return car;
    });
    return { room, pages, cars };
}

function placeCar(
    room: Awaited<ReturnType<typeof openCourt>>["room"],
    car: Entity,
    at: Parameters<typeof resetCar>[2],
) {
    return room.runAuthoritativeSystem((step) => resetCar(step, car, at));
}

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
});

it(
    "rejects a stale lesson retry without advancing the new court owner",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], 0);
        close = () => room.close();
        const start = sendCommand(ada.world, drills.commands.startLesson, {
            ...readActivityStamp(ada.world),
            lessonId: LessonId.Drive,
        });
        await room.play(0.2);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const epoch = readPracticeActivity(room.world).repEpoch;
        const first = sendCommand(ada.world, drills.commands.lessonAction, {
            ...readActivityStamp(ada.world),
            action: LessonAction.Retry,
            expectedEpoch: epoch,
        });
        await room.play(0.2);
        expect((await first).status).toBe(CommandStatus.Accepted);
        const nextEpoch = readPracticeActivity(room.world).repEpoch;
        const retry = sendCommand(ada.world, drills.commands.lessonAction, {
            ...readActivityStamp(ada.world),
            action: LessonAction.Retry,
            expectedEpoch: epoch,
        });
        await room.play(0.2);
        expect((await retry).status).toBe(CommandStatus.Refused);
        expect(readPracticeActivity(room.world).repEpoch).toBe(nextEpoch);
        expect(
            room.world.queryFirst(LessonTrait)?.get(LessonTrait)?.attempt,
        ).toBe(2);
    },
    timeout,
);

it(
    "keeps a player who joins mid-lesson from moving it to another step",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], 0);
        close = () => room.close();
        const start = sendCommand(ada.world, drills.commands.startLesson, {
            ...readActivityStamp(ada.world),
            lessonId: LessonId.Drive,
        });
        await room.play(0.2);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const bo = await room.joinPage({
            name: "Bo",
            seed: 2,
            link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
        });
        await room.play(1);
        const lessonBefore = room.world
            .queryFirst(LessonTrait)
            ?.get(LessonTrait)?.lessonId;
        const epoch = readPracticeActivity(room.world).repEpoch;
        const moved = sendCommand(bo.world, drills.commands.startLesson, {
            ...readActivityStamp(bo.world),
            lessonId: LessonId.Smash,
        });
        await room.play(0.2);
        expect(await moved).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-leader",
        });
        expect(lessonBefore).toBe(LessonId.Drive);
        expect(
            room.world.queryFirst(LessonTrait)?.get(LessonTrait)?.lessonId,
        ).toBe(LessonId.Drive);
        expect(readPracticeActivity(room.world).repEpoch).toBe(epoch);
    },
    timeout,
);

it(
    "removes the ball until the flight course exits",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], 0);
        close = () => room.close();
        const start = sendCommand(
            ada.world,
            drills.commands.startFlightCourse,
            {
                ...readActivityStamp(ada.world),
                courseId: CourseId.BayFirstFlight,
            },
        );
        await room.play(0.5);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const activity = readPracticeActivity(room.world);
        expect(activity.activity).toBe(PracticeActivity.FlightCourse);
        expect(findBall(room.world)).toBeFalsy();
        expect(
            room.world.queryFirst(FlightCourseTrait)?.get(FlightCourseTrait)
                ?.repEpoch,
        ).toBe(activity.repEpoch);
        const exit = sendCommand(ada.world, drills.commands.courseAction, {
            ...readActivityStamp(ada.world),
            action: CourseAction.Exit,
            expectedEpoch: activity.repEpoch,
        });
        await room.play(0.5);
        expect((await exit).status).toBe(CommandStatus.Accepted);
        expect(readPracticeActivity(room.world).activity).toBe(
            PracticeActivity.Open,
        );
        expect(findBall(room.world)).toBeTruthy();
        expect(
            room.world.queryFirst(DrillTrait)?.get(DrillTrait)?.repEpoch,
        ).toBe(readPracticeActivity(room.world).repEpoch);
    },
    timeout,
);

it(
    "a stale shot step cannot change a newer rep",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], 0);
        close = () => room.close();
        const start = sendCommand(ada.world, drills.commands.startDrill, {
            ...readActivityStamp(ada.world),
            drill: DrillKind.Dig,
        });
        await room.play(0.2);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(ada.player.get(PracticeProgressTrait)?.lastDrill).toBe(
            DrillKind.Dig,
        );
        const readShot = () =>
            room.world.queryFirst(DrillTrait)?.get(DrillTrait);
        const epoch = readPracticeActivity(room.world).repEpoch;
        const wide = sendCommand(ada.world, drills.commands.stepShot, {
            ...readActivityStamp(ada.world),
            direction: "next",
            expectedEpoch: epoch,
        });
        await room.play(0.2);
        expect((await wide).status).toBe(CommandStatus.Accepted);
        const next = readPracticeActivity(room.world).repEpoch;
        expect(next).toBeGreaterThan(epoch);
        const stale = sendCommand(ada.world, drills.commands.stepShot, {
            ...readActivityStamp(ada.world),
            direction: "next",
            expectedEpoch: epoch,
        });
        await room.play(0.2);
        expect((await stale).status).toBe(CommandStatus.Refused);
        expect(readPracticeActivity(room.world).repEpoch).toBe(next);
        expect(readShot()).toMatchObject({ shotIndex: 1, isMirrored: false });
        //  The wide shot's mirror, the pack's next entry.
        const step = sendCommand(ada.world, drills.commands.stepShot, {
            ...readActivityStamp(ada.world),
            direction: "next",
            expectedEpoch: next,
        });
        await room.play(0.2);
        expect((await step).status).toBe(CommandStatus.Accepted);
        expect(readShot()).toMatchObject({ shotIndex: 1, isMirrored: true });
        expect(readPracticeActivity(room.world).repEpoch).toBeGreaterThan(next);
    },
    timeout,
);

it(
    "keeps a member from changing the shared ball or the bots",
    async () => {
        const {
            room,
            pages: [, member],
        } = await openCourt(["Ada", "Bo"], 0);
        close = () => room.close();
        const epoch = readPracticeActivity(room.world).repEpoch;
        const ball = sendCommand(member.world, drills.commands.practiceBall, {
            ...readActivityStamp(member.world),
            kind: PracticeBallKind.HoldAhead,
            expectedEpoch: epoch,
        });
        const bots = sendCommand(
            member.world,
            botDrivers.commands.playWithBots,
            {},
        );
        const clear = sendCommand(
            member.world,
            botDrivers.commands.clearBots,
            {},
        );
        await room.play(0.2);
        expect.soft(await ball).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-leader",
        });
        expect.soft(await bots).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-leader",
        });
        expect.soft(await clear).toMatchObject({
            status: CommandStatus.Refused,
            reason: "not-leader",
        });
        expect(readPracticeActivity(room.world).repEpoch).toBe(epoch);
    },
    timeout,
);

it(
    "lets a member recover only their own car without advancing the ball",
    async () => {
        const {
            room,
            pages: [, member],
            cars: [adaCar, boCar],
        } = await openCourt(["Ada", "Bo"], 0);
        close = () => room.close();
        const epoch = readPracticeActivity(room.world).repEpoch;
        const ball = findBall(room.world);
        if (!ball) throw new Error("No ball.");
        await room.runAuthoritativeSystem((step) => {
            launchBall(step, {
                position: { x: 14, y: 6, z: 0 },
                velocity: { x: 0, y: 1, z: 0 },
            });
        });
        const position = adaCar.get(TransformTrait)?.position.clone();
        const launch = readTrait(ball, FlightTrait)?.launches;
        await placeCar(room, boCar, { x: -9, z: 6, yaw: 0 });
        const reset = sendCommand(member.world, drills.commands.resetOwnCar, {
            ...readActivityStamp(member.world),
            expectedEpoch: epoch,
        });
        await room.play(0.2);
        expect((await reset).status).toBe(CommandStatus.Accepted);
        expect(boCar.get(TransformTrait)?.position.x).not.toBeCloseTo(-9);
        expect(adaCar.get(TransformTrait)?.position.x).toBeCloseTo(
            position?.x ?? NaN,
        );
        expect(adaCar.get(TransformTrait)?.position.z).toBeCloseTo(
            position?.z ?? NaN,
        );
        expect(
            readFlight(room.world, ball, {
                atSeconds: readGameSeconds(room.world),
            })?.isHeld,
        ).toBe(false);
        expect(readTrait(ball, FlightTrait)?.launches).toBe(launch);
        expect(readPracticeActivity(room.world).repEpoch).toBe(epoch);
    },
    timeout,
);

it(
    "records only room-observed clears and marks completion separately from skipped exercises",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], 0);
        close = () => room.close();
        const resolve = async (expectedEpoch: number) => {
            await room.runAuthoritativeSystem((step) => {
                expect(
                    resolveLessonRep(step, {
                        expectedEpoch,
                        outcome: RepOutcome.Clear,
                        reason: RepReason.Contact,
                    }),
                ).toBe(true);
                expect(
                    resolveLessonRep(step, {
                        expectedEpoch,
                        outcome: RepOutcome.Clear,
                        reason: RepReason.Contact,
                    }),
                ).toBe(false);
            });
        };
        const start = sendCommand(ada.world, drills.commands.startLesson, {
            ...readActivityStamp(ada.world),
            lessonId: LessonId.Drive,
        });
        await room.play(0.2);
        expect((await start).status).toBe(CommandStatus.Accepted);
        for (const id of lessonSequence) {
            expect(
                room.world.queryFirst(LessonTrait)?.get(LessonTrait)?.lessonId,
            ).toBe(id);
            if (id !== LessonId.Flip)
                await resolve(readPracticeActivity(room.world).repEpoch);
            const advance = sendCommand(
                ada.world,
                drills.commands.lessonAction,
                {
                    ...readActivityStamp(ada.world),
                    action: LessonAction.Skip,
                    expectedEpoch: readPracticeActivity(room.world).repEpoch,
                },
            );
            await room.play(0.2);
            expect(await advance).toMatchObject({
                status: CommandStatus.Accepted,
            });
        }
        expect(ada.player.get(PracticeProgressTrait)).toMatchObject({
            onboarding: Onboarding.Done,
            clearedLessons: lessonSequence.filter((id) => id !== LessonId.Flip),
        });
        //  The court holds on the finish card for the player's next choice.
        expect(readPracticeActivity(room.world).activity).toBe(
            PracticeActivity.Lesson,
        );
        expect(
            room.world.queryFirst(LessonTrait)?.get(LessonTrait),
        ).toMatchObject({
            phase: PracticePhase.Result,
            endsAtTick: expect.any(Number),
        });
    },
    timeout,
);

it(
    "distinguishes one milestone and one terminal result for a rep",
    async () => {
        const observed: unknown[] = [];
        const log = definePlugin(() => ({
            name: "practice-rep-log",
            systems: [
                defineSystem({
                    name: "logPracticeRep",
                    phase: Phase.Rules,
                    run: (step) => {
                        for (const { record } of readEvents(
                            step,
                            PracticeRepResolvedEvent,
                        ))
                            observed.push({ ...record });
                    },
                }),
            ],
        }));
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], {
            latencyMilliseconds: 0,
            testPlugins: [log()],
        });
        close = () => room.close();
        const expectedEpoch = readPracticeActivity(room.world).repEpoch;
        await room.runAuthoritativeSystem((step) => {
            const milestone = {
                expectedEpoch,
                outcome: RepOutcome.Milestone,
                reason: RepReason.Contact,
            };
            const clear = {
                expectedEpoch,
                outcome: RepOutcome.Clear,
                reason: RepReason.Landed,
            };
            expect(resolveDrillRep(step, milestone)).toBe(true);
            expect(resolveDrillRep(step, milestone)).toBe(false);
            expect(resolveDrillRep(step, clear)).toBe(true);
            expect(resolveDrillRep(step, clear)).toBe(false);
        });
        await room.play(0.2);
        expect(observed).toEqual([
            expect.objectContaining({
                repEpoch: expectedEpoch,
                drillId: DrillKind.FreePlay,
                lessonId: null,
                playerId: readPlayerId(ada.player),
                isTerminal: false,
                outcome: RepOutcome.Milestone,
                reason: RepReason.Contact,
            }),
            expect.objectContaining({
                repEpoch: expectedEpoch,
                drillId: DrillKind.FreePlay,
                lessonId: null,
                playerId: readPlayerId(ada.player),
                isTerminal: true,
                outcome: RepOutcome.Clear,
            }),
        ]);
    },
    timeout,
);

it(
    "keeps per-course clean times from the room clock and resets the full retry",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], 0);
        close = () => room.close();
        const start = sendCommand(
            ada.world,
            drills.commands.startFlightCourse,
            {
                ...readActivityStamp(ada.world),
                courseId: CourseId.BaySteps,
            },
        );
        await room.play(0.2);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const course = () =>
            room.world.queryFirst(FlightCourseTrait)?.get(FlightCourseTrait);
        expect(course()?.startTick).toBeNull();
        const epoch = readPracticeActivity(room.world).repEpoch;
        await room.runAuthoritativeSystem((step) => {
            expect(beginFlightCourseRun(step, epoch)).toBe(true);
        });
        await room.play(1);
        await room.runAuthoritativeSystem((step) => {
            expect(resolveFlightCourse(step, epoch)).toBe(true);
            expect(resolveFlightCourse(step, epoch)).toBe(false);
        });
        expect(course()?.phase).toBe(PracticePhase.Result);
        expect(
            ada.player.get(PracticeProgressTrait)?.courses[CourseId.BaySteps],
        ).toMatchObject({ isCleared: true, bestTicks: expect.any(Number) });
        const retry = sendCommand(ada.world, drills.commands.courseAction, {
            ...readActivityStamp(ada.world),
            action: CourseAction.Retry,
            expectedEpoch: epoch,
        });
        await room.play(0.2);
        expect((await retry).status).toBe(CommandStatus.Accepted);
        //  A retry runs at once, its clock waiting for the first input.
        expect(course()).toMatchObject({
            phase: PracticePhase.Running,
            retries: 1,
            gateIndex: 0,
            startTick: null,
            finishTick: null,
        });
    },
    timeout,
);

it(
    "leaves a solo course for Free play when a friend arrives",
    async () => {
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], 0);
        close = () => room.close();
        const start = sendCommand(
            ada.world,
            drills.commands.startFlightCourse,
            {
                ...readActivityStamp(ada.world),
                courseId: CourseId.BaySteps,
            },
        );
        await room.play(0.2);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const epoch = readPracticeActivity(room.world).repEpoch;
        await room.joinPage({
            name: "Bo",
            seed: 4,
            link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
        });
        await room.play(0.5);
        expect(readPracticeActivity(room.world)).toMatchObject({
            activity: PracticeActivity.Open,
            endReason: "party-changed",
        });
        expect(findBall(room.world)).toBeTruthy();
        const after = readPracticeActivity(room.world).repEpoch;
        const stale = sendCommand(ada.world, drills.commands.courseAction, {
            ...readActivityStamp(ada.world),
            action: CourseAction.Retry,
            expectedEpoch: epoch,
        });
        await room.play(0.2);
        expect(await stale).toMatchObject({
            status: CommandStatus.Refused,
            reason: "stale-epoch",
        });
        expect(readPracticeActivity(room.world).repEpoch).toBe(after);
    },
    timeout,
);

it(
    "keeps the leader's held ball shelf placement until a new action",
    async () => {
        expect(Object.values(PracticeBallKind)).toEqual([
            "hold-ahead",
            "feed-to-me",
            "toss-up",
        ]);
        const {
            room,
            pages: [ada],
            cars: [car],
        } = await openCourt(["Ada"], 0);
        close = () => room.close();
        await placeCar(room, car, { x: -24, z: 2, yaw: -Math.PI / 2 });
        const epoch = readPracticeActivity(room.world).repEpoch;
        const hold = sendCommand(ada.world, drills.commands.practiceBall, {
            ...readActivityStamp(ada.world),
            kind: PracticeBallKind.HoldAhead,
            expectedEpoch: epoch,
        });
        await room.play(0.3);
        expect((await hold).status).toBe(CommandStatus.Accepted);
        const ball = findBall(room.world);
        if (!ball) throw new Error("No ball.");
        expect(
            readFlight(room.world, ball, {
                atSeconds: readGameSeconds(room.world),
            })?.position.z,
        ).toBeCloseTo(2);
        expect(readPracticeActivity(room.world).repEpoch).toBe(epoch + 1);
        expect(
            room.world.queryFirst(DrillTrait)?.get(DrillTrait)?.appliedFeedId,
        ).toBe("hold-ahead");
    },
    timeout,
);

it(
    "does not count a synthetic lit-ball launch as a human touch",
    async () => {
        const observed: unknown[] = [];
        const acceptedSpeeds: number[] = [];
        const log = definePlugin(() => ({
            name: "lit-practice-rep-log",
            systems: [
                defineSystem({
                    name: "logLitRep",
                    phase: Phase.Rules,
                    run: (step) => {
                        for (const { record, entity } of readEvents(
                            step,
                            BallHitEvent,
                        ))
                            if (
                                entity &&
                                readTouchPlace(entity, record.launch) !== null
                            )
                                acceptedSpeeds.push(record.speed);
                        for (const { record } of readEvents(
                            step,
                            PracticeRepResolvedEvent,
                        ))
                            observed.push({ ...record });
                    },
                }),
            ],
        }));
        const {
            room,
            pages: [ada],
            cars: [car],
        } = await openCourt(["Ada"], {
            latencyMilliseconds: 0,
            testPlugins: [log()],
        });
        close = () => room.close();
        const sent = sendCommand(ada.world, drills.commands.launchLitBall, {
            ...readActivityStamp(ada.world),
            strength: LitBallStrength.Heavy,
        });
        await room.play(0.2);
        expect((await sent).status).toBe(CommandStatus.Accepted);
        const epoch = readPracticeActivity(room.world).repEpoch;
        await room.playUntil(
            () => readPracticeActivity(room.world).repEpoch > epoch,
            { maxSeconds: 30 },
        );
        expect(observed).not.toContainEqual(
            expect.objectContaining({
                repEpoch: epoch,
                isTerminal: true,
                hitSpeed: expect.any(Number),
            }),
        );

        // On a fresh synthetic flight, put the player's actual car in its
        // path. The normal room contact adjudicator, not the test, makes
        // the touch and its subsequent landing.
        expect(
            (
                await room.playUntil(
                    sendCommand(ada.world, drills.commands.launchLitBall, {
                        ...readActivityStamp(ada.world),
                        strength: LitBallStrength.Medium,
                    }),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
        const realEpoch = readPracticeActivity(room.world).repEpoch;
        await room.runAuthoritativeSystem((step) => {
            const ball = findBall(step.world);
            if (!ball) throw new Error("No ball.");
            const intercept = readFlight(step.world, ball, {
                atSeconds: readGameSeconds(step.world) + 0.12,
            });
            if (!intercept) throw new Error("No synthetic flight.");
            placeContactCar(car, new Vector3().copy(intercept.position))(step);
        });
        await room.playUntil(
            () => readPracticeActivity(room.world).repEpoch > realEpoch,
            { maxSeconds: 30 },
        );
        const acceptedSpeed = acceptedSpeeds.at(-1);
        expect(acceptedSpeed).toEqual(expect.any(Number));
        expect(observed).toContainEqual(
            expect.objectContaining({
                repEpoch: realEpoch,
                isTerminal: true,
                playerId: readPlayerId(ada.player),
                hitSpeed: acceptedSpeed,
            }),
        );
    },
    timeout,
);

it.each([0, 0.25])(
    "resolves a landed Free play rep before the automatic return with delay %s",
    async (delay) => {
        const observed: unknown[] = [];
        const log = definePlugin(() => ({
            name: "landed-rep-log",
            systems: [
                defineSystem({
                    name: "logLandedRep",
                    phase: Phase.Rules,
                    run: (step) => {
                        for (const { record } of readEvents(
                            step,
                            PracticeRepResolvedEvent,
                        ))
                            observed.push({ ...record });
                    },
                }),
            ],
        }));
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], {
            latencyMilliseconds: 0,
            testPlugins: [log()],
        });
        close = () => room.close();
        const epoch = readPracticeActivity(room.world).repEpoch;
        await room.runAuthoritativeSystem((step) => {
            const tuning = findTuningEntity(step.world);
            if (!tuning) throw new Error("No tuning.");
            setTrait(step, tuning, TuningTrait, { ballReturnSeconds: delay });
            expect(
                launchBall(step, {
                    position: { x: -10, y: 2, z: 0 },
                    velocity: { x: 0, y: -3, z: 0 },
                }),
            ).toBeTruthy();
        });
        await room.playUntil(
            () => readPracticeActivity(room.world).repEpoch > epoch,
            { maxSeconds: 12 },
        );
        await room.play(0.2);
        expect(
            observed.filter(
                (event) => (event as { repEpoch?: number }).repEpoch === epoch,
            ),
        ).toEqual([
            expect.objectContaining({
                repEpoch: epoch,
                playerId: readPlayerId(ada.player),
                isTerminal: true,
                outcome: RepOutcome.Miss,
                reason: RepReason.Landed,
                hitSpeed: null,
            }),
        ]);
        expect(readPracticeActivity(room.world).repEpoch).toBe(epoch + 1);
    },
    timeout,
);

for (const replacement of ["creator placement", "drill reset"] as const)
    engineIt(
        `keeps the old landing when a ${replacement} replaces the flight on its landing tick`,
        async ({ createTestWorld }) => {
            const observed: unknown[] = [];
            const log = definePlugin(() => ({
                name: "replacement-rep-log",
                systems: [
                    defineSystem({
                        name: "logRep",
                        phase: Phase.Rules,
                        run: (step) => {
                            for (const { record } of readEvents(
                                step,
                                PracticeRepResolvedEvent,
                            ))
                                observed.push({ ...record });
                        },
                    }),
                ],
            }));
            const made = createTestWorld({
                plugins: [...game.plugins, log()],
                room: roomDescriptor,
            });
            const player = addPlayer(made.world, { name: "Ada" });
            setCreatorClaim(made.world, player, true);
            made.step(3);
            const epoch = readPracticeActivity(made.world).repEpoch;
            runAuthoritativeSystemForTest(made, (step) => {
                const radius = readAppliedTuning(step.world).ballRadius;
                expect(
                    launchBall(step, {
                        position: { x: -10, y: radius + 0.01, z: 0 },
                        velocity: { x: 0, y: -3, z: 0 },
                    }),
                ).toBeTruthy();
            });
            const sent =
                replacement === "drill reset"
                    ? sendCommand(
                          made.world,
                          drills.commands.resetDrill,
                          readActivityStamp(made.world),
                      )
                    : sendCommand(made.world, balls.commands.placeBall, {
                          x: 0,
                          y: 0,
                          z: 0,
                          vx: 0,
                          vy: 0,
                          vz: 0,
                          atHold: true,
                      });
            made.step(2);
            expect(await sent).toMatchObject({
                status: CommandStatus.Accepted,
            });
            expect(readPracticeActivity(made.world).repEpoch).toBe(epoch + 1);
            expect(
                observed.filter(
                    (event) =>
                        (event as { repEpoch?: number }).repEpoch === epoch,
                ),
            ).toEqual([
                expect.objectContaining({
                    repEpoch: epoch,
                    isTerminal: true,
                    outcome: RepOutcome.Miss,
                    hitSpeed: null,
                }),
            ]);
        },
    );

engineIt(
    "refuses a start of the lesson's step under way, or of another activity, as busy, and emits no drill id for its result",
    async ({ createTestWorld }) => {
        const observed: unknown[] = [];
        const log = definePlugin(() => ({
            name: "lesson-rep-log",
            systems: [
                defineSystem({
                    name: "logLessonRep",
                    phase: Phase.Rules,
                    run: (step) => {
                        for (const { record } of readEvents(
                            step,
                            PracticeRepResolvedEvent,
                        ))
                            observed.push({ ...record });
                    },
                }),
            ],
        }));
        const made = createTestWorld({
            plugins: [...game.plugins, log()],
            room: roomDescriptor,
        });
        addPlayer(made.world, { name: "Ada" });
        made.step(3);
        const settle = <Result>(sent: Promise<Result>) => {
            made.step(15);
            return sent;
        };
        const startDrive = () =>
            sendCommand(made.world, drills.commands.startLesson, {
                ...readActivityStamp(made.world),
                lessonId: LessonId.Drive,
            });
        const startCourse = () =>
            sendCommand(made.world, drills.commands.startFlightCourse, {
                ...readActivityStamp(made.world),
                courseId: CourseId.BayFirstFlight,
            });
        const action = (action: LessonAction) =>
            settle(
                sendCommand(made.world, drills.commands.lessonAction, {
                    ...readActivityStamp(made.world),
                    action,
                    expectedEpoch: readPracticeActivity(made.world).repEpoch,
                }),
            );
        expect(await settle(startDrive())).toMatchObject({
            status: CommandStatus.Accepted,
        });
        const drivenEpoch = readPracticeActivity(made.world).repEpoch;
        expect(
            runAuthoritativeSystemForTest(made, (step) =>
                resolveLessonRep(step, {
                    expectedEpoch: drivenEpoch,
                    outcome: RepOutcome.Clear,
                    reason: RepReason.Contact,
                }),
            ),
        ).toBe(true);
        expect(await action(LessonAction.Skip)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        const boostEpoch = readPracticeActivity(made.world).repEpoch;
        //  A start of the step under way is a late copy.
        expect(
            await settle(
                sendCommand(made.world, drills.commands.startLesson, {
                    ...readActivityStamp(made.world),
                    lessonId: LessonId.Boost,
                }),
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: "busy",
        });
        expect(await settle(startCourse())).toMatchObject({
            status: CommandStatus.Refused,
            reason: "busy",
        });
        expect(
            made.world.queryFirst(LessonTrait)?.get(LessonTrait),
        ).toMatchObject({
            lessonId: LessonId.Boost,
            phase: PracticePhase.Running,
            repEpoch: boostEpoch,
        });
        expect(readPracticeActivity(made.world).repEpoch).toBe(boostEpoch);
        expect(await action(LessonAction.Exit)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(await settle(startCourse())).toMatchObject({
            status: CommandStatus.Accepted,
        });
        const courseEpoch = readPracticeActivity(made.world).repEpoch;
        expect(await settle(startCourse())).toMatchObject({
            status: CommandStatus.Refused,
            reason: "busy",
        });
        expect(await settle(startDrive())).toMatchObject({
            status: CommandStatus.Refused,
            reason: "busy",
        });
        expect(readPracticeActivity(made.world)).toMatchObject({
            activity: PracticeActivity.FlightCourse,
            repEpoch: courseEpoch,
        });
        expect(observed).toContainEqual(
            expect.objectContaining({
                lessonId: LessonId.Drive,
                drillId: null,
                repEpoch: drivenEpoch,
                isTerminal: true,
            }),
        );
    },
);

engineIt(
    "marks onboarding done when the last exercise is skipped without granting a clear",
    async ({ createTestWorld }) => {
        const made = createTestWorld({
            plugins: game.plugins,
            room: roomDescriptor,
        });
        const player = addPlayer(made.world, { name: "Ada" });
        made.step(3);
        const start = sendCommand(made.world, drills.commands.startLesson, {
            ...readActivityStamp(made.world),
            lessonId: LessonId.Smash,
        });
        made.step(2);
        expect(await start).toMatchObject({ status: CommandStatus.Accepted });
        const skip = sendCommand(made.world, drills.commands.lessonAction, {
            ...readActivityStamp(made.world),
            action: LessonAction.Skip,
            expectedEpoch: readPracticeActivity(made.world).repEpoch,
        });
        made.step(2);
        expect(await skip).toMatchObject({ status: CommandStatus.Accepted });
        //  The court holds on the finish card for the player's next choice.
        expect(readPracticeActivity(made.world).activity).toBe(
            PracticeActivity.Lesson,
        );
        expect(
            made.world.queryFirst(LessonTrait)?.get(LessonTrait),
        ).toMatchObject({
            phase: PracticePhase.Result,
            endsAtTick: expect.any(Number),
        });
        expect(player.get(PracticeProgressTrait)).toMatchObject({
            onboarding: Onboarding.Done,
            clearedLessons: [],
        });
    },
);

engineIt(
    "refuses creator Start and End while a lesson runs, and opens no match",
    async ({ createTestWorld }) => {
        const made = createTestWorld({
            plugins: game.plugins,
            room: roomDescriptor,
        });
        const player = addPlayer(made.world, { name: "Ada" });
        setCreatorClaim(made.world, player, true);
        made.step(3);
        const enter = sendCommand(made.world, drills.commands.startLesson, {
            ...readActivityStamp(made.world),
            lessonId: LessonId.Drive,
        });
        made.step(2);
        expect((await enter).status).toBe(CommandStatus.Accepted);
        const start = sendCommand(made.world, rallies.commands.startMatch, {});
        made.step(2);
        expect(await start).toMatchObject({
            status: CommandStatus.Refused,
            reason: "in-match",
        });
        const end = sendCommand(made.world, rallies.commands.endMatch, {});
        made.step(2);
        expect(await end).toMatchObject({
            status: CommandStatus.Refused,
            reason: "in-match",
        });
        expect(
            findMatchEntity(made.world)?.get(MatchTrait)?.phase ??
                MatchPhase.Off,
        ).toBe(MatchPhase.Off);
    },
);

it.each(["launch", "hold", "two writers", "automatic return"])(
    "does not carry an accepted human hit into a new rep after %s",
    async (replacement) => {
        const observed: unknown[] = [];
        // Drop clear of the intercepting car. A 0.4 m ball dropped on
        // its line gives the new rep another hit at 5.68 m/s.
        const incoming = {
            position: { x: -10, y: 2, z: 5 },
            velocity: { x: 0, y: -3, z: 0 },
        };
        let acceptedSpeed: number | null = null;
        let incomingEpoch: number | null = null;
        const replacementPlugin = definePlugin(() => ({
            name: "replace-accepted-flight",
            systems: [
                defineSystem({
                    name: "replaceOnHit",
                    phase: Phase.Rules,
                    before: [drills.systems.drills],
                    run: (step) => {
                        if (acceptedSpeed !== null) return;
                        for (const { record, entity } of readEvents(
                            step,
                            BallHitEvent,
                        )) {
                            if (
                                !entity ||
                                !record.car ||
                                readTouchPlace(entity, record.launch) === null
                            )
                                continue;
                            acceptedSpeed = record.speed;
                            if (replacement === "automatic return") return;
                            beginPracticeBallFeed(step, "creator-ball");
                            if (replacement !== "launch")
                                holdBall(
                                    step,
                                    readBallHold(readAppliedTuning(step.world)),
                                );
                            if (replacement === "two writers")
                                beginPracticeBallFeed(step, "creator-ball");
                            if (replacement !== "hold")
                                launchBall(step, incoming);
                            incomingEpoch = readPracticeActivity(
                                step.world,
                            ).repEpoch;
                            return;
                        }
                    },
                }),
                defineSystem({
                    name: "logReplacedRep",
                    phase: Phase.Rules,
                    after: [drills.systems.drills],
                    run: (step) => {
                        for (const { record } of readEvents(
                            step,
                            PracticeRepResolvedEvent,
                        ))
                            observed.push({ ...record });
                    },
                }),
            ],
        }));
        const {
            room,
            pages: [ada],
            cars: [car],
        } = await openCourt(["Ada"], {
            latencyMilliseconds: 0,
            testPlugins: [replacementPlugin()],
        });
        close = () => room.close();
        // With a 1.5 m ball the car hits the held ball again, so the
        // next rep has a speed of its own and cannot prove a miss.
        if (replacement === "hold") {
            await room.runAuthoritativeSystem((step) =>
                setPracticeTuning(step, { ballRadius: 1.15 }),
            );
            await room.play(0.2);
        }
        expect(
            (
                await room.playUntil(
                    sendCommand(ada.world, drills.commands.launchLitBall, {
                        ...readActivityStamp(ada.world),
                        strength: LitBallStrength.Medium,
                    }),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
        const outgoingEpoch = readPracticeActivity(room.world).repEpoch;
        await room.runAuthoritativeSystem((step) => {
            const ball = findBall(step.world);
            if (!ball) throw new Error("No ball.");
            const intercept = readFlight(step.world, ball, {
                atSeconds: readGameSeconds(step.world) + 0.12,
            });
            if (!intercept) throw new Error("No flight.");
            placeContactCar(car, new Vector3().copy(intercept.position))(step);
        });
        await room.playUntil(() => acceptedSpeed !== null, { maxSeconds: 5 });
        if (replacement === "automatic return") {
            await room.playUntil(
                () => readPracticeActivity(room.world).repEpoch > outgoingEpoch,
                { maxSeconds: 30 },
            );
            incomingEpoch = readPracticeActivity(room.world).repEpoch;
        }
        expect(incomingEpoch).toBe(
            outgoingEpoch + (replacement === "two writers" ? 2 : 1),
        );
        expect(
            room.world
                .queryFirst(PracticeSessionTrait)
                ?.get(PracticeSessionTrait)?.hitSpeed,
        ).toBeNull();
        if (replacement === "hold" || replacement === "automatic return") {
            await room.runAuthoritativeSystem((step) =>
                launchBall(step, incoming),
            );
        }
        if (incomingEpoch === null) throw new Error("No incoming epoch.");
        const epoch = incomingEpoch;
        await room.playUntil(
            () => readPracticeActivity(room.world).repEpoch > epoch,
            { maxSeconds: 30 },
        );
        expect(observed).toContainEqual(
            expect.objectContaining({
                repEpoch: epoch,
                isTerminal: true,
                outcome: RepOutcome.Miss,
                hitSpeed: null,
            }),
        );
    },
    timeout,
);

it.each(["trial timeout", "in-place Casual", "radius replacement"])(
    "opens a fresh rep after %s instead of resuming an old terminal epoch",
    async (transition) => {
        const observed: unknown[] = [];
        const log = definePlugin(() => ({
            name: "fresh-rep-log",
            systems: [
                defineSystem({
                    name: "logFreshRep",
                    phase: Phase.Rules,
                    run: (step) => {
                        for (const { record } of readEvents(
                            step,
                            PracticeRepResolvedEvent,
                        ))
                            observed.push({ ...record });
                    },
                }),
            ],
        }));
        const {
            room,
            pages: [ada],
        } = await openCourt(["Ada"], {
            latencyMilliseconds: 0,
            testPlugins: [log()],
        });
        close = () => room.close();
        const phase = () => findMatchEntity(room.world)?.get(MatchTrait)?.phase;
        const launch = () =>
            room.runAuthoritativeSystem((step) =>
                launchBall(step, {
                    position: { x: -10, y: 2, z: 0 },
                    velocity: { x: 0, y: -3, z: 0 },
                }),
            );
        await room.runAuthoritativeSystem((step) => {
            const tuning = findTuningEntity(step.world);
            if (!tuning) throw new Error("No tuning.");
            setTrait(step, tuning, TuningTrait, { ballReturnSeconds: 10 });
        });
        const epoch = readPracticeActivity(room.world).repEpoch;
        await launch();
        await room.playUntil(
            () =>
                room.world
                    .queryFirst(PracticeSessionTrait)
                    ?.get(PracticeSessionTrait)?.terminalEpoch === epoch,
            { maxSeconds: 5 },
        );
        if (transition === "radius replacement") {
            const oldBall = findBall(room.world);
            await room.runAuthoritativeSystem((step) => {
                holdBall(step, readBallHold(readAppliedTuning(step.world)));
                const tuning = findTuningEntity(step.world);
                if (!tuning) throw new Error("No tuning.");
                setTrait(step, tuning, TuningTrait, {
                    ballRadius: readAppliedTuning(step.world).ballRadius + 0.01,
                });
            });
            await room.playUntil(() => findBall(room.world) !== oldBall, {
                maxSeconds: 5,
            });
        } else if (transition === "in-place Casual") {
            expect(
                (
                    await room.playUntil(
                        sendCommand(ada.world, lobbies.commands.playCasual, {}),
                    )
                ).status,
            ).toBe(CommandStatus.Accepted);
            await room.playUntil(() => phase() !== MatchPhase.Off, {
                maxSeconds: 5,
            });
            expect(
                (
                    await room.playUntil(
                        sendCommand(ada.world, lobbies.commands.leaveMatch, {}),
                    )
                ).status,
            ).toBe(CommandStatus.Accepted);
            await room.playUntil(
                () =>
                    findLobby(room.world)?.get(LobbyTrait)?.view ===
                    LobbyView.Menu,
                { maxSeconds: 5 },
            );
            await room.play(0.5);
            expect(
                (
                    await room.playUntil(
                        sendCommand(ada.world, lobbies.commands.practice, {}),
                    )
                ).status,
            ).toBe(CommandStatus.Accepted);
        } else {
            await room.runAuthoritativeSystem((step) =>
                expect(startMatch(step)).toBe(true),
            );
            await room.runAuthoritativeSystem((step) => {
                const match = findMatchEntity(step.world);
                if (!match) throw new Error("No match.");
                const tuning = readAppliedTuning(step.world);
                setTrait(step, match, MatchTrait, {
                    phase: MatchPhase.Over,
                    winner: Side.Orange,
                    phaseAtSeconds:
                        readGameSeconds(step) -
                        tuning.celebrationSeconds -
                        tuning.resultSeconds -
                        1,
                });
            });
            await room.playUntil(() => phase() === MatchPhase.Off, {
                maxSeconds: 5,
            });
        }
        await room.play(0.2);
        const nextEpoch = readPracticeActivity(room.world).repEpoch;
        expect(nextEpoch).toBeGreaterThan(epoch);
        expect(
            room.world
                .queryFirst(PracticeSessionTrait)
                ?.get(PracticeSessionTrait)?.hitSpeed,
        ).toBeNull();
        await launch();
        await room.playUntil(
            () =>
                room.world
                    .queryFirst(PracticeSessionTrait)
                    ?.get(PracticeSessionTrait)?.terminalEpoch === nextEpoch,
            { maxSeconds: 5 },
        );
        expect(observed).toContainEqual(
            expect.objectContaining({
                repEpoch: nextEpoch,
                isTerminal: true,
                outcome: RepOutcome.Miss,
                hitSpeed: null,
            }),
        );
    },
    timeout,
);

engineIt(
    "opens a fresh rep after creator End instead of resuming an old terminal epoch",
    async ({ createTestWorld }) => {
        const observed: unknown[] = [];
        const log = definePlugin(() => ({
            name: "trial-rep-log",
            systems: [
                defineSystem({
                    name: "logTrialRep",
                    phase: Phase.Rules,
                    run: (step) => {
                        for (const { record } of readEvents(
                            step,
                            PracticeRepResolvedEvent,
                        ))
                            observed.push({ ...record });
                    },
                }),
            ],
        }));
        const made = createTestWorld({
            plugins: [...game.plugins, log()],
            room: roomDescriptor,
        });
        const player = addPlayer(made.world, { name: "Ada" });
        setCreatorClaim(made.world, player, true);
        made.step(3);
        const launch = () =>
            runAuthoritativeSystemForTest(made, (step) =>
                launchBall(step, {
                    position: { x: -10, y: 2, z: 0 },
                    velocity: { x: 0, y: -3, z: 0 },
                }),
            );
        runAuthoritativeSystemForTest(made, (step) => {
            const tuning = findTuningEntity(step.world);
            if (!tuning) throw new Error("No tuning.");
            setTrait(step, tuning, TuningTrait, { ballReturnSeconds: 10 });
        });
        const epoch = readPracticeActivity(made.world).repEpoch;
        launch();
        made.step(60);
        expect(
            made.world
                .queryFirst(PracticeSessionTrait)
                ?.get(PracticeSessionTrait)?.terminalEpoch,
        ).toBe(epoch);
        const started = sendCommand(
            made.world,
            rallies.commands.startMatch,
            {},
        );
        made.step(2);
        expect(await started).toMatchObject({ status: CommandStatus.Accepted });
        const ended = sendCommand(made.world, rallies.commands.endMatch, {});
        made.step(2);
        expect(await ended).toMatchObject({ status: CommandStatus.Accepted });
        expect(findMatchEntity(made.world)?.get(MatchTrait)?.phase).toBe(
            MatchPhase.Off,
        );
        const nextEpoch = readPracticeActivity(made.world).repEpoch;
        expect(nextEpoch).toBe(epoch + 1);
        expect(
            made.world
                .queryFirst(PracticeSessionTrait)
                ?.get(PracticeSessionTrait)?.hitSpeed,
        ).toBeNull();
        launch();
        made.step(60);
        expect(observed).toContainEqual(
            expect.objectContaining({
                repEpoch: nextEpoch,
                isTerminal: true,
                outcome: RepOutcome.Miss,
                hitSpeed: null,
            }),
        );
    },
);
