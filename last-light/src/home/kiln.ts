import {
    addOrSetTrait,
    addTrait,
    createQuery,
    defineEvent,
    editList,
    emitEvent,
    findCharacterPlayer,
    findEntityWorld,
    InteractedEvent,
    readEach,
    readEvents,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    ReadOnly,
    removeTrait,
    setTrait,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type TraitRecord,
} from "@spawnite/engine/core";
import {
    addItem,
    addStorage,
    countItem,
    openStorage,
    removeItem,
    StorageSessionTrait,
    StorageTrait,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { PieceTrait } from "@spawnite/engine/building";
import { findPlayerGroup } from "../group/group";
import {
    burnableTag,
    inUnits,
    Material,
    materialStack,
    readMaterialStack,
    type Materials,
} from "../gathering/resources";
import { LadderStep, requireOpenLevel } from "../lantern/ladder";
import {
    readLanternLights,
    type LanternLevel,
    type LanternLight,
} from "../lantern/lantern";
import { OpenRefusal, tellOpenRefused } from "../inventory/openRefused";
import { isSameStacks, needsOpenRule } from "../inventory/storageMirror";
import { canOpenHomeStorage, homeStorageReach } from "./chest";
import {
    findHomeLantern,
    findLightHolding,
    readPlacedFromEntity,
} from "./rules";
import {
    KilnInput,
    kilnQueueLength,
    HomeGoneTrait,
    HomeLoadedTrait,
    KilnIronTrait,
    KilnRecordTrait,
    KilnTrait,
} from "./traits";

export { KilnInput, kilnQueueLength, KilnTrait } from "./traits";

//  The kilns, the home's refineries (M-34): wood burns to charcoal from
//  level 2, ore and wood to iron from level 4, and heartwood to
//  heart-charcoal from level 7, on a queue whose first input is stamped
//  with the Unix second it began. A small kiln burns one input at a time;
//  the large kiln three at once, each taking the first of its lanes to
//  come free. What is done is read from the
//  clock, as a lantern's tank is, so the kiln burns on with nobody in the
//  world, through a closed room and across a restart, and the room lays
//  what is done into its storage whenever it next steps.
//
//  Its storage is a furnace's: the INPUT slots, then the OUTPUT slots. The
//  queue is the truth of what is in the fire, and INPUT shows it: every
//  change of the queue lays it there again. A member moves stacks in the
//  inventory window as at any storage, and after each step's moves
//  `takeKilnMoves` reads what changed, puts what went in on the queue and
//  takes what came out off it, in whole batches, with the rest handed back.
//  ponytail: the queue is the game's own. An engine timed batch
//  would replace it once a plugin stamps a queue for every crafting station.

/** What one input makes, what it takes from the bag, how long it burns,
 *  and the level its group must reach. */
export interface KilnRecipe {
    output: Material;
    cost: Materials;
    seconds: number;
    level: LanternLevel;
}

/** Each input's recipe, estimates the economy run reads (M-34, M-50): a
 *  charcoal in 15 s, as Valheim's kiln takes 15 s a coal, from level 2; an
 *  iron of 16 ore and 4 wood in 60 s from level 4; and a heart-charcoal
 *  in 60 s from level 7, when band 3's heartwood first fits the ladder.
 *  The levels and iron's recipe are the design's. */
export const kilnRecipes: Readonly<Record<KilnInput, KilnRecipe>> = {
    [KilnInput.Wood]: {
        output: Material.Charcoal,
        cost: inUnits({ [Material.Wood]: 1 }),
        seconds: 15,
        level: requireOpenLevel(LadderStep.Charcoal),
    },
    [KilnInput.Ore]: {
        output: Material.Iron,
        cost: inUnits({ [Material.Ore]: 2, [Material.Wood]: 1 }),
        seconds: 60,
        level: requireOpenLevel(LadderStep.Iron),
    },
    [KilnInput.Heartwood]: {
        output: Material.HeartCharcoal,
        cost: inUnits({ [Material.Heartwood]: 1 }),
        seconds: 60,
        level: requireOpenLevel(LadderStep.HeartCharcoal),
    },
};

/** Every input, in the order INPUT lays them. */
const kilnInputs = Object.values(KilnInput);

/** Whether `value` names a kiln input, for a queue a saved record holds. */
export function isKilnInput(value: string): value is KilnInput {
    return value in kilnRecipes;
}

/** Metres past a chest's reach the large kiln's storage opens within, for
 *  the 2 m from its middle to its face. */
const largeKilnReachPast = 1;

/** Stacks of what a kiln made: 400 outputs, about 13 full queues, before
 *  a load is refused. */
export const kilnSlots = 4;

/** Slots of what a kiln burns: one for each input, so whatever its queue
 *  holds, the next stack has a place. They come first in its storage, so a
 *  Shift-click lands there. */
export const kilnInputSlots = 3;

/** Why a kiln handed back what a member put in. */
export enum KilnReturn {
    /** Its queue holds `kilnQueueLength`, or OUTPUT has no room for what
     *  more would make. */
    Full = "full",
    /** Its group has not reached the input's level. */
    LevelTooLow = "level-too-low",
    /** The bag holds too little wood for the ore. */
    NoWood = "no-wood",
    /** Less than one batch. */
    TooFew = "too-few",
}

/** What a kiln handed back, and why. */
export interface KilnReturned {
    input: KilnInput;
    reason: KilnReturn;
}

/** A load a kiln took fewer whole batches of than were put in, or none,
 *  emitted on the kiln to the member who put it in alone. The window's move answers for itself, so this is
 *  how its pane says why the stack came back. */
export const KilnReturnedEvent = defineEvent<KilnReturned>("kilnReturned", {
    input: KilnInput.Wood,
    reason: KilnReturn.Full,
});

/** A kiln's queue record: its lanes and their offsets left out for a
 *  kiln of one lane. */
export type KilnRecord = Pick<
    TraitRecord<typeof KilnTrait>,
    "queue" | "startedAtSeconds"
> & {
    laneOffsetsSeconds?: readonly number[];
    lanes?: number;
};

/** A queue read at a moment: how many of its inputs are burnt and which,
 *  the inputs left in their order, the Unix second the first one left
 *  began, and the seconds after it each other one burning began. */
export interface KilnBurntResult {
    burnt: number;
    made: KilnInput[];
    left: string[];
    startedAtSeconds: number;
    laneOffsetsSeconds: number[];
}

/** One input of a queue as its kiln burns it. */
interface KilnBatch {
    input: string;
    startsAt: number;
    endsAt: number;
}

/** When each of `record`'s inputs starts and ends: the first lanes' from
 *  the queue's stamp and offsets, and each after them on the first lane
 *  to come free, so starts never fall back along the queue. */
function scheduleKiln(record: KilnRecord): KilnBatch[] {
    const lanes = Math.max(record.lanes ?? 1, 1);
    const offsets = record.laneOffsetsSeconds ?? [];
    const frees: number[] = [];
    const batches: KilnBatch[] = [];
    for (const [index, input] of record.queue.entries()) {
        let startsAt: number;
        if (frees.length < lanes)
            startsAt =
                record.startedAtSeconds +
                (index === 0 ? 0 : (offsets[index - 1] ?? 0));
        else {
            let first = 0;
            for (let lane = 1; lane < frees.length; lane++)
                if (frees[lane] < frees[first]) first = lane;
            startsAt = frees[first];
            frees.splice(first, 1);
        }
        const endsAt = startsAt + readBurnSeconds(input);
        frees.push(endsAt);
        batches.push({ input, startsAt, endsAt });
    }
    return batches;
}

/** Whether `input` names a recipe, logging the one a saved record held
 *  that none names, which the kiln then drops. */
function isKnownInput(input: string): input is KilnInput {
    if (isKilnInput(input)) return true;
    console.error(
        `kiln: its queue held "${input}", which no recipe names: dropped.`,
    );
    return false;
}

/** Seconds `input` burns for; none for a value no recipe names, which a
 *  saved record may hold. */
function readBurnSeconds(input: string) {
    return isKilnInput(input) ? kilnRecipes[input].seconds : 0;
}

/** How much of `record`'s queue is burnt at `nowSeconds`: each input
 *  starts the moment a lane comes free, so the answer is the same
 *  whenever, and however often, it is read. */
export function readKilnBurnt(
    record: KilnRecord,
    nowSeconds: number,
): KilnBurntResult {
    const made: KilnInput[] = [];
    const left: KilnBatch[] = [];
    let lastEnd = record.startedAtSeconds;
    for (const batch of scheduleKiln(record))
        if (batch.endsAt <= nowSeconds) {
            if (isKilnInput(batch.input)) made.push(batch.input);
            lastEnd = Math.max(lastEnd, batch.endsAt);
        } else left.push(batch);
    const startedAtSeconds = left[0]?.startsAt ?? lastEnd;
    return {
        burnt: record.queue.length - left.length,
        made,
        left: left.map(({ input }) => input),
        startedAtSeconds,
        //  Those after the first that burn now; the rest wait for a lane.
        laneOffsetsSeconds: left
            .slice(1)
            .filter(({ startsAt }) => startsAt <= nowSeconds)
            .map(({ startsAt }) => startsAt - startedAtSeconds),
    };
}

/** Seconds until `record`'s whole queue is burnt at `nowSeconds`: what the
 *  kiln's window shows. */
export function readKilnSecondsLeft(record: KilnRecord, nowSeconds: number) {
    let endsAt = 0;
    for (const batch of scheduleKiln(record))
        endsAt = Math.max(endsAt, batch.endsAt);
    return record.queue.length === 0 ? 0 : Math.max(endsAt - nowSeconds, 0);
}

/** One input burning now, as the kiln's panel draws it: the share of its
 *  burn done, 0 to 1, and the seconds it has left. */
export interface KilnFlame {
    input: KilnInput;
    done: number;
    secondsLeft: number;
}

/** A kiln's fire at a moment, as its panel reads it: each input burning
 *  now, the soonest done first, and the seconds until the whole queue is
 *  burnt. Burnt inputs the room has not laid out yet are in neither. */
export interface KilnFire {
    burning: KilnFlame[];
    secondsLeft: number;
}

/** `record`'s fire at `nowSeconds`. */
export function readKilnFire(record: KilnRecord, nowSeconds: number): KilnFire {
    const burning: KilnFlame[] = [];
    for (const { input, startsAt, endsAt } of scheduleKiln(record)) {
        if (!isKilnInput(input)) continue;
        if (startsAt > nowSeconds || endsAt <= nowSeconds) continue;
        const length = endsAt - startsAt;
        burning.push({
            input,
            done: length > 0 ? (nowSeconds - startsAt) / length : 1,
            secondsLeft: endsAt - nowSeconds,
        });
    }
    burning.sort((a, b) => a.secondsLeft - b.secondsLeft);
    return { burning, secondsLeft: readKilnSecondsLeft(record, nowSeconds) };
}

/** Lays what one unburnt `input` took from the bag into `stacks`. */
function layCost(stacks: (ItemStack | null)[], input: KilnInput) {
    for (const [item, count] of Object.entries(kilnRecipes[input].cost))
        if (count) layItems(stacks, { item, count });
}

/** The Unix second `record`'s first input to burn out ends: Infinity for
 *  an empty queue. */
function readKilnNextEnd(record: KilnRecord): number {
    let next = Number.POSITIVE_INFINITY;
    const lanes = Math.max(record.lanes ?? 1, 1);
    const offsets = record.laneOffsetsSeconds ?? [];
    for (let index = 0; index < Math.min(lanes, record.queue.length); index++)
        next = Math.min(
            next,
            record.startedAtSeconds +
                (index === 0 ? 0 : (offsets[index - 1] ?? 0)) +
                readBurnSeconds(record.queue[index]),
        );
    return next;
}

/** Lays `count` of `item` into `stacks`: onto its own stacks first, then
 *  into empty slots, then past the end, so nothing is ever lost. */
function layItems(stacks: (ItemStack | null)[], { item, count }: ItemStack) {
    //  A raw input given back holds its material's own stack.
    const most = readMaterialStack(item);
    let left = count;
    for (let slot = 0; slot < stacks.length && left > 0; slot++) {
        const stack = stacks[slot];
        if (stack?.item !== item || stack.count >= most) continue;
        const added = Math.min(most - stack.count, left);
        stacks[slot] = { ...stack, count: stack.count + added };
        left -= added;
    }
    for (let slot = 0; slot < stacks.length && left > 0; slot++) {
        if (stacks[slot]) continue;
        const added = Math.min(most, left);
        stacks[slot] = { item, count: added };
        left -= added;
    }
    while (left > 0) {
        const added = Math.min(most, left);
        stacks.push({ item, count: added });
        left -= added;
    }
}

/** How many more of `output` `stacks` take in their first `slots` slots
 *  once every output `queue` will make is laid. */
export function readKilnOutputRoom(
    stacks: readonly (ItemStack | null)[],
    queue: readonly string[],
    output: Material,
    slots = kilnSlots,
): number {
    const queued = new Map<string, number>();
    for (const input of queue)
        if (isKilnInput(input)) {
            const made = kilnRecipes[input].output;
            queued.set(made, (queued.get(made) ?? 0) + 1);
        }
    const partial = new Map<string, number>();
    let empty = 0;
    for (let slot = 0; slot < slots; slot++) {
        const stack = stacks[slot] ?? null;
        if (!stack) empty++;
        else
            partial.set(
                stack.item,
                (partial.get(stack.item) ?? 0) +
                    Math.max(materialStack - stack.count, 0),
            );
    }
    //  Each other output fills its own stacks first, then whole slots.
    let othersSlots = 0;
    for (const [item, count] of queued)
        if (item !== output)
            othersSlots += Math.ceil(
                Math.max(count - (partial.get(item) ?? 0), 0) / materialStack,
            );
    const room =
        (partial.get(output) ?? 0) +
        (empty - othersSlots) * materialStack -
        (queued.get(output) ?? 0);
    return Math.max(room, 0);
}

/** The stacks in `kiln`'s OUTPUT as they stand: its storage's, or its kept
 *  copy's before the storage is laid. What its INPUT shows is the queue's,
 *  and never among them. */
export function readKilnStacks(kiln: Entity): readonly (ItemStack | null)[] {
    return (
        kiln.get(StorageTrait)?.stacks.slice(kilnInputSlots) ??
        kiln.get(KilnRecordTrait)?.stacks ??
        []
    );
}

/** Lays `stacks` in `kiln`'s OUTPUT and its kept copy alike, as a restore
 *  and a siege's restoration put them back. */
export function setKilnStacks(
    writer: Authority,
    kiln: Entity,
    stacks: readonly (ItemStack | null)[],
) {
    const copy = stacks.map((stack) => (stack ? { ...stack } : null));
    const kept = kiln.get(KilnRecordTrait);
    setTrait(writer, kiln, KilnRecordTrait, {
        queue: kept ? [...kept.queue] : [],
        startedAtSeconds: kept?.startedAtSeconds ?? 0,
        laneOffsetsSeconds: [...(kept?.laneOffsetsSeconds ?? [])],
        heldAtSeconds: kept?.heldAtSeconds ?? 0,
        stacks: copy,
    });
    const storage = kiln.get(StorageTrait);
    if (!storage) return;
    const slots = storage.stacks.slice(0, kilnInputSlots);
    while (slots.length < kilnInputSlots) slots.push(null);
    slots.push(...copy);
    while (slots.length < storage.slots) slots.push(null);
    editList(writer, kiln, StorageTrait.fields.stacks).copyFrom(slots);
}

/** Empties `kiln`'s storage, so a destroy drops none of its stacks as
 *  loot, once a sleeping home's record holds them and its queue. */
export function emptyKilnStorage(writer: Authority, kiln: Entity) {
    const held = kiln.get(StorageTrait)?.stacks;
    if (!held) return;
    editList(writer, kiln, StorageTrait.fields.stacks).copyFrom(
        held.map(() => null),
    );
}

/** How many of `item` `stacks` hold from slot `from` up to `to`. */
function countStacks(
    stacks: readonly (ItemStack | null)[],
    item: string,
    from = 0,
    to = stacks.length,
) {
    let count = 0;
    for (let slot = from; slot < Math.min(to, stacks.length); slot++) {
        const stack = stacks[slot];
        if (stack?.item === item) count += stack.count;
    }
    return count;
}

/** How many of `input`'s own item one batch takes. */
function readInputNeed(input: KilnInput) {
    return kilnRecipes[input].cost[input] ?? 1;
}

/** What one batch of `input` takes beside the input itself, such as an
 *  iron's wood. */
const listOtherCosts = (input: KilnInput) =>
    Object.entries(kilnRecipes[input].cost).filter(([item]) => item !== input);

/** How many of `input`'s item `queue` holds, as INPUT shows it. */
function countQueued(queue: readonly string[], input: KilnInput) {
    let batches = 0;
    for (const queued of queue) if (queued === input) batches++;
    return batches * readInputNeed(input);
}

/** Shows `kiln`'s queue in its INPUT: one stack an input, in the slot it
 *  stands in already, or the first one free. */
function layKilnInputs(writer: Authority, kiln: Entity) {
    const stacks = kiln.get(StorageTrait)?.stacks;
    const queue = kiln.get(KilnTrait)?.queue;
    if (!stacks || !queue) return;
    const laid = new Array<ItemStack | null>(kilnInputSlots).fill(null);
    const placeless: ItemStack[] = [];
    for (const input of kilnInputs) {
        const count = countQueued(queue, input);
        if (count === 0) continue;
        const slot = stacks.findIndex((stack) => stack?.item === input);
        if (slot >= 0 && slot < kilnInputSlots)
            laid[slot] = { item: input, count };
        else placeless.push({ item: input, count });
    }
    for (const stack of placeless) laid[laid.indexOf(null)] = stack;
    const slots = editList(writer, kiln, StorageTrait.fields.stacks);
    for (const [slot, stack] of laid.entries()) {
        const held = stacks[slot] ?? null;
        if (held?.item !== stack?.item || held?.count !== stack?.count)
            slots.set(slot, stack);
    }
}

/** Sets `kiln`'s queue to `queue`, its first input begun at `startedAt`
 *  and each other burning one `offsets` seconds after it. */
function setKilnQueue(
    writer: Authority,
    kiln: Entity,
    queue: readonly KilnInput[],
    startedAtSeconds: number,
    offsets: readonly number[] = [],
) {
    const stamp = queue.length === 0 ? 0 : startedAtSeconds;
    const lanes = kiln.get(KilnTrait)?.lanes ?? 1;
    const kept = offsets.slice(
        0,
        Math.max(Math.min(lanes, queue.length) - 1, 0),
    );
    editList(writer, kiln, KilnTrait.fields.queue).copyFrom([...queue]);
    editList(writer, kiln, KilnTrait.fields.laneOffsetsSeconds).copyFrom(kept);
    setTrait(writer, kiln, KilnTrait, { startedAtSeconds: stamp });
    const record = kiln.get(KilnRecordTrait);
    setTrait(writer, kiln, KilnRecordTrait, {
        stacks: record ? [...record.stacks] : [],
        queue: [...queue],
        startedAtSeconds: stamp,
        laneOffsetsSeconds: [...kept],
        heldAtSeconds: record?.heldAtSeconds ?? 0,
    });
    layKilnInputs(writer, kiln);
}

/** Holds `kiln`'s burn from `nowSeconds`, as a night's sweep takes it:
 *  nothing burns until `resumeKiln` gives the queue the time back. */
export function holdKiln(writer: Authority, kiln: Entity, nowSeconds: number) {
    const kept = kiln.get(KilnRecordTrait);
    if (!kept || kept.heldAtSeconds > 0) return;
    setTrait(writer, kiln, KilnRecordTrait, {
        ...kept,
        stacks: [...kept.stacks],
        queue: [...kept.queue],
        laneOffsetsSeconds: [...kept.laneOffsetsSeconds],
        heldAtSeconds: nowSeconds,
    });
}

/** Ends `kiln`'s hold at `nowSeconds`, its queue's start moved on by the
 *  time it was held, so its input has as long left as when it went. */
function resumeKiln(writer: Authority, kiln: Entity, nowSeconds: number) {
    const kept = kiln.get(KilnRecordTrait);
    const record = kiln.get(KilnTrait);
    if (!kept || kept.heldAtSeconds <= 0) return;
    const heldSeconds = Math.max(nowSeconds - kept.heldAtSeconds, 0);
    setTrait(writer, kiln, KilnRecordTrait, {
        ...kept,
        stacks: [...kept.stacks],
        queue: [...kept.queue],
        laneOffsetsSeconds: [...kept.laneOffsetsSeconds],
        heldAtSeconds: 0,
    });
    if (record && record.queue.length > 0)
        setKilnQueue(
            writer,
            kiln,
            record.queue,
            record.startedAtSeconds + heldSeconds,
            record.laneOffsetsSeconds,
        );
}

/** The second `kiln`'s burn reads at `nowSeconds`: where a sweep holds it
 *  still, the second it was taken; where its hold outlived the sweep, as
 *  a restart leaves it, the hold ends first. */
function readKilnClock(writer: Authority, kiln: Entity, nowSeconds: number) {
    const heldAt = kiln.get(KilnRecordTrait)?.heldAtSeconds ?? 0;
    if (heldAt <= 0) return nowSeconds;
    if (kiln.has(HomeGoneTrait)) return Math.min(nowSeconds, heldAt);
    resumeKiln(writer, kiln, nowSeconds);
    return nowSeconds;
}

/** Sets `kiln`'s queue every page reads and lays its stacks from its kept
 *  record, as the world save's restore does. */
export function restoreKiln(writer: Authority, kiln: Entity) {
    const kept = kiln.get(KilnRecordTrait);
    if (!kept) return;
    const { queue, stacks } = readSavedKilnQueue(kept.queue, kept.stacks);
    setKilnQueue(
        writer,
        kiln,
        queue,
        kept.startedAtSeconds,
        kept.laneOffsetsSeconds ?? [],
    );
    setKilnStacks(writer, kiln, stacks);
}

/** A saved kiln's queue and stacks as a restore takes them. A stored record
 *  is outside input: inputs past the queue's length go back among the
 *  stacks, as a taken-down kiln's unburnt ones do, and an input no recipe
 *  names stays queued for the kiln's settle to drop and log. */
export function readSavedKilnQueue(
    queue: readonly string[],
    stacks: readonly (ItemStack | null)[],
): { queue: KilnInput[]; stacks: (ItemStack | null)[] } {
    const laid = [...stacks];
    const over = queue.slice(kilnQueueLength);
    if (over.length > 0)
        console.error(
            `kiln: its record queued ${queue.length}, past the ${kilnQueueLength} it holds: ${over.length} laid among its stacks.`,
        );
    for (const input of over) if (isKnownInput(input)) layCost(laid, input);
    return {
        queue: queue.slice(0, kilnQueueLength) as KilnInput[],
        stacks: laid,
    };
}

/** Lays what `kiln` has burnt by `nowSeconds` into its stacks and takes it
 *  off its queue, which runs on from the second the last of it ended. A
 *  kiln with nothing burnt is left alone. */
export function settleKiln(
    writer: Authority,
    kiln: Entity,
    nowSeconds: number,
) {
    const until = readKilnClock(writer, kiln, nowSeconds);
    const record = kiln.get(KilnTrait);
    if (!record) return;
    const burnt = readKilnBurnt(record, until);
    if (burnt.burnt === 0) return;
    const stacks = [...readKilnStacks(kiln)];
    for (const input of burnt.made)
        layItems(stacks, { item: kilnRecipes[input].output, count: 1 });
    //  An input no recipe names, which a saved record may hold, burns in
    //  no time, makes nothing and is logged.
    for (const input of record.queue)
        if (!isKilnInput(input)) isKnownInput(input);
    setKilnStacks(writer, kiln, stacks);
    setKilnQueue(
        writer,
        kiln,
        burnt.left.filter(isKilnInput),
        burnt.startedAtSeconds,
        burnt.laneOffsetsSeconds,
    );
}

/** The contents a kiln holds when it packs or is taken down. */
export interface PackedKilnContents {
    record: KilnRecord;
    stacks: readonly (ItemStack | null)[];
    nowSeconds: number;
}

/** Lays the burnt outputs and refunds every unburnt input without a live
 *  kiln. Sleeping and standing kilns use the same conversion. */
export function readPackedKilnStacks({
    record,
    stacks,
    nowSeconds,
}: PackedKilnContents): (ItemStack | null)[] {
    const packed = [...stacks];
    const burnt = readKilnBurnt(record, nowSeconds);
    for (const input of burnt.made)
        layItems(packed, { item: kilnRecipes[input].output, count: 1 });
    for (const input of burnt.left)
        if (isKnownInput(input)) layCost(packed, input);
    for (const input of record.queue)
        if (!isKilnInput(input) && !burnt.left.includes(input))
            isKnownInput(input);
    return packed;
}

/** Settles the kiln, what a member moved this step first, and refunds its
 *  unburnt inputs into its stacks. */
export function emptyKilnQueue(
    writer: Authority,
    kiln: Entity,
    nowSeconds: number,
) {
    takeKilnMoves(writer, kiln, nowSeconds);
    const until = readKilnClock(writer, kiln, nowSeconds);
    const record = kiln.get(KilnTrait);
    if (!record || record.queue.length === 0) return;
    setKilnStacks(
        writer,
        kiln,
        readPackedKilnStacks({
            record,
            stacks: readKilnStacks(kiln),
            nowSeconds: until,
        }),
    );
    setKilnQueue(writer, kiln, [], 0);
}

//  Each character with a kiln open before the step's moves, and how many
//  of each kiln material its bag held, so what comes back goes to the
//  member whose bag it left. Scratch, written again each step.
//  ponytail: the engine's transfer tells a later system neither who moved a
//  stack nor which. An event on the storage with the mover, the slot and
//  the count would replace this count of bags.
interface KilnOpener {
    kiln: Entity;
    character: Entity;
    held: ReadonlyMap<string, number>;
}
const openers: KilnOpener[] = [];
const sessions = createQuery(StorageSessionTrait);

/** Lays every kiln's INPUT from its queue and notes who has one open and
 *  what their bag holds, so what differs after the step's storage commands
 *  is what they moved, whoever opened the kiln in between. Runs before
 *  them. */
export function readyKilns(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, kilns, pushKiln);
    for (const kiln of settling) layKilnInputs(step, kiln);
    openers.length = 0;
    readEach(step.world, sessions, ([{ storage }], character) => {
        if (!storage?.isAlive() || !storage.has(KilnTrait)) return;
        const held = new Map<string, number>();
        for (const input of kilnInputs)
            held.set(input, countItem(character, input));
        openers.push({ kiln: storage, character, held });
    });
}

