// @vitest-environment node
import { expect, vi } from "vitest";
import type { DevtoolsActionContext } from "@spawnite/engine/devtools";
import {
    ControlledTrait,
    holdInput,
    requireAuthority,
    stepSeconds,
    TransformTrait,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    createDevtoolsActionContext,
    test,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { playtestActions } from "../../src/devtools/playtestActions";
import { Play, spawnPosition } from "../../src/scenes/Play";
import { game } from "../../src/game";
const { plugins: gamePlugins } = game;

//  The Character panel's steps, as `spawnite play action` runs them by name.
const it = test.extend("plugins", () => gamePlugins);

it("puts the character back at the start", async ({ scene }) => {
    const game = await scene(Play);
    const character = game.world.queryFirst(ControlledTrait);
    if (!character) throw new Error("no character");
    holdInput(game, characters.inputs.move, { x: 0, y: 1 });
    stepSeconds(game, 1);
    holdInput(game, characters.inputs.move, { x: 0, y: 0 });
    const action = playtestActions.find(({ name }) => name === "Back to start");
    if (!action) throw new Error("no Back to start action");

    await action.run(actionContext(game.world));
    stepSeconds(game, 0.5);

    const { x, z } = character.get(TransformTrait)!.position;
    expect([x, z]).toEqual([
        expect.closeTo(spawnPosition[0], 2),
        expect.closeTo(spawnPosition[2], 2),
    ]);
});

/** A devtools action context with a send that records. */
function actionContext(world: WritableWorld): DevtoolsActionContext {
    return createDevtoolsActionContext(world, {
        authority: requireAuthority(world),
        send: vi.fn(),
    });
}
