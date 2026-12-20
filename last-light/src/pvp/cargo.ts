import { scaleStoredStacks } from "../gathering/unitScale";
import {
    addOrSetTrait,
    createQuery,
    defineSave,
    definePrefab,
    destroy,
    DiedEvent,
    DownedTrait,
    editList,
    findCharacterPlayer,
    InteractedEvent,
    InteractTrait,
    readDisplayName,
    readEach,
    readEvents,
    readPlayerId,
    readUnixSeconds,
    removeTrait,
    setTrait,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addStorage,
    InventoryTrait,
    openStorage,
    StorageTrait,
    type ItemStack,
    type StorageOpenTest,
} from "@spawnite/engine/inventory";
import type { Vector3Like } from "three";
import {
    dropRetiredItems,
    Material,
    retiredItemNames,
} from "../gathering/resources";
import { destroyExpired } from "../rules/expiry";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { CargoBagView } from "./CargoBagView";
import { OpenRefusal, tellOpenRefused } from "../inventory/openRefused";
import { isSameStacks, needsOpenRule } from "../inventory/storageMirror";
import { isInPvpZone } from "./zone";
import { isPineFall } from "../pine/fight";
import {
    readCraftQueue,
    readEmbersBack,
    readOwedCarried,
    readOwedCosts,
    refundCraftQueue,
    settleCraftQueue,
} from "../lantern/craftQueue";
import {
    cargoBagSeconds,
    cargoItems,
    cargoKinds,
    CargoBagTrait,
    DroppedBagTrait,
    OwnerOnlyDropTrait,
} from "./traits";

export {
    cargoBagSeconds,
    cargoMaterials,
    CargoBagTrait,
    DroppedBagTrait,
    OwnerOnlyDropTrait,
} from "./traits";

//  The cargo bag, the Deep's rule and PvP's stake: a knocked-out player's
//  wood, ember and sulfur drop at the spot in a bag that stays ten
//  minutes, opened with E as a home chest is. The world's record keeps
//  each bag with its spot and expiry, so a restart neither loses nor
//  doubles one. Rust's dropped backpack and Albion's loot bag are the
//  shape: a container on the ground with a timer, not a pickup.

/** Metres from a bag a body presses E on it within: the home chest's
 *  2 m, an estimate. */
export const cargoBagReach = 2;

/** A bag on the ground: its stacks and press. No collider, so nothing
 *  trips on it. */
export const cargoBagPrefab = definePrefab("cargoBag", {
    traits: [
        CargoBagTrait,
        InteractTrait({ prompt: "Open the cargo bag", radius: cargoBagReach }),
    ],
    view: CargoBagView,
});

/** What a new bag holds and where it lies. */
export interface CargoBagOptions {
    position: Vector3Like;
    owner: string;
    ownerName: string;
    expiresAtSeconds: number;
    stacks: (ItemStack | null)[];
    /** Whether only its owner opens it, as a non-free valley respawn drops. */
    ownerOnly?: boolean;
}

/** Spawns a cargo bag as `options` gives it. */
export function spawnCargoBag(writer: Authority, options: CargoBagOptions) {
    const { position, ownerOnly = false, ...record } = options;
    return spawn(writer, cargoBagPrefab, {
        position: [position.x, position.y, position.z],
        traits: [CargoBagTrait({ ...record, ownerOnly })],
    });
}

const bags = createQuery(CargoBagTrait);
/** The Unix second `entity` goes at, for `destroyExpired`. */
const readBagGoneAt = (entity: Entity) =>
    entity.get(CargoBagTrait)?.expiresAtSeconds ?? Infinity;

/** Every cargo bag in `world`. */
export function readCargoBags(world: World): Entity[] {
    const found: Entity[] = [];
    readEach(world, bags, (_traits, bag) => {
        found.push(bag);
    });
    return found;
}

/** Takes the cargo out of `character`'s bag, slot by slot, and answers
 *  it: the stacks of `cargoItems`, each whole. */
