import { expect } from "vitest";
import { readPlayerId } from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { isGroupTableInSight } from "../../src/home/groupTable";
import { spawnTestLantern } from "../group/fixtures";
import { spawnCoveredTable } from "../lantern/coveredTable";

//  Whether a crafting table of a player's group is in sight, as the
//  crafting pane reads it: the home owns its table whoever placed it.

/** Ada, whose home stands at the origin, and Bea, whose home stands 400 m
 *  west. */
function setUp(createTestWorld: CreateTestWorld) {
    const { world } = createTestWorld({ plugins: game.plugins });
    const join = (name: string, x: number) =>
        addPlayer(world, {
            name,
            controlled: spawnBareCharacter(world, {
                position: { x, y: 0, z: 0 },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
    const ada = join("Ada", 2);
    const bea = join("Bea", -400);
    const home = spawnTestLantern(world, {
        position: [0, 0, 0],
        leader: readPlayerId(ada),
    });
    spawnTestLantern(world, {
        position: [-400, 0, 0],
        leader: readPlayerId(bea),
    });
    return { world, ada, bea, home };
}

it("sees a table of the home whoever placed it, and none for the group its builder joined", ({
    createTestWorld,
}) => {
    const { world, ada, bea, home } = setUp(createTestWorld);
    expect(isGroupTableInSight(world, ada)).toBe(false);
    //  Bea built Ada's table, then left for her own group.
    spawnCoveredTable(world, home, { placedBy: readPlayerId(bea) });
    expect(isGroupTableInSight(world, ada)).toBe(true);
    expect(isGroupTableInSight(world, bea)).toBe(false);
});
