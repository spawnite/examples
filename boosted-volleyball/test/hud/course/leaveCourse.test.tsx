// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createGameWorld } from "@spawnite/engine/core";
import { WorldProvider } from "@spawnite/engine";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { game } from "../../../src/game";
import { CourseHud } from "../../../src/hud/CourseHud";
import { HomePage, useHomePage } from "../../../src/lobby/homePage";
import {
    CourseAction,
    CourseId,
    FlightCourseTrait,
    PracticeActivity,
    PracticeActivityTrait,
    PracticePhase,
} from "../../../src/practice/activity";
import { sendCourtCommand } from "../../../src/practice/courtSender";
import { courseWords } from "../../../src/practice/courseWords";
import { drills } from "../../../src/practice/drills";

//  Leave course from a running circuit: the room hears the exit, and the
//  lobby's menu opens on the Practice page, after a page reload too.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children: ReactNode }) => children,
    InputPrompt: () => <kbd>key</kbd>,
    useAction: () => undefined,
    useFreeCursor: () => undefined,
    takeInput: () => () => undefined,
    //  An item of the engine's menu draws in place as a menu item.
    MenuItem: ({ label, onPress }: { label: string; onPress: () => void }) => (
        <button type="button" role="menuitem" onClick={onPress}>
            {label}
        </button>
    ),
}));
vi.mock("../../../src/practice/courtSender", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/practice/courtSender")
    >()),
    sendCourtCommand: vi.fn(() => Promise.resolve({ status: "accepted" })),
}));

const world = createGameWorld(game);
afterEach(() => {
    cleanup();
    world.destroy();
    useHomePage.setState({ page: HomePage.Modes });
});

it("sends the exit and opens the lobby on the Practice page", () => {
    world.spawn(
        PracticeActivityTrait({
            activity: PracticeActivity.FlightCourse,
            repEpoch: 4,
        }),
        FlightCourseTrait({
            courseId: CourseId.BayFirstFlight,
            phase: PracticePhase.Running,
            repEpoch: 4,
        }),
    );
    render(
        <WorldProvider world={world}>
            <CourseHud />
        </WorldProvider>,
    );
    //  As a reload leaves it: the page never saw the course start.
    expect(useHomePage.getState().page).toBe(HomePage.Modes);
    screen.getByRole("menuitem", { name: courseWords.exit }).click();
    expect(sendCourtCommand).toHaveBeenCalledWith(
        world,
        drills.commands.courseAction,
        { action: CourseAction.Exit, expectedEpoch: 4 },
    );
    expect(useHomePage.getState().page).toBe(HomePage.Training);
});
