// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    designMapValley,
    forestEdgeValley,
    readGameValley,
    requireGameMap,
} from "../../src/lantern/valley";

//  The valley the rules read is the map's the room or the page names, so
//  the forest edge's line and bands never stand over the 2.4 km valley.
//  The game's tests pin the forest edge in the config, so each test here
//  starts from nothing named.

beforeEach(() => {
    vi.stubEnv("SCENE_GAME_MAP", undefined);
    vi.stubEnv("ROOM_GAME", undefined);
});

afterEach(() => {
    vi.unstubAllEnvs();
});

it("reads the valley's where nothing names a map or a scene, the game's start", () => {
    expect(readGameValley()).toEqual({
        map: "valley",
        valley: designMapValley,
    });
});

it("reads the forest edge's where a room's SCENE_GAME_MAP names it", () => {
    vi.stubEnv("SCENE_GAME_MAP", "forest-edge");
    expect(readGameValley()).toEqual({
        map: "forest-edge",
        valley: forestEdgeValley,
    });
});

it("reads the map of the scene a room steps where no setting names one", () => {
    const read = (file: string) => {
        vi.stubEnv("ROOM_GAME", file);
        return readGameValley().map;
    };
    expect(read("./src/scenes/Valley.tsx")).toBe("valley");
    expect(read("./src/scenes/GameMap.tsx")).toBe("valley");
    expect(read("./src/scenes/RockPreview.tsx")).toBe("valley");
    expect(read("./src/scenes/ForestEdge.tsx")).toBe("forest-edge");
    expect(read("./src/scenes/NightBench.tsx")).toBe("forest-edge");
    //  The built server half's module, as `spawnite build --serve` runs it.
    expect(read("/tmp/bundle/server/HundredBench.mjs")).toBe("forest-edge");
    expect(read("C:\\game\\dist\\server\\Valley.mjs")).toBe("valley");
});

it("reads the named map over the scene's own", () => {
    vi.stubEnv("ROOM_GAME", "./src/scenes/HundredBench.tsx");
    vi.stubEnv("SCENE_GAME_MAP", "valley");
    expect(readGameValley().map).toBe("valley");
});

it("refuses a map with no valley, naming the ones that have one", () => {
    vi.stubEnv("SCENE_GAME_MAP", "valey");
    expect(() => readGameValley()).toThrow(
        "SCENE_GAME_MAP=valey names no map with a valley; use forest-edge, valley.",
    );
});

it("refuses a scene on another map than the rules read", () => {
    //  The config's pin: this file's rules read the forest edge's valley.
    expect(() => requireGameMap("forest-edge")).not.toThrow();
    expect(() => requireGameMap("valley")).toThrow(
        "valley: the rules read the map forest-edge's valley; open the page with ?gameMap=valley and start the room with SCENE_GAME_MAP=valley",
    );
});
