// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    isNameTight,
    useOwnNameRoom,
} from "../../../src/hud/results/ownNameRoom";

//  At 1056 by 660 the own row's name cell is 135 px: a 32 px rank, YOU
//  at 34 and MVP at 35 with 4 px gaps leave the name 22 px, one letter and
//  an ellipsis (`.work` probe of the results proof, 2026-12-13). Text here
//  measures its font's size a character, 10 px here.

const width = (element: Element, value: number) =>
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
        width: value,
    } as DOMRect);

/** The one canvas the module keeps: text measures its font's size a
 *  character, and a font it cannot read leaves the last one, from the
 *  canvas's 10 px default, as a browser's does. */
const canvas = {
    px: 10,
    get font() {
        return `${this.px}px sans-serif`;
    },
    set font(value: string) {
        const size = /(\d+(?:\.\d+)?)px/.exec(value);
        if (size) this.px = Number(size[1]);
    },
    measureText(text: string) {
        return { width: text.length * this.px };
    },
};

beforeEach(() => {
    canvas.px = 10;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
        canvas as unknown as CanvasRenderingContext2D,
    );
});

/** The nodes a test put in the page itself, removed after it. */
const made: Element[] = [];

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, "fonts");
    for (const node of made.splice(0)) node.remove();
});

/** A board row's name cell, `cell` px wide, holding a 32 px rank, the
 *  name and the tags of the widths given, 4 px apart. */
function makeCell(cell: number, name: string, tags: number[]) {
    const root = document.createElement("div");
    root.style.columnGap = "4px";
    Object.defineProperty(root, "clientWidth", { value: cell });
    const parts = [32, null, ...tags].map((size) => {
        const part = document.createElement("span");
        if (size === null) {
            part.className = "ss-res-name";
            part.style.fontSize = "10px";
            part.textContent = name;
        } else width(part, size);
        root.append(part);
        return part;
    });
    document.body.append(root);
    made.push(root);
    return parts[1];
}

it("calls a name tight when it would show one letter and an ellipsis", () => {
    //  22 px of room against 30 for "Ja…".
    expect(isNameTight(makeCell(135, "Jamie", [34, 35]))).toBe(true);
});

it("leaves a name with room for two letters and the ellipsis", () => {
    //  60 px beside YOU alone.
    expect(isNameTight(makeCell(135, "Jamie", [34]))).toBe(false);
    //  30 px is exactly "Ja…".
    expect(isNameTight(makeCell(143, "Jamie", [34, 35]))).toBe(false);
});

it("needs a short name's whole width, not an ellipsis", () => {
    expect(isNameTight(makeCell(127, "Al", [34, 35]))).toBe(true);
    expect(isNameTight(makeCell(133, "Al", [34, 35]))).toBe(false);
});

it("measures in the name's own font where the shorthand reads empty", () => {
    //  Chrome reads `font` as "" where a longhand has no place in it, such
    //  as the rows' tabular figures, and a canvas keeps its 10 px default.
    const real = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation(
        (element) =>
            new Proxy(real(element), {
                get: (style, key) =>
                    key === "font" ? "" : Reflect.get(style, key),
            }),
    );
    const name = makeCell(150, "Jamie", [34, 35]);
    name.style.fontSize = "20px";
    //  37 px of room against 30 px for "Ja…" at 10 px, 60 px at 20 px.
    expect(isNameTight(name)).toBe(true);
});

/** Each ResizeObserver the hook makes, with whether it still listens. */
const observers: { callback: ResizeObserverCallback; isOn: boolean }[] = [];

/** Each element an observer was given. */
const observed: Element[] = [];

/** The page's font set, which says when a font finishes loading. */
let fonts: EventTarget;

beforeEach(() => {
    observers.length = 0;
    observed.length = 0;
    vi.stubGlobal(
        "ResizeObserver",
        class {
            record: { callback: ResizeObserverCallback; isOn: boolean };
            constructor(callback: ResizeObserverCallback) {
                this.record = { callback, isOn: true };
                observers.push(this.record);
            }
            observe = (target: Element) => {
                observed.push(target);
            };
            unobserve = vi.fn();
            disconnect() {
                this.record.isOn = false;
            }
        },
    );
    fonts = new EventTarget();
    Object.defineProperty(document, "fonts", {
        configurable: true,
        value: fonts,
    });
});

