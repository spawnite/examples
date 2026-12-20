import {
    findCharacter,
    integer,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import { addToPurse, readPurse, takeFromPurse } from "./purse";
import {
    Material,
    materials,
    type Materials,
    type MaterialName,
} from "./resources";

//  A player's materials: embers carried in the bag of the player's
//  character and banked in the player's purse, and every other in the bag,
//  where the gathering puts them. The door a rise's stake, the night's
//  drops, the fuel and the bench spend through, which the night's
//  `src/night/materials.ts` re-exports. A price takes carried embers first,
//  then banked ones, so a press spends what is at risk before what is safe.
//  The stash spends nothing.

/** Whether `item` names a material. */
export function isMaterialName(item: string): item is MaterialName {
    return (materials as readonly string[]).includes(item);
}

/** Where a payment of embers comes from: either, the bag's first, as a
 *  press pays; the bag's alone; or the purse's alone, as a drag names. */
export enum EmberSource {
    Any = "any",
    Carried = "carried",
    Banked = "banked",
}

/** The embers `player` carries in the character's bag and has banked in
 *  the purse, each on its own. */
export function readEmbers(
    world: World,
    player: Entity,
): { carried: number; banked: number } {
    const character = findCharacter(world, player);
    return {
        carried: character ? countItem(character, Material.Ember) : 0,
        banked: readPurse(player),
    };
}

/** What `player` holds of each material to spend: embers carried and
 *  banked together, or from `from` alone where it names one, and what the
 *  character's bag holds of each other, none where the player has no
 *  character. */
export function readMaterials(
    world: World,
    player: Entity,
    from = EmberSource.Any,
): Record<MaterialName, number> {
    const character = findCharacter(world, player);
    const embers = readEmbers(world, player);
    const held = {} as Record<MaterialName, number>;
    for (const material of materials)
        held[material] =
            material === Material.Ember
                ? from === EmberSource.Carried
                    ? embers.carried
                    : from === EmberSource.Banked
                      ? embers.banked
                      : embers.carried + embers.banked
                : character
                  ? countItem(character, material)
                  : 0;
    return held;
}

/** Whether `player` holds every amount of `cost`, its embers carried and
 *  banked together. */
export function isAffordable(world: World, player: Entity, cost: Materials) {
    const held = readMaterials(world, player);
    return materials.every(
        (material) => held[material] >= (cost[material] ?? 0),
    );
}

/** Pays `player` `gain`: its embers into the purse, which has no limit,
 *  and as much of each other as fits into the bag. Answers what it paid:
 *  less than `gain` where the bag is full, or embers alone where the
 *  player has no character. A pay earned in the dark is haul, which goes
 *  into the bag with `addItem`, never through here. */
export function addMaterials(
    step: AuthoritativeStep,
    player: Entity,
    gain: Materials,
): Materials {
    const character = findCharacter(step.world, player);
    const added: Materials = {};
    for (const material of materials) {
        const count = gain[material] ?? 0;
        if (count <= 0) continue;
        if (material === Material.Ember) {
            addToPurse(step, player, count);
            added[material] = count;
        } else if (character)
            added[material] = addItem(step, character, {
                item: material,
                count,
            });
    }
    return added;
}

/** Where a payment's embers came from: the bag's and the purse's. */
export interface EmbersPaid {
    carried: number;
    banked: number;
}

/** A command's answer that says where an accepted payment's embers came
 *  from, so the page says what the room took rather than what it asked. */
export const paidFields = {
    carried: integer(0, 1_000_000),
    banked: integer(0, 1_000_000),
};

/** Takes `cost` from `player`: its embers from `from` alone where it names
 *  one, a drag's, and otherwise the carried ones first and then the
 *  banked, a press's; the rest from the bag. Answers where the embers came
 *  from, or false, taking nothing, where any holds too little. */
export function takeMaterials(
    step: AuthoritativeStep,
    player: Entity,
    cost: Materials,
    from = EmberSource.Any,
): EmbersPaid | false {
    const character = findCharacter(step.world, player);
    if (!character) return false;
    const held = readMaterials(step.world, player, from);
    if (!materials.every((material) => held[material] >= (cost[material] ?? 0)))
        return false;
    const paid: EmbersPaid = { carried: 0, banked: 0 };
    for (const material of materials) {
        const count = cost[material] ?? 0;
        if (count <= 0) continue;
        if (material !== Material.Ember)
            removeItem(step, character, { item: material, count });
        else {
            paid.carried =
                from === EmberSource.Banked
                    ? 0
                    : Math.min(count, countItem(character, Material.Ember));
            paid.banked = count - paid.carried;
            if (paid.carried > 0)
                removeItem(step, character, {
                    item: Material.Ember,
                    count: paid.carried,
                });
            takeFromPurse(step, player, paid.banked);
        }
    }
    return paid;
}