export function takeCargo(
    step: AuthoritativeStep,
    character: Entity,
): ItemStack[] {
    const taken: ItemStack[] = [];
    const stacks = character.get(InventoryTrait)?.stacks ?? [];
    for (let slot = 0; slot < stacks.length; slot++) {
        const stack = stacks[slot];
        if (!stack || !cargoItems.includes(stack.item)) continue;
        taken.push({ ...stack });
        editList(step, character, InventoryTrait.fields.stacks).set(slot, null);
    }
    return taken;
}

/** Whether `character`'s bag holds cargo. */
const hasCargo = (character: Entity) =>
    (character.get(InventoryTrait)?.stacks ?? []).some(
        (stack) => stack !== null && cargoItems.includes(stack.item),
    );

/** Whether `character`'s craft queue holds cargo its bag paid: an order's
 *  wood or sulfur, the embers the bag paid of it, or what a retired order
 *  is owed of wood or sulfur. */
const holdsQueuedCargo = (character: Entity) =>
    readCraftQueue(character).orders.some(
        (order) => readEmbersBack(order).carried > 0,
    ) ||
    readOwedCarried(character) > 0 ||
    [
        ...readCraftQueue(character).orders.map(({ cost }) => cost),
        ...readOwedCosts(character),
    ].some((cost) =>
        cargoKinds.some(
            (kind) => kind !== Material.Ember && (cost[kind] ?? 0) > 0,
        ),
    );

const marked = createQuery(DroppedBagTrait);

//  Scratch, written in place each step.
const standing: Entity[] = [];

/** Drops the cargo of each player knocked out this step in a bag where
 *  the character fell, and marks the character with it; a player who
 *  carries none drops nothing and keeps no mark. Forgets the mark of each
 *  character standing again. */
export function dropCargoBags(step: AuthoritativeStep) {
    standing.length = 0;
    readEach(step.world, marked, (_traits, character) => {
        if (!character.has(DownedTrait)) standing.push(character);
    });
    for (const character of standing)
        removeTrait(step, character, DroppedBagTrait);
    for (const { entity } of readEvents(step, DiedEvent)) {
        if (!entity) continue;
        const ownerOnly = entity.has(OwnerOnlyDropTrait);
        if (ownerOnly) removeTrait(step, entity, OwnerOnlyDropTrait);
        const player = findCharacterPlayer(step.world, entity);
        const at = entity.get(TransformTrait)?.position;
        if (!player || !at) continue;
        // A Pine fall keeps the bag whole (B-08) and its queue running.
        if (isPineFall(step.world, entity)) continue;
        //  A knockout that drops cargo cancels the craft queue first, so
        //  the queue shelters none of it: the drop runs on the bag as if
        //  nothing had been queued, and a refund the bag has no room for
        //  drops with the cargo. The queue settles first, so the test
        //  reads what is still queued after a slot freed this step.
        settleCraftQueue(step, entity, readUnixSeconds(step));
        //  A non-free valley respawn (`ownerOnly`) cancels running crafts and
        //  takes bag cargo out first while retaining traded equipment so tools
        //  and weapons never overflow into a ten-minute drop bag. Ordinary
        //  knockouts, home nights and Deep/PvP respawns keep their pre-existing
        //  refund-before-takeCargo order.
        const isRefunding =
            ownerOnly || hasCargo(entity) || holdsQueuedCargo(entity);
        const isQueueCancelled =
            isRefunding && readCraftQueue(entity).orders.length > 0;
        let stacks: ItemStack[];
        if (ownerOnly) {
            const bagCargo = takeCargo(step, entity);
            const left = refundCraftQueue(step, entity, {
                retainEquipment: true,
            });
            stacks = [...bagCargo, ...takeCargo(step, entity), ...left];
        } else {
            const left = isRefunding ? refundCraftQueue(step, entity) : [];
            stacks = [...takeCargo(step, entity), ...left];
        }
        if (stacks.length === 0) {
            //  An earlier knockout's mark, where no pass saw the
            //  character standing between the two.
            if (entity.has(DroppedBagTrait))
                removeTrait(step, entity, DroppedBagTrait);
            continue;
        }
        const bag = spawnCargoBag(step, {
            position: { x: at.x, y: at.y, z: at.z },
            owner: readPlayerId(player),
            ownerName: readDisplayName(player),
            expiresAtSeconds: readUnixSeconds(step) + cargoBagSeconds,
            stacks,
            ownerOnly,
        });
        addOrSetTrait(step, entity, DroppedBagTrait, {
            bag,
            isQueueCancelled,
        });
    }
}

