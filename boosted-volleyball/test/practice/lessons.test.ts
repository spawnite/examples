// @vitest-environment node
import {
    CommandStatus,
    readFlight,
    readGameSeconds,
    sendCommand,
    TransformTrait,
} from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { expect, it as vitestIt } from "vitest";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom } from "@spawnite/room/testing";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { readEntityCourt, runInCourt } from "../../src/arena/courts";
import { lobbies, LobbyView } from "../../src/lobby/lobby";
import { readPageLobbyView } from "../../src/lobby/lobbyRecord";
import {
    LessonAction,
    LessonId,
    LessonTrait,
    PracticeActivity,
    PracticePhase,
    RepOutcome,
    RepReason,
    readPracticeActivity,
    readActivityStamp,
} from "../../src/practice/activity";
import { drills } from "../../src/practice/drills";
import { sendLessonAction } from "../../src/hud/LessonHud";
import { Onboarding, PracticeProgressTrait } from "../../src/practice/progress";
import { holdControls } from "../car/driving";
import { readTuning } from "../../src/tuning/tuning";
import {
    driveInto,
    openLessonWorld,
    readBallAt,
    skipOpenFlip,
} from "./lessonWorld";
import { startPracticeRoom } from "./practiceRoom";

it("poses each exercise as it starts, with the ball where the ruling holds it", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start, press } =
        openLessonWorld(createTestWorld);
    expect((await start(LessonId.Flip)).status).toBe(CommandStatus.Accepted);
    expect(lesson()).toMatchObject({
        lessonId: LessonId.Flip,
        phase: PracticePhase.Running,
    });
    made.step(2);
    //  The flip on open sand first, the ball out of the way.
    expect(readBallAt(made.world).position.x).toBeGreaterThan(20);
    skipOpenFlip(made, readCar());
    const ball = readBallAt(made.world);
    expect(ball.isHeld).toBe(true);
    //  7 m from the net with a 12 m run-up, where a flip that meets the
    //  ball sends it over.
    expect(ball.position.x).toBeCloseTo(-7, 1);
    expect(ball.position.y).toBeCloseTo(2.5, 1);
    expect(readCar().get(TransformTrait)?.position.x).toBeCloseTo(-19, 0);
    expect((await press(LessonAction.Skip)).status).toBe(
        CommandStatus.Accepted,
    );
    made.step(2);
    expect(lesson()?.lessonId).toBe(LessonId.Lift);
    //  5.3 m up, beyond a double jump, 8 m from the net.
    const lifted = readBallAt(made.world).position;
    expect(lifted.y).toBeCloseTo(5.3, 1);
    expect(lifted.x).toBeCloseTo(-8, 1);
    //  4.8 m back, where the lift and a boost added as it lifts off meet it.
    expect(readCar().get(TransformTrait)?.position.x).toBeCloseTo(-12.8, 1);
});

it("starts each exercise running at once, with no card to wait on", async ({
    createTestWorld,
}) => {
    const { made, lesson, start, press } = openLessonWorld(createTestWorld);
    await start(LessonId.Flip);
    expect(lesson()).toMatchObject({
        lessonId: LessonId.Flip,
        phase: PracticePhase.Running,
        attempt: 1,
    });
    await press(LessonAction.Skip);
    expect(lesson()).toMatchObject({
        lessonId: LessonId.Lift,
        phase: PracticePhase.Running,
        attempt: 1,
    });
    made.step(2);
    expect(readBallAt(made.world).isHeld).toBe(true);
});

it(
    "shows a clear long enough to read before the next step",
    { timeout: 20_000 },
    async ({ createTestWorld }) => {
        const { made, readCar, lesson, start, stepToResult } =
            openLessonWorld(createTestWorld);
        const beat = readTuning(made.world).lessonResultSeconds;
        expect(beat).toBe(2.2);
        await start(LessonId.Lift);
        made.step(2);
        driveInto(made, readCar(), { speed: 10, rise: 2, flips: 0 });
        stepToResult();
        expect(lesson()).toMatchObject({
            lessonId: LessonId.Lift,
            phase: PracticePhase.Result,
            outcome: RepOutcome.Clear,
        });
        made.step(Math.floor(beat * 60) - 5);
        expect(lesson()?.phase).toBe(PracticePhase.Result);
        made.step(10);
        expect(lesson()).toMatchObject({
            lessonId: LessonId.Set,
            phase: PracticePhase.Running,
            attempt: 1,
        });
    },
);

