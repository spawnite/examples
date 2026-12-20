import {
    addOrSetTrait,
    addTrait,
    createQuery,
    editList,
    findCharacter,
    readEach,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    removeTrait,
    setTrait,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addStorage,
    countItem,
    findItem,
    removeItem,
    StorageSessionTrait,
    StorageTrait,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { takeMaterials, type EmbersPaid } from "../gathering/materials";
import { addToPurse } from "../gathering/purse";
import { findPlayerGroup } from "../group/group";
import { readLanternLights, type LanternLight } from "../lantern/lantern";
import { Material, readMaterialStack } from "../gathering/resources";
import {
    CancelCraftRefusal,
    craftSeconds,
    giveWhole,
    isBenchOrder,
    multiplyCost,
    readRetiredRefund,
    runOrders,
    type AddCraftOrderOptions,
} from "../lantern/craftQueue";
import { payBack } from "../night/settlement";
import { isSameStacks, needsOpenRule } from "../inventory/storageMirror";
import { findTierRound } from "../weapons/arms";
import { selectKind } from "../weapons/rules";
import { canOpenHomeStorage, homeStorageReach } from "./chest";
import { findLightHolding, readPlacedFromEntity } from "./rules";
import { findOpenTable } from "./tables";
import {
    HomeGoneTrait,
    HomeLoadedTrait,
    TableCraftsTrait,
    TableRecordTrait,
    TableWorkTrait,
    type KeptTableOrder,
    type TableOrder,
} from "./traits";

//  What a crafting table makes and keeps. An order that needs the table is
//  paid for at it, runs at it with nobody near, and lands in its READY
//  slots, where any member of the home takes it, as a kiln's charcoal
//  waits in its OUTPUT. The clock is the Unix second, as the kiln's, so
//  the table works on through a closed room and a restart. A batch READY
//  has no room for waits at the head. What is made anywhere never comes
//  here: it runs on the player's own queue, `lantern/craftQueue.ts`.
//
//  `TableRecordTrait` is what the world keeps, the room's alone.
//  `TableWorkTrait` is what every page reads, written from it.

/** Stacks a table keeps ready. */
export const readySlots = 5;

/** A table's record, as the world keeps it. */
export interface TableRecord {
    stacks: readonly (ItemStack | null)[];
    orders: readonly KeptTableOrder[];
    nextId: number;
    heldAtSeconds: number;
}

const emptyRecord: TableRecord = {
    stacks: [],
    orders: [],
    nextId: 1,
    heldAtSeconds: 0,
};

/** The most of `item` one slot holds. */
const readMost = (item: string) =>
    findItem(item)?.maxStack ?? readMaterialStack(item);

/** Lays `count` of `item` in the first `slots` slots of `stacks`, onto its
 *  own stacks first, then into empty ones. False, laying nothing, where it
 *  does not fit whole. */
function layReady(
    stacks: (ItemStack | null)[],
    { item, count }: ItemStack,
    slots = readySlots,
): boolean {
    const most = findItem(item)?.maxStack ?? 1;
    const laid = Array.from({ length: slots }, (_, at) => stacks[at] ?? null);
    let left = count;
    for (const isEmptyPass of [false, true])
        for (let at = 0; at < slots && left > 0; at++) {
            const held = laid[at];
            if (isEmptyPass ? held !== null : held?.item !== item) continue;
            const added = Math.min(most - (held?.count ?? 0), left);
            if (added <= 0) continue;
            laid[at] = { item, count: (held?.count ?? 0) + added };
            left -= added;
        }
    if (left > 0) return false;
    for (let at = 0; at < slots; at++) stacks[at] = laid[at];
    return true;
}

/** Lays `count` of `item` past the end of `stacks`, so nothing is lost. */
function layPastEnd(stacks: (ItemStack | null)[], { item, count }: ItemStack) {
    const most = readMost(item);
    for (let left = count; left > 0; left -= most)
        stacks.push({ item, count: Math.min(left, most) });
}

/** A table's record run to `nowSeconds`: each batch done in READY, and
 *  whether the head waits for room there. An order whose item the bench no
 *  longer makes is left where it is, for its refund. */
function runTable(record: TableRecord, isWaiting: boolean, nowSeconds: number) {
    const stacks = [...record.stacks];
    //  The order behind one whose item is gone starts now.
    const made = record.orders
        .filter(isBenchOrder)
        .map((order, at) =>
            at === 0 && order.startedAtSeconds === 0
                ? { ...order, startedAtSeconds: nowSeconds }
                : order,
        );
    const run = runOrders(made, { isWaiting, nowSeconds }, (order) =>
        layReady(stacks, { item: order.item, count: order.made }),
    );
    return { ...run, stacks };
}

/** Embers owed to an account. */
export interface EmbersOwed {
    account: string;
    embers: number;
}

/** The stacks `order` gives back for the batches it had not made, its
 *  embers left out: its materials and a refit's gun or tool. */
const readOrderRefund = (order: KeptTableOrder) =>
    readRetiredRefund({
        ...order,
        traded: order.traded ?? undefined,
    }).stacks.filter((stack) => stack.item !== Material.Ember);

/** What `orders` give back for the batches they had not made: their
 *  materials and a refit's gun or tool among `stacks`, but for an order
 *  `isGiven` hands its placer, and their embers owed to whoever placed
 *  each. */
function refundOrders(
    stacks: (ItemStack | null)[],
    orders: readonly KeptTableOrder[],
    isGiven: (order: KeptTableOrder) => boolean = () => false,
): EmbersOwed[] {
    const owed: EmbersOwed[] = [];
    for (const order of orders) {
        if (!isGiven(order))
            for (const stack of readOrderRefund(order))
                layPastEnd(stacks, stack);
        const embers = multiplyCost(order.cost, order.count)[Material.Ember];
        if (embers) owed.push({ account: order.placedBy, embers });
    }
    return owed;
}

/** Gives `order`'s refund to whoever placed it, where that player is in
 *  the room and the bag holds it whole. Answers whether it did. */
function giveToPlacer(step: AuthoritativeStep, order: KeptTableOrder) {
    const player = readPlayers(step.world).find(
        (each) => readPlayerId(each) === order.placedBy,
    );
    const character = player && findCharacter(step.world, player);
    return !!character && giveWhole(step, character, readOrderRefund(order));
}

/** What a table's `record` holds as its home packs at `nowSeconds`: what it
 *  has made by then and the inputs of what it has not, with the embers owed
 *  to whoever placed each order. Sleeping and standing tables read alike. */
export function readPackedTable(
    record: TableRecord,
    nowSeconds: number,
): { stacks: (ItemStack | null)[]; owed: EmbersOwed[] } {
    const until =
        record.heldAtSeconds > 0
            ? Math.min(nowSeconds, record.heldAtSeconds)
            : nowSeconds;
    const { stacks, orders } = runTable(record, false, until);
    const owed = refundOrders(stacks, [
        ...orders,
        ...record.orders.filter((order) => !isBenchOrder(order)),
    ]);
    return { stacks, owed };
}

/** Pays each of `owed` its embers, kept for a player who is away. */
export function payTableEmbers(
    step: AuthoritativeStep,
    owed: readonly EmbersOwed[],
) {
    for (const { account, embers } of owed)
        payBack(step, account, { [Material.Ember]: embers });
}

/** `table`'s record with the stacks its storage holds now. */
export function readTableRecord(table: Entity): TableRecord {
    const record = table.get(TableRecordTrait) ?? emptyRecord;
    return {
        ...record,
        stacks: table.get(StorageTrait)?.stacks ?? record.stacks,
    };
}

/** Whether `record` keeps anything: a stack, or an order under way. */
export const isTableLoaded = ({ stacks, orders }: Partial<TableRecord>) =>
    (orders?.length ?? 0) > 0 ||
    (stacks?.some((stack) => stack !== null) ?? false);

/** Whether `a` and `b` read the same on a page. */
const isSameWork = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);

