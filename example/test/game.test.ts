// @vitest-environment node
import { expect, it } from "vitest";
import {
    defaultAloneTickRate,
    createHeadlessGame,
    requireAuthority,
    requireMatch,
    stepSeconds,
} from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { endMatch, MatchOutcome, MatchTrait } from "@spawnite/engine/matches";
import { game } from "../src/game";
import { readRunsWon } from "../src/behaviours/runs.plugin";

const { plugins } = game;

//  The game's step as its plugins compose it, read by what it does rather
//  than by the names in it, so a plugin the game adds later passes as it is.
it("counts a won match once as a run won, in the step the game's plugins compose", async () => {
    const game = await createHeadlessGame({ scene: () => undefined, plugins });
    const player = addPlayer(game.world, { name: "Ada" });
    const match = requireMatch(game.world, game.world.spawn(MatchTrait));
    stepSeconds(game, 1 / defaultAloneTickRate);
    expect(readRunsWon(player)).toBe(0);

    endMatch(requireAuthority(game.world), match, {
        outcome: MatchOutcome.Victory,
    });
    stepSeconds(game, 1);
    expect(readRunsWon(player)).toBe(1);
    game.world.destroy();
});
