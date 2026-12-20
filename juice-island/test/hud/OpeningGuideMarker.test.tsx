// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { WorldProvider, type Entity } from "@spawnite/engine";
import { useHud } from "../../src/hud/hudStore";
import {
    findGuideStep,
    GuideAction,
    OpeningGuideMarker,
} from "../../src/hud/OpeningGuide";
import {
    readUnixSeconds,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import { plotsMiddle } from "../../src/land/layout";
import { PlotCrop } from "../../src/land/layout";
import { TapKind } from "../../src/controls/tap";
import { join, openBareIsland, step } from "../island";
import { findNearestEmptySocket } from "../../src/juice/chain";
import {
    findSocket,
    SocketTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { findTreasury } from "../../src/juice/treasury";

//  The guide's marker yields to the bubble over the thing it marks, so
//  nothing stands behind the bubble's buttons.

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

afterEach(() => {
    cleanup();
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
