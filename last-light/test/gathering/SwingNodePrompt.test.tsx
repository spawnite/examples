// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { WorldProvider, type InteractPromptProps } from "@spawnite/engine";
import {
    addOrSetTrait,
    ClipSlot,
    ItemInHandTrait,
    playClip,
    readTickRate,
    requireAuthority,
} from "@spawnite/engine/core";
import { addItem, useInventory } from "@spawnite/engine/inventory";
import {
    it,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { expect, onTestFinished, vi } from "vitest";
import { game } from "../../src/game";
import { placeSite } from "../../src/gathering/forestSites";
import { chopClip, chopSeconds, NodeKind } from "../../src/gathering/resources";
import { readClickCommand } from "../../src/gathering/SwingClick";
import { SwingNodePrompt } from "../../src/gathering/SwingNodePrompt";
import { Tool } from "../../src/gathering/tool";
import { ToolCarryAction, ToolCarryTrait } from "../../src/woodsman/toolCarry";

// The engine's prompt uses a canvas portal. Draw its children here to
// inspect the game-owned hint.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    InteractPrompt: ({ children, enabled }: InteractPromptProps) =>
        enabled ? <div>{children}</div> : null,
}));

function standByTree(
    createTestWorld: CreateTestWorld,
    action: ToolCarryAction,
) {
    const { world } = createTestWorld({
        plugins: game.plugins,
        room: game.room,
        worlds: game.worlds,
    });
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addItem(authority, character, { item: Tool.Axe, count: 1 });
    addOrSetTrait(authority, character, ItemInHandTrait, {
        right: Tool.Axe,
        left: null,
    });
    addOrSetTrait(authority, character, ToolCarryTrait, {
        tool: Tool.Axe,
        action,
        play: 1,
    });
    useInventory.setState({
        hotbarSlots: [null, null, { item: Tool.Axe, count: 1 }],
        selectedHotbarSlot: 2,
    });
    onTestFinished(() =>
        useInventory.setState(useInventory.getInitialState(), true),
    );
    const tree = placeSite(
        { id: "tree", kind: NodeKind.MarkedTree, x: 0, z: -1 },
        () => 0,
    );
    const view = render(
        <WorldProvider world={world}>
            <SwingNodePrompt site={tree} entity={world.spawn()} />
        </WorldProvider>,
    );
    return { world, character, tree, view };
}

it("says nothing at a tree while the axe is on its way to the hand, and once it is there", async ({
    createTestWorld,
}) => {
    const { world, character, tree, view } = standByTree(
        createTestWorld,
        ToolCarryAction.Equip,
    );
    expect(view.container.textContent).toBe("");
    await act(async () => {
        addOrSetTrait(requireAuthority(world), character, ToolCarryTrait, {
            tool: Tool.Axe,
            action: ToolCarryAction.Carry,
            play: 1,
        });
    });
    //  The click swings, and the tree names neither it nor its wood.
    expect(readClickCommand(character, tree)).toBe("swing");
    expect(view.container.textContent).toBe("");
});

it("says nothing through a stroke, whose click is free again one step before the room's swing ends", async ({
    createTestWorld,
}) => {
    const { world, character, tree, view } = standByTree(
        createTestWorld,
        ToolCarryAction.Carry,
    );
    const stepSeconds = 1 / readTickRate(world);
    //  The tool put off the hotbar mid-stroke asks for nothing either.
    await act(async () => {
        useInventory.setState({ hotbarSlots: [], selectedHotbarSlot: null });
        playClip(requireAuthority(world), character, chopClip, {
            slot: ClipSlot.UpperBody,
            start: chopSeconds - 3 * stepSeconds,
        });
    });
    expect(view.container.textContent).toBe("");
    expect(readClickCommand(character, tree)).toBeNull();
    await act(async () => {
        playClip(requireAuthority(world), character, chopClip, {
            slot: ClipSlot.UpperBody,
            start: chopSeconds - 2 * stepSeconds,
        });
    });
    expect(readClickCommand(character, tree)).toBe("swing");
});

it("names the pick at an ore outcrop while the axe is in hand, and nothing once the pick is", async ({
    createTestWorld,
}) => {
    const { world, character } = standByTree(
        createTestWorld,
        ToolCarryAction.Carry,
    );
    useInventory.setState({
        hotbarSlots: [
            null,
            null,
            { item: Tool.Axe, count: 1 },
            { item: Tool.Pick, count: 1 },
        ],
    });
    const ore = placeSite(
        { id: "ore", kind: NodeKind.OreOutcrop, x: 0, z: -1 },
        () => 0,
    );
    const view = render(
        <WorldProvider world={world}>
            <SwingNodePrompt site={ore} entity={world.spawn()} />
        </WorldProvider>,
    );
    expect(view.container.textContent).toContain("Equip pick");
    await act(async () => {
        const write = requireAuthority(world);
        addOrSetTrait(write, character, ItemInHandTrait, {
            right: Tool.Pick,
            left: null,
        });
        addOrSetTrait(write, character, ToolCarryTrait, {
            tool: Tool.Pick,
            action: ToolCarryAction.Carry,
            play: 1,
        });
        useInventory.setState({ selectedHotbarSlot: 3 });
    });
    expect(view.container.textContent).toBe("");
});
