// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import {
    easeMapCamera,
    loadMap,
    MapCameraEaseResult,
    MapCameraMove,
    type MapCameraMoveContext,
    readMapCamera,
} from "@spawnite/engine";
import {
    CommandStatus,
    createGameWorld,
    findCommandResult,
    requireAuthority,
    setTrait,
    writeCommand,
} from "@spawnite/engine/core";
import { openViewWriter } from "@spawnite/engine/testing";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { chain } from "../../src/juice/chain";
import {
    findJuicery,
    readJuicery,
    TreasuryTrait,
} from "../../src/juice/stations";
import { JuiceryTrait, readIslandLevel } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { game } from "../../src/tapGame";
import { islandLevels } from "../../src/land/levels";
import { frameIsland } from "../../src/views/IslandCamera";
import {
    levelHoldSeconds,
    useLevelPullBack,
    type LevelPullBackProps,
} from "../../src/views/LevelPullBack";
import { join, openBareIsland, step, stepRendered } from "../island";

//  Buying a level sends the map camera one move of the game's to the grown
//  island's framing, which the engine's easeMapCamera eases and gives way
//  to the player's input, as packages/engine/test/components/
//  MapCameraInput.test.ts and test/gameplay/camera/mapCameraEase.test.ts
//  prove. A page that opens at a level, or renders the same level again,
//  sends none.

/** A promise and the call that settles it, as `Promise.withResolvers`
 *  gives, which the project's library target does not hold yet. */
function settleLater<Value>() {
    let resolve!: (value: Value) => void;
    const promise = new Promise<Value>((settle) => {
        resolve = settle;
    });
    return { promise, resolve };
}

const held = vi.hoisted(() => ({
    onMove: null as ((context: MapCameraMoveContext) => void) | null,
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    //  The player's moves of a map camera, which a hook mounts none of.
    useMapCameraPlayerMove: (
        onMove: (context: MapCameraMoveContext) => void,
    ) => {
        held.onMove = onMove;
    },
    //  The move the hook sends, which the test reads rather than eases.
    easeMapCamera: vi.fn(() => Promise.resolve(MapCameraEaseResult.Landed)),
    //  Where the player had the view, which the return goes back to.
    readMapCamera: vi.fn(() => playerView),
}));

const playerView = { x: -3, z: 12, distance: 22 };

/** A desktop's screen, 1280 by 720. */
const aspect = 16 / 9;

beforeAll(() => loadMap("island"));

const closes: (() => Promise<void> | void)[] = [];
afterEach(async () => {
    for (const close of closes.splice(0)) await close();
    vi.mocked(easeMapCamera).mockClear();
    vi.mocked(readMapCamera).mockReset();
    vi.mocked(readMapCamera).mockImplementation(() => playerView);
    held.onMove = null;
    vi.useRealTimers();
});

it("sends one move to the bought level's framing, and none at the level the page opened on", async () => {
    const { world, unmount } = await openBareIsland();
    closes.push(async () => {
        await unmount();
        world.destroy();
    });
    const { player } = join(world);
    await stepRendered(world);
    const { writer, close } = openViewWriter(world);
    closes.push(close);
    const readLevel = () => readIslandLevel(readJuicery(world));
    const hook = renderHook(
        (props: LevelPullBackProps) => useLevelPullBack({ ...props, writer }),
        {
            initialProps: {
                level: readLevel(),
                view: frameIsland({ level: readLevel(), aspect }),
            },
        },
    );
    expect(easeMapCamera).not.toHaveBeenCalled();

    //  The next level, bought as a player does, its goal met and its price
    //  in the treasury.
    const authority = requireAuthority(world);
    const next = islandLevels[readLevel()];
    setTrait(authority, findJuicery(world)!, JuiceryTrait, {
        goalCount: next.goal!.count,
    });
    setTrait(authority, findTreasury(world)!, TreasuryTrait, {
        coins: next.price,
    });
    const id = writeCommand(authority, player, {
        command: chain.commands.upgradeIsland,
        payload: { level: readLevel() + 1 },
    });
    step(world);
    expect(findCommandResult(world, player, id)?.status).toBe(
        CommandStatus.Accepted,
    );
    expect(readLevel()).toBe(2);
    const framed = frameIsland({ level: 2, aspect });
    hook.rerender({ level: readLevel(), view: framed });
    expect(easeMapCamera).toHaveBeenCalledTimes(1);
    expect(easeMapCamera).toHaveBeenCalledWith(writer, {
        x: framed.x,
        z: framed.z,
        distance: framed.distance,
    });

    //  A render at the same level, such as a phone turned on its side,
    //  sends nothing, so a move the player's input ended stays ended.
    hook.rerender({
        level: readLevel(),
        view: frameIsland({ level: 2, aspect: 9 / 16 }),
    });
    expect(easeMapCamera).toHaveBeenCalledTimes(1);
    hook.unmount();
});

