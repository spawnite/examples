import {
    createQuery,
    editList,
    findOwner,
    isEvery,
    readEach,
    setTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import {
    InventoryTrait,
    StorageTrait,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { GroupTrait } from "../group/group";
import { readChestStacks, setChestStacks } from "../home/chest";
import { readKilnStacks, setKilnStacks } from "../home/kiln";
import { ChestTrait, KilnTrait } from "../home/traits";
import { findGroupHome, LanternTrait } from "../lantern/lantern";
import { LanternPieceTrait } from "../lantern/save";
import { LanternCrateTrait, PackedLanternTrait } from "../lantern/packed";
import { payBack } from "../night/settlement";
import { convertResinStack, Material, resinItem } from "./kinds";
import { addToPurse } from "./purse";
import { StashTrait } from "./stash";

//  The embers a record kept in a store from before the purse: a stash's
//  move to its player's purse, and a home chest's, a kiln's, a packed
//  home's and a crate's to the purse of the home's planter. Nothing puts an
//  ember in a store now, since the item is not `storable`.

/** Who may own the embers of a home's store, each a player id, empty where
 *  there is none. */
export interface StoredEmbersOwners {
    /** The planter of the home that stands on the store's land, or on its
     *  group's record for a packed home. */
    planter: string;
    /** The leader of the home's group, who plants a packed home again. */
    leader: string;
    /** Who placed the chest or the kiln. */
    placedBy: string;
}

/** The player whose purse a home store's embers move to: the home's
 *  planter, else its group's leader, else who placed the store; empty for
 *  a store nobody owns, such as a scene's, whose embers stay. */
export function pickStoredEmbersOwner({
    planter,
    leader,
    placedBy,
}: StoredEmbersOwners): string {
    return planter || leader || placedBy;
}

/** How many embers `stacks` hold, their resin as the embers it becomes. */
const countEmbers = (stacks: readonly (ItemStack | null)[]) =>
    stacks.reduce((sum, stack) => {
        const now = stack && convertResinStack(stack);
        return sum + (now?.item === Material.Ember ? now.count : 0);
    }, 0);

/** Whether `stack` is embers, or the resin that becomes them. */
const isEmber = (stack: { item: string } | null) =>
    stack?.item === Material.Ember || stack?.item === resinItem;

/** Seconds between two sweeps of the stores that stand. */
const sweepSeconds = 1;

const stashes = createQuery(StashTrait, InventoryTrait);
const chests = createQuery(ChestTrait);
const kilns = createQuery(KilnTrait);
const packs = createQuery(PackedLanternTrait);

//  Scratch, written in place each sweep.
const holding: Entity[] = [];

/** Moves the embers in each stash and each home's store to the purse of
 *  the player they are. A store a record just brought back, on the first
 *  step that holds it, before anyone opens it. */
export function moveStoredEmbers(step: AuthoritativeStep) {
    const isSweep = isEvery(step, sweepSeconds);
    holding.length = 0;
    //  A record's chest or kiln holds no storage until the step settles it.
    readEach(step.world, chests, (_traits, chest) => {
        if (isSweep || !chest.has(StorageTrait)) holding.push(chest);
    });
    readEach(step.world, kilns, (_traits, kiln) => {
        if (isSweep || !kiln.has(StorageTrait)) holding.push(kiln);
    });
    for (const store of holding) emptyHomeStore(step, store);
    if (!isSweep) return;
    holding.length = 0;
    readEach(step.world, stashes, ([, bag], stash) => {
        if (bag.stacks.some(isEmber)) holding.push(stash);
    });
    for (const stash of holding) emptyStashEmbers(step, stash);
    holding.length = 0;
    readEach(step.world, packs, ([pack], entity) => {
        if (pack.stacks.some(isEmber)) holding.push(entity);
    });
    for (const pack of holding) emptyPackEmbers(step, pack);
}

/** The player whose a store on `lantern`'s land is, placed by
 *  `placedBy`. */
const findOwnerOn = (lantern: Entity | null | undefined, placedBy: string) => {
    const record = lantern?.get(LanternTrait);
    return pickStoredEmbersOwner({
        planter: record?.planter ?? "",
        leader: record?.group?.get(GroupTrait)?.leader ?? "",
        placedBy,
    });
};

function emptyStashEmbers(step: AuthoritativeStep, stash: Entity) {
    const player = findOwner(step.world, stash);
    const stacks = stash.get(InventoryTrait)?.stacks;
    if (!player || !stacks) return;
    const count = countEmbers(stacks);
    const slots = editList(step, stash, InventoryTrait.fields.stacks);
    for (const [slot, stack] of stacks.entries())
        if (isEmber(stack)) slots.set(slot, null);
    addToPurse(step, player, count);
}

function emptyHomeStore(step: AuthoritativeStep, store: Entity) {
    const isChest = store.has(ChestTrait);
    const stacks =
        (isChest ? readChestStacks(store) : readKilnStacks(store)) ?? [];
    if (!stacks.some(isEmber)) return;
    const owner = findOwnerOn(
        store.get(LanternPieceTrait)?.lantern,
        store.get(PieceTrait)?.placedBy ?? "",
    );
    if (owner === "") return;
    //  Its storage and its kept copy in one step, so no checkpoint between
    //  two keeps the embers beside the purse's.
    const left = stacks.map((stack) => (isEmber(stack) ? null : stack));
    if (isChest) setChestStacks(step, store, left);
    else setKilnStacks(step, store, left);
    payBack(step, owner, { [Material.Ember]: countEmbers(stacks) });
}

function emptyPackEmbers(step: AuthoritativeStep, entity: Entity) {
    const pack = entity.get(PackedLanternTrait);
    const group = pack?.group;
    if (!pack || !group) return;
    const home = findGroupHome(step.world, group);
    const owner = pickStoredEmbersOwner({
        planter: home?.get(LanternTrait)?.planter ?? "",
        leader: group.get(GroupTrait)?.leader ?? "",
        placedBy: "",
    });
    if (owner === "") return;
    const storage = entity.has(LanternCrateTrait)
        ? entity.get(StorageTrait)?.stacks
        : undefined;
    //  A crate's storage holds what its record copies: counted once.
    const count = countEmbers(storage ?? pack.stacks);
    if (storage) {
        const slots = editList(step, entity, StorageTrait.fields.stacks);
        for (const [slot, stack] of storage.entries())
            if (isEmber(stack)) slots.set(slot, null);
    }
    setTrait(step, entity, PackedLanternTrait, {
        ...pack,
        stacks: pack.stacks.filter((stack) => !isEmber(stack)),
    });
    payBack(step, owner, { [Material.Ember]: count });
}
