import {
    addOrSetTrait,
    createQuery,
    editList,
    defineSave,
    defineTrait,
    findCharacter,
    findCharacterPlayer,
    isEvery,
    readEach,
    readUnixSeconds,
    Reach,
    removeTrait,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type EntityAuthority,
    type JoinStep,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    countItemSpace,
    inventory,
    InventoryTrait,
    moveStack,
    removeItem,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { z } from "@spawnite/schema";
import {
    readMaterialStack,
    readKeptStack,
    replacedItems,
    retiredItemNames,
} from "../gathering/kinds";
import { isBagInUnits } from "../gathering/bagUnits";
import { takeMaterials, type EmbersPaid } from "../gathering/materials";
import { scaleStoredAmounts } from "../gathering/unitScale";
import { addToPurse } from "../gathering/purse";
import { Material, materials, type Materials } from "../gathering/resources";
import { findTierRound } from "../weapons/arms";
import { selectKind } from "../weapons/rules";
import { BenchItem } from "./benchItem";

//  The craft queue, as Rust's: every craft takes time and joins the
//  player's own queue, which the room runs wherever the player goes. Its
//  inputs leave the bag when the order joins, so the counts a page shows
//  stay honest, and a cancel gives back every batch not made yet. The
//  clock is the Unix second, as the kiln's and the lantern's tank's, so a
//  queue runs on through a disconnect and a restart. A finished batch
//  the bag has no room for waits at the head until it has. The queue
//  sits on the character beside its bag and is kept in the bag's record,
//  so one checkpoint keeps both or neither. A knockout that drops cargo
//  cancels it first, so the drop finds the bag as it would stand with
//  nothing queued; one that drops nothing leaves it running.
//  ponytail: the queue is the game's own, as the kiln's is; the engine's
//  batch would replace both once a plugin stamps a queue.

/** Seconds one batch of each item takes, a first table for play, not a
 *  tuned one: a bandage or a round's batch 4, a tonic 6, a tool and its
 *  refit 10, a gun 30 and a gun's refit 20.
 *  The finished claim, the ladder's last gift, takes a gun's 30. */
export const craftSeconds: Readonly<Record<BenchItem, number>> = {
    [BenchItem.Bandage]: 4,
    [BenchItem.RevolverCharcoalRounds]: 4,
    [BenchItem.RifleCharcoalRounds]: 4,
    [BenchItem.RevolverHeartCharcoalRounds]: 4,
    [BenchItem.RifleHeartCharcoalRounds]: 4,
    [BenchItem.Tonic]: 6,
    [BenchItem.Pick]: 10,
    [BenchItem.BlackwoodAxe]: 10,
    [BenchItem.HeartwoodAxe]: 10,
    [BenchItem.BlackwoodPick]: 10,
    [BenchItem.HeartwoodPick]: 10,
    [BenchItem.SingleShotRifle]: 30,
    [BenchItem.FinishedClaim]: 30,
    [BenchItem.DoubleAction]: 20,
    [BenchItem.RifledSingleShot]: 20,
    [BenchItem.MagazineRefit]: 20,
    [BenchItem.BlackwoodRevolver]: 20,
    [BenchItem.HeartwoodRifle]: 20,
    [BenchItem.HeartwoodRevolver]: 20,
};

/** The items a player makes anywhere by hand, as Rust's quick craft
 *  makes the basics in the field. Every other is made at a crafting table
 *  of the group's home. */
export const madeAnywhere: ReadonlySet<BenchItem> = new Set([
    BenchItem.Bandage,
    BenchItem.Pick,
]);

/** Orders a queue holds. */
export const craftOrdersMost = 8;

/** Batches one order asks for at most. */
export const craftBatchesMost = 50;

/** One order: `count` batches of `item` still to make. */
export interface CraftOrder {
    /** The player's own number for it, which a cancel names. */
    id: number;
    item: BenchItem;
    count: number;
    /** What one batch gives, such as a round's 6. */
    made: number;
    /** What one batch took, kept so a cancel gives back what was paid. */
    cost: Materials;
    /** The order's embers the bag paid, which a refund gives back to the
     *  bag first, so a queued craft never banks carried embers. */
    carried: number;
    /** The gun or tool a refit took, which a cancel gives back. */
    traded: string | null;
    /** The bag slot the traded item left, where the refit lands, or -1. */
    slot: number;
    /** Unix seconds the head's batch began, 0 behind the head. */
    startedAtSeconds: number;
}

/** A queue as a page or the room reads it. */
export interface CraftQueue {
    orders: readonly CraftOrder[];
    /** The id the next order takes. */
    nextId: number;
    /** Whether the head's batch is done and waits for room in the bag. */
    isWaiting: boolean;
    /** How many settles landed a batch in this room's run, which a page
     *  reads as the sign that a craft landed. Never saved. */
    landings?: number;
    /** What the last landing gave: each item and how many, in the order
     *  they landed. */
    lastLanded?: readonly { item: BenchItem; made: number }[];
}

/** On a character: its craft queue, which its player's page alone reads.
 *  It stays once the queue empties, so the next order's id never repeats
 *  one a late cancel still names. */
export const CraftQueueTrait = defineTrait(
    "lanternCraftQueue",
    (): CraftQueue => ({ orders: [], nextId: 1, isWaiting: false }),
    { reach: Reach.Owner },
);

/** On a character: the orders of retired items its record kept, whose
 *  refund the bag has no room for whole yet. The queue's record keeps
 *  them, and the room gives each back once all of it fits. */
const OwedOrdersTrait = defineTrait(
    "lanternOwedCraftOrders",
    (): { orders: readonly SavedOrder[] } => ({ orders: [] }),
    { reach: Reach.Authority },
);

/** On a character: traded weapons or tools from cancelled refit orders
 *  that could not fit back into a full non-cargo bag. Kept off any
 *  dropped cargo bag and returned to the player's bag once a slot opens. */
const OwedEquipmentTrait = defineTrait(
    "lanternOwedEquipment",
    (): { items: readonly string[] } => ({ items: [] }),
    { reach: Reach.Authority },
);

const emptyQueue: CraftQueue = { orders: [], nextId: 1, isWaiting: false };

/** `character`'s queue, an empty one where it keeps none. */
export const readCraftQueue = (character: Entity): CraftQueue =>
    character.get(CraftQueueTrait) ?? emptyQueue;

/** Seconds left on the head order's current batch at `nowSeconds`, or 0 while
 *  the queue waits for room. */
export function readHeadSecondsLeft(
    head: Pick<CraftOrder, "item" | "startedAtSeconds">,
    { isWaiting, nowSeconds }: { isWaiting: boolean; nowSeconds: number },
) {
    if (isWaiting) return 0;
    const batch = craftSeconds[head.item];
    return Math.min(
        Math.max(head.startedAtSeconds + batch - nowSeconds, 0),
        batch,
    );
}

/** Seconds until the head's batch is done, 0 while it waits for room,
 *  and the seconds the whole queue has left. */
export function readCraftTimes(
    queue: {
        orders: readonly Pick<
            CraftOrder,
            "item" | "count" | "startedAtSeconds"
        >[];
        isWaiting: boolean;
    },
    nowSeconds: number,
) {
    const [head, ...rest] = queue.orders;
    if (!head) return { headSeconds: 0, totalSeconds: 0 };
    const batch = craftSeconds[head.item];
    const headSeconds = readHeadSecondsLeft(head, {
        isWaiting: queue.isWaiting,
        nowSeconds,
    });
    let totalSeconds = headSeconds + batch * (head.count - 1);
    for (const order of rest)
        totalSeconds += craftSeconds[order.item] * order.count;
    return { headSeconds, totalSeconds };
}

/** `cost` times `count`. */
export function multiplyCost(cost: Materials, count: number): Materials {
    const total: Materials = {};
    for (const material of materials)
        if ((cost[material] ?? 0) > 0)
            total[material] = (cost[material] ?? 0) * count;
    return total;
}

/** Writes `queue` on `character`. An empty queue keeps its next id. */
function writeQueue(
    writer: Authority | JoinStep,
    character: Entity,
    queue: CraftQueue,
) {
    addOrSetTrait(writer, character, CraftQueueTrait, {
        orders: queue.orders.map((order) => ({
            ...order,
            cost: { ...order.cost },
        })),
        nextId: queue.nextId,
        isWaiting: queue.isWaiting,
        //  A write that is no landing keeps the last one's count.
        landings:
            queue.landings ?? character.get(CraftQueueTrait)?.landings ?? 0,
        lastLanded: (
            queue.lastLanded ??
            character.get(CraftQueueTrait)?.lastLanded ??
            []
        ).map((landed) => ({ ...landed })),
    });
}

/** What `addCraftOrder` adds: the item, its batches, what one batch gives
 *  and takes, and the gun or tool a refit trades. */
export interface AddCraftOrderOptions {
    item: BenchItem;
    count: number;
    made: number;
    cost: Materials;
    trades?: string;
}

/** Takes `count` batches' inputs from `player`, a refit's gun or tool
 *  among them, and adds the order behind the queue, its head starting now
 *  where the queue was empty. Answers where its embers came from, or
 *  false, taking nothing, where the player holds too little. The caller
 *  checks the place, the level and the queue's length first. */
export function addCraftOrder(
    step: AuthoritativeStep,
    player: PlayerEntity,
    { item, count, made, cost, trades }: AddCraftOrderOptions,
): EmbersPaid | false {
    const character = findCharacter(step.world, player);
    if (!character) return false;
    if (trades && countItem(character, trades) < 1) return false;
    const paid = takeMaterials(step, player, multiplyCost(cost, count));
    if (!paid) return false;
    let slot = -1;
    if (trades) {
        const before = character.get(InventoryTrait)?.stacks ?? [];
        removeItem(step, character, { item: trades, count: 1 });
        const now = character.get(InventoryTrait)?.stacks ?? [];
        slot = before.findIndex(
            (stack, at) => stack?.item === trades && now[at]?.item !== trades,
        );
    }
    const queue = readCraftQueue(character);
    const isFirst = queue.orders.length === 0;
    writeQueue(step, character, {
        orders: [
            ...queue.orders,
            {
                id: queue.nextId,
                item,
                count,
                made,
                cost: { ...cost },
                carried: paid.carried,
                traded: trades ?? null,
                slot,
                startedAtSeconds: isFirst ? readUnixSeconds(step) : 0,
            },
        ],
        nextId: queue.nextId + 1,
        isWaiting: isFirst ? false : queue.isWaiting,
    });
    return paid;
}

/** The embers `order` gives back for the batches it had not made, the
 *  bag's share first: the batches made are counted as paid from the
 *  purse, so a refund never moves a carried ember to the purse. */
export function readEmbersBack(
    order: Pick<CraftOrder, "cost" | "count" | "carried">,
): EmbersPaid {
    const embers = multiplyCost(order.cost, order.count)[Material.Ember] ?? 0;
    const carried = Math.min(order.carried, embers);
    return { carried, banked: embers - carried };
}

/** Puts every stack of `stacks` in `character`'s bag whole, or none: a
 *  partial give puts back every slot as it stood, so a refused refund
 *  leaves no stack merged or split. */
export function giveWhole(
    writer: EntityAuthority,
    character: Entity,
    stacks: readonly { item: string; count: number }[],
): boolean {
    //  A copy: a list edit may change the trait's own array.
    const before = [...(character.get(InventoryTrait)?.stacks ?? [])];
    for (const stack of stacks) {
        if (stack.count <= 0) continue;
        if (addItem(writer, character, stack) === stack.count) continue;
        const now = character.get(InventoryTrait)?.stacks ?? [];
        const slots = editList(writer, character, InventoryTrait.fields.stacks);
        for (let at = 0; at < before.length; at++)
            if (now[at] !== before[at]) slots.set(at, before[at] ?? null);
        return false;
    }
    return true;
}

/** Why the room refuses a cancel. */
export enum CancelCraftRefusal {
    /** No order of the player's queue has that id: it finished or went. */
    NoOrder = "no-order",
    /** The bag has no room for what the order gives back. */
    BagFull = "bag-full",
    /** Another member placed the table's order. */
    NotYours = "not-yours",
}

/** Takes order `id` off `player`'s queue and gives back the inputs of every
 *  batch it had not made: the embers the bag paid, its materials and a
 *  refit's gun or tool to the bag, and the rest of its embers to the
 *  purse. Answers the refusal, or null. */
export function cancelCraftOrder(
    step: AuthoritativeStep,
    player: PlayerEntity,
    id: number,
): CancelCraftRefusal | null {
    const character = findCharacter(step.world, player);
    if (!character) return CancelCraftRefusal.NoOrder;
    settleCraftQueue(step, character, readUnixSeconds(step));
    const queue = readCraftQueue(character);
    const at = queue.orders.findIndex((order) => order.id === id);
    const order = queue.orders[at];
    if (!order) return CancelCraftRefusal.NoOrder;
    const back = multiplyCost(order.cost, order.count);
    const stacks: { item: string; count: number }[] = materials
        .filter((material) => material !== Material.Ember)
        .map((material) => ({ item: material, count: back[material] ?? 0 }));
    const embers = readEmbersBack(order);
    stacks.push({ item: Material.Ember, count: embers.carried });
    if (order.traded) stacks.push({ item: order.traded, count: 1 });
    if (!giveWhole(step, character, stacks)) return CancelCraftRefusal.BagFull;
    if (embers.banked > 0) addToPurse(step, player, embers.banked);
    const orders = queue.orders.filter((other) => other.id !== id);
    const [head] = orders;
    //  The order behind a cancelled head starts now.
    writeQueue(step, character, {
        orders:
            at === 0 && head
                ? [
                      { ...head, startedAtSeconds: readUnixSeconds(step) },
                      ...orders.slice(1),
                  ]
                : orders,
        nextId: queue.nextId,
        isWaiting: at === 0 ? false : queue.isWaiting,
    });
    return null;
}

/** Takes every order off `character`'s queue and gives back what each had
 *  not made, as a cancel of each would: the embers the bag paid, materials
 *  and a refit's gun or tool to the bag, and the rest of the embers to the
 *  purse. Answers what the bag had no room for,
 *  in stacks no larger than a material's, for the caller to lay elsewhere.
 *  A knockout that drops cargo runs it first, so the queue shelters none.
 *  The caller settles the queue to now before, so a batch done by now
 *  lands rather than refunds. */
export function refundCraftQueue(
    step: AuthoritativeStep,
    character: Entity,
    { retainEquipment = false }: { retainEquipment?: boolean } = {},
): ItemStack[] {
    const queue = character.get(CraftQueueTrait);
    const owed = character.get(OwedOrdersTrait)?.orders ?? [];
    if ((!queue || queue.orders.length === 0) && owed.length === 0) return [];
    const player = findCharacterPlayer(step.world, character);
    const left: ItemStack[] = [];
    const retainedEquipment = [
        ...(character.get(OwedEquipmentTrait)?.items ?? []),
    ];
    const giveBack = (item: string, count: number) => {
        let rest = count - addItem(step, character, { item, count });
        const most = readMaterialStack(item);
        for (; rest > 0; rest -= most)
            left.push({ item, count: Math.min(rest, most) });
    };
    const giveBackEquipment = (item: string, preferredSlot = -1) => {
        const before = character.get(InventoryTrait)?.stacks ?? [];
        if (addItem(step, character, { item, count: 1 }) < 1) {
            retainedEquipment.push(item);
            return;
        }
        if (preferredSlot >= 0 && before[preferredSlot] === null) {
            const now = character.get(InventoryTrait)?.stacks ?? [];
            const landed = now.findIndex(
                (stack, at) =>
                    stack?.item === item && before[at]?.item !== item,
            );
            if (landed >= 0 && landed !== preferredSlot)
                moveStack(step, character, {
                    from: landed,
                    to: preferredSlot,
                });
        }
    };
    //  On an owner-only valley respawn, return traded weapons and tools before
    //  materials and retain any that still do not fit so equipment never enters
    //  a ten-minute drop bag. Ordinary knockouts keep their pre-existing order.
    if (retainEquipment) {
        for (const order of queue?.orders ?? [])
            if (order.traded) giveBackEquipment(order.traded, order.slot);
    }
    for (const order of queue?.orders ?? []) {
        const back = multiplyCost(order.cost, order.count);
        for (const material of materials) {
            const count = back[material] ?? 0;
            if (count > 0 && material !== Material.Ember)
                giveBack(material, count);
        }
        const embers = readEmbersBack(order);
        if (embers.carried > 0) giveBack(Material.Ember, embers.carried);
        if (player && embers.banked > 0)
            addToPurse(step, player, embers.banked);
        if (!retainEquipment && order.traded) giveBack(order.traded, 1);
    }
    for (const order of owed) {
        const { stacks, embers } = readRetiredRefund(order);
        const traded =
            retainEquipment &&
            order.traded &&
            readKeptStack({ item: order.traded, count: 1 });
        if (traded) giveBackEquipment(traded.item, order.slot ?? -1);
        for (const { item, count } of stacks) {
            if (count <= 0) continue;
            if (traded && item === traded.item && count === 1) continue;
            giveBack(item, count);
        }
        if (player && embers > 0) addToPurse(step, player, embers);
    }
    writeOwedOrders(step, character, []);
    if (retainEquipment) writeOwedEquipment(step, character, retainedEquipment);
    if (queue)
        writeQueue(step, character, {
            orders: [],
            nextId: queue.nextId,
            isWaiting: false,
        });
    return left;
}

/** Lays one finished batch of `order` in `character`'s bag, a refit in the
 *  slot its gun or tool left. False, giving nothing, where it does not fit
 *  whole. */
function giveBatch(
    step: AuthoritativeStep,
    character: Entity,
    order: CraftOrder,
): boolean {
    if (countItemSpace(character, order.item) < order.made) return false;
    const round = findTierRound(order.item);
    const isFirstOfKind =
        round !== null && countItem(character, order.item) === 0;
    const before = character.get(InventoryTrait)?.stacks ?? [];
    addItem(step, character, { item: order.item, count: order.made });
    //  A refit takes the slot its gun or tool left, on the hotbar or in the
    //  bag, so the key that drew it draws its refit.
    const now = character.get(InventoryTrait)?.stacks ?? [];
    if (order.slot >= 0 && now[order.slot] === null) {
        const landed = now.findIndex(
            (stack, at) =>
                stack?.item === order.item && before[at]?.item !== order.item,
        );
        if (landed >= 0 && landed !== order.slot)
            moveStack(step, character, { from: landed, to: order.slot });
    }
    //  The first craft of a round's kind chooses it for its family's next
    //  reload: a craft into a bag that held none of it.
    if (round && isFirstOfKind)
        selectKind(step, character, round.family, round.kind);
    return true;
}

/** What an order needs for a queue to run it. */
type RunningOrder = Pick<
    CraftOrder,
    "item" | "count" | "made" | "startedAtSeconds"
>;

/** A queue run to a moment: the orders left, whether its head is done and
 *  waits for room, whether anything moved, and what landed. */
interface RunOrdersResult<Order extends RunningOrder> {
    orders: Order[];
    isWaiting: boolean;
    isChanged: boolean;
    landed: { item: BenchItem; made: number }[];
}

/** Runs `queued` to `nowSeconds` in order, each batch done handed to `give`,
 *  each next one begun the second the one before it ended, or now where that
 *  one waited. A batch `give` has no room for, its answer false, waits at
 *  the head. A player's queue and a crafting table's both run so. */
export function runOrders<Order extends RunningOrder>(
    queued: readonly Order[],
    state: { isWaiting: boolean; nowSeconds: number },
    give: (order: Order) => boolean,
): RunOrdersResult<Order> {
    const orders = queued.map((order) => ({ ...order }));
    let { isWaiting } = state;
    let isChanged = false;
    const landed: RunOrdersResult<Order>["landed"] = [];
    for (;;) {
        const head = orders[0];
        if (!head) break;
        const endsAt = head.startedAtSeconds + craftSeconds[head.item];
        if (endsAt > state.nowSeconds) break;
        if (!give(head)) {
            if (!isWaiting) isChanged = true;
            isWaiting = true;
            break;
        }
        isChanged = true;
        const same = landed.find(({ item }) => item === head.item);
        if (same) same.made += head.made;
        else landed.push({ item: head.item, made: head.made });
        const next = isWaiting ? state.nowSeconds : endsAt;
        isWaiting = false;
        head.count -= 1;
        head.startedAtSeconds = next;
        if (head.count > 0) continue;
        orders.shift();
        if (orders[0]) orders[0].startedAtSeconds = next;
    }
    return { orders, isWaiting, isChanged, landed };
}

/** Gives every batch of `character`'s queue done by `nowSeconds`, in order,
 *  each next batch begun the second the one before it ended, or the second
 *  a waiting one landed. A batch the bag has no room for waits at the
 *  head. */
export function settleCraftQueue(
    step: AuthoritativeStep,
    character: Entity,
    nowSeconds: number,
) {
    const queue = character.get(CraftQueueTrait);
    const first = queue?.orders[0];
    if (!queue || !first) return;
    //  Most steps find the head still running, or still without room:
    //  those copy nothing.
    if (first.startedAtSeconds + craftSeconds[first.item] > nowSeconds) return;
    if (queue.isWaiting && countItemSpace(character, first.item) < first.made)
        return;
    const { orders, isWaiting, isChanged, landed } = runOrders(
        queue.orders,
        { isWaiting: queue.isWaiting, nowSeconds },
        (order) => giveBatch(step, character, order),
    );
    if (isChanged)
        writeQueue(step, character, {
            orders,
            nextId: queue.nextId,
            isWaiting,
            ...(landed.length > 0 && {
                landings: (queue.landings ?? 0) + 1,
                lastLanded: landed,
            }),
        });
}

const queues = createQuery(CraftQueueTrait);
//  Scratch, filled each step.
const settling: Entity[] = [];
const pushQueue = (_traits: unknown, character: Entity) => {
    settling.push(character);
};

const owing = createQuery(OwedOrdersTrait);
const owingEquipment = createQuery(OwedEquipmentTrait);
//  Scratch, filled each second.
const paying: Entity[] = [];
const pushOwing = (_traits: unknown, character: Entity) => {
    paying.push(character);
};
const payingEquipment: Entity[] = [];
const pushOwingEquipment = (_traits: unknown, character: Entity) => {
    payingEquipment.push(character);
};

/** Seconds between two tries to give back what a record's retired orders
 *  are owed. */
const owedSeconds = 1;

/** The room's step: settles every character's queue to now, and each
 *  second gives back what a retired order or retained refit equipment is
 *  owed where it now fits. */
export function runCraftQueues(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, queues, pushQueue);
    const now = readUnixSeconds(step);
    for (const character of settling)
        if (findCharacterPlayer(step.world, character) !== null)
            settleCraftQueue(step, character, now);
    if (!isEvery(step, owedSeconds)) return;
    paying.length = 0;
    readEach(step.world, owing, pushOwing);
    for (const character of paying) {
        const player = findCharacterPlayer(step.world, character);
        const orders = character.get(OwedOrdersTrait)?.orders ?? [];
        //  Once the bag is in the units, so its once-only scaling never
        //  multiplies a refund the orders' own step already scaled.
        if (player && isBagInUnits(player))
            writeOwedOrders(
                step,
                character,
                refundRetiredOrders(step, character, player, orders),
            );
    }
    payingEquipment.length = 0;
    readEach(step.world, owingEquipment, pushOwingEquipment);
    for (const character of payingEquipment) {
        const items = character.get(OwedEquipmentTrait)?.items ?? [];
        writeOwedEquipment(
            step,
            character,
            refundOwedEquipment(step, character, items),
        );
    }
}