it("tries a missed exercise again about a second after the miss, by itself", async ({
    createTestWorld,
}) => {
    const { made, lesson, readCar, start, stepToResult } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Set);
    driveInto(made, readCar(), { speed: 4 });
    stepToResult();
    expect(lesson()?.outcome).toBe(RepOutcome.Miss);
    made.step(70);
    expect(lesson()).toMatchObject({
        lessonId: LessonId.Set,
        phase: PracticePhase.Running,
        attempt: 2,
    });
});

it(
    "takes a skip stamped for a miss on the tick its result moves on",
    {
        //  Two set reps and a result, about 600 room ticks: 6.8 s on a loaded
        //  host in a whole-suite run, where it passes alone in about 1.5 s.
        timeout: 20_000,
    },
    async ({ createTestWorld }) => {
        const { made, lesson, readCar, start, stepToResult } =
            openLessonWorld(createTestWorld);
        await start(LessonId.Set);
        driveInto(made, readCar(), { speed: 4 });
        stepToResult();
        let resultTicks = 0;
        while (lesson()?.phase === PracticePhase.Result) {
            made.step(1);
            resultTicks++;
        }
        driveInto(made, readCar(), { speed: 4 });
        stepToResult();
        const missEpoch = readPracticeActivity(made.world).repEpoch;
        made.step(resultTicks - 1);
        expect(lesson()?.phase).toBe(PracticePhase.Result);
        const sent = sendCommand(made.world, drills.commands.lessonAction, {
            ...readActivityStamp(made.world),
            action: LessonAction.Skip,
            expectedEpoch: missEpoch,
        });
        made.step(2);
        expect((await sent).status).toBe(CommandStatus.Accepted);
        expect(lesson()?.lessonId).not.toBe(LessonId.Set);
    },
);

it("skips a step on a Skip that crossed its retry, and never the step after a clear", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start, press, stepToResult } =
        openLessonWorld(createTestWorld);
    /** Sends `action` as the page does, stamped for `seen`, and steps
     *  the room through each send. */
    const pressAsSeen = async (
        action: LessonAction,
        seen: { lessonId: LessonId; repEpoch: number; activityId: number },
    ) => {
        const sent = sendLessonAction(made.world, action, seen);
        for (let round = 0; round < 3; round++) {
            made.step(2);
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
        await sent;
    };
    await start(LessonId.Set);
    driveInto(made, readCar(), { speed: 4 });
    stepToResult();
    const seeing = (lessonId: LessonId) => ({
        lessonId,
        repEpoch: readPracticeActivity(made.world).repEpoch,
        activityId: readPracticeActivity(made.world).activityId,
    });
    const missed = seeing(LessonId.Set);
    while (lesson()?.phase === PracticePhase.Result) made.step(1);
    await pressAsSeen(LessonAction.Skip, missed);
    expect(lesson()?.lessonId).toBe(LessonId.Smash);
    await press(LessonAction.Exit);
    await start(LessonId.Lift);
    made.step(2);
    driveInto(made, readCar(), { speed: 10, rise: 2, flips: 0 });
    stepToResult();
    const cleared = seeing(LessonId.Lift);
    expect(lesson()?.outcome).toBe(RepOutcome.Clear);
    while (lesson()?.phase === PracticePhase.Result) made.step(1);
    await pressAsSeen(LessonAction.Skip, cleared);
    expect(lesson()?.lessonId).toBe(LessonId.Set);
    //  A Skip from a lesson the player left never skips the one they
    //  entered again, on the same step.
    await press(LessonAction.Exit);
    await start(LessonId.Flip);
    const left = seeing(LessonId.Flip);
    await press(LessonAction.Exit);
    expect(await start(LessonId.Flip)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    await pressAsSeen(LessonAction.Skip, left);
    expect(readPracticeActivity(made.world).activity).toBe(
        PracticeActivity.Lesson,
    );
    expect(lesson()?.lessonId).toBe(LessonId.Flip);
}, 30_000);