/** One member's part of what moved: how much of it their bag lost or
 *  gained, or the rest, which no bag accounts for, with no mover. */
interface KilnShare {
    mover: Entity | null;
    count: number;
}

/** Splits the `count` of `input` that moved at `kiln` among the members
 *  who still have it open and whose bags lost it, for a load, or gained
 *  it, for a take. What no bag accounts for, such as a stack dragged from
 *  OUTPUT, is its sole opener's, or nobody's. Where the bags moved more
 *  than the kiln did, another cause moved one of them, such as a craft, so
 *  no member can be named and it all goes with no mover. */
function shareKilnMove(
    kiln: Entity,
    input: KilnInput,
    { count, isLoad }: { count: number; isLoad: boolean },
): KilnShare[] {
    const at = openers.filter(
        ({ kiln: noted, character }) =>
            noted === kiln &&
            character.isAlive() &&
            character.get(StorageSessionTrait)?.storage === kiln,
    );
    const moved = at.map(({ character, held }) => {
        const gained = countItem(character, input) - (held.get(input) ?? 0);
        return { mover: character, count: isLoad ? -gained : gained };
    });
    const total = moved.reduce(
        (sum, { count: part }) => sum + Math.max(part, 0),
        0,
    );
    if (total > count) return [{ mover: null, count }];
    const shares: KilnShare[] = moved.filter(({ count: part }) => part > 0);
    const left = count - total;
    if (left > 0)
        shares.push({
            mover: at.length === 1 ? at[0].character : null,
            count: left,
        });
    return shares;
}

