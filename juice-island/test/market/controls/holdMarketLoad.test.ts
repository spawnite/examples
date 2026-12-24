// @vitest-environment node
import { ClipSlot, UpperBodyClipTrait, playClip } from "@spawnite/engine/core";
import { it, runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { expect } from "vitest";
import { MarketLoadTrait } from "../../../src/market/market";
import { holdMarketLoad } from "../../../src/market/controls/holdMarketLoad";

it("braces the crate once per trip without taking over the legs", ({
    createTestWorld,
}) => {
    const made = createTestWorld();
    const player = made.world.spawn(MarketLoadTrait({ goods: "L", fruit: 1 }));
    const carry = () =>
        runAuthoritativeSystemForTest(made, (step) =>
            holdMarketLoad(step, player),
        );
    carry();
    expect(player.get(UpperBodyClipTrait)).toMatchObject({
        name: "carry-crate",
        hold: true,
        plays: 1,
        lockMovement: false,
    });
    player.set(MarketLoadTrait, { goods: "J", fruit: 0, bottles: 1 });
    carry();
    expect(player.get(UpperBodyClipTrait)?.plays).toBe(1);
    player.set(MarketLoadTrait, { goods: "", bottles: 0 });
    carry();
    expect(player.get(UpperBodyClipTrait)?.name).toBe("");
    runAuthoritativeSystemForTest(made, (step) =>
        playClip(step, player, "wave", { slot: ClipSlot.UpperBody }),
    );
    carry();
    expect(player.get(UpperBodyClipTrait)?.name).toBe("wave");
});