it("sends no move on the first level it reads, as a page that joins at a level opens on its opening view", () => {
    const world = createGameWorld(game);
    const { writer, close } = openViewWriter(world);
    closes.push(() => {
        close();
        world.destroy();
    });
    const initialProps: LevelPullBackProps = {
        level: undefined,
        view: undefined,
    };
    const hook = renderHook(
        (props: LevelPullBackProps) => useLevelPullBack({ ...props, writer }),
        { initialProps },
    );
    //  The lobby gives way to an island at level 4.
    hook.rerender({ level: 4, view: frameIsland({ level: 4, aspect }) });
    expect(easeMapCamera).not.toHaveBeenCalled();
});

/** A hook over a world with no island, which the return's tests drive
 *  level by level. */
function renderPullBack() {
    const world = createGameWorld(game);
    const { writer, close } = openViewWriter(world);
    closes.push(() => {
        close();
        world.destroy();
    });
    const initialProps: LevelPullBackProps = {
        level: 2,
        view: frameIsland({ level: 2, aspect }),
    };
    const hook = renderHook(
        (props: LevelPullBackProps) => useLevelPullBack({ ...props, writer }),
        { initialProps },
    );
    closes.push(() => hook.unmount());
    /** Buys `level`, as the room's record brings it. */
    const buy = (level: number) =>
        hook.rerender({ level, view: frameIsland({ level, aspect }) });
    /** Opens Other islands over the island at `level`: the lobby's camera
     *  stands over its own sea, and the island's framing is still known. */
    const openLobbyAt = (level: number) =>
        hook.rerender({
            level: undefined,
            view: frameIsland({ level, aspect }),
        });
    return { writer, buy, openLobbyAt, unmount: () => hook.unmount() };
}

/** Lets the move's promise settle, then the hold run out. */
async function holdThrough(seconds: number) {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
}

it("brings the view back to where the player had it once the grown island has held a while", async () => {
    vi.useFakeTimers();
    const { writer, buy } = renderPullBack();
    buy(3);
    const framed = frameIsland({ level: 3, aspect });
    vi.mocked(readMapCamera).mockImplementation(() => ({
        x: framed.x,
        z: framed.z,
        distance: framed.distance,
    }));
    await holdThrough(levelHoldSeconds - 0.5);
    expect(easeMapCamera).toHaveBeenCalledTimes(1);
    await holdThrough(1);
    expect(easeMapCamera).toHaveBeenCalledTimes(2);
    expect(easeMapCamera).toHaveBeenLastCalledWith(writer, playerView);
});

it("leaves the view where the player moved it during the hold, and where the player's input ended the move", async () => {
    vi.useFakeTimers();
    const { buy } = renderPullBack();
    buy(3);
    //  The player zoomed the view off the framing while it held.
    await holdThrough(0.5);
    held.onMove!({ move: MapCameraMove.Zoom });
    vi.mocked(readMapCamera).mockImplementation(() => ({
        x: 40,
        z: 0,
        distance: 30,
    }));
    await holdThrough(levelHoldSeconds + 1);
    expect(easeMapCamera).toHaveBeenCalledTimes(1);

    //  The player's input ends the next move out.
    vi.mocked(easeMapCamera).mockImplementationOnce(() => {
        held.onMove!({ move: MapCameraMove.Pan });
        return Promise.resolve(MapCameraEaseResult.Ended);
    });
    buy(4);
    await holdThrough(levelHoldSeconds + 1);
    expect(easeMapCamera).toHaveBeenCalledTimes(2);
});

it("brings the view back once after two levels bought in a row, to where it stood before the first", async () => {
    vi.useFakeTimers();
    const { writer, buy } = renderPullBack();
    const first = settleLater<MapCameraEaseResult>();
    vi.mocked(easeMapCamera).mockImplementationOnce(() => first.promise);
    buy(3);
    //  The first framing reads the view mid-move from here on.
    vi.mocked(readMapCamera).mockImplementation(() => ({
        x: 0,
        z: 0,
        distance: 50,
    }));
    buy(4);
    //  The second move replaces the first, which then ends.
    first.resolve(MapCameraEaseResult.Ended);
    const framed = frameIsland({ level: 4, aspect });
    vi.mocked(readMapCamera).mockImplementation(() => ({
        x: framed.x,
        z: framed.z,
        distance: framed.distance,
    }));
    await holdThrough(levelHoldSeconds + 1);
    expect(easeMapCamera).toHaveBeenCalledTimes(3);
    expect(easeMapCamera).toHaveBeenLastCalledWith(writer, playerView);
});

/** Stands the view at `level`'s framing, off it by `off` metres in x. */
function standAt(level: number, off = 0) {
    const framed = frameIsland({ level, aspect });
    vi.mocked(readMapCamera).mockImplementation(() => ({
        x: framed.x + off,
        z: framed.z,
        distance: framed.distance,
    }));
}

