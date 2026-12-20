// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorldDirectoryStatus } from "@spawnite/engine";
import { IslandListNotice } from "../../src/lobby/IslandListNotice";
import { useLobby } from "../../src/lobby/lobbyStore";

//  A late list says so over the lobby's sea and offers Try again, and an
//  unavailable one says it is not showing and offers a reload. A list that
//  answered, or one still inside the loading screen's hold, says nothing.

let status = WorldDirectoryStatus.Loading;
const restartGame = vi.fn();

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    useWorldDirectory: () => ({ status, directory: null }),
    restartGame: () => restartGame(),
}));

afterEach(() => {
    status = WorldDirectoryStatus.Loading;
    restartGame.mockReset();
    useLobby.setState(useLobby.getInitialState(), true);
});

it("says nothing while the loading screen holds for the list", () => {
    render(<IslandListNotice />);
    expect(screen.queryByRole("status")).toBeNull();
});

it("says a late list is slow and offers Try again", () => {
    useLobby.setState({ isListLate: true });
    render(<IslandListNotice />);
    expect(screen.getByRole("status").textContent).toMatch(/slow/i);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(restartGame).toHaveBeenCalledOnce();
});

it("says an unavailable list is not showing, never that it failed, as after a sign-in that worked, and reloads on the press", () => {
    status = WorldDirectoryStatus.Unavailable;
    render(<IslandListNotice />);
    expect(screen.getByRole("status").textContent).toBe(
        "Your islands aren't showing right now.",
    );
    expect(restartGame).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reload game" }));
    expect(restartGame).toHaveBeenCalledOnce();
});

it("says nothing once the list has answered, however late", () => {
    status = WorldDirectoryStatus.Ready;
    useLobby.setState({ isListLate: true });
    render(<IslandListNotice />);
    expect(screen.queryByRole("status")).toBeNull();
});
