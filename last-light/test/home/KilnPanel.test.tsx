// @vitest-environment jsdom
//  KilnPanel lives in src/home/KilnRows.tsx; this file stands apart from
//  KilnRows.test.tsx because it mocks DropTarget for the whole module.
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, vi } from "vitest";
import type { ReactNode } from "react";
import { WorldProvider } from "@spawnite/engine";
import { requireAuthority, spawn } from "@spawnite/engine/core";
import { it, type CreateTestWorld } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { Material } from "../../src/gathering/kinds";
import { KilnPanel } from "../../src/home/KilnRows";
import { KilnTrait } from "../../src/home/traits";

//  The kiln's pane takes a bag drag its cells refuse, and says why. The
//  drag here carries what the inventory window's drag of a bag cell does.

const held = vi.hoisted(() => ({ drag: null as unknown }));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        DropTarget: ({
            children,
            accepts,
            onDrop,
        }: {
            children?: ReactNode;
            accepts?: (data: unknown) => boolean;
            onDrop: (data: unknown) => void;
        }) => (
            <div
                data-testid="kiln-drop"
                onDrop={() => {
                    if (!accepts || accepts(held.drag)) onDrop(held.drag);
                }}
            >
                {children}
            </div>
        ),
    };
});

//  The pane alone, out of the window: its slots are the window's.
vi.mock("@spawnite/engine/inventory", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/inventory")>()),
    OpenStorageGrid: () => <div data-open-storage-grid="" />,
}));

/** Draws a kiln's pane and drops a bag drag of `item` on it. */
function dropOnKiln(createTestWorld: CreateTestWorld, item: string) {
    const { world } = createTestWorld({ plugins: game.plugins });
    const kiln = spawn(requireAuthority(world), {
        traits: [KilnTrait({ queue: [], startedAtSeconds: 0 })],
    });
    render(
        <WorldProvider world={world}>
            <KilnPanel kiln={kiln} />
        </WorldProvider>,
    );
    held.drag = { kind: "inventory-slot", slot: 0, stack: { item, count: 8 } };
    fireEvent.drop(screen.getByTestId("kiln-drop"));
}

it("says why it takes no blackwood dragged from the bag, and what it takes", ({
    createTestWorld,
}) => {
    dropOnKiln(createTestWorld, Material.Blackwood);
    expect(
        screen.getByText(/^The kiln does not burn Blackwood\. It takes /),
    ).toBeTruthy();
});

it("leaves a wood drag to its cells, with no line of its own", ({
    createTestWorld,
}) => {
    dropOnKiln(createTestWorld, Material.Wood);
    expect(screen.queryByText(/^The kiln does not burn/)).toBeNull();
});
