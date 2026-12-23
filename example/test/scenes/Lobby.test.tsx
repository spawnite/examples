// @vitest-environment node
import { expect } from "vitest";
import { GroundTrait, requireHeightfieldSurface } from "@spawnite/engine/core";
import { test } from "@spawnite/engine/testing";
import { Lobby } from "../../src/scenes/Lobby";
import { Run } from "../../src/scenes/Run";
import { game } from "../../src/game";
const { plugins: gamePlugins } = game;

//  The game's own plugins, which the lobby's world runs.
const it = test.extend("plugins", () => gamePlugins);

it("stands on the run's map, so a page in the room, which steps the run, predicts the robot on the room's ground", async ({
    scene,
}) => {
    const readSurface = async (component: typeof Lobby) => {
        const { world } = await scene(component);
        const ground = world.queryFirst(GroundTrait)?.get(GroundTrait);
        if (!ground) throw new Error("no ground");
        return requireHeightfieldSurface(ground.surface);
    };
    const lobby = await readSurface(Lobby);
    const run = await readSurface(Run);

    expect(lobby.size).toBe(run.size);
    expect(lobby.baseHeights).toEqual(run.baseHeights);
});
