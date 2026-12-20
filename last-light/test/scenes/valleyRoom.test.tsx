// @vitest-environment node
import { afterAll, vi } from "vitest";
import { testScenesInRoom } from "@spawnite/engine/testing";

//  The scenes on the valley, the valley's own and the mineable rocks'
//  preview, mounted and stepped as a development room runs them,
//  in a room that names its map as `SCENE_GAME_MAP`, as a room started
//  with `--room-env SCENE_GAME_MAP=valley` does: the rules read one map's
//  valley a load, so it is set before the scene's modules load.

vi.hoisted(() => {
    process.env.SCENE_GAME_MAP = "valley";
});
afterAll(() => {
    delete process.env.SCENE_GAME_MAP;
});

//  The 2.4 km valley mounts and steps in about the forest edge's time or
//  more on a loaded runner, and the rock preview stands on the whole
//  valley. At a load of 5 per core the two took 135 s and 177 s.
vi.setConfig({ testTimeout: 240_000 });

testScenesInRoom(
    import.meta.glob<Record<string, unknown>>(
        ["../../src/scenes/Valley.tsx", "../../src/scenes/RockPreview.tsx"],
        { eager: true },
    ),
    // The room/page parity check builds bodies on the first tick and
    // automatically settles any pending differences.
    { seconds: 0.15 },
);