/** Writes `record` on `table`, its storage and what every page reads of it
 *  alike, each only where it changed. */
function writeTable(
    writer: Authority,
    table: Entity,
    record: TableRecord,
    isWaiting: boolean,
) {
    const stacks = [...record.stacks];
    setTrait(writer, table, TableRecordTrait, {
        stacks,
        orders: record.orders.map((order) => ({
            ...order,
            cost: { ...order.cost },
        })),
        nextId: record.nextId,
        heldAtSeconds: record.heldAtSeconds,
    });
    const storage = table.get(StorageTrait);
    if (storage) {
        const slots = [...stacks];
        while (slots.length < storage.slots) slots.push(null);
        if (!isSameStacks(slots, storage.stacks))
            editList(writer, table, StorageTrait.fields.stacks).copyFrom(slots);
    }
    const counts = new Map<string, number>();
    for (const stack of stacks)
        if (stack)
            counts.set(stack.item, (counts.get(stack.item) ?? 0) + stack.count);
    const orders: TableOrder[] = record.orders
        .filter(isBenchOrder)
        .map(({ id, item, count, made, placedBy, startedAtSeconds }) => ({
            id,
            item,
            count,
            made,
            placedBy,
            startedAtSeconds,
        }));
    const work = {
        orders,
        isWaiting: isWaiting && orders.length > 0,
        ready: [...counts].map(([item, count]) => ({ item, count })),
    };
    if (!isSameWork(table.get(TableWorkTrait), work))
        setTrait(writer, table, TableWorkTrait, work);
}

