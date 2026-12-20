// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    addOrSetTrait,
    readUnixSeconds,
    requireAuthority,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, countItem, InventoryTrait } from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { BenchItem } from "../../src/lantern/bench";
import { CraftQueueHud } from "../../src/lantern/CraftQueueHud";
import {
    CraftQueueTrait,
    readCraftQueue,
    type CraftOrder,
} from "../../src/lantern/craftQueue";

//  The craft queue over play: the head's name and seconds left, how many
//  wait behind it, and "Bag full" while its item waits for room.

const held: { character: Entity | undefined } = { character: undefined };
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCharacter: () => held.character,
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

const start = 1_800_000_000;

/** An order of `count` batches of `item`, its head begun at `started`. */
const order = (
    id: number,
    item: BenchItem,
    count: number,
    started = 0,
): CraftOrder => ({
    id,
    item,
    count,
    made: 1,
    cost: {},
    carried: 0,
    traded: null,
    slot: -1,
    startedAtSeconds: started,
});

it("shows the head's seconds left and the count behind it, then that the bag is full", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(world, start);
    const authority = requireAuthority(world);
    held.character = spawn(authority, {
        traits: [InventoryTrait({ stacks: [null] })],
    });
    const { container } = render(
        <WorldProvider world={world}>
            <CraftQueueHud />
        </WorldProvider>,
    );
    expect(container.textContent).toBe("");
    act(() => {
        addOrSetTrait(authority, held.character as Entity, CraftQueueTrait, {
            orders: [
                order(1, BenchItem.Bandage, 3, start - 1),
                order(2, BenchItem.Pick, 1),
            ],
            nextId: 3,
            isWaiting: false,
        });
        step();
    });
    const status = screen.getByRole("status", { name: "Crafting" });
    expect(status).toHaveTextContent("Bandage");
    expect(status).toHaveTextContent("3 more queued");
    expect(status).toHaveTextContent("3 s");
    act(() => {
        setUnixSeconds(world, readUnixSeconds(world) + 1);
        step();
    });
    expect(status).toHaveTextContent("2 s");
    act(() => {
        addOrSetTrait(authority, held.character as Entity, CraftQueueTrait, {
            orders: [order(1, BenchItem.Bandage, 3, start - 1)],
            nextId: 3,
            isWaiting: true,
        });
        step();
    });
    expect(screen.getByRole("status", { name: "Crafting" })).toHaveTextContent(
        "Bag full",
    );
});

it("shows each batch that lands for a few seconds, as Rust's +1 line, and not a cancel", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(world, start);
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    held.character = character;
    addPlayer(world, { name: "Ada", controlled: character });
    render(
        <WorldProvider world={world}>
            <CraftQueueHud />
        </WorldProvider>,
    );
    act(() => {
        addOrSetTrait(authority, character, CraftQueueTrait, {
            orders: [order(1, BenchItem.Bandage, 2, start)],
            nextId: 2,
            isWaiting: false,
        });
        step();
    });
    expect(screen.queryByRole("status", { name: "Crafted" })).toBeNull();
    //  The first batch lands, the second begins.
    act(() => {
        setUnixSeconds(world, start + 4);
        step();
    });
    expect(countItem(character, BenchItem.Bandage)).toBe(1);
    expect(screen.getByRole("status", { name: "Crafted" })).toHaveTextContent(
        "+1 Bandage",
    );
    //  It goes after a few seconds.
    act(() => {
        setUnixSeconds(world, start + 7);
        step();
    });
    expect(screen.queryByRole("status", { name: "Crafted" })).toBeNull();
    //  A cancel gives back what it took and shows nothing landed.
    act(() => {
        addOrSetTrait(authority, character, CraftQueueTrait, {
            orders: [],
            nextId: 2,
            isWaiting: false,
        });
        step();
    });
    expect(screen.queryByRole("status", { name: "Crafted" })).toBeNull();
});

it("counts every batch one step lands, and never a refund that adds the head's item", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(world, start);
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    held.character = character;
    addPlayer(world, { name: "Ada", controlled: character });
    render(
        <WorldProvider world={world}>
            <CraftQueueHud />
        </WorldProvider>,
    );
    act(() => {
        addOrSetTrait(authority, character, CraftQueueTrait, {
            orders: [
                order(1, BenchItem.Pick, 1, start),
                order(2, BenchItem.Bandage, 3),
            ],
            nextId: 3,
            isWaiting: false,
        });
        step();
    });
    //  A cancel behind the head whose refund puts a pick in the bag, as a
    //  refit's does, while the pick at the head still runs.
    act(() => {
        addItem(authority, character, { item: BenchItem.Pick, count: 1 });
        addOrSetTrait(authority, character, CraftQueueTrait, {
            orders: [order(1, BenchItem.Pick, 1, start)],
            nextId: 3,
            isWaiting: false,
        });
        step();
    });
    expect(countItem(character, BenchItem.Pick)).toBe(1);
    expect(screen.queryByRole("status", { name: "Crafted" })).toBeNull();
    //  Two bandages done by the same step land as one line.
    act(() => {
        addOrSetTrait(authority, character, CraftQueueTrait, {
            orders: [order(3, BenchItem.Bandage, 2, start)],
            nextId: 4,
            isWaiting: false,
        });
        setUnixSeconds(world, start + 8);
        step();
    });
    expect(countItem(character, BenchItem.Bandage)).toBe(2);
    expect(screen.getByRole("status", { name: "Crafted" })).toHaveTextContent(
        "+2 Bandage",
    );
});

