// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MarkerHand, markerHandSeconds } from "../../src/hud/MarkerHand";

const playing = vi.hoisted(() => ({ active: false }));
vi.mock("@spawnite/engine/tutorials", () => ({
    useActiveTutorial: () => (playing.active ? {} : null),
}));

//  The hand under a marker: nothing while the player may still find the
//  thing alone, then a hand tapping toward it.

afterEach(() => {
    cleanup();
    playing.active = false;
    vi.useRealTimers();
});

const findHand = () => document.querySelector("[data-marker-hand]");

it("lets a tutorial take over an idle marker's hand while the marker stays mounted", () => {
    vi.useFakeTimers();
    const view = render(<MarkerHand />);
    act(() => {
        vi.advanceTimersByTime(markerHandSeconds * 1000);
    });
    expect(findHand()).not.toBeNull();
    playing.active = true;
    view.rerender(<MarkerHand />);
    expect(findHand()).toBeNull();
});

it("shows a hand only once the marker has stood for its time", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(<MarkerHand />);
    expect(findHand()).toBeNull();

    act(() => {
        vi.advanceTimersByTime(markerHandSeconds * 1000 - 1);
    });
    expect(findHand()).toBeNull();

    act(() => {
        vi.advanceTimersByTime(1);
    });
    expect(findHand()).not.toBeNull();
});
