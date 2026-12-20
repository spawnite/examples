// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { requireWorldId, WorldRequestOutcome } from "@spawnite/engine";
import { useLobby } from "../../src/lobby/lobbyStore";
import { sailBy, useTapIsland } from "../../src/lobby/useSail";

//  A tap on an island picks it, and a tap on the picked island sails:
//  joins it, or on the island the page plays in, closes the lobby.

const join = vi.hoisted(() => vi.fn());
const transitionScene = vi.hoisted(() => vi.fn());
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    transitionScene.mockImplementation(engine.transitionScene);
    return {
        ...engine,
        transitionScene,
        useWorldDirectory: () => ({ join }),
    };
});

const cove = {
    worldId: requireWorldId("cove"),
    name: "Cove",
    isHere: false,
    friendOn: null,
};

afterEach(() => {
    join.mockReset();
    transitionScene.mockClear();
    useLobby.setState(useLobby.getInitialState(), true);
});

beforeEach(() => useLobby.setState({ isOpen: true }));

it("joins an island on its second tap, and not on its first", () => {
    join.mockResolvedValue({ outcome: WorldRequestOutcome.Done });
    const { result } = renderHook(() => useTapIsland());

    act(() => result.current(cove));
    expect(join).not.toHaveBeenCalled();
    expect(useLobby.getState().picked).toBe(cove.worldId);

    act(() => result.current(cove));
    expect(join).toHaveBeenCalledWith({ worldId: cove.worldId });
});

it("closes the lobby on a second tap of the island the page plays in", () => {
    const { result } = renderHook(() => useTapIsland());
    const here = { ...cove, isHere: true };

    act(() => result.current(here));
    expect(useLobby.getState().isOpen).toBe(true);
    act(() => result.current(here));
    expect(useLobby.getState().isOpen).toBe(false);
    expect(join).not.toHaveBeenCalled();
});

it("names the island it sails to on the sail's cover", () => {
    const { result } = renderHook(() => useTapIsland());
    const here = { ...cove, isHere: true };

    act(() => result.current(here));
    act(() => result.current(here));
    expect(transitionScene).toHaveBeenCalledWith(expect.any(Function), {
        screen: { title: "Cove", line: "Setting sail" },
    });
});

const refused = {
    outcome: WorldRequestOutcome.Refused,
    refusal: "not-found",
    message: "That island is gone.",
};

it.each([
    ["over the list", true],
    ["home from the menu", false],
])(
    "keeps the page on its island and shows the reason on the list when a sail %s is refused",
    async (_, isOpen) => {
        useLobby.setState({ isOpen });
        await act(async () => sailBy(() => Promise.resolve(refused)));
        expect(useLobby.getState()).toMatchObject({
            isOpen: true,
            refusal: "That island is gone.",
        });
    },
);

it("says a line of its own when the app never answers the join", async () => {
    const error = vi.spyOn(console, "error").mockReturnValue(undefined);

    await act(async () => sailBy(() => Promise.reject(new Error("gone"))));
    expect(useLobby.getState().refusal).toBe(
        "That island cannot be reached now.",
    );
    error.mockRestore();
});

it("opens nothing after a done join or one the player cancelled", async () => {
    useLobby.setState({ isOpen: false });

    for (const outcome of [
        WorldRequestOutcome.Done,
        WorldRequestOutcome.Cancelled,
    ])
        await act(async () =>
            sailBy(() =>
                Promise.resolve({ outcome, refusal: null, message: null }),
            ),
        );
    expect(useLobby.getState()).toMatchObject({ isOpen: false, refusal: null });
});
