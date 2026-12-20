// @vitest-environment node
import {
    CommandStatus,
    readControlled,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
} from "@spawnite/engine/core";
import { afterEach, describe, expect, it } from "vitest";
import { rebuildArena } from "../../src/arena/arena";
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
    CourseAction,
    CourseId,
    findPracticeActivity,
    FlightCourseTrait,
    LessonAction,
    LessonId,
    PracticeActivity,
    PracticePhase,
    readActivityStamp,
    readPracticeActivity,
} from "../../src/practice/activity";
import { builtCourses } from "../../src/practice/courses";
import { DrillKind, drills } from "../../src/practice/drills";
import { tuningDefaults } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { startPracticeRoom } from "./practiceRoom";

//  Every way out of a Practice mode, in a real room with Practice open:
//  the party comes back to the lobby's menu, where its Practice page
//  stands, with the car parked, and never to free play on the court.

const timeout = 120_000;

async function openPractice() {
    const room = await startPracticeRoom({ game, scene: () => null, seed: 1 });
    const ada = await room.joinPage({
        name: "Ada",
        seed: 1,
        link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
    });
    await room.play(1);
    const [car] = readControlled(room.world, ada.player, CarTrait);
    if (!car) throw new Error("The page has no car.");
    expect(readView({ room })).toBe(LobbyView.Practice);
    return { room, ada, car };
}

type Opened = Awaited<ReturnType<typeof openPractice>>;

function readView({ room }: Pick<Opened, "room">) {
    return findLobby(room.world)?.get(LobbyTrait)?.view;
}

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
});

async function startCourse({ room, ada }: Opened, courseId: CourseId) {
    const sent = sendCommand(ada.world, drills.commands.startFlightCourse, {
        ...readActivityStamp(ada.world),
        courseId,
    });
    await room.play(0.3);
    expect(await sent).toMatchObject({ status: CommandStatus.Accepted });
}

async function leaveCourse({ room, ada }: Opened) {
    const sent = sendCommand(ada.world, drills.commands.courseAction, {
        ...readActivityStamp(ada.world),
        action: CourseAction.Exit,
        expectedEpoch: readPracticeActivity(room.world).repEpoch,
    });
    await room.play(0.3);
    expect(await sent).toMatchObject({ status: CommandStatus.Accepted });
}

async function startLesson({ room, ada }: Opened, lessonId: LessonId) {
    const sent = sendCommand(ada.world, drills.commands.startLesson, {
        ...readActivityStamp(ada.world),
        lessonId,
    });
    await room.play(0.3);
    expect(await sent).toMatchObject({ status: CommandStatus.Accepted });
}

async function pressLesson({ room, ada }: Opened, action: LessonAction) {
    const sent = sendCommand(ada.world, drills.commands.lessonAction, {
        ...readActivityStamp(ada.world),
        action,
        expectedEpoch: readPracticeActivity(room.world).repEpoch,
    });
    await room.play(0.3);
    expect(await sent).toMatchObject({ status: CommandStatus.Accepted });
}

/** Changes the circuit's record, as a finish or an old checkpoint does. */
function writeCourse(
    { room }: Opened,
    change: { courseId?: CourseId; phase?: PracticePhase },
) {
    return room.runAuthoritativeSystem((step) => {
        const record = findPracticeActivity(step.world);
        if (!record) throw new Error("No practice record.");
        setTrait(step, record, FlightCourseTrait, change);
    });
}

describe("leaving Practice", () => {
    it.each([
        {
            exit: "Leave course while the clock waits",
            leave: async (opened: Opened) => {
                await startCourse(opened, CourseId.BayFirstFlight);
                await leaveCourse(opened);
            },
        },
        {
            exit: "Leave course on the last circuit's result",
            leave: async (opened: Opened) => {
                const last = builtCourses[builtCourses.length - 1];
                await startCourse(opened, last);
                await writeCourse(opened, { phase: PracticePhase.Result });
                await opened.room.play(0.3);
                await leaveCourse(opened);
            },
        },
        {
            exit: "a circuit a rebuilt arena grows into",
            leave: async (opened: Opened) => {
                await startCourse(opened, CourseId.BayFirstFlight);
                await opened.room.runAuthoritativeSystem((step) => {
                    const record = findTuningEntity(step.world);
                    if (!record) throw new Error("No tuning record.");
                    setTrait(step, record, TuningTrait, { arenaWidth: 130 });
                    rebuildArena(step);
                });
            },
        },
        {
            exit: "a circuit the game no longer holds",
            leave: async (opened: Opened) => {
                await startCourse(opened, CourseId.BayFirstFlight);
                await writeCourse(opened, { courseId: CourseId.FullFlight });
            },
        },
        {
            exit: "Leave the tutorial",
            leave: async (opened: Opened) => {
                await startLesson(opened, LessonId.Lift);
                await pressLesson(opened, LessonAction.Exit);
            },
        },
        {
            exit: "Home from the tutorial finish card",
            leave: async (opened: Opened) => {
                await startLesson(opened, LessonId.Smash);
                await pressLesson(opened, LessonAction.Skip);
                await pressLesson(opened, LessonAction.Exit);
            },
        },
        {
            exit: "Practice menu in a pack",
            leave: async ({ room, ada }: Opened) => {
                const started = sendCommand(
                    ada.world,
                    drills.commands.startDrill,
                    { ...readActivityStamp(ada.world), drill: DrillKind.Smash },
                );
                await room.play(0.3);
                expect((await started).status).toBe(CommandStatus.Accepted);
                void sendCommand(ada.world, lobbies.commands.backToMenu, {});
            },
        },
    ])(
        "comes back to the lobby's menu with the car parked after $exit",
        async ({ leave }) => {
            const opened = await openPractice();
            close = () => opened.room.close();
            await leave(opened);
            await opened.room.play(0.5);
            const { world } = opened.room;
            expect(readPracticeActivity(world).activity).toBe(
                PracticeActivity.Open,
            );
            expect(readView(opened)).toBe(LobbyView.Menu);
            const at = readTrait(opened.car, TransformTrait)?.position;
            const spot = readMenuSpot(tuningDefaults, 0, 1);
            expect(at?.x).toBeCloseTo(spot.x, 0);
            expect(at?.z).toBeCloseTo(spot.z, 0);
        },
        timeout,
    );
});
