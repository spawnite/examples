// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InputType, type InputHandle } from "@spawnite/engine";
import { swordplay } from "../../src/combat/swordplay";
import {
    AttackInBar,
    AttackTap,
    useAttackInBar,
} from "../../src/farm/SwordClick";

//  The input in hand, which each test sets.
const preferred = vi.hoisted(() => ({ input: "touch" }));

//  A Tap is a plain button here, since its own tests hold its press, and
//  a prompt names the input it draws.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Tap: ({
        label,
        className,
        hidden,
        children,
    }: {
        label: string;
        className?: string;
        hidden?: boolean;
        children?: ReactNode;
    }) =>
        createElement(
            "button",
            { "aria-label": label, className, hidden },
            children,
        ),
    InputPrompt: ({ input }: { input: InputHandle }) =>
        createElement("span", { "data-input": input.name }),
    usePreferredInput: () => preferred.input,
}));

afterEach(() => {
    cleanup();
    preferred.input = InputType.Touch;
    useAttackInBar.setState({ isInBar: false, isClickMounted: false });
});

//  Every other tile on the bar names its pad button once a pad is in hand,
//  so the Attack tile names the West button that swings.
it("names the pad's swing on the Attack tile while a pad is in hand", () => {
    const view = render(<AttackTap />);
    expect(view.container.querySelector("[data-input]")).toBeNull();
    preferred.input = InputType.Gamepad;
    view.rerender(<AttackTap className="skill-slot" />);
    const cap = view.container.querySelector<HTMLElement>("[data-input]");
    expect(cap?.dataset.input).toBe(swordplay.inputs.attack.name);
});

it("draws the bar's Attack only beside a SwordClick, so a scene that mounts the wheel has none", () => {
    render(<AttackInBar />);
    expect(screen.queryByRole("button", { name: "Attack" })).toBeNull();
    expect(useAttackInBar.getState().isInBar).toBe(false);

    act(() => useAttackInBar.setState({ isClickMounted: true }));
    expect(screen.getByRole("button", { name: "Attack" })).toBeTruthy();
    expect(useAttackInBar.getState().isInBar).toBe(true);
});

//  A mouse swings on its own button, so a computer draws no tile, but a
//  pad in hand on a computer swings on X, which the tile names as the
//  skills beside it name theirs.
it("shows the bar's Attack wherever a pad is in hand, and on a touch screen alone otherwise", () => {
    useAttackInBar.setState({ isClickMounted: true });
    preferred.input = InputType.KeyboardAndMouse;
    const view = render(<AttackInBar />);
    const readClasses = () =>
        screen.getByRole("button", { name: "Attack" }).className.split(" ");
    expect(readClasses()).toEqual(
        expect.arrayContaining(["hidden", "pointer-coarse:flex"]),
    );
    preferred.input = InputType.Gamepad;
    view.rerender(<AttackInBar />);
    expect(readClasses()).not.toContain("hidden");
});

//  The tile stays mounted while the farmer is down, so the engine's own
//  touch button for the swing stays away too.
it("hides the bar's Attack while keeping it mounted", () => {
    useAttackInBar.setState({ isClickMounted: true });
    const view = render(<AttackInBar hidden />);
    const tile = view.container.querySelector<HTMLButtonElement>(
        'button[aria-label="Attack"]',
    );
    expect(tile?.hidden).toBe(true);
});
