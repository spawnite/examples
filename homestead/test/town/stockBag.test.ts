// @vitest-environment node
import { isDevelopmentWorld, stepSeconds } from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import { StockRefusal, stockTownBag } from "../../src/town/town.plugin";

//  The devtools' stock step fills a town bag in a development room alone:
//  a deployed world refuses it before it reads the bag. The room test
//  `trade.room.test.ts` shows it filling one in a development room.

it("refuses the stock step on a deployed world", async ({ createGame }) => {
    const game = await createGame({ scene: () => null, dev: false });
    expect(isDevelopmentWorld(game.world)).toBe(false);
    const player = addPlayer(game.world, { name: "Ada" });
    const refusal = runAuthoritativeSystemForTest(
        { world: game.world, step: () => stepSeconds(game, 1 / 60) },
        (step) => stockTownBag(step, player),
    );
    expect(refusal).toBe(StockRefusal.NotDevelopment);
});