/** Lays a kept record back on `table`, as the world save's restore does.
 *  A head stamped past `nowSeconds`, from a room whose clock ran ahead,
 *  starts now rather than stalling the table, as the player's own queue
 *  restores one. */
export function restoreTable(
    writer: Authority,
    table: Entity,
    stacks: readonly (ItemStack | null)[],
    nowSeconds: number,
) {
    const record = table.get(TableRecordTrait);
    if (!record) return;
    const [head, ...rest] = record.orders;
    const orders =
        head && head.startedAtSeconds > nowSeconds
            ? [{ ...head, startedAtSeconds: nowSeconds }, ...rest]
            : record.orders;
    writeTable(writer, table, { ...record, stacks, orders }, false);
}

/** Holds `table`'s work from `nowSeconds`, as a night's sweep takes it. */
export function holdTable(
    writer: Authority,
    table: Entity,
    nowSeconds: number,
) {
    const record = table.get(TableRecordTrait);
    if (!record || record.heldAtSeconds > 0 || record.orders.length === 0)
        return;
    writeTable(
        writer,
        table,
        { ...readTableRecord(table), heldAtSeconds: nowSeconds },
        table.get(TableWorkTrait)?.isWaiting ?? false,
    );
}

/** `table`'s record with its hold ended at `nowSeconds`, the head's batch
 *  with as long left as when the sweep took it. */
function resumeTable(record: TableRecord, nowSeconds: number): TableRecord {
    const held = Math.max(nowSeconds - record.heldAtSeconds, 0);
    const [head, ...rest] = record.orders;
    return {
        ...record,
        heldAtSeconds: 0,
        orders: head
            ? [
                  { ...head, startedAtSeconds: head.startedAtSeconds + held },
                  ...rest,
              ]
            : [],
    };
}

/** Lays each batch `table` has made by `nowSeconds` in READY, gives back an
 *  order whose item the bench no longer makes, and writes what changed. */
