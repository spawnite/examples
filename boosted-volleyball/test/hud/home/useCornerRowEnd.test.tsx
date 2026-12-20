// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCornerRowEnd } from "../../../src/hud/home/useCornerRowEnd";

//  jsdom lays nothing out, so the row's width is set by hand and its size
//  watcher is called by the test.
const watchers: (() => void)[] = [];
class Sizes {
    constructor(private readonly call: () => void) {}
    observe() {
        watchers.push(this.call);
    }
    disconnect() {
        watchers.splice(watchers.indexOf(this.call), 1);
    }
}

afterEach(() => {
    document.body.replaceChildren();
    watchers.length = 0;
    vi.unstubAllGlobals();
});

function mountRow(right: number) {
    const slot = document.createElement("div");
    slot.dataset.slot = "top-left";
    const row = document.createElement("div");
    row.dataset.cornerRow = "";
    slot.append(row);
    document.body.append(slot);
    const size = { right };
    row.getBoundingClientRect = () =>
        ({
            right: size.right,
            width: size.right > 0 ? size.right : 0,
        }) as DOMRect;
    return size;
}

it("keeps the end as the ping loses a digit, and measures it again when the window changes size", () => {
    vi.stubGlobal("ResizeObserver", Sizes);
    const size = mountRow(214);
    const { result } = renderHook(() => useCornerRowEnd());
    expect(result.current).toBe(214);
    size.right = 208;
    act(() => watchers.forEach((call) => call()));
    expect(result.current).toBe(214);
    // A smaller window draws a smaller counter.
    size.right = 169;
    act(() => {
        window.dispatchEvent(new Event("resize"));
    });
    expect(result.current).toBe(169);
    size.right = 175;
    act(() => watchers.forEach((call) => call()));
    expect(result.current).toBe(175);
});
