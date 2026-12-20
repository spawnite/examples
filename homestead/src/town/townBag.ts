import {
    addOrSetTrait,
    createQuery,
    defineKeyedSave,
    defineTrait,
    Reach,
    readEach,
    readTrait,
    type DeepReadonly,
    type World,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { FarmItem, isFarmItem, itemMaxStack } from "../farm/items";
import { TradeRefusal, type TradeGood, type TradeStock } from "./trade";

//  The goods and coins a player carries in the town, kept in a keyed save
//  under the player's account that only the town's rooms hold, so what it
//  holds is the room's word and a trade moves goods between two bags in
//  one checkpoint, as the town bag design says. The farm's own bag stays
//  the page's.

/** One slot of the town bag: a good, by its name, and how many. A good
 *  the game no longer knows keeps its slot and trades nowhere. */
export interface TownBagSlot {
    item: string;
    count: number;
}

/** What a town bag holds, as its record keeps it. */
export interface TownBagRecord {
    slots: TownBagSlot[];
    coins: number;
    /** Goods on their way home, one count per good, which nothing
     *  trades: what the door to town did not take, what the player sends
     *  home, and a trip home that came back. */
    returning: TownBagSlot[];
    /** The coins on their way home with `returning`. */
    returningCoins: number;
    /** The trips home the bag sent, which names the next one's id. */
    homeBatches: number;
}

/** The goods that travel between the farm and the town: every good but
 *  tree seeds, which never leave a farm. */
export const travellingGoods = Object.values(FarmItem).filter(
    (item): item is Exclude<FarmItem, FarmItem.TreeSeed> =>
        item !== FarmItem.TreeSeed,
);

/** A good that travels between the farm and the town. */
export type TravellingGood = (typeof travellingGoods)[number];

/** Whether `item` is a good that travels between the farm and the town. */
export const isTravellingGood = (item: string): item is TravellingGood =>
    (travellingGoods as readonly string[]).includes(item);

/** A load between the farm and the town: goods that travel, and coins. */
export interface TravellingLoad {
    goods: { item: TravellingGood; count: number }[];
    coins: number;
}

/** The slots a town bag holds: one for each good, as the farm's bag
 *  holds. */
export const townBagSlots = Object.values(FarmItem).length;

/** The most coins a town bag keeps: the largest whole number its saved
 *  record holds exactly. */
export const townBagMaxCoins = Number.MAX_SAFE_INTEGER;

/** The town bag on its key's own entity, which reaches the player alone,
 *  as the farm's bag does. */
export const TownBagTrait = defineTrait(
    "townBag",
    (): TownBagRecord => copyBag(undefined),
    { reach: Reach.Owner },
);

/** Where a player's town bag stands in this town. */
export enum TownBagStatus {
    /** The town asked for it, or waits to ask again. */
    Opening = "opening",
    /** The town holds it: the player trades from it. */
    Open = "open",
    /** It did not open, and asking again is no use. */
    Closed = "closed",
    /** The player has not signed in, so the town opens none: a guest does
     *  not trade. */
    Guest = "guest",
}

/** On a player in the town: where the player's town bag stands, and the
 *  game second the town asks for it again, or null. It reaches the
 *  player's own page alone, since whether a player signed in is not the
 *  others' to read. */
export const TownBagStatusTrait = defineTrait(
    "townBagStatus",
    {
        status: TownBagStatus.Opening,
        retryAtSeconds: null as number | null,
    },
    { reach: Reach.Owner },
);

/** On a player in the town: whether the player can take a trade now, which
 *  every page reads, so none offers a Trade button to a player who cannot.
 *  It says nothing of why: a guest, a bag still opening and one that did
 *  not open all read false. */
export const TownTraderTrait = defineTrait(
    "townTrader",
    { canTrade: false },
    { reach: Reach.Everyone },
);

const slotSchema = z.object({
    item: z.string().check(z.minLength(1), z.maxLength(64)),
    count: z.int().check(z.gte(1), z.lte(itemMaxStack)),
});

/** A good on its way home: one count per good, which may pass a stack. */
const returningSchema = z.object({
    item: z.string().check(z.minLength(1), z.maxLength(64)),
    count: z.int().check(z.gte(1), z.lte(townBagMaxCoins)),
});

const coinsSchema = z.int().check(z.nonnegative(), z.lte(townBagMaxCoins));

/** The last load the door brought in: its id, what the town took, and
 *  whether some of it went home. */
export interface TownTake {
    id: string;
    taken: TradeStock;
    isPartial: boolean;
}

/** On a town bag's key entity: the last load the door brought in, which
 *  the player's page reads to say what the town took. Kept off the bag's
 *  record: the record keeps what the bag holds, not how it came. */
export const TownTakeTrait = defineTrait(
    "townTake",
    (): TownTake => ({
        id: "",
        taken: { goods: [], coins: 0 },
        isPartial: false,
    }),
    { reach: Reach.Owner },
);

/** The town bag's declaration name, which a key event's handle carries. */
export const townBagName = "town-bag";

/** Each player's town bag: `townBags.for(playerId)`. */
export const townBags = defineKeyedSave({
    name: townBagName,
    parent: "account",
    version: 2,
    schema: z.object({
        slots: z.array(slotSchema).check(z.maxLength(townBagSlots)),
        coins: coinsSchema,
        returning: z.array(returningSchema),
        returningCoins: coinsSchema,
        homeBatches: z.int().check(z.nonnegative()),
    }),
    read: ({ entity }) => copyBag(readTrait(entity, TownBagTrait)),
    restore: ({ writer, entity }, saved) =>
        addOrSetTrait(writer, entity, TownBagTrait, copyBag(saved)),
    migrations: {
        //  Version 1 kept no coins on their way home and counted no trip.
        2: (saved) => ({ ...saved, returningCoins: 0, homeBatches: 0 }),
    },
    //  The player plays in the town that holds the bag, so a second
    //  town's ask waits rather than takes it from under a trade.
    whenUnanswered: "refuse",
    onDepositReceive: {
        "farm-to-town": ({ writer, entity, delivery }) => {
            const { bag, taken, isPartial } = takeLoadIn(
                readTrait(entity, TownBagTrait) ?? copyBag(undefined),
                delivery.payload,
            );
            addOrSetTrait(writer, entity, TownBagTrait, bag);
            addOrSetTrait(writer, entity, TownTakeTrait, {
                id: delivery.id,
                taken,
                isPartial,
            });
            return isPartial ? "partial" : undefined;
        },
    },
    onDepositReturn: {
        "town-to-farm": ({ writer, entity, delivery }) => {
            addOrSetTrait(
                writer,
                entity,
                TownBagTrait,
                holdReturnedGoods(
                    readTrait(entity, TownBagTrait) ?? copyBag(undefined),
                    delivery.payload,
                ),
            );
        },
    },
});

/** `bag` as plain copies, to write again; an empty bag for none. */
export function copyBag(
    bag: DeepReadonly<TownBagRecord> | undefined,
): TownBagRecord {
    return {
        slots: bag?.slots.map((slot) => ({ ...slot })) ?? [],
        coins: bag?.coins ?? 0,
        returning: bag?.returning.map((slot) => ({ ...slot })) ?? [],
        returningCoins: bag?.returningCoins ?? 0,
        homeBatches: bag?.homeBatches ?? 0,
    };
}

const bagEntities = createQuery(TownBagTrait);

/** The local player's own town bag on a page, which reaches its player
 *  alone, as plain copies; null before it opens or for a guest. */
export function readOwnBag(world: World): TownBagRecord | null {
    let found: TownBagRecord | null = null;
    readEach(world, bagEntities, ([bag]) => {
        found = copyBag(bag);
    });
    return found;
}

const takeEntities = createQuery(TownTakeTrait);

/** The last load the door brought into the local player's own town bag on
 *  a page, as a plain copy; null before one came. */
export function readOwnTake(world: World): TownTake | null {
    let found: TownTake | null = null;
    readEach(world, takeEntities, ([take]) => {
        found = {
            id: take.id,
            taken: {
                goods: take.taken.goods.map(({ item, count }) => ({
                    item,
                    count,
                })),
                coins: take.taken.coins,
            },
            isPartial: take.isPartial,
        };
    });
    return found;
}

/** The words for what a bag still has to send home, or null where all
 *  of it left: a large send goes in batches over minutes, so the town
 *  says what waits rather than a player reading coins gone. */
export function readSendingLine(
    bag: DeepReadonly<TownBagRecord>,
): string | null {
    let goods = 0;
    for (const { count } of bag.returning) goods += count;
    const parts = [
        ...(goods > 0 ? [`${goods} ${goods === 1 ? "good" : "goods"}`] : []),
        ...(bag.returningCoins > 0
            ? [`${bag.returningCoins.toLocaleString("en")} coins`]
            : []),
    ];
    return parts.length > 0
        ? `Still sending home: ${parts.join(" and ")}`
        : null;
}

/** What `bag` holds as one count per good the game knows, in the order
 *  each first fills a slot, with its coins: what the trade window shows. */
export function readBagStock(bag: DeepReadonly<TownBagRecord>): TradeStock {
    const goods: TradeGood[] = [];
    for (const { item, count } of bag.slots) {
        if (!isFarmItem(item)) continue;
        const held = goods.find((good) => good.item === item);
        if (held) held.count += count;
        else goods.push({ item, count });
    }
    return { goods, coins: bag.coins };
}

/** `slots` with every one of `goods` added, each topping up its item's
 *  stacks before it takes an empty slot, or null where they do not all
 *  fit. */
export function putBagGoods(
    slots: readonly TownBagSlot[],
    goods: readonly TradeGood[],
): TownBagSlot[] | null {
    const next = slots.map((slot) => ({ ...slot }));
    for (const { item, count } of goods) {
        let left = count;
        for (const slot of next) {
            if (slot.item !== item || left === 0) continue;
            const added = Math.min(left, itemMaxStack - slot.count);
            slot.count += added;
            left -= added;
        }
        while (left > 0) {
            if (next.length >= townBagSlots) return null;
            const added = Math.min(left, itemMaxStack);
            next.push({ item, count: added });
            left -= added;
        }
    }
    return next;
}

/** `slots` with every one of `goods` taken out, from each item's last
 *  slots first, or null where the bag holds too few. */
export function takeBagGoods(
    slots: readonly TownBagSlot[],
    goods: readonly TradeGood[],
): TownBagSlot[] | null {
    const next = slots.map((slot) => ({ ...slot }));
    for (const { item, count } of goods) {
        let left = count;
        for (let index = next.length - 1; index >= 0 && left > 0; index--) {
            const slot = next[index];
            if (slot.item !== item) continue;
            const taken = Math.min(left, slot.count);
            slot.count -= taken;
            left -= taken;
        }
        if (left > 0) return null;
    }
    return next.filter((slot) => slot.count > 0);
}

/** Two bags after a swap, or why it was refused and on whose side. */
export type SwapResult =
    | { bags: [TownBagRecord, TownBagRecord] }
    | { refusal: TradeRefusal; side: 0 | 1 };

/** Each bag with its own offer taken out and the other side's put in,
 *  both or neither. `offers[0]` leaves `bags[0]`. */
export function swapBags(
    bags: readonly [DeepReadonly<TownBagRecord>, DeepReadonly<TownBagRecord>],
    offers: readonly [TradeStock, TradeStock],
): SwapResult {
    const taken: TownBagSlot[][] = [];
    for (const side of [0, 1] as const) {
        const left = takeBagGoods(bags[side].slots, offers[side].goods);
        if (!left) return { refusal: TradeRefusal.GoodsGone, side };
        if (bags[side].coins < offers[side].coins)
            return { refusal: TradeRefusal.CoinsGone, side };
        taken.push(left);
    }
    const result: TownBagRecord[] = [];
    for (const side of [0, 1] as const) {
        const other = side === 0 ? 1 : 0;
        const slots = putBagGoods(taken[side], offers[other].goods);
        const coins =
            bags[side].coins - offers[side].coins + offers[other].coins;
        if (!slots || coins > townBagMaxCoins)
            return { refusal: TradeRefusal.BagFull, side };
        result.push({ ...copyBag(bags[side]), slots, coins });
    }
    return { bags: [result[0], result[1]] };
}

/** What `takeLoadIn` answers: the bag after the take, what it took, and
 *  whether any of the load waits to go home. */
export interface LoadTakeResult {
    bag: TownBagRecord;
    taken: TradeStock;
    isPartial: boolean;
}

/** The copies of `item` that `slots` can take: the room on its stacks,
 *  then a stack in each empty slot. */
function countSlotRoom(slots: readonly TownBagSlot[], item: FarmItem) {
    let room = (townBagSlots - slots.length) * itemMaxStack;
    for (const slot of slots)
        if (slot.item === item) room += itemMaxStack - slot.count;
    return room;
}

/** `counts` with `goods` added, one count per good, or null where a sum
 *  would pass the most a record keeps exactly. */
/** Adds `goods` to `counts`, one count per good; null where a sum would
 *  pass a safe integer. */
export function addCounts(
    counts: readonly TownBagSlot[],
    goods: readonly TradeGood[],
): TownBagSlot[] | null {
    const next = counts.map((count) => ({ ...count }));
    for (const { item, count } of goods) {
        const held = next.find((each) => each.item === item);
        const sum = (held?.count ?? 0) + count;
        if (sum > townBagMaxCoins) return null;
        if (held) held.count = sum;
        else next.push({ item, count });
    }
    return next;
}

/** Takes the door's `load` into `bag`, as the bag's hook does: in the
 *  order packed, each good while the bag has room, the first that does
 *  not fit split to the room left, and every good after it held as
 *  returning, so no later good passes it. Coins take no slot, so they
 *  come last and are taken unless the sum would pass the most a bag
 *  keeps. Throws where what waits to go home cannot hold the rest, so
 *  the whole load goes back to the farm. */
export function takeLoadIn(
    bag: DeepReadonly<TownBagRecord>,
    load: DeepReadonly<TradeStock>,
): LoadTakeResult {
    const next = copyBag(bag);
    const taken: TradeGood[] = [];
    const back: TradeGood[] = [];
    for (const { item, count } of load.goods) {
        const fits =
            back.length === 0
                ? Math.min(count, countSlotRoom(next.slots, item))
                : 0;
        if (fits > 0) {
            //  countSlotRoom said the slots hold it.
            next.slots = putBagGoods(next.slots, [{ item, count: fits }])!;
            taken.push({ item, count: fits });
        }
        if (fits < count) back.push({ item, count: count - fits });
    }
    const returning = addCounts(next.returning, back);
    let coins = 0;
    if (next.coins + load.coins <= townBagMaxCoins) {
        next.coins += load.coins;
        coins = load.coins;
    } else next.returningCoins += load.coins;
    if (returning === null || next.returningCoins > townBagMaxCoins)
        throw new Error(
            "The town bag cannot hold the load's goods or coins on their way home without passing the most it keeps, so the load goes back to the farm whole.",
        );
    next.returning = returning;
    return {
        bag: next,
        taken: { goods: taken, coins },
        isPartial: back.length > 0 || coins < load.coins,
    };
}

/** Merges a trip home that came back, `load`, into what waits to go home
 *  in `bag`. A sum past the most a record keeps leaves the excess in the
 *  bag's own coins or slots. */
export function holdReturnedGoods(
    bag: DeepReadonly<TownBagRecord>,
    load: DeepReadonly<TradeStock>,
): TownBagRecord {
    const next = copyBag(bag);
    for (const good of load.goods) {
        const returning = addCounts(next.returning, [good]);
        if (returning) next.returning = returning;
        //  ponytail: a good past a safe sum on its way home and with no
        //  slot left is dropped; it takes 2^53 of one good.
        else next.slots = putBagGoods(next.slots, [good]) ?? next.slots;
    }
    if (next.returningCoins + load.coins <= townBagMaxCoins)
        next.returningCoins += load.coins;
    else next.coins = Math.min(townBagMaxCoins, next.coins + load.coins);
    return next;
}

/** `bag` with `stock` moved out of its slots and coins into what waits to
 *  go home, or null where the bag holds too few. */
export function queueGoodsHome(
    bag: DeepReadonly<TownBagRecord>,
    stock: DeepReadonly<TradeStock>,
): TownBagRecord | null {
    const slots = takeBagGoods(bag.slots, stock.goods);
    if (!slots || bag.coins < stock.coins) return null;
    const returning = addCounts(bag.returning, stock.goods);
    const returningCoins = bag.returningCoins + stock.coins;
    if (!returning || returningCoins > townBagMaxCoins) return null;
    return {
        ...copyBag(bag),
        slots,
        coins: bag.coins - stock.coins,
        returning,
        returningCoins,
    };
}

/** The most coins one trip home carries, as a stack caps each good. */
export const homeBatchCoins = 3000;

/** A trip home: its deposit's id, what it carries, and the bag once it is
 *  sent. */
export interface HomeBatch {
    id: string;
    load: TravellingLoad;
    bag: TownBagRecord;
}

/** The next trip home from `bag`, the bag of the player `playerId`: at
 *  most a stack of each good and `homeBatchCoins` coins of what waits,
 *  named by the bag's count of trips, which it raises. A deposit's id is
 *  unique for its kind across the game, so it names the player. Null
 *  while nothing waits. */
export function readHomeBatch(
    bag: DeepReadonly<TownBagRecord>,
    playerId: string,
): HomeBatch | null {
    const next = copyBag(bag);
    const goods: TravellingLoad["goods"] = [];
    for (const slot of next.returning) {
        if (!isTravellingGood(slot.item)) continue;
        const count = Math.min(slot.count, itemMaxStack);
        goods.push({ item: slot.item, count });
        slot.count -= count;
    }
    const coins = Math.min(next.returningCoins, homeBatchCoins);
    if (goods.length === 0 && coins === 0) return null;
    next.returning = next.returning.filter((slot) => slot.count > 0);
    next.returningCoins -= coins;
    next.homeBatches += 1;
    return {
        id: `home-${playerId}-${bag.homeBatches}`,
        load: { goods, coins },
        bag: next,
    };
}