//  A record may keep an order of a retired item, which the restore gives
//  back as a cancel would.
const retiredOrderItems = retiredItemNames as [string, ...string[]];

const savedOrder = z.object({
    id: z.int().check(z.positive()),
    item: z.union([z.enum(BenchItem), z.enum(retiredOrderItems)]),
    count: z.int().check(z.positive()),
    made: z.int().check(z.positive()),
    cost: z.partialRecord(z.enum(Material), z.int().check(z.nonnegative())),
    //  An order saved before the bag could pay embers paid them all from
    //  the purse.
    carried: z.optional(z.int().check(z.nonnegative())),
    traded: z.optional(z.string()),
    slot: z.optional(z.int()),
    startedAtSeconds: z.number(),
});

type SavedOrder = z.infer<typeof savedOrder>;

/** What each order of a retired item `character` is owed took, per batch. */
export const readOwedCosts = (character: Entity): readonly Materials[] =>
    (character.get(OwedOrdersTrait)?.orders ?? []).map(({ cost }) => cost);

/** Writes `orders` as what `character` is owed, taking the trait off
 *  where none are left. */
function writeOwedOrders(
    writer: Authority | JoinStep,
    character: Entity,
    orders: readonly SavedOrder[],
) {
    if (orders.length > 0)
        addOrSetTrait(writer, character, OwedOrdersTrait, { orders });
    else if (character.has(OwedOrdersTrait))
        removeTrait(writer, character, OwedOrdersTrait);
}

