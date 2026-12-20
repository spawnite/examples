// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    type GameLoadingScreenProps,
    LoadingProblemKind,
    LoadingStage,
} from "@spawnite/engine";
import { LastLightLoadingScreen } from "../../src/hud/LastLightLoadingScreen";

afterEach(cleanup);

/** What Game hands the screen partway through a first load. */
const loading: GameLoadingScreenProps = {
    value: 0.4271,
    stage: LoadingStage.Assets,
    label: "Loading the game",
    problem: null,
    retry: () => undefined,
};

describe("LastLightLoadingScreen", () => {
    it("fills a determinate bar with the load's value in whole percents", () => {
        render(<LastLightLoadingScreen {...loading} />);
        const bar = screen.getByRole("progressbar", { name: "Loading" });
        expect(
            bar
                .closest<HTMLElement>(".ll-loading")
                ?.style.getPropertyValue("--loading-progress"),
        ).toBe("0.42");
    });

    it("keeps the engine's screen: its name, stage words and tagged mark", () => {
        render(<LastLightLoadingScreen {...loading} />);
        expect(
            screen.getByRole("heading", { name: "Last Light" }),
        ).toBeTruthy();
        expect(screen.getByText("Loading the game")).toBeTruthy();
        //  The command-line tools read the stage from the engine's mark.
        const mark = document.querySelector(
            '[role="progressbar"][aria-label="Loading"]',
        );
        expect(mark?.getAttribute("data-loading-stage")).toBe(
            LoadingStage.Assets,
        );
    });

    it("shows a room join's words with no bar, its value held at 0", () => {
        render(
            <LastLightLoadingScreen
                {...loading}
                value={0}
                stage={LoadingStage.Room}
                label="Joining the game"
            />,
        );
        expect(document.querySelector(".ll-loading-join")).toBeTruthy();
        expect(screen.getByText("Joining the game")).toBeTruthy();
    });

    it("marks a failure, so the bar stills, and shows its retry", () => {
        const retry = vi.fn();
        render(
            <LastLightLoadingScreen
                {...loading}
                retry={retry}
                problem={{
                    kind: LoadingProblemKind.Failure,
                    title: "The room is full",
                    detail: "",
                }}
            />,
        );
        expect(
            screen
                .getByRole("progressbar", { name: "Loading" })
                .hasAttribute("data-failed"),
        ).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "Reload" }));
        expect(retry).toHaveBeenCalledTimes(1);
    });
});