/** Sizes as a browser reports them on a resize. */
function resize() {
    act(() => {
        for (const { callback, isOn } of observers)
            if (isOn) callback([], {} as ResizeObserver);
    });
}

/** A board whose two rows, the player's own and another's, have name cells
 *  `cell` px wide beside three 34 px parts, 4 px apart. */
function Board({ cell, name = "Jamie" }: { cell: number; name?: string }) {
    const boardClass = useOwnNameRoom(name);
    return (
        <div className={`ss-res-board ${boardClass}`}>
            {["is-you", "is-player"].map((kind) => (
                <div key={kind} className={`ss-res-line ${kind}`}>
                    <div
                        className="ss-res-cell-name"
                        style={{ columnGap: "4px" }}
                        ref={(element) => {
                            if (!element) return;
                            Object.defineProperty(element, "clientWidth", {
                                configurable: true,
                                value: cell,
                            });
                            for (const part of element.querySelectorAll(
                                ":scope > :not(.ss-res-name)",
                            ))
                                width(part, 34);
                        }}
                    >
                        <span>{null}</span>
                        <span
                            className="ss-res-name"
                            style={{ fontSize: "10px" }}
                        >
                            {name}
                        </span>
                        <span>{null}</span>
                        <span>{null}</span>
                    </div>
                </div>
            ))}
        </div>
    );
}

it("hides only the player's own tight name, and gives it back as the board widens", () => {
    const { container, rerender } = render(<Board cell={124} />);
    const [own, other] = container.querySelectorAll(".ss-res-name");
    expect(own.hasAttribute("data-tight")).toBe(true);
    expect(own.textContent).toBe("Jamie");
    expect(other.hasAttribute("data-tight")).toBe(false);
    rerender(<Board cell={200} />);
    resize();
    expect(own.hasAttribute("data-tight")).toBe(false);
});

it("checks its own board's names where another board stands before it", () => {
    const stray = document.createElement("div");
    stray.className = "ss-res-board";
    stray.innerHTML =
        '<div class="ss-res-line is-you"><div class="ss-res-cell-name"><span class="ss-res-name">Al</span></div></div>';
    document.body.append(stray);
    made.push(stray);
    const { container } = render(<Board cell={124} />);
    expect(
        container
            .querySelector(".is-you .ss-res-name")
            ?.hasAttribute("data-tight"),
    ).toBe(true);
    expect(
        stray.querySelector(".ss-res-name")?.hasAttribute("data-tight"),
    ).toBe(false);
});

it("keeps one observer across renders and lets go when the board goes", () => {
    const removed = vi.spyOn(fonts, "removeEventListener");
    const { rerender, unmount } = render(<Board cell={124} />);
    rerender(<Board cell={124} />);
    rerender(<Board cell={124} />);
    expect(observers).toHaveLength(1);
    unmount();
    expect(observers[0]?.isOn).toBe(false);
    expect(removed).toHaveBeenCalledWith("loadingdone", expect.any(Function));
});

it("checks again when a font finishes loading", () => {
    //  37 px of room: "Ja…" needs 30 px at 10 px and 60 px at 20 px.
    const { container } = render(<Board cell={151} />);
    const own = container.querySelector<HTMLElement>(".is-you .ss-res-name");
    expect(own?.hasAttribute("data-tight")).toBe(false);
    own?.style.setProperty("font-size", "20px");
    act(() => {
        fonts.dispatchEvent(new Event("loadingdone"));
    });
    expect(own?.hasAttribute("data-tight")).toBe(true);
});

it("watches the own name's cell, which a wider stat narrows", () => {
    const { container } = render(<Board cell={151} />);
    expect(observed).toContain(
        container.querySelector(".is-you .ss-res-cell-name"),
    );
});
