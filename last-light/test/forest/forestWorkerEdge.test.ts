// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import {
    createGroundSurface,
    type DeepReadonly,
    type HeightfieldSurface,
} from "@spawnite/engine";
import { gameMap, startMap } from "../../src/lantern/valley";
import {
    plantInWorker,
    type LoadPlantingWorker,
} from "../../src/forest/forestWorker";

//  A page on the forest edge, the map the test config pins, which a worker
//  cannot plant: the worker reads the game's start map, so the page plants
//  on its own thread as it did before the worker. The valley's own path is
//  forestWorker.test.ts's.
const planted = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../../src/forest/forestPlanting", () => ({
    plantForest: () => {
        planted.calls++;
        return {
            lists: { marked: [] },
            farStands: { high: {}, low: {} },
            canopy: { source: undefined },
        };
    },
}));

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it("plants a page on the forest edge on its own thread, with no worker and no warning", async () => {
    expect(gameMap).not.toBe(startMap);
    const ground = createGroundSurface();
    const surface = ground as unknown as DeepReadonly<HeightfieldSurface>;
    vi.stubGlobal("Worker", class {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const start = vi.fn<LoadPlantingWorker>();

    const planting = await plantInWorker(surface, start);

    expect(start).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(planted.calls).toBe(1);
    expect(planting.lists).toEqual({ marked: [] });
});
