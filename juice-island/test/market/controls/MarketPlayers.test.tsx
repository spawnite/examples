// @vitest-environment node
import { MarketCamera } from "../../../src/market/controls/MarketCamera";
import "../../../src/models";
import { it, expect } from "vitest";
import {
    createGameWorld,
    defineGame,
    CharacterTrait,
    Frame2DTrait,
    TransformTrait,
    mountHeadlessScene,
    readField,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { MarketPlayers } from "../../../src/market/controls/MarketPlayers";

it("spawns one islander in the clearing within sight of the starter pile", async () => {
    const world = createGameWorld(
        defineGame({
            name: "market-test",
            start: "island",
            plugins: [characters({ touch: false })],
        }),
    );
    const scene = await mountHeadlessScene(
        () => (
            <>
                <MarketPlayers />
                <MarketCamera />
            </>
        ),
        world,
    );
    try {
        const seats = world.query(CharacterTrait);
        expect(seats).toHaveLength(1);
        const feet = readField(seats[0], TransformTrait, "position");
        expect([feet?.x, feet?.z]).toEqual([-13.5, 1]);
        expect(world.has(Frame2DTrait)).toBe(true);
    } finally {
        await scene.unmount();
        world.destroy();
    }
});
