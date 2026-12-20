import {
    hasTrait,
    readLocalCharacter,
    sendCommand,
    type World,
} from "@spawnite/engine";
import {
    findItemInHand,
    HotbarTrait,
    inventory,
    useInventory,
} from "@spawnite/engine/inventory";
import { readQuickItemInHand } from "../quickUse/quickHand";
import { putQuickItemAway } from "../quickUse/quickPage";

//  The player's page's hand on the hotbar: a game's own button takes an
//  item in hand by sending the hotbar's `select` for the slot that holds
//  it, as the phone's Hammer does, and the lantern taken out puts the item
//  in hand away, the quick item among them.

/** Sends the hotbar's `select` for the player's character: `hotbarSlot`,
 *  or -1 to put the item in hand away. */
function sendSelect(world: World, hotbarSlot: number) {
    const character = readLocalCharacter(world);
    if (!character || !hasTrait(character, HotbarTrait)) return;
    void sendCommand(
        world,
        inventory.commands.select,
        { hotbarSlot },
        { entity: character },
    );
}

/** Takes `item` in hand from the first hotbar slot that holds it, as the
 *  player's own bag shows it; answers false where no hotbar slot does, as
 *  a hammer moved into the bag. */
export function takeItemInHand(world: World, item: string) {
    const hotbarSlot = useInventory
        .getState()
        .hotbarSlots.findIndex((stack) => stack?.item === item);
    if (hotbarSlot < 0) return false;
    sendSelect(world, hotbarSlot);
    return true;
}

/** Puts the player's item in hand away, where one is, the quick item and
 *  the slot it would draw again among them. */
export function putItemInHandAway(world: World) {
    const character = readLocalCharacter(world);
    if (!character) return;
    const isQuick = readQuickItemInHand(character) !== null;
    if (isQuick) putQuickItemAway(world);
    if (isQuick || findItemInHand(character)) sendSelect(world, -1);
}
