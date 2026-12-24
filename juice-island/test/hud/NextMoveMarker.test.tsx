// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { topLevel } from "../../src/land/levels";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
    requireAuthority,
    setTrait,
    WorldProvider,
    type Entity,
} from "@spawnite/engine";
import { editList } from "@spawnite/engine/core";
import { TutorialsTrait } from "@spawnite/engine/tutorials";
import { isSocketOpen } from "../../src/juice/chain";
import {
    findJuicery,
    findSocket,
    SocketTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { JuiceryTrait, type Juicery } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { useHud } from "../../src/hud/hudStore";
import { NextMoveMarker } from "../../src/hud/NextMove";
import { sockets } from "../../src/land/layout";
import { TapKind } from "../../src/controls/tap";
import {
    plantTutorial,
    walkTutorial,
    choreTutorials,
} from "../../src/controls/tutorials";
import { HelpersTrait, OrderKind } from "../../src/workers/helpers";
import { join, openBareIslandAt } from "../island";

//  The next move's marker in the world: a hire or a training is bought in
//  the shop, so its move marks no place, and the guide's step, about
//  another thing, never stands in for it.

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

it("marks the unlocked dock even when the room offers another pick", async () => {
    const { world } = await openBareIslandAt(2, null, 1_000_000);
    seat.player = join(world).player;
    const authority = requireAuthority(world);
    setTrait(authority, findSocket(world, 0)!, SocketTrait, { planted: true });
    setTrait(authority, findJuicery(world)!, JuiceryTrait, { goalCount: 2 });
    setTrait(authority, findTreasury(world)!, TreasuryTrait, { coins: 25 });
    editList(authority, seat.player, TutorialsTrait.fields.eligible).push(
        choreTutorials[OrderKind.Pick].name,
    );
    render(
        <WorldProvider world={world}>
            <NextMoveMarker />
        </WorldProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Buy" }));
    expect(useHud.getState().selection?.kind).toBe(TapKind.Counter);
});

it("leaves the press upgrade arrow clear when the first worker starts", async () => {
    const { world } = await openBareIslandAt(3, null, 1_000_000);
    seat.player = join(world).player;
    const authority = requireAuthority(world);
    setTrait(authority, findSocket(world, 0)!, SocketTrait, { planted: true });
    setTrait(authority, world.query(HelpersTrait)[0], HelpersTrait, {
        workers: 1,
    });
    setTrait(authority, findTreasury(world)!, TreasuryTrait, { coins: 79 });
    const { container } = render(
        <WorldProvider world={world}>
            <NextMoveMarker />
        </WorldProvider>,
    );
    expect(container.textContent).toBe("");
});

it("marks nothing for an affordable presser, whose move opens the shop", async () => {
    const { world } = await openBareIslandAt(topLevel, null, 1_000_000);
    seat.player = join(world).player;
    const authority = requireAuthority(world);
    setTrait(authority, findTreasury(world)!, TreasuryTrait, { coins: 2_000 });
    //  Every press and its upgrades bought, and every open lime spot
    //  planted, so a presser is the move that pays back soonest.
    const owned: Partial<Juicery> = {
        level: topLevel,
        fasterHandle: true,
        betterGearing: true,
        limeLabels: true,
        premiumBottles: true,
        secondPress: true,
        thirdPress: true,
    };
    setTrait(authority, findJuicery(world)!, JuiceryTrait, owned);
    const juicery = { ...JuiceryTrait.schema, ...owned };
    sockets.forEach(({ fruit }, socket) => {
        if (fruit === "lime" && isSocketOpen(juicery, socket))
            setTrait(authority, findSocket(world, socket)!, SocketTrait, {
                planted: true,
            });
    });

    const { container } = render(
        <WorldProvider world={world}>
            <NextMoveMarker />
        </WorldProvider>,
    );

    expect(container.textContent).toBe("");
});

it("marks the place of an affordable move on the island, such as the first lime tree's spot", async () => {
    const { world } = await openBareIslandAt(topLevel, null, 1_000_000);
    seat.player = join(world).player;
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 30,
    });

    const { container } = render(
        <WorldProvider world={world}>
            <NextMoveMarker />
        </WorldProvider>,
    );

    expect(container.textContent).toBe("Buy");
});

it.each([plantTutorial, walkTutorial, choreTutorials[OrderKind.Pick]])(
    "keeps the $name target clear before the hand appears",
    async (tutorial) => {
        const { world } = await openBareIslandAt(topLevel, null, 1_000_000);
        seat.player = join(world).player;
        const authority = requireAuthority(world);
        setTrait(authority, findTreasury(world)!, TreasuryTrait, { coins: 30 });
        editList(authority, seat.player, TutorialsTrait.fields.eligible).push(
            tutorial.name,
        );

        const { container } = render(
            <WorldProvider world={world}>
                <NextMoveMarker />
            </WorldProvider>,
        );

        expect(container.textContent).toBe("");
    },
);

it("opens the bubble of the spot its Buy tag marks when the tag is tapped", async () => {
    const { world } = await openBareIslandAt(topLevel, null, 1_000_000);
    seat.player = join(world).player;
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 30,
    });

    render(
        <WorldProvider world={world}>
            <NextMoveMarker />
        </WorldProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Buy" }));

    expect(useHud.getState().selection?.kind).toBe(TapKind.Socket);
});

it("stands over the guide's step while the move lacks coins", async () => {
    const { world } = await openBareIslandAt(topLevel, null, 1_000_000);
    seat.player = join(world).player;
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 12,
    });

    const { container } = render(
        <WorldProvider world={world}>
            <NextMoveMarker />
        </WorldProvider>,
    );

    expect(container.textContent).toBe("Plant");
});