it("leaves the view where the player dragged it during the hold, however short the drag", async () => {
    vi.useFakeTimers();
    const { buy } = renderPullBack();
    buy(3);
    await holdThrough(1);
    //  A drag that ends inside the framing's slack is still the player's.
    held.onMove!({ move: MapCameraMove.Pan });
    standAt(3, 0.4);
    await holdThrough(levelHoldSeconds + 1);
    expect(easeMapCamera).toHaveBeenCalledTimes(1);
});

it("returns to the view from before the first level when another is bought on the way back", async () => {
    vi.useFakeTimers();
    const { writer, buy } = renderPullBack();
    buy(3);
    standAt(3);
    const back = settleLater<MapCameraEaseResult>();
    vi.mocked(easeMapCamera).mockImplementationOnce(() => back.promise);
    await holdThrough(levelHoldSeconds + 0.5);
    expect(easeMapCamera).toHaveBeenCalledTimes(2);
    //  Halfway back, the next level replaces the return.
    vi.mocked(readMapCamera).mockImplementation(() => ({
        x: 5,
        z: 6,
        distance: 30,
    }));
    buy(4);
    back.resolve(MapCameraEaseResult.Ended);
    standAt(4);
    await holdThrough(levelHoldSeconds + 1);
    expect(easeMapCamera).toHaveBeenCalledTimes(4);
    expect(easeMapCamera).toHaveBeenLastCalledWith(writer, playerView);
});

it("sends no move after the view unmounts while a move runs", async () => {
    vi.useFakeTimers();
    const { buy, unmount } = renderPullBack();
    const framing = settleLater<MapCameraEaseResult>();
    vi.mocked(easeMapCamera).mockImplementationOnce(() => framing.promise);
    buy(3);
    standAt(3);
    unmount();
    framing.resolve(MapCameraEaseResult.Landed);
    await holdThrough(levelHoldSeconds + 1);
    expect(easeMapCamera).toHaveBeenCalledTimes(1);
});

it("leaves the lobby's view alone as Other islands opens over the island and closes", async () => {
    const { buy, openLobbyAt } = renderPullBack();
    openLobbyAt(2);
    buy(2);
    expect(easeMapCamera).not.toHaveBeenCalled();
});

it("sends no return over the lobby's sea when Other islands opens during the hold", async () => {
    vi.useFakeTimers();
    const { buy, openLobbyAt } = renderPullBack();
    buy(3);
    standAt(3);
    await holdThrough(1);
    openLobbyAt(3);
    await holdThrough(levelHoldSeconds + 1);
    expect(easeMapCamera).toHaveBeenCalledTimes(1);
    buy(3);
    await holdThrough(levelHoldSeconds + 1);
    expect(easeMapCamera).toHaveBeenCalledTimes(1);
});

it("zooms back in when a tap or a follow moved the view across during the hold, keeping where it looks", async () => {
    vi.useFakeTimers();
    const { writer, buy } = renderPullBack();
    buy(3);
    const framed = frameIsland({ level: 3, aspect });
    vi.mocked(readMapCamera).mockImplementation(() => ({
        x: framed.x + 6,
        z: framed.z - 4,
        distance: framed.distance,
    }));
    await holdThrough(levelHoldSeconds + 0.5);
    expect(easeMapCamera).toHaveBeenCalledTimes(2);
    expect(easeMapCamera).toHaveBeenLastCalledWith(writer, {
        distance: playerView.distance,
    });
});

it("still zooms back in when a tap's move takes over the move out", async () => {
    vi.useFakeTimers();
    //  A station's tap replaces the move out, which ends, and its pan
    //  carries the zoom on to the framing.
    vi.mocked(easeMapCamera).mockImplementationOnce(() =>
        Promise.resolve(MapCameraEaseResult.Ended),
    );
    const { writer, buy } = renderPullBack();
    buy(3);
    const framed = frameIsland({ level: 3, aspect });
    vi.mocked(readMapCamera).mockImplementation(() => ({
        x: framed.x + 6,
        z: framed.z,
        distance: framed.distance - 3,
    }));
    await holdThrough(levelHoldSeconds + 0.5);

    expect(easeMapCamera).toHaveBeenCalledTimes(2);
    expect(easeMapCamera).toHaveBeenLastCalledWith(writer, {
        distance: playerView.distance,
    });
});

it("asks for the zoom back again when a tap's move replaces the way back", async () => {
    vi.useFakeTimers();
    const { writer, buy } = renderPullBack();
    buy(3);
    //  The way back ends before its first frame, replaced by a station's
    //  pan, which carries no zoom of its own.
    vi.mocked(easeMapCamera).mockImplementationOnce(() =>
        Promise.resolve(MapCameraEaseResult.Ended),
    );
    await holdThrough(levelHoldSeconds + 0.5);

    expect(easeMapCamera).toHaveBeenCalledTimes(3);
    expect(easeMapCamera).toHaveBeenLastCalledWith(writer, {
        distance: playerView.distance,
    });
});
