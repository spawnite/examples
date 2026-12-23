// @vitest-environment jsdom
import { Activity, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toastSeconds, useToasts } from "../../../src/hud/home/Toasts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const wait = (seconds: number) =>
    act(() => {
        vi.advanceTimersByTime(seconds * 1000);
    });

it("ends each toast on its own time, after its effects ran again as an edit runs them", () => {
    let mode: "visible" | "hidden" = "visible";
    const wrapper = ({ children }: { children: ReactNode }) => (
        <Activity mode={mode}>{children}</Activity>
    );
    const { result, rerender } = renderHook(() => useToasts(), { wrapper });
    const readTexts = () => result.current.list.map(({ text }) => text);
    act(() => void result.current.show("first"));
    wait(1);
    act(() => void result.current.show("second"));
    //  Activity cleans up each effect and runs it again, its state kept.
    for (mode of ["hidden", "visible"] as const) rerender();
    expect(readTexts()).toEqual(["first", "second"]);
    wait(toastSeconds - 1);
    expect(readTexts()).toEqual(["second"]);
    wait(1);
    expect(readTexts()).toEqual([]);
});

it("ends every toast shown at once at one time", () => {
    const { result } = renderHook(() => useToasts());
    act(() => {
        for (const text of ["first", "second", "third"])
            result.current.show(text);
    });
    wait(toastSeconds);
    expect(result.current.list).toEqual([]);
});

it("ends a toast early for its caller, and leaves the others' time as it was", () => {
    const { result } = renderHook(() => useToasts());
    let dismiss: (() => void) | undefined;
    act(() => {
        dismiss = result.current.show("first");
        result.current.show("second");
    });
    act(() => dismiss?.());
    expect(result.current.list.map(({ text }) => text)).toEqual(["second"]);
    wait(toastSeconds);
    expect(result.current.list).toEqual([]);
});
