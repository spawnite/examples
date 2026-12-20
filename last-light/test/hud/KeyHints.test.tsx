// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    readBoundKeys,
    useCursor,
    useLoading,
    useMenu,
    type GameSettingRow,
    type InputPromptProps,
    type PageActionHandle,
} from "@spawnite/engine";
import { useInventoryWindow } from "@spawnite/engine/inventory";
import { game } from "../../src/game";
import { groups } from "../../src/group/groups.plugin";
import { useGroupPanel } from "../../src/group/GroupPanel";
import { KeyHints } from "../../src/hud/KeyHints";
import { stripMilliseconds, useKeyHints } from "../../src/hud/hintStrip";
import { useLadderScreen } from "../../src/hud/LadderScreen";
import { setCardOpen, OpenCardKind } from "../../src/hud/openCard";
import { useMapScreen } from "../../src/map/MapScreen";

//  The session's strip at the foot of the screen: from the first spawn
//  the player controls, it names the menu, the group, the inventory, the
//  map and the lantern's levels for 10 s of play, pauses under the menu, a
//  window or a knockout, then fades whole for the rest of the page, and a
//  setting hides it.

/** The player's character, which a knockout marks, or none before the
 *  first spawn. */
interface Character {
    has: (trait: unknown) => boolean;
}

const character = vi.hoisted(() => ({
    current: { has: () => false } as Character | null,
}));

/** The keys the game's own table gives `action`. */
function readGameKeys(action: PageActionHandle) {
    return game.composition.bindings.byName.get(action.name)?.keys ?? [];
}

/** The first key the bindings give `input`, as a cap names it. */
function readKey(input: InputPromptProps["input"]) {
    const [code = ""] = readBoundKeys(input as PageActionHandle);
    return code === "Escape" ? "Esc" : code.replace(/^Key/, "");
}

//  The HUD layer lives in the canvas, a cap reads the world's bindings and
//  the Settings panel draws its rows: here each draws in place, a cap with
//  the key the bindings give it, a toggle as a checkbox.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Hud: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    InputPrompt: ({ input }: InputPromptProps) => <kbd>{readKey(input)}</kbd>,
    SettingRow: (row: GameSettingRow) =>
        "value" in row && typeof row.value === "boolean" ? (
            <input
                type="checkbox"
                aria-label={row.label}
                checked={row.value}
                onChange={(event) => row.onChange(event.target.checked)}
            />
        ) : null,
    useCharacter: () => character.current,
    useWorldRead: <Value,>(read: (world: null) => Value) => read(null),
    readBoundKeys: vi.fn(readGameKeys),
}));

beforeEach(() => {
    vi.useFakeTimers({
        toFake: ["setTimeout", "clearTimeout", "Date", "performance"],
    });
    useKeyHints.setState({ isStripDone: false });
    useLoading.setState({ covered: false });
    useCursor.setState({ captured: true });
    character.current = { has: () => false };
    vi.mocked(readBoundKeys).mockImplementation(readGameKeys);
});

afterEach(() => {
    vi.useRealTimers();
    useMenu.setState({ open: false, settingsOpen: false });
    useGroupPanel.setState({ isOpen: false });
    useInventoryWindow.setState({ isOpen: false });
    useMapScreen.setState({ isOpen: false });
    useLadderScreen.setState({ isOpen: false });
    setCardOpen("test", null);
});

/** The labels the strip shows, in order. */
function readHints() {
    const group = screen.queryByRole("group", { name: "Shortcut keys" });
    return group
        ? [...group.querySelectorAll("[data-hint]")].map((hint) =>
              hint.textContent?.trim(),
          )
        : [];
}

/** Lets `milliseconds` of the page's clock pass. */
function pass(milliseconds: number) {
    act(() => {
        vi.advanceTimersByTime(milliseconds);
    });
}

const strip = ["EscMenu", "JGroup", "TabInventory", "MMap", "ULantern levels"];

it("names the menu, the group, the inventory, the map and the lantern's levels for 10 s of play, then fades whole", () => {
    render(<KeyHints />);
    expect(readHints()).toEqual(strip);

    pass(stripMilliseconds - 1);
    expect(readHints()).toEqual(strip);
    pass(1);
    pass(400);
    expect(readHints()).toEqual([]);
    expect(useKeyHints.getState().isStripDone).toBe(true);
});

it("waits for the first spawn the player controls, and runs once a page", () => {
    character.current = null;
    const first = render(<KeyHints />);
    pass(60_000);
    expect(readHints()).toEqual([]);

    character.current = { has: () => false };
    act(() => useCursor.setState({ captured: false }));
    act(() => useCursor.setState({ captured: true }));
    expect(readHints()).toEqual(strip);
    pass(stripMilliseconds);
    pass(400);
    expect(readHints()).toEqual([]);
    first.unmount();

    //  A second spawn on the same page, as after a knockout or a world's
    //  change, meets no strip.
    render(<KeyHints />);
    pass(1_000);
    expect(readHints()).toEqual([]);
});

it("moves a cap with the key the bindings move", () => {
    vi.mocked(readBoundKeys).mockImplementation((action) =>
        action.name === groups.actions.open.name
            ? ["KeyK"]
            : readGameKeys(action),
    );
    render(<KeyHints />);

    expect(readHints()).toContain("KGroup");
});

it("steps back and holds its seconds under the menu, an open card, a free cursor, a loading screen and a knockout", () => {
    render(<KeyHints />);
    pass(6_000);

    const holds: [string, () => void, () => void][] = [
        [
            "menu",
            () => useMenu.setState({ open: true }),
            () => useMenu.setState({ open: false }),
        ],
        [
            "card",
            () => setCardOpen("test", OpenCardKind.Card),
            () => setCardOpen("test", null),
        ],
        [
            "cursor",
            () => useCursor.setState({ captured: false }),
            () => useCursor.setState({ captured: true }),
        ],
        [
            "loading",
            () => useLoading.setState({ covered: true }),
            () => useLoading.setState({ covered: false }),
        ],
    ];
    for (const [, hold, release] of holds) {
        act(() => hold());
        expect(readHints()).toEqual([]);
        pass(60_000);
        act(() => release());
    }
    character.current = { has: () => true };
    act(() => useCursor.setState({ captured: false }));
    act(() => useCursor.setState({ captured: true }));
    pass(60_000);
    character.current = { has: () => false };
    act(() => useCursor.setState({ captured: false }));
    act(() => useCursor.setState({ captured: true }));

    expect(readHints()).toEqual(strip);
    pass(3_999);
    expect(readHints()).toEqual(strip);
    pass(1);
    pass(400);
    expect(readHints()).toEqual([]);
});

it("hides the strip with the Interface setting, and spends nothing of it while hidden", () => {
    render(<KeyHints />);
    const setting = screen.getByRole("checkbox", {
        name: "Show shortcut hints",
    });
    expect(setting).toHaveProperty("checked", true);

    fireEvent.click(setting);
    expect(setting).toHaveProperty("checked", false);
    expect(readHints()).toEqual([]);
    pass(60_000);
    fireEvent.click(setting);
    expect(readHints()).toEqual(strip);
});
