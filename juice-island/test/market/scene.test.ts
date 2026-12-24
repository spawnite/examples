// @vitest-environment node
import { it, expect } from "vitest";
import { loadMap, mountHeadlessScene } from "@spawnite/engine";
import {
    createGameWorld,
    findCharacter,
    readTrait,
    stepWorld,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    settleHeadlessScene,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { MarketLoadTrait, MarketTrait } from "../../src/market/market";
import { game as buildGame } from "../../src/game";
import { game, default as scene } from "../../src/scenes/IslandScene";

it("starts two independently controlled carriers on the market floor in the deployed scene", async () => {
    expect(game === buildGame).toBe(true);
    await loadMap("island");
    const world = createGameWorld(game, { alone: false });
    setWorldRole(world, WorldRole.Room);
    const mounted = await mountHeadlessScene(scene, world);
    try {
        const players = ["Ada", "Bea"].map((name) =>
            addPlayer(world, { name }),
        );
        await settleHeadlessScene(mounted, () => {
            stepWorld(world);
        });
        expect(world.query(MarketTrait)).toHaveLength(1);
        const carriers = players.map((player) => findCharacter(world, player));
        expect(new Set(carriers).size).toBe(2);
        for (const [index, body] of carriers.entries()) {
            expect(body && readTrait(body, MarketLoadTrait)?.goods).toBe("");
            const feet = body
                ? readTrait(body, TransformTrait)?.position
                : undefined;
            expect(feet?.x).toBeCloseTo(index === 0 ? -13.5 : -12);
            expect(feet?.z).toBeCloseTo(1);
        }
    } finally {
        await mounted.unmount();
        world.destroy();
    }
});
