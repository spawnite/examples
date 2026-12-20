// @vitest-environment node
import { afterAll, afterEach, expect, it, vi } from "vitest";
import {
    createGroundSurface,
    type DeepReadonly,
    type HeightfieldSurface,
} from "@spawnite/engine";
import type { ForestJob } from "../../src/forest/forest.worker";
import {
    plantingAnswerSeconds,
    plantInWorker,
    type PlantingWorkerHandle,
    type StartPlantingWorker,
} from "../../src/forest/forestWorker";
import {
    plantForTransfer,
    type PlantingWork,
} from "../../src/forest/forestTransfer";

//  The game's start map, which a worker's rules read, hoisted over the
//  imports: the config pins the forest edge.
vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});

//  The page's own planting, stood in by a marked one: what the page falls
//  back to is the subject, and the valley's planting is the planting
//  test's.
const planted = vi.hoisted(() => ({
    calls: [] as DeepReadonly<HeightfieldSurface>[],
}));
vi.mock("../../src/forest/forestPlanting", () => ({
    plantForest: (surface: DeepReadonly<HeightfieldSurface>) => {
        planted.calls.push(surface);
        return {
            lists: { marked: [] },
            farStands: { high: {}, low: {} },
            canopy: { source: undefined },
        };
    },
}));

/** A surface as the page reads one: the engine's read-only typed array
 *  lacks two of the library's newer methods. */
const readOnly = (surface: HeightfieldSurface) =>
    surface as unknown as DeepReadonly<HeightfieldSurface>;

afterAll(() => {
    vi.unstubAllEnvs();
});

