// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    requireWorldId,
    WorldDirectoryStatus,
    WorldRequestOutcome,
} from "@spawnite/engine";
import { LobbyHud } from "../../src/lobby/LobbyHud";
import { useLobby } from "../../src/lobby/lobbyStore";

//  The lobby's own screen: Close goes back to the island the page plays in
//  with no join, whatever the rows show, and Create new makes one island
//  and sails there, or says why it could not.

const create = vi.hoisted(() => vi.fn());
const join = vi.hoisted(() => vi.fn());
//  The lobby's caption and its hand read the player's tutorials, which
//  test/hud/SceneCaption.test.tsx covers with a world.
vi.mock("../../src/hud/SceneCaption", () => ({
    LobbyCaption: () => null,
    useIsCaptionDue: () => false,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    useWorldDirectory: () => ({
        status: WorldDirectoryStatus.Ready,
        directory: null,
        create,
        join,
    }),
}));
vi.mock("../../src/hud/islandIdentity", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/islandIdentity")>()),
    useSelfName: () => "Ada",
}));

beforeEach(() => useLobby.setState({ isOpen: true }));

afterEach(() => {
    create.mockReset();
    join.mockReset();
    useLobby.setState(useLobby.getInitialState(), true);
    document.body.replaceChildren();
});

async function press(name: string) {
    fireEvent.click(screen.getByRole("button", { name }));
    await act(() => Promise.resolve());
}

it("closes over the island the page plays in, with no join and no refusal left", async () => {
    //  No island picked, as on a public island, which no row lists.
    useLobby.getState().refuse("That island is full.");
    render(<LobbyHud />);

    await press("Close");

    expect(useLobby.getState()).toMatchObject({ isOpen: false, refusal: null });
    expect(join).not.toHaveBeenCalled();
});

it("makes one island from Create new and sails there", async () => {
    create.mockResolvedValue({
        outcome: WorldRequestOutcome.Done,
        refusal: null,
        message: null,
        worldId: requireWorldId("fresh"),
    });
    join.mockResolvedValue({ outcome: WorldRequestOutcome.Done });
    useLobby.getState().startNaming();
    render(<LobbyHud />);

    await press("Create");

    expect(create).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith({
        name: "Ada's Island",
        settings: { visitorsBuild: false },
    });
    expect(join).toHaveBeenCalledExactlyOnceWith({ worldId: "fresh" });
});

it("keeps the name form with the platform's reason when a make is refused", async () => {
    create.mockResolvedValue({
        outcome: WorldRequestOutcome.Refused,
        refusal: "world-limit",
        message: "You have made as many islands as you may.",
        worldId: null,
    });
    useLobby.getState().startNaming();
    render(<LobbyHud />);

    await press("Create");

    expect(join).not.toHaveBeenCalled();
    expect(
        screen.getByText("You have made as many islands as you may."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
});

it("offers Sign in beside the reason when the trial islands are full, which signing in answers", async () => {
    create.mockResolvedValue({
        outcome: WorldRequestOutcome.Refused,
        refusal: "trial-worlds-full",
        message: "Sign in to make your island.",
        worldId: null,
    });
    useLobby.getState().startNaming();
    render(<LobbyHud />);

    await press("Create");

    expect(useLobby.getState()).toMatchObject({
        isOpen: true,
        isNaming: false,
        refusal: "Sign in to make your island.",
        isSignInOffered: true,
    });
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
});