export function settleTable(
    step: AuthoritativeStep,
    table: Entity,
    nowSeconds: number,
) {
    const kept = table.get(TableRecordTrait);
    if (!kept || table.has(HomeGoneTrait)) return;
    let record = readTableRecord(table);
    let isChanged = !isSameStacks(kept.stacks, record.stacks);
    if (record.heldAtSeconds > 0) {
        record = resumeTable(record, nowSeconds);
        isChanged = true;
    }
    //  Most steps find nothing to make, or the head still running: those
    //  copy nothing.
    const [head] = record.orders;
    const isDone =
        !!head &&
        (!isBenchOrder(head) ||
            head.startedAtSeconds + craftSeconds[head.item] <= nowSeconds);
    if (!isChanged && !isDone) return;
    const gone = record.orders.filter((order) => !isBenchOrder(order));
    const wasWaiting = table.get(TableWorkTrait)?.isWaiting ?? false;
    const run = runTable(record, wasWaiting, nowSeconds);
    if (!isChanged && !run.isChanged && gone.length === 0) return;
    //  An order whose item the bench no longer makes goes back to whoever
    //  placed it, where that player is in the room and the bag holds it
    //  whole, else into READY.
    if (gone.length > 0)
        payTableEmbers(
            step,
            refundOrders(run.stacks, gone, (order) =>
                giveToPlacer(step, order),
            ),
        );
    writeTable(
        step,
        table,
        { ...record, stacks: run.stacks, orders: run.orders },
        run.isWaiting,
    );
}

/** Empties `table`: what it has made by `nowSeconds` and the inputs of
 *  what it has not go among its stacks, and the embers to whoever placed
 *  each order. What a room's own removal and a pack run before the piece
 *  goes. */
export function emptyTableOrders(
    step: AuthoritativeStep,
    table: Entity,
    nowSeconds: number,
) {
    if (!table.has(TableRecordTrait)) return;
    const record = readTableRecord(table);
    if (record.orders.length === 0) return;
    const { stacks, owed } = readPackedTable(record, nowSeconds);
    payTableEmbers(step, owed);
    writeTable(
        step,
        table,
        { ...record, stacks, orders: [], heldAtSeconds: 0 },
        false,
    );
}

/** Takes every stack and order off `table`, once a pack or a sleeping
 *  home's record holds them, so a destroy drops none as loot. */
export function clearTable(writer: Authority, table: Entity) {
    const record = table.get(TableRecordTrait);
    if (!record) return;
    const held = table.get(StorageTrait)?.stacks ?? [];
    writeTable(
        writer,
        table,
        { ...record, stacks: held.map(() => null), orders: [] },
        false,
    );
}

/** Takes `count` batches' inputs from `player`, a refit's gun or tool
 *  among them, and adds the order behind `table`'s, its head starting now
 *  where none ran. Answers where its embers came from, or false, taking
 *  nothing, where the player holds too little. The caller checks the
 *  table, the level and the queue's length first. */
export function addTableOrder(
    step: AuthoritativeStep,
    player: PlayerEntity,
    table: Entity,
    { item, count, made, cost, trades }: AddCraftOrderOptions,
): EmbersPaid | false {
    const character = findCharacter(step.world, player);
    if (!character || !table.has(TableRecordTrait)) return false;
    if (trades && countItem(character, trades) < 1) return false;
    const paid = takeMaterials(step, player, multiplyCost(cost, count));
    if (!paid) return false;
    if (trades) removeItem(step, character, { item: trades, count: 1 });
    const now = readUnixSeconds(step);
    settleTable(step, table, now);
    const record = readTableRecord(table);
    const isFirst = record.orders.length === 0;
    writeTable(
        step,
        table,
        {
            ...record,
            orders: [
                ...record.orders,
                {
                    id: record.nextId,
                    item,
                    count,
                    made,
                    placedBy: readPlayerId(player),
                    startedAtSeconds: isFirst ? now : 0,
                    cost: { ...cost },
                    carried: paid.carried,
                    traded: trades ?? null,
                },
            ],
            nextId: record.nextId + 1,
        },
        !isFirst && (table.get(TableWorkTrait)?.isWaiting ?? false),
    );
    showPlayerTableCrafts(step, player);
    return paid;
}

