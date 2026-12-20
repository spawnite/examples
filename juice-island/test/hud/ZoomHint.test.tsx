// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import {
    MapCameraMove,
    readUnixSeconds,
    requireAuthority,
    stepWorld,
    useMenu,
    WorldProvider,
    type Entity,
    type MapCameraMoveContext,
    type PlayerEntity,
} from "@spawnite/engine";
import { setUnixSeconds } from "@spawnite/engine/testing";
import {
    completeTutorial,
    resetTutorials,
    type TutorialsTrait,
    type Tutorial,
} from "@spawnite/engine/tutorials";
import { Sheet, useHud } from "../../src/hud/hudStore";
import { ZoomHint, zoomHintSeconds } from "../../src/hud/ZoomHint";
import { plantTutorial } from "../../src/controls/tutorials";
import { join, openBareIsland, type World } from "../island";

//  The zoom hint on the page: it shows while the room says it is due and
//  no other tutorial's hand or sheet covers the island, goes on its own
//  after its time on the island's clock for the rest of the visit, unless
//  Show tutorials again starts over, and the player's own zoom ends it for
//  good. The map camera's report of the zoom is the engine's.

const held = vi.hoisted(() => ({
    player: undefined as PlayerEntity | undefined,
    active: null as Tutorial | null,
    complete: vi.fn(),
    onMove: null as ((context: MapCameraMoveContext) => void) | null,
}));
vi.mock("@spawnite/engine", async (original) => {
    const engine = await original<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ...(await import("@spawnite/testing/hud")).fakeHud(),
        usePlayer: () => held.player,
        useTrait: (entity: Entity | undefined, trait: typeof TutorialsTrait) =>
            engine.useTrait(entity, trait),
        //  The player's moves of a map camera, which a headless page
        //  mounts none of.
        useMapCameraPlayerMove: (
            onMove: (context: MapCameraMoveContext) => void,
        ) => {
            held.onMove = onMove;
        },
    };
});
vi.mock("@spawnite/engine/tutorials", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/tutorials")>()),
    useActiveTutorial: () => held.active,
    useCompleteTutorial: () => held.complete,
}));

/** The player's move of the map camera, as the engine reports it. */
const movePlayer = (move: MapCameraMove) =>
    act(async () => held.onMove!({ move }));

afterEach(() => {
    cleanup();
    held.player = undefined;
    held.active = null;
    held.complete.mockReset();
    held.onMove = null;
});

/** Completes `player`'s first tree, which makes the hint due, and steps
 *  the room. */
function completeFirstTree(world: World, player: PlayerEntity) {
    completeTutorial(requireAuthority(world), player, plantTutorial);
    stepWorld(world);
}

/** A fresh island with Ada on it, her zoom hint due. */
async function openDue() {
    const { world } = await openBareIsland();
    const ada = join(world).player;
    held.player = ada;
    completeFirstTree(world, ada);
    return { world, ada };
}

function mount(world: World) {
    return render(
        <WorldProvider world={world}>
            <ZoomHint />
        </WorldProvider>,
    );
}

const isHintShown = () => document.querySelector("[data-zoom-hint]") !== null;

/** Moves the island's clock on by `seconds` and steps the page. */
async function passSeconds(world: World, seconds: number) {
    await act(async () => {
        setUnixSeconds(world, readUnixSeconds(world) + seconds);
        stepWorld(world);
    });
}

it("shows once the room says it is due, and waits while another tutorial's hand shows", async () => {
    const { world } = await openBareIsland();
    held.player = join(world).player;
    const page = mount(world);
    expect(isHintShown()).toBe(false);

    await act(async () => {
        completeFirstTree(world, held.player!);
    });
    expect(isHintShown()).toBe(true);

    held.active = plantTutorial;
    page.rerender(
        <WorldProvider world={world}>
            <ZoomHint />
        </WorldProvider>,
    );
    expect(isHintShown()).toBe(false);
});

it("goes on its own after its time on the island's clock and stays gone for the visit", async () => {
    const { world } = await openDue();
    const page = mount(world);
    expect(isHintShown()).toBe(true);

    await passSeconds(world, zoomHintSeconds - 1);
    expect(isHintShown()).toBe(true);
    await passSeconds(world, 1);
    expect(isHintShown()).toBe(false);
    expect(held.complete).not.toHaveBeenCalled();
    //  A zoom after it went completes nothing.
    await movePlayer(MapCameraMove.Zoom);
    expect(held.complete).not.toHaveBeenCalled();

    //  Back from the lobby, the HUD mounts again on the same island.
    page.unmount();
    mount(world);
    await passSeconds(world, 1);
    expect(isHintShown()).toBe(false);
});

it("ends at the player's own zoom and completes the tutorial, and at no other move", async () => {
    const { world } = await openDue();
    mount(world);
    await movePlayer(MapCameraMove.Pan);
    await movePlayer(MapCameraMove.Turn);
    expect(isHintShown()).toBe(true);

    await movePlayer(MapCameraMove.Zoom);
    await movePlayer(MapCameraMove.Zoom);

    expect(isHintShown()).toBe(false);
    expect(held.complete).toHaveBeenCalledTimes(1);
});

/** Each cover the hint waits under, opened and closed. */
const covers = [
    {
        name: "a sheet",
        open: () => useHud.setState({ sheet: Sheet.More }),
        close: () => useHud.setState({ sheet: Sheet.None }),
    },
    {
        name: "a purchase's dialog",
        open: () => useHud.setState({ isConfirming: true }),
        close: () => useHud.setState({ isConfirming: false }),
    },
    {
        name: "the engine's menu",
        open: () => useMenu.getState().openMenu(),
        close: () => useMenu.getState().closeMenu(),
    },
];

it.each(covers)(
    "spends none of its time under $name",
    async ({ open, close }) => {
        onTestFinished(close);
        const { world } = await openDue();
        open();
        mount(world);
        await passSeconds(world, zoomHintSeconds);
        expect(isHintShown()).toBe(false);

        await act(async () => close());
        expect(isHintShown()).toBe(true);
        //  Opened partway, the cover starts its time over.
        await passSeconds(world, zoomHintSeconds - 1);
        await act(async () => open());
        await act(async () => close());
        await passSeconds(world, zoomHintSeconds - 1);
        expect(isHintShown()).toBe(true);
    },
);

it.each([
    ["went on its own", false],
    ["ended at a zoom", true],
])("shows again after Show tutorials again once it %s", async (_, isZoomed) => {
    const { world, ada } = await openDue();
    mount(world);
    if (isZoomed) await movePlayer(MapCameraMove.Zoom);
    else await passSeconds(world, zoomHintSeconds);
    expect(isHintShown()).toBe(false);

    await act(async () => {
        resetTutorials(requireAuthority(world), ada);
        stepWorld(world);
        completeFirstTree(world, ada);
    });
    expect(isHintShown()).toBe(true);
});
