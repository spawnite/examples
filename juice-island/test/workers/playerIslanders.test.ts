// @vitest-environment node
import {
    destroy,
    findCharacter,
    requireAuthority,
    WorldStanding,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    setHeldWorld,
    setWorldStanding,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import { game } from "../../src/game";
import { IslandScene } from "../../src/scenes/IslandScene";

//  A player's own islander comes as the player joins and, for a visitor
//  the owner makes a member mid-visit, as the standing changes.

const { plugins, worldSaves } = game;

it("gives a visitor made a member an islander at once, and a visitor still a visitor none", async ({
    scene,
    createTestWorld,
}) => {
    const { world, step } = createTestWorld({ plugins, worldSaves });
    await scene(IslandScene, world);
    setHeldWorld(world, {});
    const ben = addPlayer(world, { name: "Ben" });
    const cal = addPlayer(world, { name: "Cal" });
    //  Seated as visitors: the harness joins before it gives a standing,
    //  so the join's islanders go.
    for (const player of [ben, cal]) {
        setWorldStanding(world, player, WorldStanding.Visitor);
        destroy(requireAuthority(world), findCharacter(world, player)!);
    }
    step();
    expect(findCharacter(world, ben)).toBeNull();

    setWorldStanding(world, ben, WorldStanding.Member);
    step();

    expect(findCharacter(world, ben)).not.toBeNull();
    expect(findCharacter(world, cal)).toBeNull();
});
