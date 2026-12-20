// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import {
    freshIslandPreview,
    type IslandPreview,
} from "../../src/lobby/islandPreview";
import {
    preloadMiniatureLevels,
    type MiniatureSpot,
} from "../../src/lobby/Miniatures";
import islandMap from "../../src/maps/island.json";
import { fullIslandLevel, preloadLevel } from "../../src/land/shores";

//  The lobby builds the shore of the level after each island's on show
//  between frames, so an upgrade, the player's or another's, draws its
//  miniature from a shore built ahead. A file of its own, so no other
//  test has built a level before these read the cache.

const spot = (preview: IslandPreview): MiniatureSpot => ({
    x: 0,
    z: 0,
    scale: 0.25,
    preview,
    playerCount: 0,
    isPicked: false,
});

const fullIsland: IslandPreview = {
    ...freshIslandPreview,
    level: fullIslandLevel,
};

afterEach(() => {
    vi.useRealTimers();
});

it("builds the shore of the level after each island's on show between frames, and none past the full island", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stop = preloadMiniatureLevels([
        spot(freshIslandPreview),
        spot({ ...freshIslandPreview, level: 3 }),
        spot(fullIsland),
    ]);
    vi.runAllTimers();
    stop();

    //  A built level leaves a preload nothing to do.
    expect(preloadLevel(islandMap, 2)).toBeUndefined();
    expect(preloadLevel(islandMap, 4)).toBeUndefined();
});

it("builds nothing once the islands on show change", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    preloadMiniatureLevels([spot({ ...freshIslandPreview, level: 4 })])();
    vi.runAllTimers();

    const again = preloadLevel(islandMap, 5);
    expect(again).toBeDefined();
    again?.();
});
