import {
    addTrait,
    createQuery,
    editList,
    findCharacterPlayer,
    InteractedEvent,
    readEach,
    readEvents,
    readPlayerId,
    removeTrait,
    setTrait,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addStorage,
    openStorage,
    StorageTrait,
    type ItemStack,
    type StorageOpenTest,
} from "@spawnite/engine/inventory";
import { largeChestMark } from "../lantern/bench";
import { findHomeLantern, readPlacedFromEntity } from "./rules";
import {
    chestSlots,
    ChestTrait,
    HomeGoneTrait,
    HomeLoadedTrait,
} from "./traits";
import { OpenRefusal, tellOpenRefused } from "../inventory/openRefused";
import { isSameStacks, needsOpenRule } from "../inventory/storageMirror";

export { ChestTrait } from "./traits";

//  The communal chest, from level 1: stacks that stand in the home, which
//  a keeper of its lantern opens in the inventory window beside the bag,
//  as Rust's box and Valheim's chest. Its stacks live in the engine's
//  `StorageTrait`, which reaches its openers' pages alone, and `ChestTrait`
//  keeps their copy for the world's record under `homeChests`.

/** Stacks a chest holds once its group reaches the ladder's larger-chest
 *  mark: twice the first chest's 12, an estimate, as Valheim's reinforced
 *  chest holds 24 against the wood chest's 10. */
const largeChestSlots = 24;

/** Stacks `chest` holds: 12, or 24 once the group of the lantern whose
 *  land it stands on has reached the larger-chest mark. The room's and the
 *  page's read alike. */
export function readChestSlots(world: World, chest: Entity): number {
    const placed = readPlacedFromEntity(chest);
    const level = (placed && findHomeLantern(world, placed)?.level) ?? 0;
    return level >= largeChestMark.level ? largeChestSlots : chestSlots;
}

/** Metres from a chest or the kiln a player's character opens it within. */
export const homeStorageReach = 3;

/** Whether `character`'s player keeps a lantern whose light holds
 *  `chest`, a chest or the kiln, read on every move and each step while it
 *  is open, so a keeper who leaves the group loses it at once. None opens
 *  one a night's sweep has taken, and one open as it goes shuts. */
export const canOpenHomeStorage: StorageOpenTest = (
    world,
    character,
    chest,
) => {
    const player = findCharacterPlayer(world, character);
    const placed = readPlacedFromEntity(chest);
    return (
        !chest.has(HomeGoneTrait) &&
        !!player &&
        !!placed &&
        !!findHomeLantern(world, placed, readPlayerId(player))
    );
};

/** `chest`'s stacks as they stand: its storage's, or its kept copy's
 *  before the storage is laid. */
export function readChestStacks(
    chest: Entity,
): readonly (ItemStack | null)[] | null {
    return (
        chest.get(StorageTrait)?.stacks ?? chest.get(ChestTrait)?.stacks ?? null
    );
}

/** Lays `stacks` in `chest`'s storage and its kept copy alike, as a
 *  restore and a siege's restoration put them back. */
export function setChestStacks(
    writer: Authority,
    chest: Entity,
    stacks: readonly (ItemStack | null)[],
) {
    const copy = stacks.map((stack) => (stack ? { ...stack } : null));
    setTrait(writer, chest, ChestTrait, { stacks: copy });
    if (!chest.has(StorageTrait)) return;
    const size = chest.get(StorageTrait)?.slots ?? 0;
    const slots = [...copy];
    while (slots.length < size) slots.push(null);
    editList(writer, chest, StorageTrait.fields.stacks).copyFrom(slots);
}

/** Empties `chest`'s storage, so a destroy drops none of its stacks as
 *  loot, once a siege's record holds them. */
export function emptyChest(writer: Authority, chest: Entity) {
    const held = chest.get(StorageTrait)?.stacks;
    if (!held) return;
    editList(writer, chest, StorageTrait.fields.stacks).copyFrom(
        held.map(() => null),
    );
}

const chests = createQuery(ChestTrait);

//  Scratch, written in place each step.
const settling: Entity[] = [];

/** What `addChestStorage` takes: the stacks the chest holds. */
interface ChestStorageOptions {
    slots: number;
}

/** Gives `chest` its storage at `slots`, with its keepers' rule, and
 *  marks the rule given on this world. */
function addChestStorage(
    step: AuthoritativeStep,
    chest: Entity,
    { slots }: ChestStorageOptions,
) {
    addStorage(step, chest, slots, {
        reach: homeStorageReach,
        canOpen: canOpenHomeStorage,
        displayName: "Chest",
    });
    needsOpenRule(step.world, chest);
}

/** Gives each chest a checkpoint brought back its keepers' rule again: its
 *  storage comes back, and the rule, a function no checkpoint keeps, does
 *  not. Runs before the storage commands, which read it. */
export function ruleRestoredChests(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, chests, (_traits, chest) => {
        settling.push(chest);
    });
    for (const chest of settling) {
        const storage = chest.get(StorageTrait);
        if (storage && needsOpenRule(step.world, chest))
            addChestStorage(step, chest, { slots: storage.slots });
    }
}

/** Gives each chest its storage, at the size its lantern's level gives,
 *  from the stacks its kept copy holds, and keeps the copy of what the
 *  storage holds now for the world's record. */
export function settleChests(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, chests, (_traits, chest) => {
        settling.push(chest);
    });
    for (const chest of settling) {
        const slots = readChestSlots(step.world, chest);
        const storage = chest.get(StorageTrait);
        if (!storage || storage.slots !== slots)
            addChestStorage(step, chest, { slots });
        if (!storage) {
            const initial = chest.get(ChestTrait)?.stacks ?? [];
            setChestStacks(step, chest, initial);
            const hasInitial = initial.some((stack) => stack !== null);
            if (hasInitial && !chest.has(HomeLoadedTrait))
                addTrait(step, chest, HomeLoadedTrait);
            else if (!hasInitial && chest.has(HomeLoadedTrait))
                removeTrait(step, chest, HomeLoadedTrait);
            continue;
        }
        const held = chest.get(StorageTrait)?.stacks ?? [];
        const kept = chest.get(ChestTrait)?.stacks ?? [];
        if (!isSameStacks(held, kept))
            setTrait(step, chest, ChestTrait, { stacks: [...held] });
        const isLoaded = held.some((stack) => stack !== null);
        if (isLoaded && !chest.has(HomeLoadedTrait))
            addTrait(step, chest, HomeLoadedTrait);
        else if (!isLoaded && chest.has(HomeLoadedTrait))
            removeTrait(step, chest, HomeLoadedTrait);
    }
}

/** Opens each chest a player's character pressed E on, to that player,
 *  where its lantern's rule lets them. */
export function openPressedChests(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent))
        if (
            entity?.has(ChestTrait) &&
            entity.has(StorageTrait) &&
            record.by &&
            !openStorage(step, record.by, entity)
        )
            tellOpenRefused(step, entity, {
                by: record.by,
                reason: canOpenHomeStorage(step.world, record.by, entity)
                    ? OpenRefusal.OutOfRange
                    : OpenRefusal.NotKeeper,
            });
}
