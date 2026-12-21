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
import { sendCommand, WorldProvider, type Entity } from "@spawnite/engine";
import { useHud } from "../../src/hud/hudStore";
import {
    findGuideStep,
    GuideAction,
    OpeningGuideMarker,
} from "../../src/hud/OpeningGuide";
import {
    findEntity,
    createQuery,
    readUnixSeconds,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import { plotsMiddle } from "../../src/land/layout";
import { PlotCrop } from "../../src/land/layout";
import { TapKind } from "../../src/controls/tap";
import { join, openBareIsland, openBareIslandAt, step, wait } from "../island";
import { findNearestEmptySocket } from "../../src/juice/chain";
import {
    findPressPart,
    PressTrait,
    findSocket,
    SocketTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { addCargo } from "@spawnite/engine/carrying";
import { limeJuice } from "../../src/juice/cargo";
import { OrderKind } from "../../src/workers/helpers";
import { workers } from "../../src/workers/workers";
import { findTreasury } from "../../src/juice/treasury";

//  The guide's marker yields to the bubble over the thing it marks, so
//  nothing stands behind the bubble's buttons.

const seat = vi.hoisted(() => ({ player: undefined as Entity | undefined }));
vi.mock("@spawnite/engine", async (original) => {
    const engine = await original<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        sendCommand: vi.fn(engine.sendCommand),
        usePlayer: () => seat.player,
    };
});
//  drei's Html needs a canvas; its children stand in for it here.
vi.mock("@react-three/drei", async (original) => ({
    ...(await original<typeof import("@react-three/drei")>()),
    Html: ({ children }: { children: ReactNode }) => children,
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    seat.player = undefined;
    useHud.setState(useHud.getInitialState(), true);
});

it("hides while the bubble over its socket is open", async () => {
    const { world } = await openBareIsland(null, 1_000_000);
    seat.player = join(world).player;
    const socket = findNearestEmptySocket(world, {
        from: plotsMiddle,
        fruit: PlotCrop.Lime,
    });
    render(
        <WorldProvider world={world}>
            <OpeningGuideMarker />
        </WorldProvider>,
    );
    expect(screen.queryByText("Plant")).not.toBeNull();

    act(() =>
        useHud.getState().select({ kind: TapKind.Socket, index: socket ?? -1 }),
    );

    expect(screen.queryByText("Plant")).toBeNull();

    act(() => useHud.getState().select({ kind: TapKind.Boat, index: 0 }));

    expect(screen.queryByText("Plant")).not.toBeNull();
});

it("sends Pick to the ripe tree named by the tag", async () => {
    const { world } = await openBareIsland(null, 1_000_000);
    seat.player = join(world).player;
    setTrait(requireAuthority(world), findSocket(world, 0)!, SocketTrait, {
        planted: true,
        growStartedAtSeconds: readUnixSeconds(world),
    });
    wait(world, 61);
    render(
        <WorldProvider world={world}>
            <OpeningGuideMarker />
        </WorldProvider>,
    );
    fireEvent.click(screen.getByText("Pick"));
    expect(sendCommand).toHaveBeenCalledWith(
        world,
        workers.commands.sendOrder,
        { kind: OrderKind.Pick, index: 0 },
    );
    expect(useHud.getState().selection).toEqual({
        kind: TapKind.Socket,
        index: 0,
    });
});

it("never sells a bottle from a Hold tag when the press changes jobs", async () => {
    const { world } = await openBareIslandAt(2, null, 1_000_000);
    seat.player = join(world).player;
    const writer = requireAuthority(world);
    setTrait(writer, findSocket(world, 0)!, SocketTrait, { planted: true });
    setTrait(writer, findEntity(world, createQuery(PressTrait))!, PressTrait, {
        startedAtSeconds: readUnixSeconds(world),
    });
    const view = render(
        <WorldProvider world={world}>
            <OpeningGuideMarker />
        </WorldProvider>,
    );
    const hold = screen.getByText("Hold");
    act(() => {
        addCargo(writer, findPressPart(world, { part: "spout", press: 0 })!, [
            { cargo: limeJuice },
        ]);
        fireEvent.click(hold);
    });
    expect(sendCommand).not.toHaveBeenCalled();
    view.rerender(
        <WorldProvider world={world}>
            <OpeningGuideMarker />
        </WorldProvider>,
    );
    // The key or pointer pressed on Hold must not release on Sell.
    fireEvent.click(hold);
    expect(sendCommand).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Sell"));
    expect(sendCommand).toHaveBeenCalledWith(
        world,
        workers.commands.sendOrder,
        { kind: OrderKind.Carry, index: 0 },
    );
});

it("stands no marker over a growing tree, whose grow ring times it", async () => {
    const { world } = await openBareIsland(null, 1_000_000);
    seat.player = join(world).player;
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 0,
    });
    setTrait(requireAuthority(world), findSocket(world, 0)!, SocketTrait, {
        planted: true,
        growStartedAtSeconds: readUnixSeconds(world),
    });
    step(world);
    expect(findGuideStep(world, seat.player)?.action).toBe(GuideAction.Grow);

    render(
        <WorldProvider world={world}>
            <OpeningGuideMarker />
        </WorldProvider>,
    );

    expect(screen.queryByText("Growing")).toBeNull();
});
