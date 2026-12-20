import {
    addItem,
    countItem,
    defineItem,
    removeItem,
} from "@spawnite/engine/inventory";
import type { EntityAuthority, Entity } from "@spawnite/engine/core";
//  The gathering stream registers the materials as items; imported for
//  that, so a home's costs read the same bag the gathering fills.
import {
    handTag,
    Material as Gathered,
    materialNames as gatheredNames,
} from "../gathering/resources";
import { readItemIcon } from "../items/icons";
import { Material, type Cost } from "./pieces";

//  The materials a home is built from, and the hammer that builds it, as
//  items a character's bag holds by name: the gathering's materials, the
//  ones `src/gathering/materials.ts` reads and spends.

/** The hammer's item name: the tool every keeper starts with. */
export const hammerItem = "hammer";

/** A line a player reads for each material: its item's own name. */
export const materialNames: Readonly<Record<Material, string>> = {
    [Material.Wood]: gatheredNames[Gathered.Wood].displayName,
    [Material.Iron]: gatheredNames[Gathered.Iron].displayName,
    [Material.Blackwood]: gatheredNames[Gathered.Blackwood].displayName,
};

//  The hammer stays with its keeper: no chest or stash takes it, as the
//  old chest's own rule refused it.
defineItem(hammerItem, {
    displayName: "Hammer",
    tags: [handTag],
    icon: readItemIcon(hammerItem, "hammer"),
    storable: false,
});

/** A material the bag ran short of, with what the cost asked and how much
 *  is missing. */
export interface ShortMaterialNeed {
    material: Material;
    need: number;
    have: number;
    missing: number;
}

/** The first material of `cost` that `holder`'s bag holds too little of,
 *  with the missing count, or null where it holds all of it. */
export function findShortMaterialNeed(
    holder: Entity,
    cost: Cost,
): ShortMaterialNeed | null {
    for (const material of Object.values(Material)) {
        const need = cost[material] ?? 0;
        if (need <= 0) continue;
        const have = countItem(holder, material);
        if (have < need) return { material, need, have, missing: need - have };
    }
    return null;
}

/** The first material of `cost` that `holder`'s bag holds too little of,
 *  or null where it holds all of it. */
export function findShortMaterial(holder: Entity, cost: Cost): Material | null {
    return findShortMaterialNeed(holder, cost)?.material ?? null;
}

/** Takes `cost` from `holder`'s bag; false, taking nothing, where it holds
 *  too little. */
export function takeCost(
    writer: EntityAuthority,
    holder: Entity,
    cost: Cost,
): boolean {
    if (findShortMaterial(holder, cost) !== null) return false;
    for (const material of Object.values(Material)) {
        const count = cost[material] ?? 0;
        if (count > 0) removeItem(writer, holder, { item: material, count });
    }
    return true;
}

/** Puts `cost` into `holder`'s bag, as a test or a reward does. */
export function giveMaterials(
    writer: EntityAuthority,
    holder: Entity,
    cost: Cost,
) {
    for (const material of Object.values(Material)) {
        const count = cost[material] ?? 0;
        if (count > 0) addItem(writer, holder, { item: material, count });
    }
}
