// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
    type Entity,
} from "@spawnite/engine";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import {
    DockBoardTrait,
    dockTasks,
    findDockBoard,
} from "../../src/dock/dockBoard";
import { HelpersTrait } from "../../src/workers/helpers";
import { ArrivalPointers, Marker } from "../../src/hud/ArrivalPointers";
import { markerHandSeconds } from "../../src/hud/MarkerHand";
import { useHud } from "../../src/hud/hudStore";
import { TapKind } from "../../src/controls/tap";
import { WorldStanding } from "@spawnite/engine/core";
import { setWorldStanding } from "@spawnite/engine/testing";
import { join, plantOpening } from "../island";
import { mountIsland, unmountIslands } from "./islandWorld";

//  A visitor's markers as the page draws them: they follow the dock's
//  chosen task when it moves on during the arrival, and a station that
//  comes ready later, such as a tree whose fruit ripens.

const seat = vi.hoisted(() => ({ player: undefined as Entity | undefined }));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    usePlayer: () => seat.player,
}));
//  drei's Html needs a canvas; its children stand in for it here.
vi.mock("@react-three/drei", async (original) => ({
    ...(await original<typeof import("@react-three/drei")>()),
    Html: ({ children }: { children: ReactNode }) => children,
}));

afterEach(async () => {
    vi.useRealTimers();
    cleanup();
    useHud.setState(useHud.getInitialState(), true);
    seat.player = undefined;
    await unmountIslands();
});

type Island = Awaited<ReturnType<typeof mountIsland>>;

function choose(world: Island["world"], id: string, draw: number) {
    const row = dockTasks.find((each) => each.id === id)!;
    setTrait(requireAuthority(world), findDockBoard(world)!, DockBoardTrait, {
        places: [{ task: id, target: row.target, count: 0, draw }],
        chosen: 0,
    });
}

it("follows a task chosen after the visitor arrived", async () => {
    const { world, ada } = await mountIsland({ isPublic: false });
    seat.player = ada;
    act(() => {
        hireWorker(world);
        choose(world, "sell-bottles", 0);
    });
    render(
        <WorldProvider world={world}>
            <ArrivalPointers isHidden={false} />
        </WorldProvider>,
    );
    expect(screen.queryByText("Sell")).not.toBeNull();

    await act(async () => choose(world, "load-boats", 1));

    expect(screen.queryByText("Sell")).toBeNull();
});

/** Gives the island one worker, whom a visitor's tap sends. */
function hireWorker(world: Island["world"]) {
    setTrait(
        requireAuthority(world),
        world.query(HelpersTrait)[0],
        HelpersTrait,
        {
            workers: 1,
        },
    );
}

it("shows no marker to a visitor on an island with no worker, whose tap would send nobody", async () => {
    const { world, ada } = await mountIsland({ isPublic: false });
    seat.player = ada;
    await act(async () => stepWorld(world));
    act(() => {
        plantOpening(world);
        choose(world, "pick-oranges", 0);
    });
    //  Faked before the render, so a clock started on arrival would run
    //  out below.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pointers = (
        <WorldProvider world={world}>
            <ArrivalPointers isHidden={false} />
        </WorldProvider>
    );
    const { unmount } = render(pointers);
    await act(async () => stepWorld(world));
    expect(screen.queryByText("Pick")).toBeNull();

    //  A tap while waiting and the arrival's seconds both pass before the
    //  crew hires, and the marker still stands once it does.
    act(() => {
        useHud.getState().select({ kind: TapKind.Socket, index: 0 });
        vi.advanceTimersByTime(60_000);
    });
    await act(async () => {
        hireWorker(world);
        stepWorld(world);
    });
    expect(screen.queryByText("Pick")).not.toBeNull();

    //  Its seconds over, the marker stays away once Other islands, which
    //  takes the HUD down, gives way to the island again.
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.queryByText("Pick")).toBeNull();
    unmount();
    render(pointers);
    await act(async () => stepWorld(world));
    expect(screen.queryByText("Pick")).toBeNull();
});

it("shows a public island's player the markers with no worker hired, since the player's own islander goes", async () => {
    const { world } = await mountIsland({ isPublic: true });
    const { player } = join(world);
    setWorldStanding(world, player, WorldStanding.Visitor);
    seat.player = player;
    await act(async () => stepWorld(world));
    act(() => {
        plantOpening(world);
        choose(world, "pick-oranges", 0);
    });
    render(
        <WorldProvider world={world}>
            <ArrivalPointers isHidden={false} />
        </WorldProvider>,
    );
    await act(async () => stepWorld(world));

    expect(screen.queryByText("Pick")).not.toBeNull();
});

it("shows a Pick marker once a tree of its fruit ripens", async () => {
    const { world, ada } = await mountIsland({ isPublic: false });
    seat.player = ada;
    //  The first step settles the island's record, and the worker hired
    //  after it is the one a visitor's tap sends.
    await act(async () => stepWorld(world));
    act(() => {
        hireWorker(world);
        plantOpening(world);
        choose(world, "pick-oranges", 0);
    });
    render(
        <WorldProvider world={world}>
            <ArrivalPointers isHidden={false} />
        </WorldProvider>,
    );
    expect(screen.queryByText("Pick")).toBeNull();

    await act(async () => stepWorld(world));

    expect(screen.queryByText("Pick")).not.toBeNull();
});

it("leaves the moored boat out of sight to the boat's own marker", async () => {
    const { world, ada } = await mountIsland({ isPublic: false });
    seat.player = ada;
    act(() => {
        hireWorker(world);
        choose(world, "load-boats", 0);
        setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
            state: BoatState.Moored,
        });
    });
    render(
        <WorldProvider world={world}>
            <ArrivalPointers isHidden={false} />
        </WorldProvider>,
    );
    expect(screen.queryByText("Load")).not.toBeNull();

    act(() => useHud.getState().setBoatOutOfSight(true));

    expect(screen.queryByText("Load")).toBeNull();
});

it("starts the hand's wait again when the marker points at another place under the same word", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const at = (index: number) => (
        <Marker
            position={[0, 0, 0]}
            picture="apple"
            label="Pick"
            target={{ kind: TapKind.Socket, index }}
        />
    );
    const { rerender } = render(at(0));
    act(() => {
        vi.advanceTimersByTime(markerHandSeconds * 1000);
    });
    expect(document.querySelector("[data-marker-hand]")).not.toBeNull();

    rerender(at(1));

    expect(document.querySelector("[data-marker-hand]")).toBeNull();
});
