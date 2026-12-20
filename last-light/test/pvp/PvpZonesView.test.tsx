// @vitest-environment jsdom
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, onTestFinished, vi } from "vitest";
import { it } from "@spawnite/engine/testing";
import { MenuItem, WorldProvider } from "@spawnite/engine";
import { game } from "../../src/game";

//  The PvP zones plugin the game lists adds no item to the engine's menu,
//  beside an item that a game does add.

const labels = vi.hoisted(() => new Set<string>());
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    MenuItem: ({ label }: { label: string }) => {
        labels.add(label);
        return null;
    },
    usePlaceBrowse: () => ({ places: [], isFinished: true }),
    useWorldDirectory: () => ({ status: "ready", directory: null }),
}));

it("adds no Play PvP to the menu", ({ createTestWorld }) => {
    const { world } = createTestWorld({ plugins: game.plugins });
    const View = game.plugins?.find(
        ({ name }) => name === "pvp-zones",
    )?.component;
    if (!View) throw new Error("The game lists no pvp-zones view.");
    const view = render(
        <WorldProvider world={world}>
            <View>
                <MenuItem label="Map" onPress={vi.fn()} />
            </View>
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    expect(labels).toContain("Map");
    expect(labels).not.toContain("Play PvP");
});