/** Takes order `id` off the table `player` has open and gives back the
 *  inputs of every batch it had not made, as a cancel of the player's own
 *  queue does. Only whoever placed it cancels it. Answers the refusal, or
 *  null. */
export function cancelTableOrder(
    step: AuthoritativeStep,
    player: PlayerEntity,
    id: number,
): CancelCraftRefusal | null {
    const character = findCharacter(step.world, player);
    const table = findOpenTable(character);
    if (!character || !table) return CancelCraftRefusal.NoOrder;
    const now = readUnixSeconds(step);
    settleTable(step, table, now);
    const record = readTableRecord(table);
    const at = record.orders.findIndex((order) => order.id === id);
    const order = record.orders[at];
    if (!order) return CancelCraftRefusal.NoOrder;
    if (order.placedBy !== readPlayerId(player))
        return CancelCraftRefusal.NotYours;
    const back = readRetiredRefund({
        ...order,
        traded: order.traded ?? undefined,
    });
    if (!giveWhole(step, character, back.stacks))
        return CancelCraftRefusal.BagFull;
    if (back.embers > 0) addToPurse(step, player, back.embers);
    const left = record.orders.filter((other) => other.id !== id);
    const [head, ...rest] = left;
    //  The order behind a cancelled head starts now.
    writeTable(
        step,
        table,
        {
            ...record,
            orders:
                at === 0 && head
                    ? [{ ...head, startedAtSeconds: now }, ...rest]
                    : left,
        },
        at === 0 ? false : (table.get(TableWorkTrait)?.isWaiting ?? false),
    );
    showPlayerTableCrafts(step, player);
    return null;
}

const tables = createQuery(TableRecordTrait);
const sessions = createQuery(StorageSessionTrait);

//  Scratch, written in place each step, and the one callback that fills it.
const settling: Entity[] = [];
const pushTable = (_traits: unknown, table: Entity) => {
    settling.push(table);
};

//  The characters with a table open whose bag held none of a round waiting
//  there, before the step's moves. Scratch, written again each step.
const reaching: { character: Entity; round: string }[] = [];

/** Gives `table` its READY slots, which any member of its home takes from
 *  and none puts in, and marks the rule given on this world. */
function addTableStorage(step: AuthoritativeStep, table: Entity) {
    addStorage(step, table, readySlots, {
        reach: homeStorageReach,
        canOpen: canOpenHomeStorage,
        displayName: "Crafting table",
        takeOnly: true,
    });
    needsOpenRule(step.world, table);
}

/** Gives each table a checkpoint brought back its group's rule again, and
 *  notes whose bag holds none of the rounds it reaches for. Runs before the
 *  storage commands, which read the rule. */
export function readyTables(step: AuthoritativeStep) {
    settling.length = 0;
    readEach(step.world, tables, pushTable);
    for (const table of settling)
        if (table.has(StorageTrait) && needsOpenRule(step.world, table))
            addTableStorage(step, table);
    reaching.length = 0;
    readEach(step.world, sessions, (_traits, character) => {
        const table = findOpenTable(character);
        for (const { item } of table?.get(TableWorkTrait)?.ready ?? [])
            if (findTierRound(item) && countItem(character, item) === 0)
                reaching.push({ character, round: item });
    });
}

/** The first rounds of a kind a player takes off the table choose that kind
 *  for its family's next reload, as a first craft into the bag does. */
function chooseTakenRounds(step: AuthoritativeStep) {
    for (const { character, round } of reaching) {
        const tier = findTierRound(round);
        if (tier && character.isAlive() && countItem(character, round) > 0)
            selectKind(step, character, tier.family, tier.kind);
    }
    reaching.length = 0;
}

/** Gives each table its READY slots, lays what it has made there by the
 *  clock, and keeps the copy of them the world's record reads. Runs after
 *  the storage commands, so the copy holds this step's takes. */
