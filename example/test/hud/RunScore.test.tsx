import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    type MatchScreenProps,
    MatchOutcome,
    MatchState,
} from "@spawnite/engine/matches";
import { RunScore } from "../../src/hud/RunScore";

const fixture = vi.hoisted(() => ({
    won: false,
    reset: vi.fn(async () => undefined),
    go: vi.fn(),
}));

//  Draw the HUD in place and keep the scene and match commands observable.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    useScenes: () => ({ go: fixture.go }),
}));
vi.mock("@spawnite/engine/matches", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/matches")>()),
    MatchScreen: ({ victoryText, actions }: MatchScreenProps) => (
        <>
            {victoryText}
            {actions}
        </>
    ),
    useMatch: () => ({
        score: fixture.won ? 3 : 2,
        scoreToWin: 3,
        state: fixture.won ? MatchState.Ended : MatchState.Playing,
        outcome: fixture.won ? MatchOutcome.Victory : MatchOutcome.None,
        reset: fixture.reset,
    }),
}));

afterEach(() => {
    fixture.won = false;
    vi.clearAllMocks();
});

it("shows rings cleared out of the total without a clock", () => {
    render(<RunScore />);
    expect(screen.getByRole("img", { name: "Rings" })).toBeVisible();
    expect(screen.getByText("2/3")).toBeVisible();
    expect(screen.queryByRole("img", { name: "Seconds left" })).toBeNull();
});

it("keeps the player in the game on the result's first action", async () => {
    fixture.won = true;
    render(<RunScore />);
    expect(screen.getByText("All rings cleared!")).toBeVisible();
    const [first, second] = screen.getAllByRole("button");
    expect(first).toHaveAccessibleName("Play again");
    expect(second).toHaveAccessibleName("Back to lobby");
    await act(async () => {
        fireEvent.click(first);
    });
    expect(fixture.reset).toHaveBeenCalledOnce();
    expect(fixture.go).not.toHaveBeenCalled();
});

it("can leave the result without resetting the match for everyone", () => {
    fixture.won = true;
    render(<RunScore />);
    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));
    expect(fixture.go).toHaveBeenCalledWith("lobby");
    expect(fixture.reset).not.toHaveBeenCalled();
});
