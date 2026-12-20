import {
    requireAuthority,
    sendCommand,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { readHealInUse } from "../../src/deep/heals";
import type { QuickItem } from "../../src/quickUse/quickHand";
import { quickUse } from "../../src/quickUse/quickUse.plugin";

//  A test's hand on quick use: an item taken in hand and used on one press
//  each, as Q and the left mouse button send them.

/** Writes the take of `item` by `player`'s `character`, where no heal's use
 *  keeps the hand, then its use, whose id it answers. */
export function writeUse(
    world: Parameters<typeof requireAuthority>[0],
    {
        player,
        character,
    }: { player: Parameters<typeof writeCommand>[1]; character: Entity },
    item: QuickItem,
) {
    const authority = requireAuthority(world);
    const payload = { item };
    const entity = character;
    if (!readHealInUse(character))
        writeCommand(authority, player, {
            command: quickUse.commands.take,
            payload,
            entity,
        });
    return writeCommand(authority, player, {
        command: quickUse.commands.use,
        payload,
        entity,
    });
}

/** Sends the take of `item` from `character`'s page, then its use, whose
 *  answer it returns. */
export function sendUse(
    world: Parameters<typeof sendCommand>[0],
    character: Entity,
    item: QuickItem,
) {
    const options = { entity: character };
    void sendCommand(world, quickUse.commands.take, { item }, options);
    return sendCommand(world, quickUse.commands.use, { item }, options);
}
