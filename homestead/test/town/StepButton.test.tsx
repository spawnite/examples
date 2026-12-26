// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { StepButton } from "../../src/town/StepButton";

/** A plus key whose steps are spied, on fake timers. */
function openKey(disabled = false) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    const onStep = vi.fn<(count: number) => void>();
    const view = render(
        <StepButton
            icon="plus"
            label="One Egg more"
            disabled={disabled}
            onStep={onStep}
        />,
    );
    onTestFinished(view.unmount);
    const key = view.getByRole("button", { name: "One Egg more" });
    const wait = (ms: number) =>
        act(() => {
            vi.advanceTimersByTime(ms);
        });
    return { view, key, onStep, wait };
}

describe("StepButton", () => {
    it("steps one at a click", () => {
        const { key, onStep } = openKey();
        fireEvent.click(key);
        expect(onStep.mock.calls).toEqual([[1]]);
    });

    it("repeats while held, in steps that grow, and stops at the release", () => {
        const { key, onStep, wait } = openKey();
        fireEvent.pointerDown(key);
        wait(300);
        expect(onStep).not.toHaveBeenCalled();
        wait(5_000);
        const steps = onStep.mock.calls.map(([count]) => count);
        expect(steps[0]).toBe(1);
        expect(steps.at(-1)).toBeGreaterThan(1);
        expect(steps).toEqual([...steps].sort((a, b) => a - b));

        const held = onStep.mock.calls.length;
        fireEvent.pointerUp(window);
        //  The click a browser sends after the release, `detail` and all.
        fireEvent.click(key, { detail: 1 });
        wait(1_000);
        expect(onStep).toHaveBeenCalledTimes(held);

        fireEvent.click(key);
        expect(onStep).toHaveBeenLastCalledWith(1);
    });

    it("holds only on the main button, and ends at its own pointer's release", () => {
        const { key, onStep, wait } = openKey();
        fireEvent.pointerDown(key, { button: 2 });
        wait(1_000);
        expect(onStep).not.toHaveBeenCalled();

        fireEvent.pointerDown(key, { pointerId: 1 });
        fireEvent.pointerUp(window, { pointerId: 2 });
        wait(1_000);
        //  A second finger on the key leaves the first one's hold running.
        const beforeSecond = onStep.mock.calls.length;
        fireEvent.pointerDown(key, { pointerId: 2 });
        fireEvent.pointerUp(window, { pointerId: 2 });
        wait(500);
        expect(onStep.mock.calls.length).toBeGreaterThan(beforeSecond);
        const held = onStep.mock.calls.length;
        expect(held).toBeGreaterThan(0);
        fireEvent.pointerUp(window, { pointerId: 1 });
        wait(1_000);
        expect(onStep).toHaveBeenCalledTimes(held);
    });

    it("stops a hold once the key turns off", () => {
        const { view, key, onStep, wait } = openKey();
        fireEvent.pointerDown(key);
        wait(1_000);
        const held = onStep.mock.calls.length;
        view.rerender(
            <StepButton
                icon="plus"
                label="One Egg more"
                disabled
                onStep={onStep}
            />,
        );
        wait(1_000);
        expect(onStep).toHaveBeenCalledTimes(held);
    });
});
