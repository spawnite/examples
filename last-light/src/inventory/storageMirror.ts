import { onTraitRemove, type Entity, type World } from "@spawnite/engine/core";
import { StorageTrait, type ItemStack } from "@spawnite/engine/inventory";

//  What the chest and the cargo bag share as their stacks live in the
//  engine's storage and their own records keep a copy: the comparison
//  that says the copy is stale, and which storages a world has given their
//  open rule, a function no record keeps.

/** Whether two lists hold the same stacks, slot by slot. */
export function isSameStacks(
    a: readonly (ItemStack | null)[],
    b: readonly (ItemStack | null)[],
) {
    if (a.length !== b.length) return false;
    for (let slot = 0; slot < a.length; slot++)
        if (a[slot] !== b[slot]) return false;
    return true;
}

//  The storages each world has given their open rule, by the world, so a
//  world a checkpoint restores gives them again.
const ruled = new WeakMap<World, Set<Entity>>();

/** Whether `storage` still needs its open rule on `world`: a storage the
 *  world never ruled, as one a checkpoint brought back, whose rule no
 *  record keeps. Marks it ruled. */
export function needsOpenRule(world: World, storage: Entity): boolean {
    let held = ruled.get(world);
    if (!held) {
        const storages = new Set<Entity>();
        // eslint-disable-next-line replay/module-state -- which live storages this world gave a rule, a function the scene's code gives again after a continue
        ruled.set(world, storages);
        onTraitRemove(world, StorageTrait, (entity) => storages.delete(entity));
        held = storages;
    }
    if (held.has(storage)) return false;
    held.add(storage);
    return true;
}