it("names every recipe one step lands", ({ createTestWorld }) => {
    const { world, step } = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(world, start);
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    held.character = character;
    addPlayer(world, { name: "Ada", controlled: character });
    render(
        <WorldProvider world={world}>
            <CraftQueueHud />
        </WorldProvider>,
    );
    act(() => {
        addOrSetTrait(authority, character, CraftQueueTrait, {
            orders: [
                order(1, BenchItem.Bandage, 1, start),
                order(2, BenchItem.Pick, 1),
            ],
            nextId: 3,
            isWaiting: false,
        });
        step();
    });
    //  Past both timers in one step.
    act(() => {
        setUnixSeconds(world, start + 14);
        step();
    });
    expect(readCraftQueue(character).orders).toEqual([]);
    expect(screen.getByRole("status", { name: "Crafted" })).toHaveTextContent(
        "+1 Bandage, +1 Pick",
    );
});

/** Reads the fractional `turn` progress of `CooldownRim`'s conic-gradient. */
function readRimTurn(status: HTMLElement): number {
    const rim = status.querySelector<HTMLElement>(".cooldown-rim.rounded-full");
    const style = rim?.style.background || rim?.getAttribute("style") || "";
    const match = /([0-9.]+)turn/.exec(style);
    return match ? Number(match[1]) : Number.NaN;
}

it("fills the craft chip ring from exact fractional remaining time, resets across batches and cancels, and turns harm-red when the bag fills", ({
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins: game.plugins });
    //  Mount mid-batch with ~2.05 s left of a 4 s bandage (after one 0.05 s
    //  step): ring must start near 49% (~0.4875turn), not at the 25% a rounded
    //  3 s read would give.
    setUnixSeconds(world, start + 1.9);
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    held.character = character;
    addPlayer(world, { name: "Ada", controlled: character });
    render(
        <WorldProvider world={world}>
            <CraftQueueHud />
        </WorldProvider>,
    );
    act(() => {
        addOrSetTrait(authority, character, CraftQueueTrait, {
            orders: [
                order(1, BenchItem.Bandage, 2, start),
                order(2, BenchItem.Bandage, 1),
            ],
            nextId: 3,
            isWaiting: false,
        });
        step();
    });
    const status = screen.getByRole("status", { name: "Crafting" });
    expect(status).toHaveTextContent("3 s");
    const elapsed = readUnixSeconds(world) - start;
    expect(readRimTurn(status)).toBeCloseTo(elapsed / 4, 2);

    //  First batch lands and second begins: chip stays mounted and rim resets
    //  to the new batch's progress.
    act(() => {
        setUnixSeconds(world, start + 4);
        step();
    });
    expect(screen.getByRole("status", { name: "Crafting" })).toBe(status);
    expect(countItem(character, BenchItem.Bandage)).toBe(1);
    expect(status).toHaveTextContent("1 more queued");
    expect(readRimTurn(status)).toBeCloseTo(0, 2);

    //  Cancel order 1 mid-batch so equal-duration order 2 takes over: chip
    //  stays mounted and the rim starts fresh at 0turn.
    act(() => {
        setUnixSeconds(world, start + 6);
        addOrSetTrait(authority, character, CraftQueueTrait, {
            orders: [order(2, BenchItem.Bandage, 2, start + 6)],
            nextId: 3,
            isWaiting: false,
        });
        step();
    });
    expect(screen.getByRole("status", { name: "Crafting" })).toBe(status);
    expect(readRimTurn(status)).toBeCloseTo(0, 2);

    //  Fill every bag slot with picks so the finishing bandage waits for room
    //  and shows the harm-red ring, then free a slot and confirm recovery.
    const slotCount = character.get(InventoryTrait)?.stacks.length ?? 1;
    act(() => {
        addOrSetTrait(authority, character, InventoryTrait, {
            stacks: Array.from({ length: slotCount }, () => ({
                item: BenchItem.Pick,
                count: 1,
            })),
        });
        setUnixSeconds(world, start + 10);
        step();
    });
    expect(screen.getByRole("status", { name: "Crafting" })).toBe(status);
    expect(status).toHaveTextContent("Bag full: make room");
    const waitingRim = status.querySelector(".cooldown-rim.rounded-full");
    expect(waitingRim).not.toBeNull();
    expect(waitingRim?.className).toContain("var(--hud-harm-ink)");
    expect(readRimTurn(status)).toBeCloseTo(1, 2);

    //  Make room: the waiting bandage lands and the next batch resumes cleanly.
    act(() => {
        addOrSetTrait(authority, character, InventoryTrait, {
            stacks: Array.from({ length: slotCount }, () => null),
        });
        setUnixSeconds(world, start + 11);
        step();
    });
    expect(screen.getByRole("status", { name: "Crafting" })).toBe(status);
    expect(countItem(character, BenchItem.Bandage)).toBe(1);
    expect(status).toHaveTextContent("Crafting");
    expect(readRimTurn(status)).toBeCloseTo(0, 2);
});
