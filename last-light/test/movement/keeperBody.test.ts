// @vitest-environment node
import {
    CharacterCapsuleTrait,
    createGroundSurface,
    GroundTrait,
    requireAuthority,
    spawnCharacter,
} from "@spawnite/engine/core";
import { addPlayer, it } from "@spawnite/engine/testing";
import { expect } from "vitest";
import { game } from "../../src/game";
import { keeperCapsule } from "../../src/movement/keeperBody";

//  The keeper walks in a capsule cut close to his drawn body: 0.28 m from
//  his axis, where his shins, hips and chest reach 0.13 to 0.18 m ahead.

it("cuts the keeper's capsule to 0.28 m by 1.40 m, from the game's characters plugin", ({
    createTestWorld,
}) => {
    expect(keeperCapsule).toEqual({ radius: 0.28, height: 1.4 });
    const made = createTestWorld({ plugins: game.plugins });
    made.world.spawn(GroundTrait({ surface: createGroundSurface() }));
    const player = addPlayer(made.world, { name: "Ada" });
    const character = spawnCharacter(requireAuthority(made.world), player);
    made.step();
    const capsule = character.get(CharacterCapsuleTrait);
    expect(capsule?.radius).toBe(keeperCapsule.radius);
    expect(capsule?.height).toBe(keeperCapsule.height);
});
