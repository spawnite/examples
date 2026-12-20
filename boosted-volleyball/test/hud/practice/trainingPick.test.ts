import {
    CommandStatus,
    createGameWorld,
    sendCommand,
} from "@spawnite/engine/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { game } from "../../../src/game";
import { useCoursePicker } from "../../../src/hud/coursePicker";
import { practiceWords } from "../../../src/hud/practice/practiceWords";
import { TileExtra } from "../../../src/hud/practice/tileKind";
import {
    readPickNotice,
    readPickRefusal,
    sendTrainingPick,
} from "../../../src/hud/practice/trainingPick";
import { startFirstLesson } from "../../../src/lobby/useHome";
import { CourseId } from "../../../src/practice/activity";
import { courseWords } from "../../../src/practice/courseWords";
import { sendCourtCommand } from "../../../src/practice/courtSender";
import { DrillKind, DrillRefusal, drills } from "../../../src/practice/drills";

//  What a pick on the Training page sends: one court command per pick, so
//  the room enters Practice and resets the chosen activity in one step.

vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    sendCommand: vi.fn(() => Promise.resolve({ status: "accepted" })),
}));
vi.mock("../../../src/practice/courtSender", () => ({
    sendCourtCommand: vi.fn(() => Promise.resolve({ status: "accepted" })),
}));
vi.mock("../../../src/lobby/useHome", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../src/lobby/useHome")>()),
    startFirstLesson: vi.fn(() => Promise.resolve({ status: "accepted" })),
}));

let world: ReturnType<typeof createGameWorld>;
beforeEach(() => {
    world = createGameWorld(game);
});
afterEach(() => {
    world.destroy();
    vi.mocked(sendCommand).mockClear();
    vi.mocked(sendCourtCommand).mockClear();
    vi.mocked(startFirstLesson).mockClear();
    useCoursePicker.getState().setStarting(false);
});

describe("a pick on the Training page", () => {
    it("starts a drill pack with one startDrill command so the room enters Practice atomically", async () => {
        const answer = await sendTrainingPick(world, DrillKind.Dig);
        expect(answer.status).toBe(CommandStatus.Accepted);
        expect(sendCommand).not.toHaveBeenCalled();
        expect(sendCourtCommand).toHaveBeenCalledOnce();
        expect(sendCourtCommand).toHaveBeenCalledWith(
            world,
            drills.commands.startDrill,
            { drill: DrillKind.Dig },
        );
    });

    it("starts Free play with one startDrill command so the room enters Practice atomically", async () => {
        const answer = await sendTrainingPick(world, DrillKind.FreePlay);
        expect(answer.status).toBe(CommandStatus.Accepted);
        expect(sendCommand).not.toHaveBeenCalled();
        expect(sendCourtCommand).toHaveBeenCalledOnce();
        expect(sendCourtCommand).toHaveBeenCalledWith(
            world,
            drills.commands.startDrill,
            { drill: DrillKind.FreePlay },
        );
    });

    it("returns the room's refusal directly to the Training page when refused from Home", async () => {
        vi.mocked(sendCourtCommand).mockResolvedValueOnce({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NotAlone,
        });
        const answer = await sendTrainingPick(world, DrillKind.Dig);
        expect(answer).toEqual({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NotAlone,
        });
    });

    it("starts the lesson and the flight course with their own commands, which enter Practice", async () => {
        await sendTrainingPick(world, TileExtra.Learn);
        expect(startFirstLesson).toHaveBeenCalledWith(world);
        await sendTrainingPick(world, TileExtra.Course);
        expect(sendCourtCommand).toHaveBeenCalledWith(
            world,
            drills.commands.startFlightCourse,
            { courseId: CourseId.BayFirstFlight },
        );
        expect(sendCommand).not.toHaveBeenCalled();
    });

    it("answers a course press while a start waits as pending, with nothing sent", async () => {
        useCoursePicker.getState().setStarting(true);
        const answer = await sendTrainingPick(world, TileExtra.Course);
        expect(answer.status).toBe(CommandStatus.Pending);
        expect(sendCourtCommand).not.toHaveBeenCalled();
    });
});

describe("a pick's refusal", () => {
    it.each([
        {
            name: "a busy court",
            reason: DrillRefusal.Busy,
            isSearchCancellable: false,
            line: practiceWords.busy,
        },
        {
            name: "a busy court a cancel would free",
            reason: DrillRefusal.Busy,
            isSearchCancellable: true,
            line: practiceWords.searchFirst,
        },
        {
            name: "a party on a solo pick",
            reason: DrillRefusal.NotAlone,
            isSearchCancellable: false,
            line: practiceWords.soloOnly,
        },
        {
            name: "no clear spawn for the course",
            reason: DrillRefusal.NoClearSpawn,
            isSearchCancellable: false,
            line: courseWords.tooSmallNow,
        },
        {
            name: "a reason with no word of its own",
            reason: "no-record",
            isSearchCancellable: false,
            line: practiceWords.tryAgain,
        },
    ])("reads $name", ({ reason, isSearchCancellable, line }) => {
        expect(
            readPickRefusal(
                { status: CommandStatus.Refused, reason },
                isSearchCancellable,
            ),
        ).toBe(line);
    });

    it("asks to try again where the answer was lost with the room", () => {
        expect(readPickRefusal({ status: CommandStatus.Unknown }, false)).toBe(
            practiceWords.tryAgain,
        );
    });
});

describe("the page's notice for a pick", () => {
    const busy = { status: CommandStatus.Refused, reason: DrillRefusal.Busy };
    const alone = {
        status: CommandStatus.Refused,
        reason: DrillRefusal.NotAlone,
    };

    it("asks to cancel the search while the search a held pick met still runs", () => {
        expect(
            readPickNotice(
                { answer: busy, isSearchHeld: true, isDuringSearch: true },
                { isSearching: true, isSearchCancellable: true },
            ),
        ).toBe(practiceWords.searchFirst);
    });

    it("drops a held pick's busy refusal once that search ends, a reply landing after the cancel included", () => {
        expect(
            readPickNotice(
                { answer: busy, isSearchHeld: true, isDuringSearch: true },
                { isSearching: false, isSearchCancellable: false },
            ),
        ).toBeNull();
    });

    it("keeps any other refusal after the search ends", () => {
        expect(
            readPickNotice(
                { answer: alone, isSearchHeld: true, isDuringSearch: true },
                { isSearching: false, isSearchCancellable: false },
            ),
        ).toBe(practiceWords.soloOnly);
        //  A pack starts through a search, so its busy court is a found
        //  match's, which no cancel answers.
        expect(
            readPickNotice(
                { answer: busy, isSearchHeld: false, isDuringSearch: true },
                { isSearching: true, isSearchCancellable: true },
            ),
        ).toBe(practiceWords.busy);
    });

    it("shows nothing before a pick", () => {
        expect(
            readPickNotice(null, {
                isSearching: false,
                isSearchCancellable: false,
            }),
        ).toBeNull();
    });
});
