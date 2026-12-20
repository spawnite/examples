import { readBoundKeys, type PageActionHandle } from "@spawnite/engine";
import { inventory } from "@spawnite/engine/inventory";

/** The page action that selects each hotbar position, in order, whose
 *  bound key a prompt names. */
export const hotbarSlotActions = [
    inventory.actions.slot1,
    inventory.actions.slot2,
    inventory.actions.slot3,
    inventory.actions.slot4,
    inventory.actions.slot5,
    inventory.actions.slot6,
    inventory.actions.slot7,
    inventory.actions.slot8,
    inventory.actions.slot9,
    inventory.actions.slot10,
] as const;

/** The key a player reads for `action`, such as `4` or `Q`.
 *  ponytail: the engine names a key for the interact action alone
 *  (`readInteractKeyLabel`), so a game strips `Digit` and `Key` itself, as
 *  Homestead's request panel does. */
export function readActionKey(action: PageActionHandle) {
    return (readBoundKeys(action)[0] ?? "").replace(/^(Digit|Key)/, "");
}

/** The key a player reads for hotbar position `hotbarSlot`. */
export function readSlotKey(hotbarSlot: number) {
    const action = hotbarSlotActions[hotbarSlot];
    return action ? readActionKey(action) : "";
}
