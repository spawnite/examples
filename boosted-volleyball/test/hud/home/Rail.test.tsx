// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Rail } from "../../../src/hud/home/Rail";
import { railWords } from "../../../src/lobby/homeContent";
import { RailTab } from "../../../src/lobby/homeRail";

//  Where the game's name starts: after the engine's own row at the top left
//  while that row shows something, else at the page's edge.

afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

it("starts the game's name where the engine's top-left row ends, and follows the row", () => {
    const resize = new Set<() => void>();
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(private read: () => void) {}
            observe() {
                resize.add(this.read);
            }
            disconnect() {
                resize.delete(this.read);
            }
        },
    );
    const row = document.createElement("div");
    row.dataset.cornerRow = "";
    let box = new DOMRect(16, 16, 0, 0);
    row.getBoundingClientRect = () => box;
    document.body.append(row);
    render(
        <Rail
            current={RailTab.Home}
            onTab={() => undefined}
            onSettings={() => undefined}
        />,
    );
    const readStart = () =>
        screen
            .getByText(railWords.title)
            .closest<HTMLElement>(".ss-rail-brand")
            ?.style.getPropertyValue("--ss-corner-end");
    expect(readStart()).toBe("0px");
    box = new DOMRect(16, 16, 210.4, 44);
    act(() => resize.forEach((read) => read()));
    expect(readStart()).toBe("227px");
    // A ping that loses a digit leaves the name where it stands.
    box = new DOMRect(16, 16, 203, 44);
    act(() => resize.forEach((read) => read()));
    expect(readStart()).toBe("227px");
    // A counter that goes gives its place back.
    box = new DOMRect(16, 16, 0, 0);
    act(() => resize.forEach((read) => read()));
    expect(readStart()).toBe("0px");
});