/** Puts `stack` in `mover`'s bag, and what does not fit, or all of it with
 *  no mover, among `kiln`'s OUTPUT, so nothing is lost. */
function handBack(
    writer: Authority,
    kiln: Entity,
    mover: Entity | null,
    { item, count }: ItemStack,
) {
    if (count <= 0) return;
    const left = count - (mover ? addItem(writer, mover, { item, count }) : 0);
    if (left <= 0) return;
    const stacks = [...readKilnStacks(kiln)];
    layItems(stacks, { item, count: left });
    setKilnStacks(writer, kiln, stacks);
}

/** Takes `count` of `input`'s batches off `kiln`'s queue, the last in
 *  first, so one that burns goes last. A lane this frees starts the next
 *  batch at `nowSeconds`. */
function dropKilnBatches(
    writer: Authority,
    kiln: Entity,
    { input, count }: { input: KilnInput; count: number },
    nowSeconds: number,
) {
    const record = kiln.get(KilnTrait);
    if (!record) return;
    const kept = scheduleKiln(record);
    let left = count;
    for (let index = kept.length - 1; index >= 0 && left > 0; index--) {
        if (kept[index].input !== input) continue;
        kept.splice(index, 1);
        left--;
    }
    const starts = kept
        .slice(0, Math.max(record.lanes, 1))
        .map(({ startsAt }) => Math.min(startsAt, nowSeconds));
    const startedAtSeconds = starts[0] ?? 0;
    setKilnQueue(
        writer,
        kiln,
        kept.map((batch) => batch.input).filter(isKilnInput),
        startedAtSeconds,
        starts.slice(1).map((startsAt) => startsAt - startedAtSeconds),
    );
}

