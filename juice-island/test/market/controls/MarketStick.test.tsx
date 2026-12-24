// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Vector2 } from "three";
import { MarketStick } from "../../../src/market/controls/MarketStick";

afterEach(() => {
    cleanup();
    document.body.replaceChildren();
    vi.useRealTimers();
});

function setup(distance = 10) {
    vi.useFakeTimers();
    const canvas = document.createElement("canvas");
    const move = new Vector2();
    const { unmount } = render(
        <MarketStick
            canvas={canvas}
            steer={(direction) => move.copy(direction)}
            readStep={() => new Vector2(distance, 0)}
        />,
    );
    document.body.appendChild(canvas);
    const menu = document.body.appendChild(document.createElement("button"));
    const press = (
        type: string,
        x: number,
        pointerType = "touch",
        target: HTMLElement = canvas,
    ) => {
        const event = Object.assign(
            new MouseEvent("pointer" + type, {
                bubbles: true,
                clientX: x,
                clientY: 280,
            }),
            { pointerType, pointerId: 1 },
        );
        fireEvent(target, event);
    };
    return { move, press, menu, unmount };
}
it.each(["mouse", "touch"])(
    "turns back during a long %s drag without returning to its starting point",
    (type) => {
        const { move, press } = setup();
        press("down", 30, type);
        press("move", 260, type);
        expect(move.x).toBe(1);
        press("move", 186, type);
        expect(move.x).toBe(-1);
        press("up", 186, type);
        expect(move.length()).toBe(0);
    },
);
it("ignores a gesture from the menu even if it crosses the ground", () => {
    const { move, menu, press } = setup();
    press("down", 30, "touch", menu);
    press("move", 160);
    press("up", 160);
    expect(move.length()).toBe(0);
    press("down", 30);
    press("move", 160);
    expect(move.x).toBe(1);
    press("down", 50, "touch", menu);
    expect(move.length()).toBe(0);
});
it.each(["cancel", "blur", "unmount"])("releases the stick on %s", (reason) => {
    const { move, press, unmount } = setup();
    press("down", 30);
    press("move", 110);
    expect(move.x).toBe(1);
    if (reason === "blur") fireEvent.blur(window);
    else if (reason === "unmount") unmount();
    else press("cancel", 110);
    expect(move.length()).toBe(0);
});
it("keeps the drag that takes the focus from a button", () => {
    const { move, menu, press } = setup();
    menu.focus();
    press("down", 30, "mouse");
    menu.blur();
    press("move", 160, "mouse");
    expect(move.x).toBe(1);
});
it("steps on a short mouse click only and yields to the next key", async () => {
    const { move, press } = setup();
    press("down", 10);
    press("up", 10);
    expect(move.length()).toBe(0);
    press("down", 10, "mouse");
    press("up", 10, "mouse");
    expect(move.x).toBe(1);
    await act(() => vi.advanceTimersByTime(250));
    expect(move.length()).toBe(0);
    press("down", 10, "mouse");
    press("up", 10, "mouse");
    expect(move.x).toBe(1);
    fireEvent.keyDown(window, { code: "ArrowLeft" });
    expect(move.length()).toBe(0);
});
it("shows a hint only after three idle seconds and retires it on first movement", async () => {
    const { press } = setup();
    await act(() => vi.advanceTimersByTime(2999));
    expect(screen.queryByRole("img")).toBeNull();
    await act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("img")).toBeTruthy();
    press("down", 10);
    press("move", 90);
    press("up", 90);
    await act(() => vi.advanceTimersByTime(3000));
    expect(screen.queryByRole("img")).toBeNull();
});
it("scales a near mouse step to the clicked ground", () => {
    const { move, press } = setup(0.5);
    press("down", 10, "mouse");
    press("up", 10, "mouse");
    expect(move.x).toBeGreaterThan(0);
    expect(move.x).toBeLessThan(0.5);
});