/** Writes `items` as the refit equipment still owed to `character`,
 *  taking the trait off once every piece has landed in the bag. */
function writeOwedEquipment(
    writer: Authority | JoinStep,
    character: Entity,
    items: readonly string[],
) {
    if (items.length > 0)
        addOrSetTrait(writer, character, OwedEquipmentTrait, { items });
    else if (character.has(OwedEquipmentTrait))
        removeTrait(writer, character, OwedEquipmentTrait);
}

/** Attempts to place each retained equipment item into `character`'s bag,
 *  returning the items that still do not fit. */
function refundOwedEquipment(
    writer: Authority | JoinStep,
    character: Entity,
    items: readonly string[],
): string[] {
    const remaining: string[] = [];
    for (const rawItem of items) {
        const kept = readKeptStack({ item: rawItem, count: 1 });
        if (!kept) continue;
        if (addItem(writer, character, kept) < 1) remaining.push(kept.item);
    }
    return remaining;
}

/** Every item a bench makes, by the id a saved order keeps. */
const benchItems: ReadonlySet<string> = new Set(Object.values(BenchItem));

/** Whether a kept `order` names an item the bench still makes. */
export const isBenchOrder = <Order extends { item: string }>(
    order: Order,
): order is Order & { item: BenchItem } => benchItems.has(order.item);