/** Takes away each bag whose ten minutes have ended, a bag a restart
 *  brought back after its end among them: its storage emptied first, so
 *  the destroy drops none of its stacks as loot. */
export function expireCargoBags(step: AuthoritativeStep) {
    const now = readUnixSeconds(step);
    readEach(step.world, bags, (_traits, bag) => {
        const held = bag.get(StorageTrait)?.stacks;
        if (held && readBagGoneAt(bag) <= now && held.some(Boolean))
            expiring.push(bag);
    });
    for (const bag of expiring) emptyStorage(step, bag);
    expiring.length = 0;
    destroyExpired(step, bags, readBagGoneAt);
}

//  Scratch, written in place each step.
const expiring: Entity[] = [];

/** Empties `bag`'s storage, a slot each. */
function emptyStorage(step: AuthoritativeStep, bag: Entity) {
    const held = bag.get(StorageTrait)?.stacks ?? [];
    editList(step, bag, StorageTrait.fields.stacks).copyFrom(
        held.map(() => null),
    );
}

/** Whether `playerId` may open `bag`, the opener rule: where player damage
 *  is on, anyone, so only cargo is at risk and the winner takes it; in a
 *  PvE world's Deep, any player of the owner's group, the owner included,
 *  as the design page's Deep's rules give it. Who opens where damage is on
 *  is the game's own choice and cheap to change. */
export function isCargoBagOpener(
    world: World,
    bag: Entity,
    playerId: string,
): boolean {
    const record = bag.get(CargoBagTrait);
    const at = bag.get(TransformTrait)?.position;
    if (!record || !at) return false;
    if (record.ownerOnly) return playerId === record.owner;
    if (isInPvpZone(at)) return true;
    if (playerId === record.owner) return true;
    const group = findPlayerGroup(world, record.owner);
    return group?.get(GroupTrait)?.members.includes(playerId) ?? false;
}

/** Whether `character`'s player opens `bag` now: a bag whose ten
 *  minutes have not ended, of the opener rule. Read on every take and
 *  each step while it is open. */
export const canOpenCargoBag: StorageOpenTest = (world, character, bag) => {
    const record = bag.get(CargoBagTrait);
    const player = findCharacterPlayer(world, character);
    if (!record || !player) return false;
    if (record.expiresAtSeconds <= readUnixSeconds(world)) return false;
    return isCargoBagOpener(world, bag, readPlayerId(player));
};

//  Scratch, written in place each step.
const settling: Entity[] = [];

/** What `addCargoStorage` takes: the owner's name its heading shows and
 *  the stacks it holds. */
interface CargoStorageOptions extends Pick<CargoBagOptions, "ownerName"> {
    slots: number;
}

/** Gives `bag` its take-only storage with the opener rule, and marks the
 *  rule given on this world. */
function addCargoStorage(
    step: AuthoritativeStep,
    bag: Entity,
    { ownerName, slots }: CargoStorageOptions,
) {
    addStorage(step, bag, slots, {
        reach: cargoBagReach,
        canOpen: canOpenCargoBag,
        displayName: `${ownerName || "Someone"}'s cargo`,
        takeOnly: true,
    });
    needsOpenRule(step.world, bag);
}

/** Gives each cargo bag a checkpoint brought back its opener rule again:
 *  its storage comes back, and the rule, a function no checkpoint keeps,
 *  does not. Runs before the storage commands, which read it. */