export function settleTables(step: AuthoritativeStep) {
    chooseTakenRounds(step);
    settling.length = 0;
    readEach(step.world, tables, pushTable);
    if (settling.length === 0) return;
    const now = readUnixSeconds(step);
    for (const table of settling) {
        if (!table.has(StorageTrait)) {
            const record = table.get(TableRecordTrait) ?? emptyRecord;
            addTableStorage(step, table);
            writeTable(
                step,
                table,
                record,
                table.get(TableWorkTrait)?.isWaiting ?? false,
            );
        }
        settleTable(step, table, now);
        const isLoaded = isTableLoaded(readTableRecord(table));
        if (isLoaded && !table.has(HomeLoadedTrait))
            addTrait(step, table, HomeLoadedTrait);
        else if (!isLoaded && table.has(HomeLoadedTrait))
            removeTrait(step, table, HomeLoadedTrait);
    }
}

/** What a group's tables hold for its members' cards: every order, with
 *  who placed it, and what stands ready. */
interface GroupCrafts {
    orders: KeptTableOrder[];
    ready: { item: string; count: number }[];
}

/** Adds `table`'s orders and ready stacks to its group's in `byGroup`,
 *  where it stands on a group's land, `lights` read once for many. */
function addGroupCrafts(
    table: Entity,
    byGroup: Map<Entity, GroupCrafts>,
    lights: LanternLight[],
) {
    const work = table.get(TableWorkTrait);
    if (!work || (work.orders.length === 0 && work.ready.length === 0)) return;
    const placed = readPlacedFromEntity(table);
    const group = placed && findLightHolding(lights, placed)?.group;
    if (!group) return;
    const crafts = byGroup.get(group) ?? { orders: [], ready: [] };
    crafts.orders.push(...(table.get(TableRecordTrait)?.orders ?? []));
    crafts.ready.push(...work.ready);
    byGroup.set(group, crafts);
}

/** Writes `player`'s `TableCraftsTrait` where it changed, from its group's
 *  crafts in `byGroup`. */
function writePlayerCrafts(
    step: AuthoritativeStep,
    player: PlayerEntity,
    byGroup: ReadonlyMap<Entity, GroupCrafts>,
) {
    const shown = player.get(TableCraftsTrait);
    if (byGroup.size === 0 && !shown) return;
    const id = readPlayerId(player);
    const group = findPlayerGroup(step.world, id);
    const crafts = group ? byGroup.get(group) : undefined;
    const next = {
        orders: (crafts?.orders ?? [])
            .filter(({ placedBy }) => placedBy === id)
            .map(({ item, count, made, cost }) => ({
                item,
                count,
                made,
                cost: { ...cost },
            })),
        ready: crafts?.ready ?? [],
    };
    if (!isSameWork(shown ?? { orders: [], ready: [] }, next))
        addOrSetTrait(step, player, TableCraftsTrait, next);
}

/** Writes each seated player's `TableCraftsTrait` where it changed: their
 *  orders at the tables standing on their group's land, and what stands
 *  ready there. Runs at the kilns' iron cadence. */
export function showTableCrafts(step: AuthoritativeStep) {
    const world = step.world;
    const byGroup = new Map<Entity, GroupCrafts>();
    let lights: LanternLight[] | undefined;
    settling.length = 0;
    readEach(world, tables, pushTable);
    for (const table of settling) {
        lights ??= readLanternLights(world);
        addGroupCrafts(table, byGroup, lights);
    }
    for (const player of readPlayers(world))
        writePlayerCrafts(step, player, byGroup);
}

/** Writes the one `TableCraftsTrait` of `player`, who placed or cancelled
 *  an order this step, so the first hour's card counts it in the step its
 *  cost moves, not at the next scan. */
function showPlayerTableCrafts(step: AuthoritativeStep, player: PlayerEntity) {
    const byGroup = new Map<Entity, GroupCrafts>();
    const lights = readLanternLights(step.world);
    readEach(step.world, tables, (_traits, table) =>
        addGroupCrafts(table, byGroup, lights),
    );
    writePlayerCrafts(step, player, byGroup);
}