/** What a retired `order` gives back for the batches it had not made, as
 *  a cancel does: its materials, the embers the bag paid and the gun or
 *  tool it traded, as that item stands now, to the bag, and the rest of
 *  its embers to the purse. */
export function readRetiredRefund(
    order: Pick<SavedOrder, "cost" | "count" | "carried" | "traded">,
) {
    const back = multiplyCost(order.cost, order.count);
    const embers = readEmbersBack({ ...order, carried: order.carried ?? 0 });
    const stacks: { item: string; count: number }[] = materials
        .filter((material) => material !== Material.Ember)
        .map((material) => ({ item: material, count: back[material] ?? 0 }));
    stacks.push({ item: Material.Ember, count: embers.carried });
    const traded =
        order.traded && readKeptStack({ item: order.traded, count: 1 });
    if (traded) stacks.push(traded);
    return { stacks, embers: embers.banked };
}

/** The embers the bag paid of what each order a retired item kept is owed,
 *  which a knockout drops as cargo. */
export const readOwedCarried = (character: Entity): number =>
    (character.get(OwedOrdersTrait)?.orders ?? []).reduce(
        (sum, order) =>
            sum +
            readEmbersBack({ ...order, carried: order.carried ?? 0 }).carried,
        0,
    );

/** Gives back what each of `orders` took, whole or not at all as a cancel
 *  does, and answers those still owed: the bag had no room for all of it,
 *  or no player holds a purse for its embers yet. A record kept them
 *  before their item retired. */
