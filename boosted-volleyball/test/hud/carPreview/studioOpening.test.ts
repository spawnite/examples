// @vitest-environment jsdom
import { flushGlobalEffects } from "@react-three/fiber";
import { useLoading } from "@spawnite/engine";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useShowroom } from "../../../src/hud/carPreview/showroomState";
import {
    cancelStudioChange,
    cancelStudioOpening,
    changeStudio,
    commitStudioCamera,
    commitStudioCar,
    isStudioBusy,
    isStudioOpening,
    openStudio,
    seeStudioDraw,
    useDrawnTab,
} from "../../../src/hud/carPreview/studioOpening";
import { RailTab, useRailTab } from "../../../src/lobby/homeRail";
import { nightTideSetup } from "../../../src/hud/carPreview/showroomSetup";

const changes = vi.hoisted(() => ({ end: (): void => undefined }));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    transitionScene: (update: () => void) => {
        update();
        return new Promise<void>((resolve) => {
            changes.end = resolve;
        });
    },
}));

afterEach(() => {
    cancelStudioOpening();
    cancelStudioChange();
    useShowroom.setState(useShowroom.getInitialState());
    useRailTab.setState(useRailTab.getInitialState());
    useLoading.setState(useLoading.getInitialState());
    vi.restoreAllMocks();
});

interface DrawOptions {
    /** Whether the picture goes to the page, not to a hidden canvas. */
    isOnPage?: boolean;
    /** Runs in the frame, after the stage has drawn. */
    later?: () => void;
}

/** One frame in which the stage draws. */
function draw({ isOnPage = true, later }: DrawOptions = {}) {
    const domElement = document.createElement("canvas");
    if (isOnPage) document.body.append(domElement);
    seeStudioDraw({ domElement, getOutputRenderTarget: () => null });
    later?.();
    flushGlobalEffects("after", 0);
    domElement.remove();
}

function start() {
    useLoading.setState({
        mountedScene: "court",
        isChanging: true,
        loading: false,
        settled: true,
        shadersCompiled: true,
    });
    openStudio(
        () => {
            useShowroom.setState({ isShown: true });
            useRailTab.setState({ tab: RailTab.Garage });
        },
        () => useRailTab.setState({ tab: RailTab.Shop }),
    );
    return useShowroom.getState();
}

it("keeps the left page on the screen until the studio is drawn, and puts it back on a cancel", () => {
    useRailTab.setState({ tab: RailTab.Shop });
    const drawn = renderHook(() => useDrawnTab()).result;
    act(() => void start());
    expect(useRailTab.getState().tab).toBe(RailTab.Garage);
    expect(drawn.current).toBe(RailTab.Shop);
    act(cancelStudioOpening);
    expect(useRailTab.getState().tab).toBe(RailTab.Shop);
    expect(drawn.current).toBe(RailTab.Shop);
    act(() => {
        const { setup, look } = start();
        commitStudioCamera(setup);
        commitStudioCar(look);
    });
    expect(drawn.current).toBe(RailTab.Shop);
    act(() => draw());
    expect(isStudioOpening()).toBe(false);
    expect(drawn.current).toBe(RailTab.Garage);
    act(cancelStudioOpening);
    expect(useRailTab.getState().tab).toBe(RailTab.Garage);
});

it("opens in the frame that draws the active camera's stage on the page, and in none before it", () => {
    const { setup, look } = start();
    expect(isStudioOpening()).toBe(true);
    commitStudioCamera(nightTideSetup);
    commitStudioCar(look);
    draw();
    expect(isStudioOpening()).toBe(true);
    commitStudioCamera(setup);
    // The engine builds the stage's programs on a canvas nobody sees.
    draw({ isOnPage: false });
    expect(isStudioOpening()).toBe(true);
    // A frame that draws no stage.
    flushGlobalEffects("after", 0);
    expect(isStudioOpening()).toBe(true);
    draw({ later: () => useLoading.setState({ loading: true }) });
    expect(isStudioOpening()).toBe(true);
    useLoading.setState({ loading: false });
    flushGlobalEffects("after", 0);
    expect(isStudioOpening()).toBe(true);
    draw();
    expect(isStudioOpening()).toBe(false);
});

it("ignores a retired visit and a car replaced during its draw", () => {
    const { setup, look } = start();
    const leave = commitStudioCamera(setup);
    commitStudioCar(look);
    cancelStudioOpening();
    start();
    commitStudioCamera(setup);
    leave();
    const remove = commitStudioCar(look);
    const replacement = { ...look, number: 72 };
    draw({
        later: () => {
            remove();
            useShowroom.setState({ look: replacement });
        },
    });
    expect(isStudioOpening()).toBe(true);
    commitStudioCar(replacement);
    draw();
    expect(isStudioOpening()).toBe(false);
});

it("falls back to the transition when no frame draws the stage", async () => {
    const { setup, look } = start();
    commitStudioCamera(setup);
    commitStudioCar(look);
    await Promise.resolve();
    expect(isStudioOpening()).toBe(true);
    changes.end();
    await Promise.resolve();
    expect(isStudioOpening()).toBe(false);
});

it("swaps a car in the open studio only once that car has been drawn, with the menu open", () => {
    const { look } = start();
    cancelStudioOpening();
    const leave = commitStudioCar(look);
    const next = { ...look, number: 72 };
    const update = vi.fn(() => useShowroom.setState({ look: next }));
    changeStudio(update);
    expect(update).toHaveBeenCalledOnce();
    expect(isStudioOpening()).toBe(false);
    expect(isStudioBusy()).toBe(true);
    draw();
    expect(isStudioBusy()).toBe(true);
    leave();
    commitStudioCar(next);
    expect(isStudioBusy()).toBe(true);
    draw();
    expect(isStudioBusy()).toBe(false);
});

it("frees the controls when the page leaves during a swap", () => {
    start();
    cancelStudioOpening();
    changeStudio(() => undefined);
    expect(isStudioBusy()).toBe(true);
    cancelStudioChange();
    expect(isStudioBusy()).toBe(false);
});