/** Puts up to `batches` of `input` on `kiln`'s queue, settled to
 *  `nowSeconds` before, as many as the queue, OUTPUT, the home's level and
 *  `mover`'s bag allow, which gives what a batch takes beside the input
 *  itself. Answers how many went in, and why no more did. */
function addKilnBatches(
    writer: Authority,
    kiln: Entity,
    mover: Entity | null,
    { input, batches }: { input: KilnInput; batches: number },
    nowSeconds: number,
): { added: number; reason: KilnReturn } {
    const world = findEntityWorld(kiln);
    const placed = readPlacedFromEntity(kiln);
    const player = world && mover && findCharacterPlayer(world, mover);
    const level =
        (world &&
            placed &&
            findHomeLantern(
                world,
                placed,
                player ? readPlayerId(player) : undefined,
            )?.level) ??
        0;
    const recipe = kilnRecipes[input];
    if (level < recipe.level)
        return { added: 0, reason: KilnReturn.LevelTooLow };
    const settled = kiln.get(KilnTrait);
    if (!settled) return { added: 0, reason: KilnReturn.Full };
    const room = Math.min(
        kilnQueueLength - settled.queue.length,
        readKilnOutputRoom(readKilnStacks(kiln), settled.queue, recipe.output),
    );
    const others = listOtherCosts(input);
    let fed = Number.POSITIVE_INFINITY;
    for (const [item, need] of others)
        fed = Math.min(
            fed,
            Math.floor((mover ? countItem(mover, item) : 0) / need),
        );
    const added = Math.max(Math.min(batches, room, fed), 0);
    const reason = fed < room ? KilnReturn.NoWood : KilnReturn.Full;
    if (added === 0) return { added, reason };
    if (mover)
        for (const [item, need] of others)
            removeItem(writer, mover, { item, count: need * added });
    const queue: KilnInput[] = [...settled.queue];
    for (let index = 0; index < added; index++) queue.push(input);
    //  Each new input that finds a lane free begins now.
    const startedAtSeconds =
        settled.queue.length === 0 ? nowSeconds : settled.startedAtSeconds;
    const offsets = [...settled.laneOffsetsSeconds];
    const burning = settled.queue.length === 0 ? 1 : 1 + offsets.length;
    for (
        let index = burning;
        index < Math.min(settled.lanes, queue.length);
        index++
    )
        offsets.push(nowSeconds - startedAtSeconds);
    setKilnQueue(writer, kiln, queue, startedAtSeconds, offsets);
    return { added, reason };
}