afterEach(() => {
    planted.calls.length = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/** A worker that answers each job with what `reply` makes of it, or never
 *  where `reply` is undefined, and the work it was posted. */
function createFakeWorker(reply?: (job: ForestJob) => unknown) {
    const posted: ForestJob[] = [];
    const terminate = vi.fn();
    const start = (): PlantingWorkerHandle => {
        const worker: PlantingWorkerHandle = {
            onmessage: null,
            onerror: null,
            onmessageerror: null,
            terminate,
            postMessage: (job: ForestJob) => {
                posted.push(job);
                if (reply === undefined) return;
                queueMicrotask(() =>
                    worker.onmessage?.call(
                        worker as Worker,
                        new MessageEvent("message", { data: reply(job) }),
                    ),
                );
            },
        };
        return worker;
    };
    return { start, posted, terminate };
}

it("plants on the page's own thread with one warning when the worker's job throws", async () => {
    const ground = createGroundSurface();
    const surface = readOnly(ground);
    vi.stubGlobal("Worker", class {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const worker = createFakeWorker(() => ({ error: "the job threw" }));

    //  Started as the page starts its own, once the script's chunk loads.
    const planting = await plantInWorker(surface, () =>
        Promise.resolve(worker.start),
    );

    expect(worker.posted).toEqual([
        {
            plant: {
                map: surface.map,
                terrain: surface.terrain,
                withCanopy: false,
            },
        },
    ]);
    expect(worker.terminate).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toMatch(/the job threw/);
    //  The page planted once, from the same ground, and draws that planting.
    expect(planted.calls.map(({ map }) => map)).toEqual([surface.map]);
    expect(planting.lists).toEqual({ marked: [] });
});

it("plants on the page's own thread with one warning when the worker cannot start or fails", async () => {
    const ground = createGroundSurface();
    const surface = readOnly(ground);
    vi.stubGlobal("Worker", class {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await plantInWorker(surface, () => () => {
        throw new Error("blob: refused");
    });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toMatch(/blob: refused/);

    //  A script whose chunk does not load.
    warn.mockClear();
    await plantInWorker(surface, () =>
        Promise.reject(new Error("chunk refused")),
    );
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toMatch(/chunk refused/);

    //  A worker whose script fails, as an error event reports it.
    warn.mockClear();
    const silent = createFakeWorker();
    const answer = plantInWorker(surface, () => () => {
        const worker = silent.start();
        queueMicrotask(() =>
            worker.onerror?.call(
                worker as Worker,
                {
                    message: "out of memory",
                    preventDefault: () => undefined,
                } as ErrorEvent,
            ),
        );
        return worker;
    });
    await answer;
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toMatch(/out of memory/);
    expect(planted.calls).toHaveLength(3);
});

it("draws the worker's planting, and starts no worker from a chunk that loads after the wait", async () => {
    const ground = createGroundSurface();
    const surface = readOnly(ground);
    vi.stubGlobal("Worker", class {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    //  A worker that answers in time, planted from the job it was posted:
    //  the page draws its planting.
    const answering = createFakeWorker((job) => ({
        result: plantForTransfer((job as { plant: PlantingWork }).plant),
    }));
    const planting = await plantInWorker(surface, async () => answering.start);
    expect(answering.posted).toHaveLength(1);
    expect(planting.lists).toEqual({ marked: [] });
    expect(warn).not.toHaveBeenCalled();
    //  The worker planted once, with the map the page posted.
    expect(planted.calls.map(({ map }) => map)).toEqual([surface.map]);

    //  Chunks that load or fail after the wait: one fallback each, and no
    //  worker starts.
    vi.useFakeTimers();
    try {
        for (const late of [
            (start: StartPlantingWorker) => Promise.resolve(start),
            () => Promise.reject(new Error("late chunk refused")),
        ]) {
            warn.mockClear();
            const start = vi.fn(createFakeWorker().start);
            let loaded: () => void = () => undefined;
            const answer = plantInWorker(surface, () =>
                new Promise<void>((resolve) => (loaded = resolve)).then(() =>
                    late(start),
                ),
            );
            await vi.advanceTimersByTimeAsync(plantingAnswerSeconds * 1000);
            await vi.runAllTimersAsync();
            await answer;
            loaded();
            await vi.runAllTimersAsync();
            expect(start).not.toHaveBeenCalled();
            expect(warn).toHaveBeenCalledOnce();
            expect(warn.mock.calls[0][0]).toMatch(/no answer in 120 s/);
        }
    } finally {
        vi.useRealTimers();
    }
    //  The worker's planting, then the two fallbacks.
    expect(planted.calls).toHaveLength(3);
});

it("plants on the page's own thread with no warning where the page has no worker", async () => {
    const ground = createGroundSurface();
    const surface = readOnly(ground);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const worker = createFakeWorker(() => ({ error: "never asked" }));

    await plantInWorker(surface, () => worker.start);

    expect(worker.posted).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
    expect(planted.calls.map(({ map }) => map)).toEqual([surface.map]);
});

it("plants on the page's own thread with one warning when the worker's answer cannot be read or never comes", async () => {
    const ground = createGroundSurface();
    const surface = readOnly(ground);
    vi.stubGlobal("Worker", class {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    //  An answer the page could not read, as a messageerror reports it.
    const unreadable = createFakeWorker();
    await plantInWorker(surface, () => () => {
        const worker = unreadable.start();
        queueMicrotask(() =>
            worker.onmessageerror?.call(
                worker as Worker,
                new MessageEvent("messageerror"),
            ),
        );
        return worker;
    });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toMatch(/could not be read/);

    //  A worker that never answers: the page plants once the wait ends,
    //  and a late answer after it changes nothing.
    warn.mockClear();
    vi.useFakeTimers();
    try {
        const silent = createFakeWorker();
        let late: PlantingWorkerHandle | undefined;
        const answer = plantInWorker(
            surface,
            () => () => (late = silent.start()),
        );
        await vi.advanceTimersByTimeAsync(plantingAnswerSeconds * 1000 - 1);
        expect(warn).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await vi.runAllTimersAsync();
        const planting = await answer;
        expect(planting.lists).toEqual({ marked: [] });
        expect(warn).toHaveBeenCalledOnce();
        expect(warn.mock.calls[0][0]).toMatch(/no answer in 120 s/);
        expect(silent.terminate).toHaveBeenCalled();
        //  A late answer, a broken one included, reads nothing and marks
        //  nothing.
        const mark = vi.spyOn(performance, "mark");
        for (const data of [null, { result: { lists: "not packed" } }])
            late?.onmessage?.call(
                late as Worker,
                new MessageEvent("message", { data }),
            );
        expect(mark).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledOnce();
    } finally {
        vi.useRealTimers();
    }
    expect(planted.calls).toHaveLength(2);
});
