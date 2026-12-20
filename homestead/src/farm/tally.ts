import {
    ControlledTrait,
    defineTrait,
    readEvents,
    setTrait,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import {
    DebrisClearedEvent,
    GatherableDepletedEvent,
    RequestFilledEvent,
    WorkshopCollectedEvent,
    type GatherableKind,
} from "../kits/diorama-village";
import { BarnCollectedEvent, BarnLaidEvent } from "./barn";
import type { BakeryMiss } from "./customers";
import { FarmItem, isFarmItem, listItemCounts } from "./items";
import {
    GoodsStackedEvent,
    GoodsTakenEvent,
    JobCrateTrait,
    VillagerJob,
    VillagerJobTrait,
} from "./jobs";
import { OrchardPickedEvent } from "./orchard";
import { readStallWorth } from "./orders";
import { ItemsSoldEvent, PlotHarvestedEvent } from "./plot";
import { ShipLoadedEvent, ShipSailedEvent } from "./quay";
import { readFarmHours } from "./farmHours";

//  Stardew Valley's report lists the day's shipping by item and its gold;
//  this one also counts what came into the bag and the board's requests,
//  since the stall pays at once and a request pays beside it.

/** A count of each item, leaving out the items it holds none of. */
export type ItemCounts = Partial<Record<FarmItem, number>>;

/** What the farm brought in since the last wake: the items sold at the
 *  stall and their coins, the items loaded on the quay's ship and their
 *  coins with a full ship's bonus, the requests filled with their coins
 *  and reputation, the items taken into the bag, from a harvest, a
 *  pick, the barn, a clearing, a swing or a workshop, the goods Tobin's
 *  cart unloaded, and each bakery customer's visits. */
export interface DayTally {
    sold: ItemCounts;
    saleCoins: number;
    shipped: ItemCounts;
    shipCoins: number;
    filled: number;
    fillCoins: number;
    reputation: number;
    taken: ItemCounts;
    /** The goods Tobin's cart put in the larder. */
    carted: ItemCounts;
    /** By the customer's job, so the cards name who came. */
    bakery: Partial<Record<VillagerJob, BakeryVisits>>;
    /** The coins each good paid, at the stall, on the ship and at the
     *  bakery, which the night report's bar splits the day's coins by. A
     *  full ship's bonus and a request's coins are no good's. */
    goodsCoins: ItemCounts;
    /** The goods each villager's job stacked in its crate or sold while
     *  the player played, as a night's run counts the skipped hours'. */
    jobGoods: Partial<Record<VillagerJob, ItemCounts>>;
    /** The coins those sales paid, by the job; each good's coins count
     *  them too. */
    jobCoins: Partial<Record<VillagerJob, number>>;
    /** The farm's hours, counted from its first day, the tally began at:
     *  the last wake's, or the dawn of the day a load turned to, or null
     *  for a farm that has had neither. A sale a settle runs from before
     *  it pays and counts on its card alone. */
    fromHours: number | null;
}

/** One customer's visits to the village bakery in a day: the pastries
 *  they took, the coins those paid, and the visits they took none, by
 *  why. */
export interface BakeryVisits {
    bought: ItemCounts;
    coins: number;
    missed: Partial<Record<BakeryMiss, number>>;
}

/** A day's tally with nothing in it, as a new farm and each wake start. */
export const createEmptyDayTally = (
    fromHours: number | null = null,
): DayTally => ({
    sold: {},
    saleCoins: 0,
    shipped: {},
    shipCoins: 0,
    filled: 0,
    fillCoins: 0,
    reputation: 0,
    taken: {},
    bakery: {},
    carted: {},
    goodsCoins: {},
    jobGoods: {},
    jobCoins: {},
    fromHours,
});

/** Whether `atHours`, the farm's hours counted from its first day, stands
 *  before the day's tally began, as a kept map's settle reads its sales'
 *  hours. */
export function isBeforeDayTally(world: World, atHours: number) {
    const fromHours = world.get(DayTallyTrait)?.fromHours ?? null;
    return fromHours !== null && atHours < fromHours;
}

/** What a night slept ran: the plots that ripened, by their harvest's
 *  item, the batches done, by the good, the trees and boulders that grew
 *  back, by kind, the barn's eggs and milk, the orchard's fruit, and the
 *  goods the villagers' jobs stacked in their crates. */
export interface NightRun {
    ripened: ItemCounts;
    made: ItemCounts;
    regrown: Partial<Record<GatherableKind, number>>;
    laid: ItemCounts;
    fruit: ItemCounts;
    /** The goods Tobin's cart put in the larder. */
    carted: ItemCounts;
    /** By the villager's job, so the card names who made what: what a
     *  crate's job stacked, or what a selling job sold. */
    stacked: Partial<Record<VillagerJob, ItemCounts>>;
    /** The coins each selling job paid the player, by the job. */
    earned: Partial<Record<VillagerJob, number>>;
}

/** A night that ran nothing. */
export const createEmptyNightRun = (): NightRun => ({
    ripened: {},
    made: {},
    regrown: {},
    laid: {},
    fruit: {},
    carted: {},
    stacked: {},
    earned: {},
});

/** On the world: what the farm brought in since the last wake, which the
 *  land save keeps. */
export const DayTallyTrait = defineTrait("dayTally", {
    sold: (): ItemCounts => ({}),
    saleCoins: 0,
    shipped: (): ItemCounts => ({}),
    shipCoins: 0,
    filled: 0,
    fillCoins: 0,
    reputation: 0,
    taken: (): ItemCounts => ({}),
    bakery: (): Partial<Record<VillagerJob, BakeryVisits>> => ({}),
    carted: (): ItemCounts => ({}),
    goodsCoins: (): ItemCounts => ({}),
    jobGoods: (): Partial<Record<VillagerJob, ItemCounts>> => ({}),
    jobCoins: (): Partial<Record<VillagerJob, number>> => ({}),
    fromHours: null as number | null,
});

/** On the world: the last night's report, the day it closed, what the
 *  night ran and the coins its bed took, which the card over the
 *  morning's dark reads. */
export const NightReportTrait = defineTrait("nightReport", {
    day: createEmptyDayTally,
    night: createEmptyNightRun,
    bedCoins: 0,
});

/** What `fileNightReport` takes: what the night ran, and the coins its
 *  bed took. */
export type FileNightReportOptions = Pick<
    TraitRecord<typeof NightReportTrait>,
    "night" | "bedCoins"
>;

/** Goods one villager's job stacked: the job, the good and how many. */
export interface StackedCount {
    job: VillagerJob;
    item: FarmItem;
    count: number;
}

/** Adds `count` of `item` to what `job`'s villager stacked in `run`. */
export function countStacked(
    run: NightRun,
    { job, item, count }: StackedCount,
) {
    if (count <= 0) return;
    countUp((run.stacked[job] ??= {}), item, count);
}

/** Goods one villager's job sold: the job, the good, how many and the
 *  coins they paid the player. */
export interface SoldCount extends StackedCount {
    coins: number;
}

/** Adds what `job`'s villager sold to `run`: the goods and their coins. */
export function countSold(run: NightRun, { coins, ...stacked }: SoldCount) {
    countStacked(run, stacked);
    countUp(run.earned, stacked.job, coins);
}

/** Adds `count` of `key` to `counts`. */
export function countUp<Key extends string>(
    counts: Partial<Record<Key, number>>,
    key: Key,
    count = 1,
) {
    if (count > 0) counts[key] = (counts[key] ?? 0) + count;
}

/** Adds `count` of `item` to `counts`, where it is one of the farm's. */
function addItems(counts: ItemCounts, item: string, count: number) {
    if (isFarmItem(item)) countUp(counts, item, count);
}

/** `coins` shared out over `items` by each good's worth at the stall,
 *  each share rounded down and the coins left over to the first good, so
 *  the shares add up to `coins`, as a ship's load pays for several goods
 *  at once, less a loader's wage. */
export function shareCoins(items: ItemCounts, coins: number): ItemCounts {
    const goods = listItemCounts(items);
    const worth = readStallWorth(items);
    const shares: ItemCounts = {};
    if (worth <= 0 || goods.length === 0) return shares;
    let left = coins;
    for (const { item, count } of goods) {
        const share = Math.floor(
            (coins * readStallWorth({ [item]: count })) / worth,
        );
        countUp(shares, item, share);
        left -= share;
    }
    const first = goods[0];
    if (first) countUp(shares, first.item, left);
    return shares;
}

/** Whether `by` is a player's character, whose bag the tally counts. */
const isPlayers = (by: Entity | null) => !!by?.has(ControlledTrait);

/** Adds `items` to what `job`'s villager made or sold in `tally`, so the
 *  report draws them in their row. */
function countJobGoods(tally: DayTally, job: VillagerJob, items: ItemCounts) {
    const goods = { ...tally.jobGoods[job] };
    for (const { item, count } of listItemCounts(items))
        countUp(goods, item, count);
    tally.jobGoods[job] = goods;
}

/** A sale the day's tally counts: the goods, the coins they paid, and the
 *  villager's job that sold them, or null for the player's own. */
export interface TalliedSale {
    items: ItemCounts;
    coins: number;
    job: VillagerJob | null;
}

/** Counts a sale into `tally` under its goods, and under its villager's
 *  job where one sold it. */
function countSale(tally: DayTally, { items, coins, job }: TalliedSale) {
    const goods = listItemCounts(items);
    //  One good takes every coin, whatever its worth at the stall.
    const shares =
        goods.length === 1 && goods[0]
            ? { [goods[0].item]: coins }
            : shareCoins(items, coins);
    for (const [item, share] of Object.entries(shares))
        addItems(tally.goodsCoins, item, share);
    if (job === null) return;
    countJobGoods(tally, job, items);
    countUp(tally.jobCoins, job, coins);
}

/** `tally` with every record a sale writes copied, to write in place. */
const copyTally = (tally: DayTally): DayTally => ({
    ...tally,
    sold: { ...tally.sold },
    shipped: { ...tally.shipped },
    taken: { ...tally.taken },
    goodsCoins: { ...tally.goodsCoins },
    jobGoods: { ...tally.jobGoods },
    jobCoins: { ...tally.jobCoins },
});

/** Where a sale a run of time away paid was made: the stall's till or the
 *  ship at the quay. */
export enum AwaySaleOutlet {
    Till = "till",
    Ship = "ship",
}

/** What `tallyAwaySale` takes: the sale, where it was made, the farm hour
 *  its run paid it at, and a full ship's bonus it earned. */
export interface AwaySaleOptions extends TalliedSale {
    outlet: AwaySaleOutlet;
    atHours: number;
    /** @defaultValue 0 */
    bonus?: number;
}

/** Counts into the day's tally a sale a run of time away paid, as a live
 *  sale's event counts it, unless its hour came before the tally began:
 *  that part belongs to a report already filed, and the arrival's card
 *  shows it. A slept night's run counts on the night's report instead. */
export function tallyAwaySale(
    writer: Authority,
    world: World,
    { outlet, atHours, bonus = 0, ...sale }: AwaySaleOptions,
) {
    const previousTally = world.get(DayTallyTrait);
    if (!previousTally || isBeforeDayTally(world, atHours)) return;
    const tally = copyTally(previousTally);
    const isTill = outlet === AwaySaleOutlet.Till;
    for (const [item, count] of Object.entries(sale.items))
        addItems(isTill ? tally.sold : tally.shipped, item, count ?? 0);
    countSale(tally, sale);
    if (isTill) tally.saleCoins += sale.coins;
    else tally.shipCoins += sale.coins + bonus;
    setTrait(writer, world, DayTallyTrait, tally);
}

/** Counts into the day's tally each sale, fill and item taken this step. */
export function tallyTheDay(step: AuthoritativeStep) {
    const previousTally = step.world.get(DayTallyTrait);
    if (!previousTally) return;
    const tally = copyTally(previousTally);
    const sell = (by: Entity | null, items: ItemCounts, coins: number) =>
        countSale(tally, {
            items,
            coins,
            job: by?.get(VillagerJobTrait)?.job ?? null,
        });
    let isChanged = false;
    const take = (item: string, count: number) => {
        addItems(tally.taken, item, count);
        isChanged ||= count > 0;
    };
    for (const { record } of readEvents(step, ItemsSoldEvent)) {
        addItems(tally.sold, record.item, record.count);
        if (isFarmItem(record.item))
            sell(record.by, { [record.item]: record.count }, record.coins);
        tally.saleCoins += record.coins;
        isChanged = true;
    }
    //  A load the arrival's catch-up ran before the tally began, as an
    //  away sale's hour is read.
    for (const { record } of readEvents(step, ShipLoadedEvent)) {
        if (isBeforeDayTally(step.world, record.atHours)) continue;
        for (const [item, count] of Object.entries(record.items))
            addItems(tally.shipped, item, count);
        sell(record.by, record.items, record.coins);
        tally.shipCoins += record.coins;
        isChanged = true;
    }
    for (const { record } of readEvents(step, ShipSailedEvent)) {
        if (isBeforeDayTally(step.world, record.atHours)) continue;
        tally.shipCoins += record.bonus;
        isChanged ||= record.bonus > 0;
    }
    for (const { entity, record } of readEvents(step, GoodsStackedEvent)) {
        const job = entity?.get(JobCrateTrait)?.job;
        if (job === undefined || record.count <= 0) continue;
        countJobGoods(tally, job, { [record.item]: record.count });
        isChanged = true;
    }
    for (const { record } of readEvents(step, RequestFilledEvent)) {
        tally.filled += 1;
        tally.fillCoins += record.coins;
        tally.reputation += record.reputation;
        isChanged = true;
    }
    //  The hand's job cuts and bakes into her own bag, which the player's
    //  takings leave out.
    for (const { record } of readEvents(step, PlotHarvestedEvent))
        if (isPlayers(record.by)) take(record.item, record.count);
    for (const { record } of readEvents(step, OrchardPickedEvent))
        take(record.item, record.picked);
    for (const { record } of readEvents(step, BarnCollectedEvent)) {
        take(FarmItem.Egg, record.eggs);
        take(FarmItem.Milk, record.milk);
    }
    for (const { record } of readEvents(step, DebrisClearedEvent))
        take(record.item, record.count);
    //  A villager's fell goes to their crate, which the player takes from.
    for (const { record } of readEvents(step, GatherableDepletedEvent)) {
        if (!isPlayers(record.by)) continue;
        take(record.item, record.count);
        take(record.dropped, 1);
        for (const { item, count } of record.reward ?? []) take(item, count);
    }
    for (const { record } of readEvents(step, WorkshopCollectedEvent))
        if (isPlayers(record.by)) take(record.item, record.count);
    for (const { record } of readEvents(step, GoodsTakenEvent))
        take(record.item, record.count);
    if (isChanged) setTrait(step, step.world, DayTallyTrait, tally);
}

/** The eggs and milk each fed barn laid this step, read on every step so
 *  no dawn is read late, which a sleep's report lists. */
export function readBarnDawns(step: AuthoritativeStep): ItemCounts {
    const laid: ItemCounts = {};
    for (const { record } of readEvents(step, BarnLaidEvent)) {
        countUp(laid, FarmItem.Egg, record.eggs);
        countUp(laid, FarmItem.Milk, record.milk);
    }
    return laid;
}

/** Files the day's tally, what the night ran and its bed's coins in the
 *  night's report, and starts the new day's tally empty. */
export function fileNightReport(
    step: AuthoritativeStep,
    { night, bedCoins }: FileNightReportOptions,
) {
    setTrait(step, step.world, NightReportTrait, {
        day: step.world.get(DayTallyTrait) ?? createEmptyDayTally(),
        night,
        bedCoins,
    });
    setTrait(
        step,
        step.world,
        DayTallyTrait,
        createEmptyDayTally(readFarmHours(step.world)),
    );
}