/** Takes the `count` of `item` a move added to `outputs`, `kept` being
 *  what each slot held before, so a stack dropped on OUTPUT burns as one
 *  dropped on INPUT does. */
function pullFromOutputs(
    outputs: (ItemStack | null)[],
    kept: readonly (ItemStack | null)[],
    { item, count }: ItemStack,
) {
    let left = count;
    for (let slot = 0; slot < outputs.length && left > 0; slot++) {
        const stack = outputs[slot];
        if (stack?.item !== item) continue;
        const was = kept[slot];
        const before = was?.item === item ? was.count : 0;
        const pulled = Math.min(Math.max(stack.count - before, 0), left);
        if (pulled === 0) continue;
        outputs[slot] =
            stack.count > pulled
                ? { ...stack, count: stack.count - pulled }
                : null;
        left -= pulled;
    }
}

/** What the step's moves did at a kiln: the member who moved each kind,
 *  and what it handed back. */
interface KilnMovesResult {
    returned: (KilnReturned & { to: Entity })[];
}

/** Reads what members moved into and out of `kiln` since its queue was last
 *  laid, and makes the queue match it at `nowSeconds`. What came out of
 *  INPUT leaves the queue by whole batches, with the rest of its last batch
 *  and the wood an iron took. What went in joins the queue by whole batches,
 *  and the rest goes back. Each member's own part is judged and handed back
 *  on its own. Null where nothing moved.
 *
 *  `settleKilns` runs it after the window's moves. Anything else that reads
 *  or clears a kiln's queue and its stacks runs it first. */
