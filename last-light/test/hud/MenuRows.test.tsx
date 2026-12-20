// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MenuItemPlacement, type MenuItemProps } from "@spawnite/engine";
import { inventory, useInventoryWindow } from "@spawnite/engine/inventory";
import { night } from "../../src/night/night.plugin";
import { groups } from "../../src/group/groups.plugin";
import { useGroupPanel } from "../../src/group/GroupPanel";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { MenuRows } from "../../src/hud/MenuRows";
import { RespawnMode } from "../../src/deep/respawn";
import { useLadderScreen } from "../../src/hud/LadderScreen";
import { useRespawnConfirm } from "../../src/hud/RespawnConfirm";
import { useResultReopen } from "../../src/hud/resultReopen";
import { useMapScreen } from "../../src/map/MapScreen";

//  The Escape menu's rows for the game's windows: each opens the window
//  its key opens, in a fixed order, the windows a player moves between
//  above the engine's rows and the rest under them, and hands the engine
//  the action whose key it draws.

//  The engine's menu lives outside jsdom's reach: each row draws in place
//  as a button that keeps its props, and the menu's sort by placement,
//  then `order`, is read off them.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        MenuItem: ({
            label,
            input,
            order,
            placement,
            onPress,
        }: MenuItemProps) => (
            <button
                type="button"
                data-input={input?.name ?? ""}
                data-order={order ?? 0}
                data-placement={placement ?? MenuItemPlacement.Bottom}
                onClick={onPress}
            >
                {label}
            </button>
        ),
    };
});

afterEach(() => {
    useGroupPanel.setState({ isOpen: false });
    useInventoryWindow.setState({ isOpen: false, windows: 0 });
    useMapScreen.setState({ isOpen: false });
    useLadderScreen.setState({ isOpen: false });
    useResultReopen.setState({ reopen: null });
    useRespawnConfirm.setState({ isOpen: false, mode: null });
});

/** The rows the menu stands, in its order. */
function readRows() {
    return screen
        .queryAllByRole("button")
        .map((button) => ({
            label: button.textContent ?? "",
            input: button.dataset.input || undefined,
            order: Number(button.dataset.order),
            placement: button.dataset.placement,
            onPress: () => button.click(),
        }))
        .sort(
            (one, other) =>
                Number(other.placement === MenuItemPlacement.Top) -
                    Number(one.placement === MenuItemPlacement.Top) ||
                one.order - other.order,
        );
}

/** The row labelled `label`. */
function findRow(label: string) {
    const row = readRows().find((each) => each.label === label);
    if (!row) throw new Error(`No row ${label}`);
    return row;
}

it("stands Group, Inventory and Map and Lantern levels above the engine's rows, each with the action whose key it draws, and leaves the looks to the engine's Shop row", () => {
    useInventoryWindow.setState({ windows: 1 });
    render(<MenuRows />);

    expect(
        readRows().map(({ label, input, placement }) => [
            label,
            input,
            placement,
        ]),
    ).toEqual([
        ["Group", groups.actions.open.name, MenuItemPlacement.Top],
        [
            "Inventory",
            inventory.actions.toggleInventory.name,
            MenuItemPlacement.Top,
        ],
        ["Map", lanterns.actions.map.name, MenuItemPlacement.Top],
        ["Lantern levels", lanterns.actions.ladder.name, MenuItemPlacement.Top],
    ]);
});

it("opens each window through the opener its key uses", () => {
    useInventoryWindow.setState({ windows: 1 });
    render(<MenuRows />);

    act(() => findRow("Group").onPress());
    expect(useGroupPanel.getState().isOpen).toBe(true);
    act(() => findRow("Inventory").onPress());
    expect(useInventoryWindow.getState().isOpen).toBe(true);
    act(() => findRow("Map").onPress());
    expect(useMapScreen.getState().isOpen).toBe(true);
    act(() => findRow("Lantern levels").onPress());
    expect(useLadderScreen.getState().isOpen).toBe(true);
});

it("shows the inventory's row only while a window can open, and the result's only while it can reopen", () => {
    render(<MenuRows />);
    expect(readRows().map(({ label }) => label)).not.toContain("Inventory");
    expect(readRows().map(({ label }) => label)).not.toContain(
        "The night's result",
    );

    const reopen = vi.fn();
    act(() => useResultReopen.setState({ reopen }));
    const row = findRow("The night's result");
    expect(row.input).toBe(night.actions.result.name);
    expect(row.placement).toBe(MenuItemPlacement.Bottom);
    expect(readRows().at(-1)?.label).toBe(row.label);
    act(() => row.onPress());
    expect(reopen).toHaveBeenCalledOnce();

    act(() => useResultReopen.setState({ reopen: null }));
    expect(readRows().map(({ label }) => label)).not.toContain(
        "The night's result",
    );
});

it("shows the Respawn row in both states while standing, hides it while downed, and opens the confirm card on press", () => {
    render(<MenuRows />);
    expect(readRows().some(({ label }) => label.startsWith("Respawn:"))).toBe(
        false,
    );

    act(() => useRespawnConfirm.setState({ mode: RespawnMode.Free }));
    const freeRow = findRow("Respawn: keep everything");
    expect(readRows().at(-1)?.label).toBe("Respawn: keep everything");
    act(() => freeRow.onPress());
    expect(useRespawnConfirm.getState().isOpen).toBe(true);

    act(() =>
        useRespawnConfirm.setState({
            isOpen: false,
            mode: RespawnMode.ValleyDrop,
        }),
    );
    expect(findRow("Respawn: your cargo drops here").label).toBe(
        "Respawn: your cargo drops here",
    );

    act(() => useRespawnConfirm.setState({ mode: null }));
    expect(readRows().some(({ label }) => label.startsWith("Respawn:"))).toBe(
        false,
    );
});
