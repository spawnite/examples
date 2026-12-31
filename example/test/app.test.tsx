import {
    act,
    cleanup,
    fireEvent,
    render,
    renderHook,
    screen,
    within,
} from "@testing-library/react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    expect,
    it,
    vi,
    onTestFinished,
} from "vitest";
import {
    controls,
    defineGame,
    Game,
    loadRapier,
    loadRecast,
    RoomPlay,
    Scene,
    useMessage,
} from "@spawnite/engine";
import { app } from "../src/app/app";
//  Loaded once here, as the file is collected, so the lazy import a case
//  makes finds it rather than transforming its graph inside the case.
import "../src/app/devtools";
import { openDevServerPage } from "@spawnite/engine/testing";
import { openAppFrame } from "@spawnite/engine/testing/page";
import { game } from "../src/game";
import { messages } from "../src/messages";
import { Lobby } from "../src/scenes/Lobby";
import { stubWebSocket } from "@spawnite/testing/web-socket";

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
//  The loading cover, which hides the devtools, waits for the navmesh wasm:
//  loaded here, its cold load stays out of the devtools case's wait.
beforeAll(loadRecast);
beforeEach(() => vi.stubEnv("GAME_ENGINE_VIEWS", "off"));

it("opens the lobby with the Play button, an empty wallet, the devtools and no dialog", async () => {
    //  The tests define no development mode, so the case opens the page.
    onTestFinished(openDevServerPage());
    await act(async () => {
        render(app);
    });

    expect(screen.getByTestId("canvas")).toHaveAttribute(
        "data-game-name",
        //  The game's name, which create sets to the project's.
        game.name,
    );
    await screen.findByRole("button", { name: "Play" });
    expect(screen.getByText("Coins 0")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    //  The devtools mount on the dev server's page.
    expect(
        await screen.findByRole("button", { name: "Spawnite" }),
    ).toBeInTheDocument();
});

afterEach(() => {
    //  Unmounted before the views come back on: the setup's cleanup runs
    //  after this, and a render in between would mount them in jsdom.
    cleanup();
    vi.unstubAllEnvs();
    window.history.replaceState(null, "", "/");
});

//  A player's page at an address, which holds no devtools grant.
async function mountProductionAppAt(search: string, signal: AbortSignal) {
    window.history.replaceState(null, "", search);
    signal.throwIfAborted();
    await act(async () => {
        render(app);
    });
}

//  Whether the game plays alone, read from its declaration as the app reads
//  it. Created with --room, the game declares a room, its lobby offers no
//  scene of the page's own, and appRoom.test.tsx covers the seat Play hands
//  it.
const playsAlone = game.room === undefined || game.room.play === RoomPlay.Alone;

//  Created with no --room, the game declares no room, and Play seats none.
it.runIf(playsAlone)("plays alone in the app's frame", async ({ signal }) => {
    const frame = openAppFrame();
    onTestFinished(frame.close);
    await frame.initialized;
    const sockets = stubWebSocket();

    await mountProductionAppAt("/", signal);

    await screen.findByRole("button", { name: "Platforms" });
    expect(sockets).toEqual([]);
});

it("shows the game alone on a player's page, even with ?debug", async ({
    signal,
}) => {
    await mountProductionAppAt("/?debug", signal);

    await screen.findByRole("button", { name: "Play" });
    //  Absence over findBy's whole wait, so a chunk that lands after the
    //  render is caught.
    await expect(
        screen.findByRole("button", { name: "Spawnite" }),
    ).rejects.toThrow();
});

//  A room steps one scene for every page, so the lobby of a page joined to
//  one offers no button to a scene of the page's own.
it.for([
    {
        page: "a page with no room's address",
        address: "/",
        rooms: [],
        platforms: playsAlone,
    },
    {
        page: "a page joined to a room",
        address: "/?room=ws://room.test:9000&name=Ada",
        rooms: ["ws://room.test:9000"],
        platforms: false,
    },
])(
    "offers Platforms beside Play in the lobby of $page: $platforms",
    async ({ address, rooms, platforms }, { signal }) => {
        //  No room runs, so the sockets never open, and the page stays joined
        //  to the room its address names.
        const sockets = stubWebSocket();
        await mountProductionAppAt(address, signal);

        await screen.findByRole("button", { name: "Play" });
        expect(sockets.map((socket) => socket.url)).toEqual(rooms);
        expect(
            screen.queryByRole("button", { name: "Platforms" }) !== null,
        ).toBe(platforms);
        if (!platforms) {
            pressNumber(2);
            expect(
                screen.getByRole("button", { name: "Play" }),
            ).toBeInTheDocument();
        }
    },
);

/** The guide's row that `prompt` stands in. */
function findRow(prompt: HTMLElement) {
    const row = prompt.closest("div");
    if (!row) throw new Error("The prompt stands in no row.");
    return row;
}

/** Checks that the row says what `prompt` does before it, in whatever
 *  words the game gives it. */
function expectLabel(prompt: HTMLElement) {
    const label = findRow(prompt).firstElementChild;
    expect(label).not.toContainElement(prompt);
    expect(label).toHaveTextContent(/\S/);
}

it.runIf(playsAlone)(
    "teaches the meadow controls before Play and starts the run on 1",
    async ({ signal }) => {
        await mountProductionAppAt("/", signal);
        const play = await screen.findByRole("button", { name: "Play" });
        expect(play).toHaveAttribute("aria-keyshortcuts", "1");
        expect(screen.getByText("Look")).toBeInTheDocument();
        //  The move by the keys its prompt draws, and no kick in the guide
        //  before the run.
        const move = screen.getByText("WASD");
        expectLabel(move);
        const guide = findRow(move).parentElement;
        if (!guide) throw new Error("The rows stand in no guide.");
        expect(within(guide).queryByText("F")).toBeNull();
        pressNumber(1);
        expect(
            await screen.findByRole("img", { name: "Rings" }),
        ).toBeInTheDocument();
        expectLabel(screen.getByText("F"));
        expect(play).not.toBeInTheDocument();
    },
);

//  The creator can change the hint's wording in the message map.
function findClimbGoal() {
    const { result, unmount } = renderHook(() =>
        useMessage(messages["platforms.goal"]),
    );
    const hint = result.current;
    unmount();
    return screen.findByText(hint);
}

it.runIf(playsAlone)(
    "opens Platforms on 2 in a solo lobby",
    async ({ signal }) => {
        await mountProductionAppAt("/", signal);

        const climb = await screen.findByRole("button", { name: "Platforms" });
        expect(climb).toHaveAttribute("aria-keyshortcuts", "2");
        pressNumber(2);
        expect(await findClimbGoal()).toBeInTheDocument();
    },
);

it.runIf(playsAlone).for([
    {
        name: "Play",
        button: 3,
        glyph: "Y button",
        findOpened: () => screen.findByRole("img", { name: "Rings" }),
        hint: "B button",
    },
    {
        name: "Platforms",
        button: 5,
        glyph: "Right bumper",
        findOpened: findClimbGoal,
        hint: "A button",
    },
])(
    "opens $name from the lobby on the gamepad's $glyph",
    async ({ name, button, glyph, findOpened, hint }, { signal }) => {
        const pressPad = standPad();
        await mountProductionAppAt("/", signal);
        const choice = await screen.findByRole("button", { name });
        //  The left stick's press, which the lobby binds to nothing, takes
        //  the gamepad up.
        await pressPad(10);
        expect(within(choice).getByLabelText(glyph)).toBeInTheDocument();
        await pressPad(button);
        expect(await findOpened()).toBeInTheDocument();
        //  The scene's own hints follow the gamepad in hand: Kick in the run,
        //  Jump on the climb.
        expectLabel(screen.getByLabelText(hint));
    },
);

it.runIf(playsAlone)(
    "announces the lobby shortcuts the creator bound",
    async () => {
        const remapped = defineGame({
            name: "remapped",
            start: "lobby",
            plugins: [
                ...game.plugins,
                controls({
                    keys: { "runs.play": ["KeyJ"], "runs.platforms": [] },
                }),
            ],
        });
        await act(async () => {
            render(
                <Game game={remapped}>
                    <Scene name="lobby" component={Lobby} />
                </Game>,
            );
        });
        expect(
            await screen.findByRole("button", { name: "Play" }),
        ).toHaveAttribute("aria-keyshortcuts", "J");
        expect(
            screen.getByRole("button", { name: "Platforms" }),
        ).not.toHaveAttribute("aria-keyshortcuts");
    },
);

function pressNumber(number: number) {
    const key = { code: `Digit${number}`, key: String(number) };
    fireEvent.keyDown(window, key);
    fireEvent.keyUp(window, key);
}

/** Stands a gamepad at rest in the browser's list until the test ends, and
 *  gives a press of its button at a standard index, two frames down and
 *  two up. */
function standPad() {
    const buttons = Array.from({ length: 17 }, () => ({
        pressed: false,
        value: 0,
    }));
    const pad = {
        id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)",
        index: 0,
        mapping: "standard",
        axes: [0, 0, 0, 0],
        buttons,
    };
    const { navigator } = window;
    Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: () => [pad],
    });
    //  jsdom's page never has the focus, and the engine reads a gamepad
    //  only then.
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    onTestFinished(() => {
        Reflect.deleteProperty(navigator, "getGamepads");
        focus.mockRestore();
    });
    const waitFrames = () =>
        act(
            () =>
                new Promise<void>((resolve) =>
                    requestAnimationFrame(() =>
                        requestAnimationFrame(() => resolve()),
                    ),
                ),
        );
    return async (index: number) => {
        for (const pressed of [true, false]) {
            buttons[index] = { pressed, value: pressed ? 1 : 0 };
            await waitFrames();
        }
    };
}
