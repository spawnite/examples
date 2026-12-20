// @vitest-environment node
import { expect } from "vitest";
import { MatchState, MatchTrait } from "@spawnite/engine/matches";
import { it } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { Run } from "../../src/scenes/Run";
const { plugins } = game;

it("plays the match as Run opens in a game played alone", async ({
    createTestWorld,
    scene,
}) => {
    const { world } = createTestWorld({ plugins });

    await scene(Run, world);

    expect(world.queryFirst(MatchTrait)?.get(MatchTrait)?.state).toBe(
        MatchState.Playing,
    );
});
