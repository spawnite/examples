import { scaleStoredStacks } from "../gathering/unitScale";
import {
    createQuery,
    defineSave,
    defineTrait,
    readEach,
    Reach,
    setTrait,
    type DeepReadonly,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { findItem, type ItemStack } from "@spawnite/engine/inventory";
import {
    materialStack,
    readKeptStack,
    retiredItemNames,
} from "../gathering/resources";

//  The packed lantern's record and its reads, in a module that imports no
//  other part of the game's own, so the pack and the group's membership
//  both read it whichever loads first.

/** A packed lantern: its group, the second its light went out, and every
 *  stack it carries. One entity is the packed lantern while its group
 *  keeps no home, and the crate beside the home planted from it after.
 *  The room's alone: a member's page reads its summary in the group's
 *  view. Kept under `packedLanterns`, with no time limit (N14-10). */
export const PackedLanternTrait = defineTrait(
    "packedLantern",
    () => ({
        group: null as Entity | null,
        /** Unix seconds the home's light went out: its tank's dry moment,
         *  or the pack's for a lit home its member left. */
        outAtSeconds: 0,
        stacks: [] as ItemStack[],
    }),
    {
        entities: ["group"],
        reach: Reach.Authority,
        types: { outAtSeconds: "float64" },
    },
);

/** Each packed lantern's and crate's record in the world's record, with
 *  its prefab, so a restart finds it as it was. A game lists it on
 *  `defineGame`'s `worldSaves`, under `packedLanterns`. */
export const packedLanternSave = defineSave({
    scopes: ["world"],
    each: PackedLanternTrait,
    version: 2,
    migrations: {
        //  Version 1 kept the stacks before each material took its unit.
        2: ({ stacks, ...fields }: { stacks: ItemStack[] }) => ({
            ...fields,
            stacks: scaleStoredStacks(stacks).flatMap((stack) =>
                stack ? [stack] : [],
            ),
        }),
    },
    //  A record kept before an item retired drops it as it loads, or puts
    //  the item that replaces it in its place, so a crate planted from it
    //  never shows a stack that then changes.
    onEntityRestore: ({ entity, writer }) => {
        const record = entity.get(PackedLanternTrait);
        if (!record?.stacks.some(({ item }) => retiredItemNames.includes(item)))
            return;
        setTrait(writer, entity, PackedLanternTrait, {
            ...record,
            stacks: record.stacks.flatMap(
                (stack) => readKeptStack(stack) ?? [],
            ),
        });
    },
});

/** A packed lantern's record, as `PackedLanternTrait` holds it. */
export type PackedLanternRecord = DeepReadonly<
    TraitRecord<typeof PackedLanternTrait>
>;

/** Marks a packed lantern's record that stands as the crate. */
export const LanternCrateTrait = defineTrait("lanternCrate", () => ({}));

const packedLanterns = createQuery(PackedLanternTrait);

/** `group`'s packed lantern, not yet planted, or null. */
export function findPackedLantern(world: World, group: Entity): Entity | null {
    let found: Entity | null = null;
    readEach(world, packedLanterns, ([record], entity) => {
        if (record.group === group && !entity.has(LanternCrateTrait))
            found = entity;
    });
    return found;
}

/** `stacks` as a record keeps them: one entry an item for the stacks
 *  that carry nothing but a count, whatever their size, and each that
 *  carries data of its own as it is, so a full home's record stays a few
 *  dozen entries. */
export function compactStacks(
    stacks: readonly (ItemStack | null)[],
): ItemStack[] {
    const kept: ItemStack[] = [];
    const totals = new Map<string, ItemStack>();
    for (const stack of stacks) {
        if (!stack || stack.count <= 0) continue;
        if (stack.data !== undefined) {
            kept.push(structuredClone(stack));
            continue;
        }
        const total = totals.get(stack.item);
        if (total) total.count += stack.count;
        else {
            const entry = { item: stack.item, count: stack.count };
            totals.set(stack.item, entry);
            kept.push(entry);
        }
    }
    return kept;
}

/** `stacks`, a record's entries, laid one a slot at each item's largest
 *  stack, as a crate's storage holds them. */
export function layStacks(stacks: readonly ItemStack[]): ItemStack[] {
    const laid: ItemStack[] = [];
    for (const stack of stacks) {
        const most = findItem(stack.item)?.maxStack ?? materialStack;
        for (let left = stack.count; left > 0; left -= most)
            laid.push({
                ...structuredClone(stack),
                count: Math.min(most, left),
            });
    }
    return laid;
}
