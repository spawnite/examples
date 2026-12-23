// @vitest-environment jsdom
import { Activity, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { IslandLogEntry } from "../../src/records/islandRecord";
import {
    toastSeconds,
    useFreshLogLines,
    type FreshLogLinesOptions,
} from "../../src/hud/useFreshLogLines";

/** The log the hook reads, whole. */
const log = vi.hoisted(() => ({ entries: [] as IslandLogEntry[] }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => ({}),
    useWorldRead: () => log.entries,
    readUnixSeconds: () => 100,
}));

beforeEach(() => {
    log.entries = [];
    vi.useFakeTimers();
});
afterEach(() => void vi.useRealTimers());

const wait = (seconds: number) =>
    act(() => {
        vi.advanceTimersByTime(seconds * 1000);
    });

function renderLines(options: Omit<FreshLogLinesOptions, "accept">) {
    let mode: "visible" | "hidden" = "visible";
    const wrapper = ({ children }: { children: ReactNode }) => (
        <Activity mode={mode}>{children}</Activity>
    );
    const accept = () => true;
    const { result, rerender } = renderHook(
        () => useFreshLogLines({ ...options, accept }),
        { wrapper },
    );
    return {
        readIds: () => result.current.map(({ id }) => id),
        write: (...ids: number[]) => {
            const fresh = ids.map((id) => ({ id, atSeconds: 100 }));
            log.entries = [...log.entries, ...(fresh as IslandLogEntry[])];
            rerender();
        },
        //  Activity cleans up each effect and runs it again, its state kept.
        rerunEffects: () => {
            for (mode of ["hidden", "visible"] as const) rerender();
        },
    };
}

it("ends each line on its own time, after its effects ran again as an edit runs them", () => {
    const { readIds, write, rerunEffects } = renderLines({ most: 3 });
    write(1);
    wait(1);
    write(2, 3);
    rerunEffects();
    expect(readIds()).toEqual([1, 2, 3]);
    wait(toastSeconds - 1);
    expect(readIds()).toEqual([2, 3]);
    wait(1);
    expect(readIds()).toEqual([]);
});

it("shows each line that waits for its whole time, after its effects ran again", () => {
    const { readIds, write, rerunEffects } = renderLines({
        most: 1,
        wait: true,
    });
    write(1, 2);
    wait(1);
    write(3);
    rerunEffects();
    for (const id of [1, 2, 3]) {
        expect(readIds()).toEqual([id]);
        wait(id === 1 ? toastSeconds - 1 : toastSeconds);
    }
    expect(readIds()).toEqual([]);
});
