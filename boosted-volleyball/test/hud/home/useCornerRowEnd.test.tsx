// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCornerRowStyle } from "../../../src/hud/home/useCornerRowEnd";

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

function mountRow(right: number, bottom = 60) {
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
            bottom,
            width: size.right > 0 ? size.right : 0,
        }) as DOMRect;
    return size;
}

it("keeps the end as the ping loses a digit, and measures it again when the window changes size", () => {
    vi.stubGlobal("ResizeObserver", Sizes);
    const size = mountRow(214);
    const { result } = renderHook(() => useCornerRowStyle());
    expect(result.current).toMatchObject({ "--ss-corner-end": "214px" });
    size.right = 208;
    act(() => watchers.forEach((call) => call()));
    expect(result.current).toMatchObject({ "--ss-corner-end": "214px" });
    // A smaller window draws a smaller counter.
    size.right = 169;
    act(() => {
        window.dispatchEvent(new Event("resize"));
    });
    expect(result.current).toMatchObject({ "--ss-corner-end": "169px" });
    size.right = 175;
    act(() => watchers.forEach((call) => call()));
    expect(result.current).toMatchObject({ "--ss-corner-end": "175px" });
});

it("clears the counter under an empty row, where the app holds the buttons", () => {
    mountRow(0, 49);
    mountRow(166, 95);
    const { result } = renderHook(() => useCornerRowStyle());
    expect(result.current).toMatchObject({
        "--ss-corner-end": "166px",
        "--ss-corner-row-bottom": "95px",
    });
});

it("clears the wider row when the buttons and the badge stack", () => {
    vi.stubGlobal("ResizeObserver", Sizes);
    mountRow(112, 106);
    const badge = mountRow(149.5, 54);
    const { result } = renderHook(() => useCornerRowStyle());
    expect(result.current).toMatchObject({
        "--ss-corner-end": "150px",
        "--ss-corner-row-bottom": "106px",
    });
    badge.right = 203;
    act(() => watchers.forEach((call) => call()));
    expect(result.current).toMatchObject({ "--ss-corner-end": "203px" });
});
