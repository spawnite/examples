// @vitest-environment jsdom
import { Activity, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { arrivalMarkSeconds } from "../../src/lobby/menuContent";
import { useArrivals } from "../../src/lobby/useLobbyMenu";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const wait = (seconds: number) =>
    act(() => {
        vi.advanceTimersByTime(seconds * 1000);
    });

it("ends each arrival's mark on its own time, after its effects ran again as an edit runs them", () => {
    let mode: "visible" | "hidden" = "visible";
    const wrapper = ({ children }: { children: ReactNode }) => (
        <Activity mode={mode}>{children}</Activity>
    );
    const { result, rerender } = renderHook(
        (ids: string[]) => useArrivals(ids),
        {
            wrapper,
            initialProps: ["ada"],
        },
    );
    expect([...result.current]).toEqual([]);
    rerender(["ada", "ben"]);
    wait(1);
    const party = ["ada", "ben", "cy", "dee"];
    rerender(party);
    //  Activity cleans up each effect and runs it again, its state kept.
    for (mode of ["hidden", "visible"] as const) rerender(party);
    expect([...result.current]).toEqual(["ben", "cy", "dee"]);
    wait(arrivalMarkSeconds - 1);
    expect([...result.current]).toEqual(["cy", "dee"]);
    wait(1);
    expect([...result.current]).toEqual([]);
});
