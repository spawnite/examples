import {
    createGameWorld,
    createSaveSession as openSession,
    findCharacter,
    requireAuthority,
    SaveHost,
    SaveRecordPart,
    type Entity,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { addPlayer, type WritableWorld } from "@spawnite/engine/testing";
import { onTestFinished } from "vitest";
import { game } from "../../src/game";
import { addToPurse } from "../../src/gathering/purse";

export { readMaterials } from "../../src/night/materials";

/** Gives `player` `gain` to spend, by item name: its embers in the purse, as a bank
 *  would, and the rest in the character's bag, as a gather would. */
export function giveMaterials(
    world: WritableWorld,
    player: Entity,
    { ember, ...bag }: Readonly<Partial<Record<string, number>>>,
) {
    const character = findCharacter(world, player);
    if (!character) throw new Error("The player has no character.");
    if (ember) addToPurse(requireAuthority(world), player, ember);
    for (const [item, count] of Object.entries(bag))
        if (count) addItem(requireAuthority(world), character, { item, count });
}

//  The player's record in the world, where the night's rewards are kept,
//  as a room that holds the world keeps it, from `record` or from nothing,
//  closed when the case ends.

/** The player and the session, and a read of the record a write takes. */
export function createPlayerSaveFixture(record: unknown = null) {
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    const player = addPlayer(world, { name: "Ada" });
    const session = openSession(world, {
        account: () => ({ id: "player" }),
        host: SaveHost.Room,
        holdsWorld: true,
        record: SaveRecordPart.PlayerWorld,
    });
    session.load(record);
    session.attachPlayer(player, requireAuthority(world));
    return {
        world,
        player,
        read: (): unknown => {
            const read = session.read();
            if (!read?.ok) throw new Error("The save did not read.");
            return JSON.parse(JSON.stringify(read.record));
        },
    };
}
