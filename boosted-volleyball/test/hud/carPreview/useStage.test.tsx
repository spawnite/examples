// @vitest-environment jsdom
import { useLoading } from "@spawnite/engine";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PaintKey } from "../../../src/car/carLook";
import { BodyFile, useBodyFiles } from "../../../src/hud/carPreview/bodyFiles";
import { PreviewScheme } from "../../../src/hud/carPreview/showroomLook";
import {
    apexGtSetup,
    doorSetup,
    nightTideSetup,
    stockSetup,
    type ShowroomSetup,
} from "../../../src/hud/carPreview/showroomSetup";
import {
    cancelStudioOpening,
    commitStudioCar,
} from "../../../src/hud/carPreview/studioOpening";
import { useStage } from "../../../src/hud/carPreview/useStage";
import { keyBodies } from "../../../src/views/car/carBodies";
import type { CarBodyKey } from "../../../src/car/carLook";

//  What the studio draws of what the page asks for. A different car waits
//  for its file and arrives whole through the engine's transition.

const changes = vi.hoisted(() => ({ list: [] as (() => void)[] }));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    transitionScene: (update: () => void) => {
        changes.list.push(update);
        return new Promise<void>(() => undefined);
    },
}));

function setFile(key: CarBodyKey, file: BodyFile) {
    useBodyFiles.setState(({ files }) => ({
        files: {
            ...files,
            [keyBodies[key]]: { file, isFetched: false, read: 0 },
        },
    }));
}

function want(
    bodyKey: CarBodyKey,
    setup: ShowroomSetup,
    paint = PaintKey.Teal,
) {
    return {
        setup,
        look: { bodyKey, paint, number: 8, scheme: PreviewScheme.Orange },
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    useLoading.setState({ mountedScene: "court" });
    for (const key of ["stock", "nightTide", "predator"] as const)
        setFile(key, BodyFile.Ready);
});
afterEach(() => {
    vi.useRealTimers();
    changes.list = [];
    cancelStudioOpening();
    commitStudioCar(want("stock", stockSetup).look)();
    useBodyFiles.setState(useBodyFiles.getInitialState(), true);
    useLoading.setState(useLoading.getInitialState());
});

function mount(first: ReturnType<typeof want>) {
    const view = renderHook((asked) => useStage(asked), {
        initialProps: first,
    });
    return {
        stage: () => view.result.current,
        ask: (next: ReturnType<typeof want>) => view.rerender(next),
        unmount: view.unmount,
    };
}

it("repaints and turns to the door at once, on the same car", () => {
    const { stage, ask, unmount } = mount(want("stock", stockSetup));
    const door = want("stock", doorSetup, PaintKey.Lime);
    ask(door);
    expect(stage()).toEqual({ ...door, hasCar: true });
    expect(stage().look).toBe(door.look);
    expect(changes.list).toHaveLength(0);
    unmount();
});

it("keeps the whole earlier car until the next one's transition swaps both car and set", () => {
    const first = want("stock", stockSetup);
    const { stage, ask, unmount } = mount(first);
    const next = want("nightTide", nightTideSetup);
    ask(next);
    expect(stage()).toEqual({ ...first, hasCar: true });
    expect(changes.list).toHaveLength(1);
    act(() => changes.list[0]());
    expect(stage()).toEqual({ ...next, hasCar: true });
    unmount();
});

it("lands on the last car of a quick walk, whatever order the changes run in", () => {
    const { stage, ask, unmount } = mount(want("stock", stockSetup));
    ask(want("nightTide", nightTideSetup));
    const last = want("predator", apexGtSetup);
    ask(last);
    act(() => changes.list[1]());
    act(() => changes.list[0]());
    expect(stage()).toEqual({ ...last, hasCar: true });
    unmount();
});

it("clears the stage for a late file, then brings the car when it lands", () => {
    const first = want("stock", stockSetup);
    setFile("predator", BodyFile.Loading);
    const { stage, ask, unmount } = mount(first);
    const next = want("predator", apexGtSetup);
    ask(next);
    expect(stage().hasCar).toBe(true);
    act(() => void vi.advanceTimersByTime(400));
    expect(stage()).toEqual({ ...first, hasCar: false });
    expect(changes.list).toHaveLength(0);
    act(() => setFile("predator", BodyFile.Ready));
    expect(changes.list).toHaveLength(1);
    act(() => changes.list[0]());
    expect(stage()).toEqual({ ...next, hasCar: true });
    unmount();
});

it.each([BodyFile.Ready, BodyFile.Loading])(
    "holds the car as it last stood, not as it opened, while a %s file comes",
    (file) => {
        setFile("predator", file);
        const { stage, ask, unmount } = mount(want("stock", doorSetup));
        const repainted = want("stock", stockSetup, PaintKey.Lime);
        ask(repainted);
        ask(want("predator", apexGtSetup));
        expect(stage()).toEqual({ ...repainted, hasCar: true });
        if (file === BodyFile.Loading) {
            act(() => void vi.advanceTimersByTime(400));
            expect(stage()).toEqual({ ...repainted, hasCar: false });
        }
        unmount();
    },
);

it("opens an empty stage in the item's own set when its file is missing", () => {
    setFile("predator", BodyFile.Failed);
    const asked = want("predator", apexGtSetup);
    const { stage, ask, unmount } = mount(asked);
    expect(stage()).toEqual({ ...asked, hasCar: false });
    const other = want("nightTide", nightTideSetup);
    ask(other);
    act(() => changes.list[0]());
    expect(stage()).toEqual({ ...other, hasCar: true });
    unmount();
});
