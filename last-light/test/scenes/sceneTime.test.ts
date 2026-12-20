// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { ForestDark, readForestDark } from "../../src/scenes/forestLooks";
import {
    readSceneTime,
    requireRoomHourUnasked,
    SceneTime,
} from "../../src/scenes/sceneTime";

//  A room has no address, so it reads the hour and the dark a scene opens
//  at from its environment, as `spawnite play start --room-env` sets it.

afterEach(() => {
    delete process.env.SCENE_TIME;
    delete process.env.SCENE_DARK;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

it("opens a room on the hour and the dark its environment names, and on the day's ordinary dark with none", () => {
    expect(readSceneTime("forest-edge")).toBe(SceneTime.Day);
    expect(readForestDark("forest-edge", SceneTime.Day)).toBe(
        ForestDark.Ordinary,
    );
    process.env.SCENE_TIME = "night";
    process.env.SCENE_DARK = "deep";
    expect(readSceneTime("forest-edge")).toBe(SceneTime.Night);
    expect(readForestDark("forest-edge", SceneTime.Night)).toBe(
        ForestDark.Deep,
    );
});

it("refuses an hour or a dark the scene does not draw, an empty one too, naming the setting", () => {
    process.env.SCENE_TIME = "";
    expect(() => readSceneTime("forest-edge")).toThrow(
        "forest-edge: SCENE_TIME= is no hour the scene draws; use day, dusk, night.",
    );
    process.env.SCENE_TIME = "noon";
    expect(() => readSceneTime("forest-edge")).toThrow(
        "forest-edge: SCENE_TIME=noon is no hour the scene draws; use day, dusk, night.",
    );
    process.env.SCENE_DARK = "deep";
    expect(() => readForestDark("forest-edge", SceneTime.Day)).toThrow(
        "forest-edge: SCENE_DARK=deep draws at night only; add SCENE_TIME=night.",
    );
});

it("refuses a room page's asked hour on a built page opened with ?profile, as on a dev page, and lets a player's built page through", () => {
    vi.stubEnv("DEV", false);
    for (const search of ["?profile&time=night", "?profile&dark=deep"]) {
        vi.stubGlobal("window", { location: { search } });
        expect(() => requireRoomHourUnasked()).toThrow(
            /--room-env SCENE_TIME=night --room-env SCENE_DARK=deep/,
        );
    }
    vi.stubGlobal("window", { location: { search: "?time=night" } });
    expect(() => requireRoomHourUnasked()).not.toThrow();
    vi.stubEnv("DEV", true);
    expect(() => requireRoomHourUnasked()).toThrow(/SCENE_TIME=night/);
});