export function takeKilnMoves(
    writer: Authority,
    kiln: Entity,
    nowSeconds: number,
): KilnMovesResult | null {
    const storage = kiln.get(StorageTrait);
    const record = kiln.get(KilnTrait);
    if (!storage || !record) return null;
    const { stacks } = storage;
    const kept = kiln.get(KilnRecordTrait)?.stacks ?? [];
    let moves: { input: KilnInput; count: number; dropped: number }[] | null =
        null;
    for (const input of kilnInputs) {
        const shown = countStacks(stacks, input, 0, kilnInputSlots);
        const dropped = Math.max(
            countStacks(stacks, input, kilnInputSlots) -
                countStacks(kept, input),
            0,
        );
        const count = shown + dropped - countQueued(record.queue, input);
        if (count !== 0 || dropped !== 0)
            (moves ??= []).push({ input, count, dropped });
    }
    if (!moves) return null;
    const until = readKilnClock(writer, kiln, nowSeconds);
    if (moves.some(({ dropped }) => dropped > 0)) {
        const outputs = stacks.slice(kilnInputSlots);
        for (const { input, dropped } of moves)
            pullFromOutputs(outputs, kept, { item: input, count: dropped });
        setKilnStacks(writer, kiln, outputs);
    }
    //  The takes first, off the queue as the window showed it: a batch that
    //  burnt out in this same step left as wood.
    for (const { input, count } of moves) {
        if (count >= 0) continue;
        const need = readInputNeed(input);
        const batches = Math.ceil(-count / need);
        dropKilnBatches(writer, kiln, { input, count: batches }, until);
        //  The rest of the last batch, then what each batch took beside it.
        let over = batches * need + count;
        let left = batches;
        for (const share of shareKilnMove(kiln, input, {
            count: -count,
            isLoad: false,
        })) {
            handBack(writer, kiln, share.mover, { item: input, count: over });
            over = 0;
            const own = Math.min(Math.ceil(share.count / need), left);
            left -= own;
            for (const [item, each] of listOtherCosts(input))
                handBack(writer, kiln, share.mover, {
                    item,
                    count: each * own,
                });
        }
    }
    settleKiln(writer, kiln, nowSeconds);
    const returned: KilnMovesResult["returned"] = [];
    for (const { input, count } of moves) {
        if (count <= 0) continue;
        const need = readInputNeed(input);
        for (const share of shareKilnMove(kiln, input, {
            count,
            isLoad: true,
        })) {
            const batches = Math.floor(share.count / need);
            const { added, reason } = addKilnBatches(
                writer,
                kiln,
                share.mover,
                { input, batches },
                until,
            );
            handBack(writer, kiln, share.mover, {
                item: input,
                count: share.count - added * need,
            });
            if (share.mover && (added < batches || batches === 0))
                returned.push({
                    input,
                    reason: batches === 0 ? KilnReturn.TooFew : reason,
                    to: share.mover,
                });
        }
    }
    //  A move within INPUT, or one a kiln handed back whole, changed no
    //  queue, so the slots are laid here.
    layKilnInputs(writer, kiln);
    return { returned };
}