it("leaves on an Exit sent before a retry the page had not seen", async ({
    createTestWorld,
}) => {
    const { made, lesson, readCar, start, stepToResult } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Set);
    driveInto(made, readCar(), { speed: 4 });
    stepToResult();
    const missEpoch = readPracticeActivity(made.world).repEpoch;
    while (lesson()?.phase === PracticePhase.Result) made.step(1);
    const exit = () =>
        sendCommand(made.world, drills.commands.lessonAction, {
            ...readActivityStamp(made.world),
            action: LessonAction.Exit,
            expectedEpoch: missEpoch,
        });
    //  A Skip from the same moment would act on a rep the player never saw.
    const skip = sendCommand(made.world, drills.commands.lessonAction, {
        ...readActivityStamp(made.world),
        action: LessonAction.Skip,
        expectedEpoch: missEpoch,
    });
    made.step(2);
    expect(await skip).toMatchObject({
        status: CommandStatus.Refused,
        reason: "stale-epoch",
    });
    const sent = exit();
    made.step(2);
    expect((await sent).status).toBe(CommandStatus.Accepted);
    expect(readPracticeActivity(made.world).activity).toBe(
        PracticeActivity.Open,
    );
});

it("refuses an Exit stamped in an earlier entry of the same lesson", async ({
    createTestWorld,
}) => {
    const { made, lesson, start, press } = openLessonWorld(createTestWorld);
    await start(LessonId.Set);
    const firstEpoch = readPracticeActivity(made.world).repEpoch;
    expect((await press(LessonAction.Exit)).status).toBe(
        CommandStatus.Accepted,
    );
    made.step(30);
    await start(LessonId.Set);
    made.step(2);
    const sent = sendCommand(made.world, drills.commands.lessonAction, {
        ...readActivityStamp(made.world),
        action: LessonAction.Exit,
        expectedEpoch: firstEpoch,
    });
    made.step(2);
    expect(await sent).toMatchObject({ status: CommandStatus.Refused });
    expect(readPracticeActivity(made.world).activity).toBe(
        PracticeActivity.Lesson,
    );
    expect(lesson()?.lessonId).toBe(LessonId.Set);
});

it.for([LessonId.Serve, LessonId.Receive, LessonId.Rally])(
    "refuses to start %s, a step of the earlier tutorial",
    async (lessonId, { createTestWorld }) => {
        const { lesson, start } = openLessonWorld(createTestWorld);
        expect(await start(lessonId)).toMatchObject({
            status: CommandStatus.Refused,
            reason: "bad-option",
        });
        expect(lesson()?.lessonId).not.toBe(lessonId);
    },
);

it("starts a lesson with no step part done and no clock", async ({
    createTestWorld,
}) => {
    const { lesson, start } = openLessonWorld(createTestWorld);
    await start(LessonId.Drive);
    expect(lesson()).toMatchObject({ beat: 0, endsAtTick: null });
});

vitestIt(
    "takes the drive's first ring when the player holds the throttle from the start",
    async () => {
        const room = await startPracticeRoom({
            game,
            scene: () => null,
            seed: 1,
        });
        try {
            const page = await room.joinPage({
                name: "Ada",
                seed: 1,
                link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
            });
            await room.play(1);
            let isDriving = false;
            page.onStep(() =>
                holdControls(page, { throttle: isDriving ? 1 : 0 }),
            );
            const started = sendCommand(
                page.world,
                drills.commands.startLesson,
                {
                    ...readActivityStamp(page.world),
                    lessonId: LessonId.Drive,
                },
            );
            isDriving = true;
            await room.playUntil(started);
            await room.playUntil(
                () =>
                    (room.world.queryFirst(LessonTrait)?.get(LessonTrait)
                        ?.beat ?? 0) >= 1,
                { maxSeconds: 10 },
            );
            expect(
                room.world.queryFirst(LessonTrait)?.get(LessonTrait),
            ).toMatchObject({
                lessonId: LessonId.Drive,
                beat: 1,
                phase: PracticePhase.Running,
            });
        } finally {
            await room.close();
        }
    },
    120_000,
);

it("holds the set within reach above the driving line until the player presses Set", async ({
    createTestWorld,
}) => {
    const { made, readCar, start, lesson } = openLessonWorld(createTestWorld);
    await start(LessonId.Set);
    const held = readBallAt(made.world).position;
    const car = readCar();
    const at = car.get(CarTrait)?.centre;
    if (!at) throw new Error("No car.");
    expect(held.x).toBeGreaterThan(at.x + 3);
    made.step(180);
    expect(readBallAt(made.world)).toMatchObject({
        isHeld: true,
        position: held,
    });
    expect(lesson()?.attempt).toBe(1);
});

