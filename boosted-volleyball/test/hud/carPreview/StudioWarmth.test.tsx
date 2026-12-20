// @vitest-environment jsdom
import { useLoading } from "@spawnite/engine";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BodyFile, useBodyFiles } from "../../../src/hud/carPreview/bodyFiles";
import { useShowroom } from "../../../src/hud/carPreview/showroomState";
import { StudioWarmth } from "../../../src/hud/carPreview/StudioWarmth";
import { keyBodies } from "../../../src/views/car/carBodies";

//  Home readies the studio in the page's idle time, the worn car's first.

const page = vi.hoisted(() => ({
    reveal: (): void => undefined,
    idle: new Map<number, () => void>(),
    handle: 0,
    worn: "predator" as string | null,
    drawn: [] as string[],
    dropped: vi.fn(),
    quality: "high",
}));
vi.mock("@spawnite/engine", async (load) => {
    const engine = await load<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        InCanvas: ({ children }: { children: ReactNode }) => children,
        WarmCopies: ({ children }: { children: ReactNode }) => children,
        useActiveQualityLevel: () =>
            page.quality === "low"
                ? engine.QualityLevel.Low
                : engine.QualityLevel.High,
        runAfterLoadingScreen: (run: () => void) => {
            page.reveal = run;
            return () => undefined;
        },
    };
});
vi.mock("../../../src/hud/carShop/source", () => ({
    useCarShopSource: () => ({ equipped: () => page.worn }),
}));
vi.mock("../../../src/hud/carPreview/Studio", () => ({
    Studio: ({ tint }: { tint: string }) => <i data-testid={`set ${tint}`} />,
    StudioCar: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../../src/views/car/CarModel", () => ({
    CarModel: Object.assign(
        ({ body }: { body: string }) => <i data-testid={`car ${body}`} />,
        { preload: () => undefined },
    ),
}));
vi.mock("../../../src/hud/carPreview/studioMaps", () => ({
    wallMap: (tint: string) => page.drawn.push(`wall ${tint}`),
    sunMap: (tint: string) => page.drawn.push(`sun ${tint}`),
    floorMap: (tint: string) => page.drawn.push(`floor ${tint}`),
    dropStudioMaps: page.dropped,
}));

const purple = "#ad80ff";
/** The page's next idle turn, once the last part's rest is over. */
const idle = () => {
    act(() => void vi.advanceTimersByTime(200));
    turnIdle();
};
const turnIdle = () =>
    act(() => {
        const runs = [...page.idle.values()];
        page.idle.clear();
        for (const run of runs) run();
    });
const setFile = (file: BodyFile) =>
    act(() =>
        useBodyFiles.setState({
            files: {
                [keyBodies.predator]: { file, isFetched: true, read: 0 },
                [keyBodies.stock]: {
                    file: BodyFile.Ready,
                    isFetched: true,
                    read: 0,
                },
            },
        }),
    );

beforeEach(() => {
    vi.useFakeTimers();
    page.idle.clear();
    page.drawn = [];
    page.worn = "predator";
    page.dropped.mockReset();
    page.quality = "high";
    vi.stubGlobal("requestIdleCallback", (run: () => void) => {
        page.handle += 1;
        page.idle.set(page.handle, run);
        return page.handle;
    });
    vi.stubGlobal("cancelIdleCallback", (handle: number) => {
        page.idle.delete(handle);
    });
    useLoading.setState({ mountedScene: "court" });
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    useBodyFiles.setState(useBodyFiles.getInitialState(), true);
    useShowroom.setState(useShowroom.getInitialState(), true);
    useLoading.setState(useLoading.getInitialState());
});

it("readies one part an idle turn, the worn car's studio first, and only once Home shows", () => {
    setFile(BodyFile.Ready);
    const view = render(<StudioWarmth />);
    expect(page.idle.size).toBe(0);
    act(() => page.reveal());
    expect(page.drawn).toEqual([]);

    idle();
    expect(page.drawn).toEqual([`wall ${purple}`, `sun ${purple}`]);
    idle();
    expect(page.drawn.at(-1)).toBe(`floor ${purple}`);
    expect(screen.queryByTestId(/^set/)).toBeNull();
    idle();
    expect(screen.getByTestId(`set ${purple}`)).toBeTruthy();
    expect(screen.queryByTestId(/^car/)).toBeNull();
    idle();
    expect(screen.getByTestId(`car ${keyBodies.predator}`)).toBeTruthy();

    for (let turn = 0; turn < 8; turn++) idle();
    expect(screen.getAllByTestId(/^set/)).toHaveLength(3);
    expect(page.idle.size).toBe(0);
    view.unmount();
    expect(page.dropped).toHaveBeenCalledOnce();
});

