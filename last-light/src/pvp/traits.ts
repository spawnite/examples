import { defineTrait, Reach, type Entity } from "@spawnite/engine/core";
import type { ItemStack } from "@spawnite/engine/inventory";
import { Material } from "../gathering/resources";

/** What a knockout drops: the wood, ember and sulfur a player
 *  carries, a trip's bulk. Never a weapon, the gear or the stash, never
 *  ore, the stake's iron, and never a rare find, such as blackwood,
 *  heartwood or charcoal. */
export const cargoKinds: readonly Material[] = [
    Material.Wood,
    Material.Ember,
    Material.Sulfur,
];

/** `cargoKinds` as the item names a bag's stack carries. */
export const cargoMaterials: readonly string[] = cargoKinds;

/** Every item a knockout drops, limited to cargo materials. */
export const cargoItems: readonly string[] = cargoMaterials;

/** Seconds a cargo bag stays where it fell: the design page's ten
 *  minutes. */
export const cargoBagSeconds = 10 * 60;

/** A dropped cargo bag: whose cargo it holds, the Unix second it goes,
 *  and its stacks, a slot each. Every page near it holds them, as a home
 *  chest's, since the engine's bag reaches its owner's page alone. */
export const CargoBagTrait = defineTrait(
    "cargoBag",
    () => ({
        /** The id of the player whose cargo it holds. */
        owner: "",
        /** The owner's name as the bag's panel shows it. */
        ownerName: "",
        /** The Unix second the bag goes, so a room closed for a while
         *  finds it gone. */
        expiresAtSeconds: 0,
        stacks: [] as (ItemStack | null)[],
        /** Whether only the bag's owner opens it, as a non-free valley
         *  respawn drops one. */
        ownerOnly: false,
    }),
    { types: { expiresAtSeconds: "float64" } },
);

/** On a character about to drop cargo from a non-free valley respawn:
 *  tells `dropCargoBags` to mark the bag `ownerOnly`, and is removed once
 *  that step's drop has read it. */
export const OwnerOnlyDropTrait = defineTrait(
    "ownerOnlyDrop",
    {},
    { reach: Reach.Authority },
);

/** On a knocked-out player's character: the cargo bag its knockout
 *  dropped, so the knocked-out panel names that bag and never an older
 *  one, and whether the knockout cancelled the craft queue to fill it. It
 *  goes as the character stands again, and a knockout that drops none
 *  puts none. */
export const DroppedBagTrait = defineTrait(
    "droppedBag",
    { bag: null as Entity | null, isQueueCancelled: false },
    { entities: ["bag"] },
);
