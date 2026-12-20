import { afterEach, expect, it, vi } from "vitest";
import { requireWorldId, TransitionCover } from "@spawnite/engine";
import { closeLobby, openLobby, useLobby } from "../../src/lobby/lobbyStore";

//  A page opens on the island it joined, and the lobby shows only where
//  the player opens Other islands or a Sail was refused.

const transitionScene = vi.hoisted(() => vi.fn());
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    transitionScene.mockImplementation(engine.transitionScene);
    return { ...engine, transitionScene };
});

afterEach(() => {
    transitionScene.mockClear();
    useLobby.setState(useLobby.getInitialState(), true);
});

it("starts a page on its island, with the lobby closed", () => {
    expect(useLobby.getInitialState().isOpen).toBe(false);
});

it("opens and closes over the island in place, behind a cover only where it is slow", () => {
    openLobby();
    expect(useLobby.getState()).toMatchObject({ isOpen: true, refusal: null });
    closeLobby();
    expect(useLobby.getState().isOpen).toBe(false);
    for (const [, options] of transitionScene.mock.calls)
        expect(options).toMatchObject({ cover: TransitionCover.IfSlow });
    expect(transitionScene).toHaveBeenCalledTimes(2);
});

it("opens on a refused sail's line, which the next opening drops", () => {
    openLobby("That island is full.");
    expect(useLobby.getState()).toMatchObject({
        isOpen: true,
        refusal: "That island is full.",
    });
    expect(transitionScene).toHaveBeenCalledOnce();
    //  Already open, a line changes nothing the scene draws.
    openLobby("That island is gone.");
    expect(useLobby.getState().refusal).toBe("That island is gone.");
    expect(transitionScene).toHaveBeenCalledOnce();
    closeLobby();
    openLobby();
    expect(useLobby.getState().refusal).toBeNull();
});

it("picks an island on its first tap and sails on a second tap of the picked island", () => {
    const home = requireWorldId("home");
    const sams = requireWorldId("sams");
    useLobby.getState().pick(null);

    expect(useLobby.getState().tapIsland(home)).toBe(false);
    expect(useLobby.getState().picked).toBe(home);
    //  A tap on another island moves the pick, and a tap on it then sails.
    expect(useLobby.getState().tapIsland(sams)).toBe(false);
    expect(useLobby.getState().picked).toBe(sams);
    expect(useLobby.getState().tapIsland(sams)).toBe(true);
    useLobby.getState().pick(null);
});
