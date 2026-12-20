import {
    createAdded,
    createChanged,
    createQuery,
    destroy,
    editList,
    isEvery,
    Or,
    readEach,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    InventoryTrait,
    LootTrait,
    StorageTrait,
} from "@spawnite/engine/inventory";
import { PackedLanternTrait } from "../lantern/packed";
import {
    convertResinStack,
    readKeptStack,
    resinItem,
    retiredItemNames,
} from "./kinds";

//  The items the game no longer gives leave every store as the
//  room meets them: a bag, a stash, a chest, a kiln, a packed home's
//  record and crate, a knockout's cargo bag and a stack on the ground. A
//  record kept before they left loads them, since each stays registered,
//  and this takes them out as nothing, as the free round takes out the
//  retired rounds, or as the item that replaces one. Resin becomes embers
//  in its own place, as `convertResin` counts them.

const holders = createQuery(InventoryTrait);
const Added = createAdded();
const Changed = createChanged();
//  The bags written, or new, since the last pass: the engine marks every
//  write of a bag, so this is the one place a bag says it changed.
const writtenHolders = createQuery(
    Or(Added(InventoryTrait), Changed(InventoryTrait)),
);
//  The worlds whose bags a pass has read whole once.
const startedWorlds = new WeakSet<World>();
const storages = createQuery(StorageTrait);
const packs = createQuery(PackedLanternTrait);
const loots = createQuery(LootTrait);

//  Scratch, written in place each sweep.
const gone: Entity[] = [];

/** Whether `stack` holds a retired item or resin. */
const isRetired = (stack: { item: string } | null) =>
    stack !== null &&
    (stack.item === resinItem || retiredItemNames.includes(stack.item));

/** What a slot that held the retired `stack` holds after. */
const readRetired = <Stack extends { item: string; count: number }>(
    stack: Stack,
): Stack | null =>
    stack.item === resinItem ? convertResinStack(stack) : readKeptStack(stack);

/** Seconds between two sweeps of what no player holds: a restored store
 *  is read within one. */
const sweepSeconds = 1;

/** Takes a retired item's stack out of `holder`'s bag, and turns each
 *  stack of resin in it into embers. */
function dropRetiredFromBag(step: AuthoritativeStep, holder: Entity) {
    const held = holder.get(InventoryTrait)?.stacks;
    if (!held?.some(isRetired)) return;
    const stacks = editList(step, holder, InventoryTrait.fields.stacks);
    for (const [slot, stack] of held.entries())
        if (stack && isRetired(stack)) stacks.set(slot, readRetired(stack));
}

/** Takes every retired item's stack out of every bag: the whole recompute
 *  `dropRetiredStacks` runs on a world's first pass, and whose writes its
 *  pass over the written bags matches. */
export function dropRetiredFromEveryBag(step: AuthoritativeStep) {
    readEach(step.world, holders, (_, holder) =>
        dropRetiredFromBag(step, holder),
    );
}

/** Takes every retired item's stack out of every bag, storage, packed
 *  home and off the ground, and turns each stack of resin into embers. A
 *  bag on the step it was written, before anything reads it: resin is no
 *  cargo, so a player knocked out just after the join would keep its
 *  embers. A bag nobody wrote holds no retired stack after its last pass,
 *  so only the written bags are read, and every bag on a world's first. */
export function dropRetiredStacks(step: AuthoritativeStep) {
    if (startedWorlds.has(step.world))
        readEach(step.world, writtenHolders, (_, holder) =>
            dropRetiredFromBag(step, holder),
        );
    else {
        startedWorlds.add(step.world);
        //  Read so the next pass's window starts here.
        readEach(step.world, writtenHolders, () => undefined);
        dropRetiredFromEveryBag(step);
    }
    if (!isEvery(step, sweepSeconds)) return;
    readEach(step.world, storages, ([storage], store) => {
        if (!storage.stacks.some(isRetired)) return;
        const stacks = editList(step, store, StorageTrait.fields.stacks);
        for (const [slot, stack] of storage.stacks.entries())
            if (stack && isRetired(stack)) stacks.set(slot, readRetired(stack));
    });
    gone.length = 0;
    readEach(step.world, packs, ([pack], entity) => {
        if (pack.stacks.some(isRetired)) gone.push(entity);
    });
    for (const entity of gone) {
        const pack = entity.get(PackedLanternTrait);
        if (!pack) continue;
        setTrait(step, entity, PackedLanternTrait, {
            ...pack,
            stacks: pack.stacks.flatMap((stack) =>
                isRetired(stack) ? (readRetired(stack) ?? []) : stack,
            ),
        });
    }
    gone.length = 0;
    readEach(step.world, loots, ([loot], entity) => {
        if (isRetired(loot)) gone.push(entity);
    });
    for (const entity of gone) {
        const loot = entity.get(LootTrait);
        const kept = loot && readRetired(loot);
        if (kept) setTrait(step, entity, LootTrait, kept);
        else destroy(step, entity);
    }
}