const kilns = createQuery(KilnTrait);
const placedKilns = createQuery(ReadOnly(PieceTrait, KilnTrait));

//  Scratch, written in place each step, and the one callback that fills it.
const settling: Entity[] = [];
const pushKiln = (_traits: unknown, kiln: Entity) => {
    settling.push(kiln);
};

/** Gives `kiln` its storage, its INPUT slots before its OUTPUT ones, which
 *  takes what a kiln burns alone and opens to its home's group as a chest
 *  does, and marks the rule given on this world. */
function addKilnStorage(step: AuthoritativeStep, kiln: Entity) {
    const isLarge = (kiln.get(KilnTrait)?.lanes ?? 1) > 1;
    addStorage(step, kiln, kilnInputSlots + kilnSlots, {
        reach: homeStorageReach + (isLarge ? largeKilnReachPast : 0),
        canOpen: canOpenHomeStorage,
        displayName: isLarge ? "Large kiln" : "Small kiln",
        accepts: burnableTag,
    });
    needsOpenRule(step.world, kiln);
}

/** Gives each kiln a checkpoint brought back its group's rule again, as
 *  the chests' is. Runs before the storage commands, which read it. */
export function ruleRestoredKilns(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, kilns, pushKiln);
    for (const kiln of settling)
        if (kiln.has(StorageTrait) && needsOpenRule(step.world, kiln))
            addKilnStorage(step, kiln);
}

