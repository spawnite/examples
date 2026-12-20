import {
    defineEvent,
    editList,
    emitEvent,
    findCharacter,
    measureLength,
    readPlayerId,
    TransformTrait,
    type AuthoritativeStep,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    countItem,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import { findPostAround, readLandmarkSites } from "../landmarks/sites";
import { pinePosition, plazaRadius } from "../lantern/claims";
import {
    isLanternUser,
    LanternTrait,
    readLanternLights,
} from "../lantern/lantern";
import { readCombatMarkSeconds } from "../pvp/combatMark";
import { isInPvpZone } from "../pvp/zone";
import { Material } from "./kinds";
import { bankIntoPurse } from "./purse";

//  Banking: the player moves the embers they carry into the purse, by a
//  drag onto the bank or one press for all, in a light that banks: the home
//  of the player's own group while it burns, the Pine's plaza or a road
//  post's. Never by itself, as Rust's scrap goes into a box by hand, so
//  what a player carries stays at risk until they choose. A marked player
//  banks nothing, so a fight's loser never saves the haul by touching a
//  light.
/** One player's haul that went into the purse, told to that player alone. */
export const EmbersBankedEvent = defineEvent("embersBanked", {
    count: 0,
    /** Whether it is the first the player banked in this world, which the
     *  page says the rule for. */
    isFirst: false,
});

/** Whether a player of `playerId` at `x`, `z` stands in a light that
 *  banks, its mark aside. Never in the PvP zone, whatever light reaches
 *  into it. */
export function isInBankLight(
    world: World,
    playerId: string,
    { x, z }: { x: number; z: number },
): boolean {
    if (isInPvpZone({ x, z })) return false;
    const isWithin = (light: { x: number; z: number }, radius: number) =>
        measureLength(x - light.x, z - light.z) <= radius;
    if (isWithin(pinePosition, plazaRadius)) return true;
    if (findPostAround(readLandmarkSites(world), x, z)) return true;
    return readLanternLights(world).some((light) => {
        const record = light.entity.get(LanternTrait);
        return (
            light.isLit &&
            !!record &&
            isLanternUser(record, playerId) &&
            isWithin(light.position, light.radius)
        );
    });
}

/** Why a bank moved nothing. */
export enum BankRefusal {
    /** The player stands in no light that banks. */
    NotHere = "not-here",
    /** The player carries a combat mark. */
    Marked = "marked",
    /** The player carries no embers, or the named slot holds none. */
    NoEmbers = "no-embers",
}

/** Why `player` may not bank now, or null where the player stands in a
 *  light that banks with no mark. */
function findBankRefusal(
    step: AuthoritativeStep,
    player: PlayerEntity,
): BankRefusal.NotHere | BankRefusal.Marked | null {
    const at = findCharacter(step.world, player)?.get(TransformTrait)?.position;
    if (!at || !isInBankLight(step.world, readPlayerId(player), at))
        return BankRefusal.NotHere;
    if (readCombatMarkSeconds(step, player) > 0) return BankRefusal.Marked;
    return null;
}

/** Moves the embers `player` carries into the purse: the stack in `slot`
 *  of the character's bag alone where one is named, a drag's, and every
 *  carried ember otherwise, a press's. Answers how many moved, or why
 *  none did, and tells the player what banked. */
export function bankEmbers(
    step: AuthoritativeStep,
    player: PlayerEntity,
    slot?: number,
): { count: number } | { refusal: BankRefusal } {
    const refusal = findBankRefusal(step, player);
    const character = findCharacter(step.world, player);
    if (refusal || !character)
        return { refusal: refusal ?? BankRefusal.NotHere };
    let count = 0;
    if (slot === undefined) {
        count = countItem(character, Material.Ember);
        if (count > 0)
            removeItem(step, character, { item: Material.Ember, count });
    } else {
        const stack = character.get(InventoryTrait)?.stacks[slot];
        if (stack?.item === Material.Ember) {
            count = stack.count;
            editList(step, character, InventoryTrait.fields.stacks).set(
                slot,
                null,
            );
        }
    }
    if (count === 0) return { refusal: BankRefusal.NoEmbers };
    const isFirst = bankIntoPurse(step, player, count);
    emitEvent(
        step,
        EmbersBankedEvent,
        { count, isFirst },
        { entity: character, to: player },
    );
    return { count };
}
