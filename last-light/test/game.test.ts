// @vitest-environment node
import { Children, type ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";

//  A built page without `?profile` reads no `?scene=`, so it opens on the
//  game's start. The start follows the map the address names, so a page
//  opened on the forest edge's room by `?gameMap=forest-edge` mounts the
//  scene the room steps, and with it the ground the room walks its
//  character on. The config pins the forest edge, so each test names its
//  map.

//  The game module loads every plugin, in about the scene tests' time.
vi.setConfig({ testTimeout: 60_000 });

afterEach(() => {
    vi.unstubAllEnvs();
});

/** The game's start and the component the page registers under it, read
 *  afresh, as a page loads them for the map its address names. */
async function readStart() {
    vi.resetModules();
    const [{ game }, { app }] = await Promise.all([
        import("../src/game"),
        import("../src/app/app"),
    ]);
    const scenes = Children.toArray(app.props.children) as ReactElement<{
        name: string;
        component: unknown;
    }>[];
    const scene = scenes.find(({ props }) => props.name === game.start);
    return { name: game.start, component: scene?.props.component };
}

it("starts on the valley where nothing names a map", async () => {
    vi.stubEnv("SCENE_GAME_MAP", undefined);
    const start = await readStart();
    //  The component the room's `GameMap` mounts with nothing named.
    const { Valley } = await import("../src/scenes/Valley");
    expect(start).toEqual({ name: "valley", component: Valley });
});

it("starts on the scene the forest edge's room steps where the page or the room names its map", async () => {
    vi.stubEnv("SCENE_GAME_MAP", "forest-edge");
    const start = await readStart();
    const { ForestEdge } = await import("../src/scenes/ForestEdge");
    expect(start).toEqual({ name: "forest-edge", component: ForestEdge });
});

it("poses other keepers at the engine's levels, then past about 10 m at 10 a second, blended", async () => {
    vi.resetModules();
    const { game } = await import("../src/game");
    const characters = game.plugins.find(({ name }) => name === "characters");
    expect(characters?.options).toHaveProperty("poseLevels", [
        { screenSize: 0.88, posesPerSecond: 30, framesPerPose: 2 },
        { screenSize: 0.62, posesPerSecond: 20, framesPerPose: 3 },
        {
            screenSize: 0.16,
            posesPerSecond: 10,
            framesPerPose: 3,
            interpolateSkippedFrames: "always",
        },
    ]);
});
