import { act, cleanup, render, screen } from "@testing-library/react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    expect,
    it,
    onTestFinished,
    vi,
} from "vitest";
import { loadRapier } from "@spawnite/engine";
import { openAppFrame } from "@spawnite/engine/testing/page";
import { stubWebSocket } from "@spawnite/testing/web-socket";
import { app } from "../src/app/app";

//  The game as `spawnite create --room` writes it, with room: defineRoom()
//  in its defineGame: a game created so passes through untouched.
vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    const defineGame = ((options: Parameters<typeof core.defineGame>[0]) =>
        core.defineGame(
            options.room === undefined
                ? { room: core.defineRoom(), ...options }
                : options,
        )) as typeof core.defineGame;
    return { ...core, defineGame };
});

//  jsdom has no WebGL, and the views are off below: see
//  https://wiki.spawnite.com/engine/testing/headless/#a-whole-game-in-jsdom
vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);

vi.mock("@react-three/drei", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeDrei(importOriginal),
);

beforeAll(loadRapier);
beforeEach(() => vi.stubEnv("GAME_ENGINE_VIEWS", "off"));

afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    window.history.replaceState(null, "", "/");
});

//  Play frames the published page with no ?room=, and hands it the seat
//  it took in the game's room.
it("joins the room the app seats it in, with its ticket, in the app's frame", async () => {
    const room = "wss://rooms.test/room/9000/";
    //  No room runs: the case opens the socket itself.
    const sockets = stubWebSocket();
    const frame = openAppFrame({ seat: { room, ticket: "ticket-1" } });
    onTestFinished(frame.close);
    //  The page mounts while the app's init is on its way.
    render(app);
    await act(() => frame.initialized);

    expect(sockets.map((socket) => socket.url)).toEqual([room]);
    act(() => sockets[0]?.open());
    expect(JSON.parse(sockets[0]?.sent[0] as string)).toMatchObject({
        type: "join",
        seat: "ticket-1",
    });
});

//  An app that seats none, as one too old to read the seat sends its init:
//  the page joins no room and says so, and never plays the game alone.
it("refuses by name, and opens no socket, when the app's frame hands it no seat", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(vi.fn());
    onTestFinished(() => error.mockRestore());
    const sockets = stubWebSocket();
    const frame = openAppFrame({});
    onTestFinished(frame.close);
    render(app);
    await act(() => frame.initialized);

    expect(sockets).toEqual([]);
    expect(await screen.findByText("Couldn't join the game")).toBeDefined();
    expect(error).toHaveBeenCalledWith(
        expect.stringContaining("nothing names one for this page"),
    );
});

it("joins the room its address names outside the app, as spawnite play does", async () => {
    window.history.replaceState(null, "", "/?room=ws://localhost:8787");
    const sockets = stubWebSocket();

    await act(async () => {
        render(app);
    });

    expect(sockets.map((socket) => socket.url)).toEqual([
        "ws://localhost:8787",
    ]);
});