/** Gives each kiln its storage from its kept copy, takes what the window
 *  moved in and out of its fire, lays what it has burnt once its next input's time comes, and keeps the copy of what the
 *  storage holds now for the world's record. */
export function settleKilns(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, kilns, pushKiln);
    if (settling.length === 0) return;
    const now = readUnixSeconds(step);
    let isTaken = false;
    for (const kiln of settling) {
        if (!kiln.has(StorageTrait)) {
            addKilnStorage(step, kiln);
            setKilnStacks(step, kiln, kiln.get(KilnRecordTrait)?.stacks ?? []);
            layKilnInputs(step, kiln);
        }
        //  What the window's moves changed, before the burn reads the queue.
        const moves = takeKilnMoves(step, kiln, now);
        if (moves) isTaken = true;
        for (const { input, reason, to } of moves?.returned ?? []) {
            const player = findCharacterPlayer(step.world, to);
            if (player)
                emitEvent(
                    step,
                    KilnReturnedEvent,
                    { input, reason },
                    { entity: kiln, to: player },
                );
        }
        //  A kiln a night's sweep has taken burns nothing until it returns,
        //  and gets the time back once it does.
        if (kiln.has(HomeGoneTrait)) continue;
        readKilnClock(step, kiln, now);
        const record = kiln.get(KilnTrait);
        if (record && readKilnNextEnd(record) <= now)
            settleKiln(step, kiln, now);
        const held = readKilnStacks(kiln);
        const kept = kiln.get(KilnRecordTrait);
        if (!isSameStacks(held, kept?.stacks ?? [])) {
            setTrait(step, kiln, KilnRecordTrait, {
                queue: kept ? [...kept.queue] : [],
                startedAtSeconds: kept?.startedAtSeconds ?? 0,
                laneOffsetsSeconds: [...(kept?.laneOffsetsSeconds ?? [])],
                heldAtSeconds: kept?.heldAtSeconds ?? 0,
                stacks: [...held],
            });
            isTaken = true;
        }
        const isLoaded =
            (kiln.get(KilnTrait)?.queue.length ?? 0) > 0 ||
            held.some((stack) => stack !== null);
        if (isLoaded && !kiln.has(HomeLoadedTrait))
            addTrait(step, kiln, HomeLoadedTrait);
        else if (!isLoaded && kiln.has(HomeLoadedTrait))
            removeTrait(step, kiln, HomeLoadedTrait);
    }
    if (isTaken) showKilnIron(step);
}

/** Writes each seated player's `KilnIronTrait` where it changed: the iron
 *  each kiln standing on their group's land burns or holds. */
export function showKilnIron(step: AuthoritativeStep) {
    const world = step.world;
    const held = new Map<Entity, number>();
    let lights: LanternLight[] | undefined;
    readEach(world, placedKilns, ([piece, { queue }], kiln) => {
        if (piece.isStored) return;
        let iron = 0;
        for (const input of queue) if (input === KilnInput.Ore) iron++;
        for (const stack of readKilnStacks(kiln))
            if (stack?.item === Material.Iron) iron += stack.count;
        if (iron === 0) return;
        const placed = readPlacedFromEntity(kiln);
        lights ??= readLanternLights(world);
        const group = placed && findLightHolding(lights, placed)?.group;
        if (group) held.set(group, (held.get(group) ?? 0) + iron);
    });
    for (const player of readPlayers(world)) {
        const shown = player.get(KilnIronTrait)?.count ?? 0;
        if (held.size === 0 && shown === 0) continue;
        const group = findPlayerGroup(world, readPlayerId(player));
        const count = (group && held.get(group)) ?? 0;
        if (shown !== count)
            addOrSetTrait(step, player, KilnIronTrait, { count });
    }
}

/** Opens each kiln a player's character pressed E on, to that player,
 *  where its home's rule lets them, as a chest opens. */
export function openPressedKilns(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent))
        if (
            entity?.has(KilnTrait) &&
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
