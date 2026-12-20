import {
    requireAuthority,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    inventory,
    InventoryTrait,
    moveStack,
} from "@spawnite/engine/inventory";
import { RoundKind, weaponData, type WeaponId } from "../../src/weapons/arms";
import { arms } from "../../src/weapons/arms.plugin";
import { readLoaded } from "../../src/weapons/rules";

//  A test's hand on Last Light's hotbar: a gun taken in hand as a player's
//  key takes it, through the hotbar's `select`, and loaded as a player's
//  reload loads it.

/** The world a test steps, as the authority reads it. */
type World = Parameters<typeof requireAuthority>[0];
/** The player a command is written from. */
type Player = Parameters<typeof writeCommand>[1];

/** The hotbar positions of the weapons group: its slots come first in the
 *  bag's one list, so a position is its slot. */
const weaponSlots = 2;

/** The hotbar position of `gun` in `character`'s bag, after moving it onto
 *  the weapons group's first slot where it lies in the bag group. */
export function placeOnHotbar(world: World, character: Entity, gun: WeaponId) {
    const stacks = character.get(InventoryTrait)?.stacks ?? [];
    const slot = stacks.findIndex((stack) => stack?.item === gun);
    if (slot < 0) throw new Error(`The bag holds no ${gun} to take in hand.`);
    if (slot < weaponSlots) return slot;
    moveStack(requireAuthority(world), character, { from: slot, to: 0 });
    return 0;
}

/** Writes the hotbar's `select` for `gun` from `player`, or puts the item
 *  in hand away for null, as the room takes it on its next step. */
export function selectGun(
    world: World,
    { player, character }: { player: Player; character: Entity },
    gun: WeaponId | null,
) {
    writeCommand(requireAuthority(world), player, {
        command: inventory.commands.select,
        payload: {
            hotbarSlot:
                gun === null ? -1 : placeOnHotbar(world, character, gun),
        },
        entity: character,
    });
}

/** Writes a load of a whole magazine of `gun`'s plain rounds from
 *  `player`, as the player's reload sends it, where the step counts `gun`
 *  empty; answers whether it wrote one, which the next step takes. */
export function loadEmptyGun(
    world: World,
    { player, character }: { player: Player; character: Entity },
    gun: WeaponId,
) {
    if (readLoaded(character, gun) > 0) return false;
    const { magazine } = weaponData[gun].rounds;
    writeCommand(requireAuthority(world), player, {
        command: arms.commands.load,
        payload: { gun, count: magazine, id: 1, kind: RoundKind.Plain },
    });
    return true;
}