function refundRetiredOrders(
    writer: Authority | JoinStep,
    character: Entity,
    player: Entity | null,
    orders: readonly SavedOrder[],
): SavedOrder[] {
    return orders.filter((order) => {
        const { stacks, embers } = readRetiredRefund(order);
        if (embers > 0 && !player) return true;
        if (!giveWhole(writer, character, stacks)) return true;
        if (player && embers > 0) addToPurse(writer, player, embers);
        return false;
    });
}

/** The queue in the record that keeps the bag, on the same entity, so a
 *  checkpoint keeps the inputs it took and the bag at one tick, as the
 *  magazine's save keeps the rounds a load took. An emptied queue keeps
 *  its next id alone, and a character that never queued an empty record.
 *  The `lanterns()` plugin lists it. */
export const craftQueueSave = defineSave({
    scopes: ["entity", "player"],
    requires: [inventory.saves.bag],
    version: 2,
    migrations: {
        //  Version 1 kept each order's cost per batch before its materials
        //  took their units.
        2: ({
            orders,
            ...fields
        }: {
            orders?: { cost: Record<string, number> }[];
        }) => ({
            ...fields,
            ...(orders && {
                orders: orders.map((order) => ({
                    ...order,
                    cost: scaleStoredAmounts(order.cost),
                })),
            }),
        }),
    },
    schema: z.object({
        orders: z.optional(z.array(savedOrder)),
        owedEquipment: z.optional(z.array(z.string())),
        nextId: z.optional(z.int().check(z.positive())),
        isWaiting: z.optional(z.boolean()),
    }),
    read: ({ target }) => {
        const queue = target.get(CraftQueueTrait);
        const owed = target.get(OwedOrdersTrait)?.orders ?? [];
        const owedEquipment = target.get(OwedEquipmentTrait)?.items ?? [];
        if (!queue && owed.length === 0 && owedEquipment.length === 0)
            return {};
        if (
            (!queue || queue.orders.length === 0) &&
            owed.length === 0 &&
            owedEquipment.length === 0
        )
            return queue ? { nextId: queue.nextId } : {};
        return {
            ...(((queue?.orders.length ?? 0) > 0 || owed.length > 0) && {
                orders: [
                    ...(queue?.orders ?? []).map(
                        ({ traded, slot, carried, ...order }) => ({
                            ...order,
                            cost: { ...order.cost },
                            ...(carried > 0 && { carried }),
                            ...(traded !== null && { traded }),
                            ...(slot >= 0 && { slot }),
                        }),
                    ),
                    ...owed.map((order) => ({
                        ...order,
                        cost: { ...order.cost },
                    })),
                ],
            }),
            ...(owedEquipment.length > 0 && {
                owedEquipment: [...owedEquipment],
            }),
            ...(queue && { nextId: queue.nextId }),
            ...(queue?.isWaiting && { isWaiting: true }),
        };
    },
    //  Restored whole, the clock running on from each stamp: the room's
    //  next step gives what the time gone made.
    //  A head stamped past the room's clock, from a room whose clock ran
    //  ahead, starts now rather than stalling the queue until a cancel,
    //  and a waiting head's batch stays done. An order of a retired item
    //  is given back, or owed until its refund fits, and the order that
    //  becomes the head starts now.
    restore: ({ target, world, writer }, saved) => {
        const now = readUnixSeconds(world);
        const all = saved.orders ?? [];
        const orders = all.filter(isBenchOrder);
        const player = findCharacterPlayer(world, target);
        const retired = all.filter((order) => !isBenchOrder(order));
        //  A bag not yet in the units waits for its scaling, and the
        //  room's step gives the refund back after it.
        writeOwedOrders(
            writer,
            target,
            isBagInUnits(player)
                ? refundRetiredOrders(writer, target, player, retired)
                : retired,
        );
        const savedEquipment = saved.owedEquipment ?? [];
        writeOwedEquipment(
            writer,
            target,
            refundOwedEquipment(writer, target, savedEquipment),
        );
        const isHeadKept = orders.length > 0 && orders[0] === all[0];
        const isWaiting = isHeadKept && (saved.isWaiting ?? false);
        writeQueue(writer, target, {
            orders: orders.map((order, at) => ({
                ...order,
                startedAtSeconds:
                    at === 0 && !isHeadKept
                        ? now
                        : Math.min(
                              order.startedAtSeconds,
                              now -
                                  (at === 0 && isWaiting
                                      ? craftSeconds[order.item]
                                      : 0),
                          ),
                cost: { ...order.cost },
                carried: order.carried ?? 0,
                traded: order.traded
                    ? (replacedItems[order.traded] ?? order.traded)
                    : null,
                slot: order.slot ?? -1,
            })),
            nextId: saved.nextId ?? 1,
            isWaiting,
        });
    },
});
