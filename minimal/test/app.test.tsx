import { act, cleanup, render, screen } from "@testing-library/react";
import { cloneElement } from "react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    expect,
    it,
    vi,
    onTestFinished,
} from "vitest";
import { loadRapier, RoomPlay } from "@spawnite/engine";
import { app } from "../src/app/app";
//  Loaded once here, as the file is collected, so the lazy import a case
//  makes finds it rather than transforming its graph inside the case.
import "../src/app/devtools";
import { openDevServerPage } from "@spawnite/engine/testing";
import { openAppFrame } from "@spawnite/engine/testing/page";
import { stubWebSocket } from "@spawnite/testing/web-socket";
import { game } from "../src/game";

//  jsdom has no WebGL, and the views are off below: see
//  https://wiki.spawnite.com/engine/testing/headless/#a-whole-game-in-jsdom
vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);

vi.mock("@react-three/drei", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeDrei(importOriginal),
);

//  The loop suspends until the physics wasm is loaded; loaded first, the
//  render inside act settles in one pass.
beforeAll(loadRapier);
const playsAlone = game.room === undefined || game.room.play === RoomPlay.Alone;

beforeEach(() => {
    vi.stubEnv("GAME_ENGINE_VIEWS", "off");
    if (!playsAlone) {
        stubWebSocket();
        window.history.replaceState(null, "", "/?room=ws://localhost:8787");
    }
});

afterEach(() => {
    //  Unmounted before the views come back on: the setup's cleanup runs
    //  after this, and a render in between would mount them in jsdom.
    cleanup();
    vi.unstubAllEnvs();
    window.history.replaceState(null, "", "/");
});

//  A view can wait for an image that jsdom never loads. Test the devtools
//  grant without the loading screen that hides the button during that wait.
const page = cloneElement(app, { loadingScreen: false });

it("opens the game with the devtools on the dev server's page", async () => {
    //  The tests define no development mode, so the case opens the page.
    onTestFinished(openDevServerPage());
    await act(async () => {
        render(page);
    });

    expect(screen.getByTestId("canvas")).toHaveAttribute(
        "data-game-name",
        //  The game's name, which create sets to the project's.
        game.name,
    );
    expect(
        await screen.findByRole("button", { name: "Spawnite" }),
    ).toBeInTheDocument();
});

//  appRoom.test.tsx checks the seat the app hands a room game.
it.runIf(playsAlone)("plays alone in the app's frame", async () => {
    const frame = openAppFrame();
    onTestFinished(frame.close);
    await frame.initialized;
    const sockets = stubWebSocket();

    await act(async () => {
        render(app);
    });

    expect(screen.getByTestId("canvas")).toBeInTheDocument();
    expect(sockets).toEqual([]);
});

it("hides the devtools on a player's page, which holds no grant", async () => {
    await act(async () => {
        render(page);
    });

    expect(screen.getByTestId("canvas")).toBeInTheDocument();
    //  Absence over findBy's whole wait, so a chunk that lands after the
    //  render is caught.
    await expect(
        screen.findByRole("button", { name: "Spawnite" }),
    ).rejects.toThrow();
});
