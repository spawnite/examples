// @vitest-environment node
import {
    CommandStatus,
    sendCommand,
    setTrait,
    writeCommand,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { describe, expect, vi } from "vitest";
import {
    CourtSwitch,
    readEntityCourt,
    runInCourt,
    setCourtSwitch,
    sharedCourt,
} from "../../../src/arena/courts";
import { game } from "../../../src/game";
import { findLobby, LobbyTrait, LobbyView } from "../../../src/lobby/lobby";
import {
    CourseAction,
    findPracticeActivity,
    LessonId,
    PracticeActivity,
    readActivityStamp,
    readPracticeActivity,
} from "../../../src/practice/activity";
import { DrillKind, DrillTrait, drills } from "../../../src/practice/drills";
import { room } from "../../../src/room";
import { isLobbyHome } from "../../../src/views/camera/lobbyCamera";
import {
    readSceneWhere,
    SceneWhere,
} from "../../../src/views/venue/sceneDetail";
import {
    readVenueScreen,
    VenueScreen,
} from "../../../src/views/venue/venueScreens";
import { practiceAtOnce } from "../../practice/practiceRoom";

//  The screen a page reads from the world itself: its lobby's view and the
//  practice record its court stands, as the venue reads them.

vi.setConfig({ testTimeout: 30_000 });

/** A lobby open on Practice with Ada on the shared court, its practice
 *  record standing. */
function openPractice(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({
        plugins: [...game.plugins, practiceAtOnce()],
        room,
        kind: "lobby",
    });
    const ada = addPlayer(made.world, { name: "Ada" });
    made.step(3);
    expect(findPracticeActivity(made.world)).toBeDefined();
    return { made, ada };
}

async function send(
    made: CreateTestWorldResult,
    command: Parameters<typeof sendCommand>[1],
    payload: object,
) {
    const sent = sendCommand(made.world, command, payload as never);
    made.step(3);
    return sent;
}

function setLobbyView(made: CreateTestWorldResult, view: LobbyView) {
    runAuthoritativeSystemForTest(made, (step) => {
        const lobby = findLobby(step.world);
        if (lobby) setTrait(step, lobby, LobbyTrait, { view });
    });
    made.step(1);
}

describe("readVenueScreen on the practice record", () => {
    it("reads free play as practice", ({ createTestWorld }) => {
        const { made } = openPractice(createTestWorld);
        expect(readPracticeActivity(made.world).activity).toBe(
            PracticeActivity.Open,
        );
        expect(readVenueScreen(made.world)).toBe(VenueScreen.Practice);
    });

    it("reads a drill and a lesson as practice", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        const drill = await send(made, drills.commands.startDrill, {
            ...readActivityStamp(made.world),
            drill: DrillKind.Smash,
        });
        expect(drill.status).toBe(CommandStatus.Accepted);
        expect(findPracticeActivity(made.world)?.get(DrillTrait)?.drill).toBe(
            DrillKind.Smash,
        );
        expect(readVenueScreen(made.world)).toBe(VenueScreen.Practice);
        const lesson = await send(made, drills.commands.startLesson, {
            ...readActivityStamp(made.world),
            lessonId: LessonId.Drive,
        });
        expect(lesson.status).toBe(CommandStatus.Accepted);
        expect(readPracticeActivity(made.world).activity).toBe(
            PracticeActivity.Lesson,
        );
        expect(readVenueScreen(made.world)).toBe(VenueScreen.Practice);
    });

    it("reads a running circuit as the course, and the home once it ends", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        const circuit = await send(made, drills.commands.startFlightCourse, {
            ...readActivityStamp(made.world),
            courseId: "bay-grand-lap",
        });
        expect(circuit.status).toBe(CommandStatus.Accepted);
        expect(readPracticeActivity(made.world).activity).toBe(
            PracticeActivity.FlightCourse,
        );
        expect(readVenueScreen(made.world)).toBe(VenueScreen.Course);
        //  The player leaves the circuit, back to the lobby's menu.
        const { repEpoch, activityId } = readPracticeActivity(made.world);
        const exit = await send(made, drills.commands.courseAction, {
            action: CourseAction.Exit,
            expectedEpoch: repEpoch,
            expectedActivityId: activityId,
        });
        expect(exit.status).toBe(CommandStatus.Accepted);
        expect(readPracticeActivity(made.world).activity).toBe(
            PracticeActivity.Open,
        );
        expect(readVenueScreen(made.world)).toBe(VenueScreen.Home);
    });

    it("reads a private court's lesson as practice under the lobby's menu, and the shared court as the home", ({
        createTestWorld,
    }) => {
        const { made, ada } = openPractice(createTestWorld);
        runAuthoritativeSystemForTest(made, (step) =>
            setCourtSwitch(step, { which: CourtSwitch.Lesson, isOn: true }),
        );
        made.step(3);
        //  Ada's lesson, sent from the shared court where she stands, opens a
        //  court of her own.
        runAuthoritativeSystemForTest(made, (step) =>
            writeCommand(step, ada, {
                command: drills.commands.startLesson,
                payload: {
                    ...readActivityStamp(step.world),
                    lessonId: LessonId.Drive,
                },
            }),
        );
        made.step(6);
        const court = readEntityCourt(ada);
        expect(court).not.toBe(sharedCourt);
        setLobbyView(made, LobbyView.Menu);
        expect(
            runInCourt(made.world, court, () => readVenueScreen(made.world)),
        ).toBe(VenueScreen.Practice);
        expect(
            runInCourt(made.world, sharedCourt, () =>
                readVenueScreen(made.world),
            ),
        ).toBe(VenueScreen.Home);
        expect(
            runInCourt(made.world, court, () => isLobbyHome(made.world)),
        ).toBe(false);
        expect(
            runInCourt(made.world, sharedCourt, () => isLobbyHome(made.world)),
        ).toBe(true);
        //  The scene's detail follows: the match's on the lesson's court,
        //  the lobby's on the shared court under the same menu.
        expect(
            runInCourt(made.world, court, () => readSceneWhere(made.world)),
        ).toBe(SceneWhere.Match);
        expect(
            runInCourt(made.world, sharedCourt, () =>
                readSceneWhere(made.world),
            ),
        ).toBe(SceneWhere.Lobby);
    });
});