it("clears the flip only on an airborne touch after a flip", async ({
    createTestWorld,
}) => {
    const { made, readCar, lesson, start, press, stepToResult } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Flip);
    made.step(2);
    skipOpenFlip(made, readCar());
    driveInto(made, readCar(), { speed: 8, rise: 1, flips: 0 });
    stepToResult();
    expect(lesson()).toMatchObject({
        outcome: RepOutcome.Miss,
        reason: RepReason.Contact,
    });
    await press(LessonAction.Retry);
    made.step(2);
    driveInto(made, readCar(), { speed: 14, rise: 1, flips: 1 });
    stepToResult();
    expect(lesson()?.outcome).toBe(RepOutcome.Clear);
    expect([RepReason.Crossed, RepReason.Contact]).toContain(lesson()?.reason);
});

it("clears the lift on any airborne touch", async ({ createTestWorld }) => {
    const { made, readCar, lesson, start, stepToResult } =
        openLessonWorld(createTestWorld);
    await start(LessonId.Lift);
    made.step(2);
    driveInto(made, readCar(), { speed: 10, rise: 2, flips: 0 });
    stepToResult();
    expect(lesson()?.outcome).toBe(RepOutcome.Clear);
});

it("refuses a delayed duplicate Retry", async ({ createTestWorld }) => {
    const { made, lesson, start } = openLessonWorld(createTestWorld);
    await start(LessonId.Set);
    const runningEpoch = readPracticeActivity(made.world).repEpoch;
    const first = sendCommand(made.world, drills.commands.lessonAction, {
        ...readActivityStamp(made.world),
        action: LessonAction.Retry,
        expectedEpoch: runningEpoch,
    });
    const duplicate = sendCommand(made.world, drills.commands.lessonAction, {
        ...readActivityStamp(made.world),
        action: LessonAction.Retry,
        expectedEpoch: runningEpoch,
    });
    made.step(2);
    expect((await first).status).toBe(CommandStatus.Accepted);
    expect(await duplicate).toMatchObject({
        status: CommandStatus.Refused,
        reason: "stale-epoch",
    });
    expect(lesson()?.attempt).toBe(2);
});

it("keeps a landing's result when Retry lands on the landing's tick", async ({
    createTestWorld,
}) => {
    //  The room reads a landing on the tick after the ball meets the sand.
    //  A Retry sent around then: one of them is answered on the tick the
    //  landing is judged.
    let isSameTick = false;
    for (const lead of [-1, 0, 1]) {
        const { made, lesson, readCar, start, results } =
            openLessonWorld(createTestWorld);
        await start(LessonId.Set);
        driveInto(made, readCar(), { speed: 4 });
        const runningEpoch = readPracticeActivity(made.world).repEpoch;
        for (let tick = 0; tick < 600; tick++) {
            const { ball } = readBallAt(made.world);
            const ahead = readFlight(made.world, ball, {
                atSeconds: readGameSeconds(made.world) + (lead + 1) / 60,
            });
            if (ahead && !ahead.isHeld && ahead.landedAtSeconds !== null) break;
            made.step(1);
        }
        const retry = sendCommand(made.world, drills.commands.lessonAction, {
            ...readActivityStamp(made.world),
            action: LessonAction.Retry,
            expectedEpoch: runningEpoch,
        });
        //  The step's own seconds run a tick behind the world's after it.
        let answeredAt = -1;
        for (let tick = 0; tick < 6 && answeredAt < 0; tick++) {
            const stepSeconds = readGameSeconds(made.world);
            made.step(1);
            if ((lesson()?.attempt ?? 0) > 1) answeredAt = stepSeconds;
        }
        expect((await retry).status).toBe(CommandStatus.Accepted);
        const landed = results.find(
            (result) => result.repEpoch === runningEpoch,
        );
        if (landed && Math.abs(landed.atSeconds - answeredAt) < 1e-6) {
            isSameTick = true;
            expect(landed).toMatchObject({
                lessonId: LessonId.Set,
                outcome: RepOutcome.Miss,
            });
            expect(lesson()).toMatchObject({
                phase: PracticePhase.Running,
                attempt: 2,
            });
        }
    }
    expect(isSameTick).toBe(true);
}, 30_000);

