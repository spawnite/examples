// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OrderKind, readChoreBit } from "../../src/workers/helpers";
import { StatusLine } from "../../src/hud/StatusLine";
import { toastSeconds } from "../../src/hud/useFreshLogLines";

//  The line on screen: it shows a change for its seconds and goes, however
//  the reads move under it, so it never stands as a status of its own.
//  StatusLine.test.ts covers which change names which line.

const held = vi.hoisted(() => ({ status: "" }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    useQueryFirst: () => undefined,
    useWorldRead: () => held.status,
}));

const read = (boat: string | null, rush: string | null = null, takenOver = 0) =>
    JSON.stringify({ boat, rush, tool: null, takenOver });

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
});

function step(status: string, rerender: (ui: React.ReactNode) => void) {
    held.status = status;
    rerender(<StatusLine />);
}

it("lets the last load's line go when the boat sails within its seconds", () => {
    held.status = read("3/4");
    const { rerender } = render(<StatusLine />);
    step(read("4/4"), rerender);
    expect(screen.getByText("Boat 4/4")).not.toBeNull();

    act(() => {
        vi.advanceTimersByTime(1000);
    });
    step(read(null), rerender);
    act(() => {
        vi.advanceTimersByTime(toastSeconds * 1000);
    });

    expect(screen.queryByText("Boat 4/4")).toBeNull();
});

it("lets a rush's last line go when the rush ends within its seconds", () => {
    held.status = read(null, "5/6");
    const { rerender } = render(<StatusLine />);
    step(read(null, "6/6"), rerender);
    step(read(null), rerender);
    act(() => {
        vi.advanceTimersByTime(toastSeconds * 1000);
    });

    expect(screen.queryByText("Rush 6/6")).toBeNull();
});

it("gives a newer change its own full seconds", () => {
    held.status = read("1/4");
    const { rerender } = render(<StatusLine />);
    step(read("2/4"), rerender);
    act(() => {
        vi.advanceTimersByTime(2000);
    });
    step(read("3/4"), rerender);
    act(() => {
        vi.advanceTimersByTime(2000);
    });

    expect(screen.getByText("Boat 3/4")).not.toBeNull();
    act(() => {
        vi.advanceTimersByTime(toastSeconds * 1000);
    });
    expect(screen.queryByText("Boat 3/4")).toBeNull();
});

it("leaves no timer behind once unmounted", () => {
    held.status = read("1/4");
    const { rerender, unmount } = render(<StatusLine />);
    step(read("2/4"), rerender);
    unmount();

    expect(vi.getTimerCount()).toBe(0);
});

it("holds a takeover for its seconds over a boat line, then shows the next takeover for its own", () => {
    const pick = readChoreBit(OrderKind.Pick);
    const hold = pick | readChoreBit(OrderKind.Hold);
    held.status = read("1/4");
    const { rerender } = render(<StatusLine />);
    step(read("1/4", null, pick), rerender);
    step(read("2/4", null, pick), rerender);
    step(read("2/4", null, hold), rerender);
    expect(screen.getByText("Workers pick the trees now")).not.toBeNull();

    act(() => {
        vi.advanceTimersByTime(toastSeconds * 1000);
    });
    expect(screen.queryByText("Workers pick the trees now")).toBeNull();
    expect(screen.getByText("Workers hold the handles now")).not.toBeNull();
    act(() => {
        vi.advanceTimersByTime(toastSeconds * 1000);
    });
    expect(screen.queryByText("Workers hold the handles now")).toBeNull();
});