export function ruleRestoredCargoBags(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, bags, (_traits, bag) => {
        settling.push(bag);
    });
    for (const bag of settling) {
        const record = bag.get(CargoBagTrait);
        const storage = bag.get(StorageTrait);
        if (record && storage && needsOpenRule(step.world, bag))
            addCargoStorage(step, bag, {
                ownerName: record.ownerName,
                slots: storage.slots,
            });
    }
}

/** Gives each cargo bag its storage, take-only, from the stacks its
 *  record holds; keeps the record's copy of what the storage holds now;
 *  and takes away a bag a take emptied. */
export function settleCargoBags(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, bags, (_traits, bag) => {
        settling.push(bag);
    });
    for (const bag of settling) {
        const record = bag.get(CargoBagTrait);
        if (!record) continue;
        if (!bag.has(StorageTrait)) {
            //  A bag a record kept whose stacks were all retired, dropped
            //  as it loaded, goes at the first step, before the room
            //  welcomes a player.
            if (record.stacks.every((stack) => !stack)) {
                destroy(step, bag);
                continue;
            }
            addCargoStorage(step, bag, {
                ownerName: record.ownerName,
                slots: record.stacks.length,
            });
            editList(step, bag, StorageTrait.fields.stacks).copyFrom(
                record.stacks.map((stack) => (stack ? { ...stack } : null)),
            );
            continue;
        }
        const held = bag.get(StorageTrait)?.stacks ?? [];
        if (held.every((stack) => !stack)) {
            destroy(step, bag);
            continue;
        }
        if (!isSameStacks(held, record.stacks))
            setTrait(step, bag, CargoBagTrait, {
                ...record,
                stacks: [...held],
            });
    }
}

/** Opens each cargo bag a player's character pressed E on, to that
 *  player, where the opener rule lets them. */
export function openPressedCargoBags(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent))
        if (
            entity?.has(CargoBagTrait) &&
            entity.has(StorageTrait) &&
            record.by &&
            !openStorage(step, record.by, entity)
        )
            tellOpenRefused(step, entity, {
                by: record.by,
                reason: readCargoOpenRefusal(step.world, entity, record.by),
            });
}

/** Why `by`'s character cannot open `bag`: its time ended, the opener
 *  rule, or else its reach. */
function readCargoOpenRefusal(
    world: World,
    bag: Entity,
    by: Entity,
): OpenRefusal {
    const record = bag.get(CargoBagTrait);
    if ((record?.expiresAtSeconds ?? 0) <= readUnixSeconds(world))
        return OpenRefusal.Gone;
    if (canOpenCargoBag(world, by, bag)) return OpenRefusal.OutOfRange;
    return record?.ownerOnly ? OpenRefusal.OwnerOnly : OpenRefusal.NotOpener;
}

/** Every cargo bag in the world's record, one record a bag, with its
 *  spot, its stacks and its expiry, so a restart brings each back once.
 *  The game lists it on `defineGame`'s `worldSaves`. */
export const cargoBagSave = defineSave({
    scopes: ["world"],
    each: CargoBagTrait,
    version: 2,
    migrations: {
        //  Version 1 kept the stacks before each material took its unit.
        2: ({
            stacks,
            ...fields
        }: {
            stacks: ({ item: string; count: number } | null)[];
        }) => ({ ...fields, stacks: scaleStoredStacks(stacks) }),
    },
    //  A bag kept before stone left drops it in its slot as it loads, so
    //  its storage never shows a stack that then vanishes.
    onEntityRestore: ({ entity, writer }) => {
        const record = entity.get(CargoBagTrait);
        if (
            !record?.stacks.some(
                (stack) => stack && retiredItemNames.includes(stack.item),
            )
        )
            return;
        setTrait(writer, entity, CargoBagTrait, {
            ...record,
            stacks: dropRetiredItems(record.stacks),
        });
    },
});