vitestIt(
    "holds the last step for a choice and returns to the menu on Exit",
    async () => {
        const room = await startTestRoom({ game, scene: () => null, seed: 1 });
        try {
            const ada = await room.joinPage({
                name: "Ada",
                seed: 1,
                link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
            });
            await room.play(1);
            //  A lesson from Home runs on Ada's own court, which her page
            //  shows as Practice while the party's lobby stays on Home.
            const onAdaCourt = <Value>(read: () => Value) =>
                runInCourt(room.world, readEntityCourt(ada.player), read);
            const view = () => onAdaCourt(() => readPageLobbyView(room.world));
            const start = (lessonId: LessonId) =>
                room.playUntil(
                    sendCommand(ada.world, drills.commands.startLesson, {
                        ...readActivityStamp(ada.world),
                        lessonId,
                    }),
                );
            const press = (action: LessonAction) =>
                room.playUntil(
                    sendCommand(ada.world, drills.commands.lessonAction, {
                        ...readActivityStamp(ada.world),
                        action,
                        expectedEpoch: onAdaCourt(
                            () => readPracticeActivity(room.world).repEpoch,
                        ),
                    }),
                );
            expect(view()).toBe(LobbyView.Menu);
            expect((await start(LessonId.Smash)).status).toBe(
                CommandStatus.Accepted,
            );
            expect(view()).toBe(LobbyView.Practice);
            expect((await press(LessonAction.Exit)).status).toBe(
                CommandStatus.Accepted,
            );
            await room.play(0.2);
            expect(view()).toBe(LobbyView.Menu);
            expect(ada.player.get(PracticeProgressTrait)?.onboarding).toBe(
                Onboarding.Skipped,
            );
            await room.play(0.5);
            await room.playUntil(
                sendCommand(ada.world, lobbies.commands.practice, {}),
            );
            await room.play(0.2);
            expect(view()).toBe(LobbyView.Practice);
            await room.play(0.5);
            await start(LessonId.Lift);
            await press(LessonAction.Exit);
            await room.play(0.2);
            expect(view()).toBe(LobbyView.Menu);
            await room.play(0.5);
            await start(LessonId.Smash);
            expect((await press(LessonAction.Skip)).status).toBe(
                CommandStatus.Accepted,
            );
            await room.play(0.2);
            expect(
                onAdaCourt(() => readPracticeActivity(room.world).activity),
            ).toBe(PracticeActivity.Lesson);
            expect((await press(LessonAction.Exit)).status).toBe(
                CommandStatus.Accepted,
            );
            await room.play(0.2);
            expect(
                onAdaCourt(() => readPracticeActivity(room.world).activity),
            ).toBe(PracticeActivity.Open);
            expect(view()).toBe(LobbyView.Menu);
            expect(ada.player.get(PracticeProgressTrait)?.onboarding).toBe(
                Onboarding.Done,
            );
        } finally {
            await room.close();
        }
    },
    120_000,
);

vitestIt.for(["ready", "next", "previous"])(
    "refuses %s, a menu action the lesson no longer takes, as malformed",
    { timeout: 120_000 },
    async (action) => {
        const room = await startTestRoom({ game, scene: () => null, seed: 1 });
        try {
            const ada = await room.joinPage({
                name: "Ada",
                seed: 1,
                link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
            });
            await room.play(1);
            //  A lesson from Home runs on Ada's own court.
            const onAdaCourt = <Value>(read: () => Value) =>
                runInCourt(room.world, readEntityCourt(ada.player), read);
            await room.playUntil(
                sendCommand(ada.world, drills.commands.startLesson, {
                    ...readActivityStamp(ada.world),
                    lessonId: LessonId.Set,
                }),
            );
            const sent = room.playUntil(
                sendCommand(ada.world, drills.commands.lessonAction, {
                    ...readActivityStamp(ada.world),
                    action: action as LessonAction,
                    expectedEpoch: onAdaCourt(
                        () => readPracticeActivity(room.world).repEpoch,
                    ),
                }),
            );
            expect(await sent).toMatchObject({
                status: CommandStatus.Refused,
                reason: "malformed",
            });
            expect(
                onAdaCourt(() => readPracticeActivity(room.world).activity),
            ).toBe(PracticeActivity.Lesson);
        } finally {
            await room.close();
        }
    },
);
