// @vitest-environment jsdom
import { useLoading } from "@spawnite/engine";
import { act, render } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    BodyFile,
    BodyFileReader,
    retryBodyFile,
    retryFailedFiles,
    useBodyFiles,
    usePreviewFile,
} from "../../../src/hud/carPreview/bodyFiles";
import models from "../../../src/models.json";
import { keyBodies } from "../../../src/views/car/carBodies";

//  A skin's file is read beside the studio, inside its own boundaries. A
//  failed file once stopped the whole game, and a slow one held its canvas:
//  the engine's loaders count every file under way as the game's own load.

const preload = vi.hoisted(() => vi.fn());
const files = vi.hoisted(() => ({
    read: (): void => undefined,
    clear: (): void => undefined,
}));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    // The page's own start would ask for every skin beside the one under test.
    runAfterLoadingScreen: () => () => undefined,
    useModel: Object.assign(() => files.read(), { preload }),
}));
vi.mock("@react-three/fiber", async (original) => ({
    ...(await original<typeof import("@react-three/fiber")>()),
    useLoader: { clear: () => files.clear() },
}));

const body = keyBodies.predator;
const landed = () => Promise.resolve(new Response("glb"));
const fetched = vi.fn<typeof fetch>(landed);

beforeEach(() => {
    files.read = () => undefined;
    files.clear = () => undefined;
    fetched.mockReset().mockImplementation(landed);
    vi.stubGlobal("fetch", fetched);
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    useLoading.setState({ mountedScene: "court" });
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useBodyFiles.setState(useBodyFiles.getInitialState(), true);
    useLoading.setState(useLoading.getInitialState());
});

function mount() {
    const view = render(<BodyFileReader body={body} />);
    const { result } = renderHook(() => usePreviewFile("predator"));
    return { view, file: () => result.current };
}

it("leaves the engine's loaders alone until the whole file is here", async () => {
    let land: () => void = () => undefined;
    fetched.mockImplementation(
        () =>
            new Promise((resolve) => {
                land = () => resolve(new Response("glb"));
            }),
    );
    const read = vi.fn();
    files.read = read;
    const { view, file } = mount();
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(fetched).toHaveBeenCalledOnce();
    expect(file()).toBe(BodyFile.Loading);
    expect(read).not.toHaveBeenCalled();

    await act(async () => {
        land();
        await vi.advanceTimersByTimeAsync(300);
    });
    expect(read).toHaveBeenCalled();
    expect(file()).toBe(BodyFile.Ready);
    view.unmount();
    expect(file()).toBe(BodyFile.Ready);
});

it("says a landed file is loading until its model is built", async () => {
    let build: () => void = () => undefined;
    const wait = new Promise<void>((resolve) => (build = resolve));
    let isBuilt = false;
    files.read = () => {
        if (!isBuilt) throw wait;
    };
    const { file } = mount();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(file()).toBe(BodyFile.Loading);
    expect(useLoading.getState().loading).toBe(
        useLoading.getInitialState().loading,
    );
    isBuilt = true;
    await act(async () => {
        build();
        await vi.advanceTimersByTimeAsync(300);
    });
    expect(file()).toBe(BodyFile.Ready);
});

it("asks once for a file that Home and the studio both want", async () => {
    render(
        <>
            <BodyFileReader body={body} />
            <BodyFileReader body={body} />
        </>,
    );
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(fetched).toHaveBeenCalledOnce();
});

it("reads the stock car with no second request, since Home loaded it", async () => {
    render(<BodyFileReader body={keyBodies.stock} />);
    const { result } = renderHook(() => usePreviewFile("stock"));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current).toBe(BodyFile.Ready);
    expect(fetched).not.toHaveBeenCalled();
});

it.each([
    ["is missing", () => Promise.resolve(new Response("", { status: 404 }))],
    ["drops", () => Promise.reject(new TypeError("Failed to fetch"))],
])(
    "asks once more for a file that %s, then waits for Retry",
    async (_, answer) => {
        const read = vi.fn();
        files.read = read;
        fetched.mockImplementation(answer);
        const { view, file } = mount();
        await act(() => vi.advanceTimersByTimeAsync(500));
        expect(file()).toBe(BodyFile.Loading);
        await act(() => vi.advanceTimersByTimeAsync(1000));
        expect(file()).toBe(BodyFile.Failed);
        await act(() => vi.advanceTimersByTimeAsync(20_000));
        expect(fetched).toHaveBeenCalledTimes(2);
        // The engine's loader never meets the failure, so it keeps none.
        expect(read).not.toHaveBeenCalled();

        fetched.mockImplementation(landed);
        await act(async () => {
            retryBodyFile("predator");
            await vi.advanceTimersByTimeAsync(0);
        });
        expect(file()).toBe(BodyFile.Ready);
        view.unmount();
    },
);

it("asks once for a failed file as the player comes Home", async () => {
    fetched.mockRejectedValue(new TypeError("Failed to fetch"));
    const { view, file } = mount();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(file()).toBe(BodyFile.Failed);
    fetched.mockClear();
    await act(async () => {
        retryFailedFiles();
        await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(file()).toBe(BodyFile.Failed);
    expect(fetched).toHaveBeenCalledOnce();

    fetched.mockImplementation(landed);
    await act(async () => {
        retryFailedFiles();
        await vi.advanceTimersByTimeAsync(0);
    });
    expect(file()).toBe(BodyFile.Ready);
    view.unmount();
});

it("gives up on a download that stalls, and waits as long as bytes come", async () => {
    let send: (bytes: Uint8Array) => void = () => undefined;
    fetched.mockImplementation((_, init) => {
        const body = new ReadableStream<Uint8Array>({
            start(stream) {
                send = (bytes) => stream.enqueue(bytes);
                init?.signal?.addEventListener("abort", () =>
                    stream.error(init.signal?.reason),
                );
            },
        });
        return Promise.resolve(new Response(body));
    });
    const { view, file } = mount();
    for (let second = 0; second < 60; second += 10) {
        await act(() => vi.advanceTimersByTimeAsync(10_000));
        send(new Uint8Array(1));
    }
    expect(fetched).toHaveBeenCalledOnce();
    expect(file()).toBe(BodyFile.Loading);
    await act(() => vi.advanceTimersByTimeAsync(40_000));
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(file()).toBe(BodyFile.Failed);
    view.unmount();
});

it("builds a skin that lands after its page has gone", async () => {
    const { view } = mount();
    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(preload).toHaveBeenCalledWith(models[body].path);
});

it("drops a model that did not build from the loader's cache", async () => {
    let failure: Error | null = new Error("not a glb");
    files.read = () => {
        if (failure) throw failure;
    };
    files.clear = () => {
        failure = null;
    };
    const { file } = mount();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(file()).toBe(BodyFile.Ready);
});

it("holds nothing back on a menu with no scene to draw", () => {
    useLoading.setState({ mountedScene: null });
    const { result } = renderHook(() => usePreviewFile("predator"));
    expect(result.current).toBe(BodyFile.Ready);
});