it("only draws the worn car's studio pictures on Low, and builds no programs", () => {
    setFile(BodyFile.Ready);
    page.quality = "low";
    render(<StudioWarmth />);
    act(() => page.reveal());
    for (let turn = 0; turn < 12; turn++) idle();
    expect(page.drawn).toEqual([
        `wall ${purple}`,
        `sun ${purple}`,
        `floor ${purple}`,
    ]);
    expect(screen.queryByTestId(/^set/)).toBeNull();
    expect(screen.queryByTestId(/^car/)).toBeNull();
    expect(page.idle.size).toBe(0);
});

it("lets the built programs go when the quality drops below High", () => {
    setFile(BodyFile.Ready);
    const view = render(<StudioWarmth />);
    act(() => page.reveal());
    for (let turn = 0; turn < 12; turn++) idle();
    expect(screen.getAllByTestId(/^set/)).toHaveLength(3);
    page.quality = "low";
    view.rerender(<StudioWarmth />);
    expect(screen.queryByTestId(/^set/)).toBeNull();
    expect(screen.queryByTestId(/^car/)).toBeNull();
});

it("starts with the car worn by then, though the player's items came late", () => {
    page.worn = null;
    const view = render(<StudioWarmth />);
    act(() => page.reveal());
    page.worn = "predator";
    view.rerender(<StudioWarmth />);
    idle();
    expect(page.drawn).toEqual([`wall ${purple}`, `sun ${purple}`]);
});

it("rests between two parts, so Home draws its own frames", () => {
    render(<StudioWarmth />);
    act(() => page.reveal());
    turnIdle();
    expect(page.drawn).toHaveLength(2);
    turnIdle();
    expect(page.drawn).toHaveLength(2);
    act(() => void vi.advanceTimersByTime(199));
    turnIdle();
    expect(page.drawn).toHaveLength(2);
    act(() => void vi.advanceTimersByTime(1));
    turnIdle();
    expect(page.drawn).toHaveLength(3);
});

it("stands aside while a studio is open", () => {
    render(<StudioWarmth />);
    act(() => page.reveal());
    act(() => useShowroom.setState({ isShown: true }));
    idle();
    act(() => void vi.advanceTimersByTime(3000));
    idle();
    expect(page.drawn).toEqual([]);
    act(() => useShowroom.setState({ isShown: false }));
    // A player back from a studio may open one again at once, so no build
    // runs under that opening for a while.
    act(() => void vi.advanceTimersByTime(1600));
    idle();
    expect(page.drawn).toEqual([]);
    act(() => void vi.advanceTimersByTime(400));
    idle();
    expect(page.drawn).toHaveLength(2);
});

it("readies no part within a second of the player's last press", () => {
    render(<StudioWarmth />);
    act(() => page.reveal());
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }));
    });
    // Each idle turn comes 200 ms after the last.
    act(() => void vi.advanceTimersByTime(400));
    idle();
    expect(page.drawn).toEqual([]);
    act(() => {
        window.dispatchEvent(new Event("pointerdown"));
    });
    act(() => void vi.advanceTimersByTime(600));
    idle();
    expect(page.drawn).toEqual([]);
    idle();
    expect(page.drawn).toHaveLength(2);
});

it("passes a car whose file is not here, and readies it as the file lands", () => {
    setFile(BodyFile.Loading);
    render(<StudioWarmth />);
    act(() => page.reveal());
    for (let turn = 0; turn < 8; turn++) idle();
    expect(screen.queryByTestId(`car ${keyBodies.predator}`)).toBeNull();
    expect(screen.getByTestId(`car ${keyBodies.stock}`)).toBeTruthy();
    setFile(BodyFile.Ready);
    expect(screen.getByTestId(`car ${keyBodies.predator}`)).toBeTruthy();
});

it("defers the studio behind the welcome and pauses between parts for Practice or a search", () => {
    const view = render(<StudioWarmth isPaused />);
    act(() => page.reveal());
    idle();
    expect(page.drawn).toEqual([]);
    view.rerender(<StudioWarmth />);
    idle();
    expect(page.drawn).toEqual([`wall ${purple}`, `sun ${purple}`]);
    view.rerender(<StudioWarmth isPaused />);
    idle();
    expect(page.drawn).toHaveLength(2);
    view.rerender(<StudioWarmth />);
    idle();
    expect(page.drawn.at(-1)).toBe(`floor ${purple}`);
});
