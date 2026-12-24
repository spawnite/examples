// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
    sendCommand,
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
import { addCargo, countCargo, removeCargo } from "@spawnite/engine/carrying";
import { limeJuice, orangeJuice, citrusTwist } from "../../src/juice/cargo";
import { findPressPart, SocketTrait } from "../../src/juice/stations";
import { workers } from "../../src/workers/workers";
import {
    HelpersTrait,
    HelperTraining,
    OrderKind,
} from "../../src/workers/helpers";
import { ArrivalPointers, Marker } from "../../src/hud/ArrivalPointers";
import { markerHandSeconds } from "../../src/hud/MarkerHand";
import { useHud } from "../../src/hud/hudStore";
import { TapKind } from "../../src/controls/tap";
import { WorldStanding } from "@spawnite/engine/core";
import { setWorldStanding } from "@spawnite/engine/testing";
import { join, plantOpening, openIsland, renderIsland, step } from "../island";
import { mountIsland, unmountIslands } from "./islandWorld";

//  A visitor's markers as the page draws them: they follow the dock's
//  chosen task when it moves on during the arrival, and a station that
//  comes ready later, such as a tree whose fruit ripens.

const seat = vi.hoisted(() => ({ player: undefined as Entity | undefined }));
vi.mock("@spawnite/engine", async (original) => {
    const engine = await original<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        usePlayer: () => seat.player,
        sendCommand: vi.fn(engine.sendCommand),
    };
});
//  drei's Html needs a canvas; its children stand in for it here.
vi.mock("@react-three/drei", async (original) => ({
    ...(await original<typeof import("@react-three/drei")>()),
    Html: ({ children }: { children: ReactNode }) => children,
}));

afterEach(async () => {
    vi.clearAllMocks();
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

it.each([
    { task: "sell-orange", second: orangeJuice, index: 1 },
    { task: "sell-blends", second: citrusTwist, index: 1 },
    { task: "sell-bottles", second: orangeJuice, index: 0 },
    { task: "sell-orange", second: citrusTwist, index: null },
    { task: "sell-bottles", second: orangeJuice, index: 1, boat: true },
    ...[
        { task: "sell-orange", match: orangeJuice },
        { task: "sell-blends", match: citrusTwist },
    ].flatMap(({ task, match }) => [
        { task, match, limes: 11, second: match, index: 0 },
        { task, match, limes: 12, second: match, index: 1 },
        { task, match, limes: 12, second: limeJuice, index: null },
    ]),
])("sells only for $task with limes then $second.name ($#)", async (sale) => {
    const { task, second, index } = sale;
    const { world } = await openIsland();
    const { player } = join(world);
    setWorldStanding(world, player, WorldStanding.Visitor);
    seat.player = player;
    const writer = requireAuthority(world);
    step(world);
    hireWorker(world);
    choose(world, task, 0);
    if ("match" in sale)
        setTrait(writer, world.query(HelpersTrait)[0], HelpersTrait, {
            bottlerTraining: HelperTraining.Capacity,
        });
    if ("boat" in sale && sale.boat)
        setTrait(writer, findBoat(world)!, BoatTrait, {
            state: BoatState.Moored,
            asks: [4],
            loaded: [1],
        });
    await renderIsland(world);
    const first = findPressPart(world, { part: "spout", press: 0 })!;
    const next = findPressPart(world, { part: "spout", press: 1 })!;
    const limes = "limes" in sale ? sale.limes : 1;
    addCargo(
        writer,
        first,
        Array.from({ length: limes }, () => ({ cargo: limeJuice })),
    );
    if ("match" in sale) addCargo(writer, first, [{ cargo: sale.match }]);
    addCargo(writer, next, [{ cargo: second }]);
    render(
        <WorldProvider world={world}>
            <ArrivalPointers isHidden={false} />
        </WorldProvider>,
    );
    fireEvent.click(screen.getByText("Sell"));
    if (index === null) expect(sendCommand).not.toHaveBeenCalled();
    else
        expect(sendCommand).toHaveBeenCalledWith(
            world,
            workers.commands.sendOrder,
            { kind: OrderKind.Carry, index },
        );
});

function arrivalPage(world: Island["world"], canPoint: boolean) {
    return (
        <WorldProvider world={world}>
            <ArrivalPointers isHidden={false} canPoint={canPoint} />
        </WorldProvider>
    );
}

it.each([false, true])(
    "remembers work during the introduction when the dock task changes (tapped %s)",
    async (tapped) => {
        const { world, ada } = await mountIsland({ isPublic: false });
        seat.player = ada;
        await act(async () => stepWorld(world));
        hireWorker(world);
        choose(world, "sell-bottles", 0);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const { rerender } = render(arrivalPage(world, false));
        expect(screen.queryByText("Sell")).toBeNull();
        if (tapped) {
            act(() =>
                useHud.getState().select({ kind: TapKind.Socket, index: 0 }),
            );
            act(() => useHud.getState().select(null));
        }
        // Settings covers the first eight seconds, then the caption takes five.
        act(() => void vi.advanceTimersByTime(13_000));
        rerender(arrivalPage(world, true));
        expect(screen.queryByText("Sell") !== null).toBe(!tapped);
        act(() => void vi.advanceTimersByTime(6_000));
        act(() => choose(world, "sell-orange", 1));
        expect(screen.queryByText("Sell") !== null).toBe(!tapped);
        act(() => void vi.advanceTimersByTime(6_000));
        expect(screen.queryByText("Sell")).toBeNull();
    },
);

it("waits to choose a ripe tree until the visitor can see its marker", async () => {
    const { world, ada } = await mountIsland({ isPublic: false });
    seat.player = ada;
    await act(async () => stepWorld(world));
    hireWorker(world);
    plantOpening(world);
    choose(world, "pick-oranges", 0);
    await act(async () => stepWorld(world));
    const { rerender } = render(arrivalPage(world, false));
    const trees = world
        .query(SocketTrait)
        .filter((tree) => countCargo(tree) > 0);
    expect(trees.length).toBeGreaterThan(0);
    for (const tree of trees)
        removeCargo(requireAuthority(world), tree, { count: countCargo(tree) });
    rerender(arrivalPage(world, true));
    expect(screen.queryByText("Pick")).toBeNull();
});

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

    fireEvent.click(screen.getByText("Pick"));
    expect(useHud.getState().selection?.kind).toBe(TapKind.Socket);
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

it("releases a held Pick when the marker switches trees", () => {
    const pick = vi.fn();
    const tree = (index: number) => (
        <Marker
            position={[0, 0, 0]}
            picture="lime-tree"
            label="Pick"
            target={{ kind: TapKind.Socket, index }}
            onPress={() => pick(index)}
        />
    );
    const { rerender } = render(tree(0));
    const button = screen.getByRole("button");
    button.focus();
    fireEvent.keyDown(button, { key: " " });
    rerender(tree(1));
    fireEvent.click(button);
    expect(pick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button"));
    expect(pick).toHaveBeenCalledWith(1);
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
