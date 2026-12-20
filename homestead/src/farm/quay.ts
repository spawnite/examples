import {
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    findEntity,
    findWalletHolder,
    InteractedEvent,
    readEvents,
    setTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { addFarmCoins } from "./areaCoins";
import { FarmMap } from "./maps";
import { countItem, removeItem } from "@spawnite/engine/inventory";
import {
    BuildStageTrait,
    FieldAct,
    type WorkshopCost,
} from "../kits/diorama-village";
import { barnRules } from "./barn";
import { readFarmHours, readHoursDay } from "./farmHours";
import { isFoundryOpen } from "./foundry";
import { raiseRepairStage } from "./houses";
import { FarmItem } from "./items";
import { readBonusOrderCoins, readStallWorth } from "./orders";
import { isActing, playFieldAct } from "./plot";
import { FarmCalendarTrait } from "./weather";

//  The harbour quay, the farm's rules and not the kit's. Hay Day's
//  riverboat docks with crates to fill and a time it leaves, and pays a
//  crate's worth as each is filled and a bonus for the whole boat;
//  Township's airport sets a deadline to prepare for. The quay opens as a
//  building site the player pays to finish in stages, as the village's
//  houses are repaired, and then a ship docks each morning with an order
//  and sails each evening. Every number here is a first pick, to tune
//  after playing.

/** The quay's site: its cost and the presses that raise it. About one
 *  and a half of the village's dearest house, whose coins the bonus of
 *  about three full ships pays back, over what the stall pays. */
export const quayRules: { cost: WorkshopCost; buildStages: number } = {
    cost: {
        coins: 600,
        items: { [FarmItem.Wood]: 16, [FarmItem.Stone]: 10 },
    },
    buildStages: 4,
};

/** The ships' timetable. A game hour is 50 real seconds, so a ship's
 *  twelve hours at the quay are ten minutes, about twenty of the village
 *  bakery's batches: a deadline to plan for, not a race. */
export const shipRules = {
    /** The hour a day's ship docks, half an hour after the wake. */
    dockHour: 7,
    /** The hour it sails. */
    sailHour: 19,
    /** Game hours the first ship stays from the quay's opening, whatever
     *  the hour it opens at, so the lesson lands at the opening. */
    firstShipHours: 12,
    /** Farm hours a ship takes to come in from the south and berth, and
     *  to turn and sail out of sight: 8 s and 10 s at 50 s a game hour.
     *  It takes no load until berthed, and the next ship docks once the
     *  last has sailed clear. */
    arriveHours: 0.16,
    leaveHours: 0.2,
    /** The share over the stall's price a full ship pays: double the
     *  stall's. A special request pays half again; a ship asks more and
     *  sets a time. Hay Day's and Township's players skip a timed load
     *  that pays near the ordinary outlet. */
    bonus: 1,
};

/** A ship's order: its name, the title its card shows, and the goods it
 *  asks, a crate of each. */
export interface ShipOrder {
    name: string;
    title: string;
    items: Partial<Record<FarmItem, number>>;
}

//  Every good is the village bakery's or the farm's, which the harbour's
//  road waits on, so any order can be filled by the time a ship docks.
/** The orders the ships bring, the day's by the farm's day. */
export const shipOrders: readonly ShipOrder[] = [
    {
        name: "bakers-run",
        title: "Bakers' run",
        items: { [FarmItem.Bread]: 6, [FarmItem.CornMuffin]: 4 },
    },
    {
        name: "inn-supply",
        title: "Inn supply",
        items: { [FarmItem.ApplePie]: 6, [FarmItem.CarrotCake]: 4 },
    },
    {
        name: "feast",
        title: "Feast",
        items: {
            [FarmItem.BreadPudding]: 3,
            [FarmItem.CornMuffin]: 4,
            [FarmItem.ApplePie]: 4,
        },
    },
    { name: "loaves", title: "Loaves", items: { [FarmItem.Bread]: 12 } },
];

//  The mine inside's design adds the foundry's ship once the foundry
//  opens, so the mine stays
//  worth visiting after the tools. At the stall's prices it pays 217
//  coins as it is loaded and 434 full, inside the bakery orders' 328 to
//  672, and its goods come over several visits: the mouths and the vein
//  give copper too, and stock in the bag or the store counts.
/** The foundry's order: the mine's ores, its coal and amethyst. */
export const foundryOrder: ShipOrder = {
    name: "foundry",
    title: "Foundry",
    items: {
        [FarmItem.CopperOre]: 8,
        [FarmItem.Coal]: 4,
        [FarmItem.IronOre]: 4,
        [FarmItem.Amethyst]: 3,
    },
};

/** The orders the ships bring once the foundry opens: the steady ones,
 *  then the foundry's. */
export const foundryShipOrders: readonly ShipOrder[] = [
    ...shipOrders,
    foundryOrder,
];

//  Every order a ship may hold, so a saved ship keeps its order by name
//  whatever the foundry says now.
const ordersByName = new Map(
    foundryShipOrders.map((order) => [order.name, order]),
);

/** The order named `name`, or undefined for one no ship brings. */
export const findShipOrder = (name: string) => ordersByName.get(name);

/** The order a ship docking on the farm's `day` brings, from the
 *  foundry's rotation once `isFoundryOpen`: a ship already at the quay
 *  keeps the order it docked with. */
export function readDayOrder(day: number, isFoundryOpen: boolean) {
    const orders = isFoundryOpen ? foundryShipOrders : shipOrders;
    return orders[day % orders.length];
}

/** The coins a full ship pays for `order`: the stall's price for its
 *  goods and the ship's bonus over it. */
export const readShipCoins = (order: Pick<ShipOrder, "items">) =>
    readBonusOrderCoins(order.items, shipRules.bonus);

/** A ship at the quay: its order, the farm hours it docked at, from
 *  when it comes in, and sails at, as `readFarmHours` counts, the goods
 *  loaded so far, and the hour it cast off, null while it has not. */
export interface DockedShip {
    order: string;
    dockedAtHours: number;
    sailsAtHours: number;
    loaded: Partial<Record<FarmItem, number>>;
    sailedAtHours: number | null;
}

/** Where a ship is in its passage. */
export enum ShipPhase {
    /** Coming in from the south, taking no load yet. */
    Coming = "coming",
    /** At the berth, taking loads. */
    Berthed = "berthed",
    /** Turning and sailing out, its crates aboard. */
    Leaving = "leaving",
    /** Out of sight, its berth free. */
    Gone = "gone",
}

/** Where `ship` is in its passage at the farm hour `nowHours`. */
export function readShipPhase(
    ship: Pick<DockedShip, "dockedAtHours" | "sailedAtHours">,
    nowHours: number,
) {
    if (ship.sailedAtHours !== null)
        return nowHours >= ship.sailedAtHours + shipRules.leaveHours
            ? ShipPhase.Gone
            : ShipPhase.Leaving;
    return nowHours >= ship.dockedAtHours + shipRules.arriveHours
        ? ShipPhase.Berthed
        : ShipPhase.Coming;
}

/** The share of its time in, while coming, or out, while leaving, that
 *  `ship` has run at `nowHours`, from 0 to 1. */
export function readPassageShare(
    ship: Pick<DockedShip, "dockedAtHours" | "sailedAtHours">,
    nowHours: number,
) {
    const share =
        ship.sailedAtHours === null
            ? (nowHours - ship.dockedAtHours) / shipRules.arriveHours
            : (nowHours - ship.sailedAtHours) / shipRules.leaveHours;
    return Math.min(1, Math.max(0, share));
}

/** Whether `quay`'s ship stands at the berth, taking loads, now. */
export function isShipBerthed(world: World, quay: Entity | undefined) {
    const ship = quay?.get(QuayTrait)?.ship;
    return (
        !!ship &&
        readShipPhase(ship, readFarmHours(world)) === ShipPhase.Berthed
    );
}

/** On the quay's site: the ship at the quay, coming, berthed or sailing
 *  out, or null, and the farm's day the last ship docked on, so a full
 *  ship that sailed early brings no second the same day. Its stages are
 *  the kit's `BuildStageTrait` beside it. */
export const QuayTrait = defineTrait("quay", {
    ship: (): DockedShip | null => null,
    lastDockedDay: -1,
});

/** On the pier's head where a ship moors: the quay whose ship a press
 *  there loads. */
export const BerthTrait = defineTrait(
    "berth",
    { quay: null as Entity | null },
    { entities: ["quay"] },
);

/** On the world: whether a villager, the quay hand, has loaded a docked
 *  ship with no press of the player's, a lasting fact the land save keeps
 *  and the guide's last harbour step reads. */
export const QuayHandLoadTrait = defineTrait("quayHandLoad", {
    isShipLoadedByHand: false,
});

/** A ship docked at `quay` with `order`. */
export const ShipDockedEvent = defineEvent("shipDocked", () => ({
    order: "",
}));

/** Goods `by` loaded onto `quay`'s ship, by item, the coins they paid
 *  into the wallet at once, less a villager loader's wage, and the farm
 *  hour they loaded at, which a run of time away names. */
export const ShipLoadedEvent = defineEvent(
    "shipLoaded",
    () => ({
        by: null as Entity | null,
        items: {} as Partial<Record<FarmItem, number>>,
        coins: 0,
        atHours: 0,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** A ship cast off from `quay`: full, with the bonus it paid, or at its
 *  hour, and no bonus, and the farm hour it sailed at. */
export const ShipSailedEvent = defineEvent("shipSailed", () => ({
    order: "",
    isFull: false,
    bonus: 0,
    atHours: 0,
}));

const quays = createQuery(QuayTrait, BuildStageTrait);

/** The quay's site, where the harbour stands. */
export const findQuay = (world: World) => findEntity(world, quays);

/** Whether `quay`'s site stands finished: its gate gone and ships due. */
export function isQuayBuilt(quay: Entity | undefined) {
    const build = quay?.get(BuildStageTrait);
    return !!build && build.stage >= build.buildStages;
}

/** What `order` still asks after `loaded`, by item. */
export function readOrderLeft(
    order: Pick<ShipOrder, "items">,
    loaded: DockedShip["loaded"],
) {
    const left: Partial<Record<FarmItem, number>> = {};
    for (const [item, count] of Object.entries(order.items) as [
        FarmItem,
        number,
    ][]) {
        const need = count - (loaded[item] ?? 0);
        if (need > 0) left[item] = need;
    }
    return left;
}

/** What `ship`'s loaded cargo is worth so far, the stall's price for
 *  what is loaded before any loader's wage, and what the full ship still
 *  adds, its bonus among it. */
export function readShipPay(ship: Pick<DockedShip, "order" | "loaded">) {
    const order = findShipOrder(ship.order);
    if (!order) return { paid: 0, toCome: 0 };
    const paid = readStallWorth(ship.loaded);
    return { paid, toCome: readShipCoins(order) - paid };
}

/** The quay's record that its ships' timetable reads: its ship and the
 *  farm's day the last docked on. */
export type QuayRecord = Pick<
    TraitRecord<typeof QuayTrait>,
    "ship" | "lastDockedDay"
>;

/** What `readSettledQuay` and `readQuayReserve` take beside the quay's
 *  record: the farm's day, its hours now, and whether the foundry opens
 *  the order a docking ship brings to its rotation. Neither the tools nor
 *  the gallery's door can change through a run of skipped time, which
 *  the player's presses alone move, so a run reads it once. */
export interface QuayClockOptions {
    day: number;
    nowHours: number;
    isFoundryOpen: boolean;
}

/** What `readNextDockHours` takes: the farm's day and its hours now. */
export type DockClockOptions = Pick<QuayClockOptions, "day" | "nowHours">;

/** The farm hour the next ship docks at, from `quay`'s record: the day's
 *  dock hour, held back till a ship sailing out has cleared the water,
 *  or the next day's once today's ship has docked, its sail hour has
 *  come, or the water clears only past it. */
export function readNextDockHours(
    { ship, lastDockedDay }: QuayRecord,
    { day, nowHours }: DockClockOptions,
) {
    const hour = nowHours - day * 24;
    if (day <= lastDockedDay || hour >= shipRules.sailHour)
        return (day + 1) * 24 + shipRules.dockHour;
    const clearsAtHours =
        ship?.sailedAtHours == null
            ? -Infinity
            : ship.sailedAtHours + shipRules.leaveHours;
    const dockAtHours = Math.max(day * 24 + shipRules.dockHour, clearsAtHours);
    //  Water that clears only past the sail hour leaves the day's ship
    //  to the next morning, as a dock that late would sail at once.
    return dockAtHours < day * 24 + shipRules.sailHour
        ? dockAtHours
        : (day + 1) * 24 + shipRules.dockHour;
}

/** Moves the quay's ship along its passage by the farm's clock: a ship
 *  past its hour casts off with what was loaded, paid already, stamped
 *  with that hour, and a ship sailed clear frees the berth. From the dock
 *  hour to the sail hour of a day no ship has docked on, a free berth
 *  takes that day's ship, stamped no earlier than the dock hour or the
 *  time the last ship cleared, so one found on a return stands berthed
 *  and one docking now comes in. One pass runs the whole way, so a jump
 *  of the clock never draws a passage already over. Through the time
 *  away or a slept night, the villagers' run steps each ship at its own
 *  hours, so the quay hand loads every ship the span holds. */
export function settleQuay(
    step: AuthoritativeStep,
    quay: Entity,
    clock: QuayClockOptions = readQuayClock(step.world),
) {
    const state = quay.get(QuayTrait);
    if (!state || !isQuayBuilt(quay)) return;
    const now = clock.nowHours;
    const kept = state.ship;
    if (kept && kept.sailedAtHours === null && now >= kept.sailsAtHours)
        emitEvent(
            step,
            ShipSailedEvent,
            {
                order: kept.order,
                isFull: false,
                bonus: 0,
                atHours: kept.sailsAtHours,
            },
            { entity: quay },
        );
    const settled = readSettledQuay(state, clock);
    if (settled.ship === kept && settled.lastDockedDay === state.lastDockedDay)
        return;
    setTrait(step, quay, QuayTrait, settled);
    if (settled.ship && settled.lastDockedDay !== state.lastDockedDay)
        emitEvent(
            step,
            ShipDockedEvent,
            { order: settled.ship.order },
            { entity: quay },
        );
}

/** The quay's `record` as `settleQuay` moves it to `nowHours` of the
 *  farm's `day` in one pass: the same ship where nothing changed. */
export function readSettledQuay(
    record: QuayRecord,
    clock: QuayClockOptions,
): QuayRecord {
    const { day, nowHours } = clock;
    let { ship } = record;
    if (ship && ship.sailedAtHours === null && nowHours >= ship.sailsAtHours)
        ship = { ...ship, sailedAtHours: ship.sailsAtHours };
    const dockAtHours = readNextDockHours(
        { ship, lastDockedDay: record.lastDockedDay },
        { day, nowHours },
    );
    if (ship && readShipPhase(ship, nowHours) === ShipPhase.Gone) ship = null;
    if (!ship && nowHours >= dockAtHours)
        return {
            ship: {
                order: readDayOrder(day, clock.isFoundryOpen).name,
                dockedAtHours: dockAtHours,
                sailsAtHours: day * 24 + shipRules.sailHour,
                loaded: {},
                sailedAtHours: null,
            },
            lastDockedDay: day,
        };
    return { ship, lastDockedDay: record.lastDockedDay };
}

/** The clock of the farm hour `hours` on `world`: its day, the hour,
 *  and whether the foundry is open. */
export const readQuayClockAt = (
    world: World,
    hours: number,
): QuayClockOptions => ({
    day: readHoursDay(hours),
    nowHours: hours,
    isFoundryOpen: isFoundryOpen(world),
});

/** The farm hour after `clock`'s of the quay's next change, as `record`
 *  stands settled to it: its ship berthing, its sail hour, its water
 *  clearing, or the next dock. A run of skipped time stops at each, so a
 *  job waiting on the ship starts as it berths. */
export function readNextShipHours(
    record: QuayRecord,
    clock: QuayClockOptions,
): number {
    const { ship, lastDockedDay } = readSettledQuay(record, clock);
    if (!ship) return readNextDockHours({ ship, lastDockedDay }, clock);
    if (ship.sailedAtHours !== null)
        return ship.sailedAtHours + shipRules.leaveHours;
    const berthAtHours = ship.dockedAtHours + shipRules.arriveHours;
    return clock.nowHours < berthAtHours ? berthAtHours : ship.sailsAtHours;
}

/** What the ship at a quay of `record` takes at `clock`'s hour: what its
 *  order still asks while it stands berthed before its sail hour, or
 *  null, as `readShipWants` reads the standing quay now. */
export function readQuayWants(record: QuayRecord, clock: QuayClockOptions) {
    const { ship } = readSettledQuay(record, clock);
    const order = ship && findShipOrder(ship.order);
    if (
        !ship ||
        !order ||
        readShipPhase(ship, clock.nowHours) !== ShipPhase.Berthed ||
        clock.nowHours >= ship.sailsAtHours
    )
        return null;
    return readOrderLeft(order, ship.loaded);
}

/** The quay's record as its opening docks the first ship: the day's
 *  order, whatever the hour, for `firstShipHours`, so the lesson lands
 *  at the opening. */
export function readOpeningShip(world: World) {
    const now = readFarmHours(world);
    //  The farm's hours run from dawn to dawn, so the day is whole dawns.
    const day = Math.floor((now - barnRules.dawnHour) / 24);
    const ship: DockedShip = {
        order: readDayOrder(day, isFoundryOpen(world)).name,
        dockedAtHours: now,
        sailsAtHours: now + shipRules.firstShipHours,
        loaded: {},
        sailedAtHours: null,
    };
    return { ship, lastDockedDay: day };
}

/** Docks the first ship as the quay's last stage lands. */
function dockFirstShip(step: AuthoritativeStep, quay: Entity) {
    const opening = readOpeningShip(step.world);
    setTrait(step, quay, QuayTrait, opening);
    emitEvent(
        step,
        ShipDockedEvent,
        { order: opening.ship.order },
        { entity: quay },
    );
}

/** Settles the quay's ship by the hour, each step. */
export function settleQuays(step: AuthoritativeStep) {
    //  One quay a map: the harbour's.
    const quay = findEntity(step.world, quays);
    if (quay) settleQuay(step, quay);
}

/** The goods `quay`'s ship takes now: what its order still asks while it
 *  stands at the berth before its hour, or nothing. Past its hour it
 *  sails with what it holds, though the step that sails it runs after
 *  the presses. */
export function readShipWants(world: World, quay: Entity | undefined) {
    const ship = quay?.get(QuayTrait)?.ship;
    const order = ship && findShipOrder(ship.order);
    if (
        !ship ||
        !order ||
        !isShipBerthed(world, quay) ||
        readFarmHours(world) >= ship.sailsAtHours
    )
        return null;
    return readOrderLeft(order, ship.loaded);
}

/** Why a press at the berth would load nothing from `carrier`'s bag, in
 *  a player's words, or null where it would load or no ship is berthed:
 *  the goods the ship still wants, none of them in the bag. */
export function readBerthRefusal(
    world: World,
    quay: Entity | undefined,
    carrier: Entity | undefined,
) {
    const wants = readShipWants(world, quay);
    if (!wants || !carrier) return null;
    //  Typed by the order's own record, whose keys are farm items.
    const items = Object.keys(wants) as FarmItem[];
    if (items.length === 0 || items.some((item) => countItem(carrier, item)))
        return null;
    //  Under the ship's card, which names each good it wants and its count.
    //  A longer line meets the card on a phone held upright.
    return "None in your bag";
}

/** The farm's day and its hours now, as the world's clock reads them. */
export const readQuayClock = (world: World): QuayClockOptions => ({
    day: world.get(FarmCalendarTrait)?.day ?? 0,
    nowHours: readFarmHours(world),
    isFoundryOpen: isFoundryOpen(world),
});

/** What `addShipLoad` takes: who loads, the goods loaded, the coins in
 *  each `keepEvery` the loader keeps as a wage, none for the player, and
 *  whose wallet takes the pay where it is not the loader's own. */
export interface ShipLoadOptions {
    by: Entity;
    items: Partial<Record<FarmItem, number>>;
    keepEvery?: number;
    payee?: Entity;
}

/** What `payShipLoad` takes: the goods, the loader's wage, the wallet the
 *  pay goes to, and the farm hour a full ship sails at. */
export interface PayShipLoadOptions extends Pick<
    ShipLoadOptions,
    "items" | "keepEvery"
> {
    payee: Entity | undefined;
    nowHours: number;
}

/** What `payShipLoad` returns: the ship with the load aboard, sailed
 *  where it is full, the coins of the load and of a full ship's bonus,
 *  each less the loader's wage. */
export interface PaidShipLoad {
    ship: DockedShip;
    coins: number;
    bonus: number;
    isFull: boolean;
}

/** Puts `items` aboard `ship` and pays the stall's price for them into
 *  `payee`'s wallet, and the bonus where they fill it, less one coin in
 *  `keepEvery` of each payment; null where its order is unknown. */
export function payShipLoad(
    step: AuthoritativeStep,
    ship: DockedShip,
    { items, keepEvery, payee, nowHours }: PayShipLoadOptions,
): PaidShipLoad | null {
    const order = findShipOrder(ship.order);
    if (!order) return null;
    /** Pays `coins` less the loader's wage; the coins paid. */
    const pay = (coins: number) => {
        const net = coins - (keepEvery ? Math.floor(coins / keepEvery) : 0);
        if (payee) addFarmCoins(step, payee, net, FarmMap.Harbour);
        return net;
    };
    const coins = pay(readStallWorth(items));
    //  A wage is kept only where a villager loads, live or through the
    //  time away.
    if (keepEvery && !step.world.get(QuayHandLoadTrait)?.isShipLoadedByHand)
        setTrait(step, step.world, QuayHandLoadTrait, {
            isShipLoadedByHand: true,
        });
    const loaded = { ...ship.loaded };
    for (const [item, count] of Object.entries(items) as [FarmItem, number][])
        loaded[item] = (loaded[item] ?? 0) + count;
    const isFull = Object.keys(readOrderLeft(order, loaded)).length === 0;
    if (!isFull) return { ship: { ...ship, loaded }, coins, bonus: 0, isFull };
    const bonus = pay(readShipCoins(order) - readStallWorth(order.items));
    return {
        ship: { ...ship, loaded, sailedAtHours: nowHours },
        coins,
        bonus,
        isFull,
    };
}

/** Puts `items` aboard `quay`'s ship, which `readShipWants` allowed, and
 *  pays the stall's price for them into `by`'s wallet holder at once, and
 *  the bonus with the last crate, when the full ship sails, less one coin
 *  in `keepEvery` of each payment where a villager loads; the coins it
 *  paid. */
export function addShipLoad(
    step: AuthoritativeStep,
    quay: Entity,
    { by, items, keepEvery, payee }: ShipLoadOptions,
    nowHours = readFarmHours(step.world),
) {
    const ship = quay.get(QuayTrait)?.ship;
    const paid =
        ship &&
        payShipLoad(step, ship, {
            items,
            keepEvery,
            payee: payee ?? findWalletHolder(step.world, by),
            nowHours,
        });
    if (!paid) return 0;
    emitEvent(
        step,
        ShipLoadedEvent,
        { by, items, coins: paid.coins, atHours: nowHours },
        { entity: quay },
    );
    setTrait(step, quay, QuayTrait, { ship: paid.ship });
    if (paid.isFull)
        emitEvent(
            step,
            ShipSailedEvent,
            {
                order: paid.ship.order,
                isFull: true,
                bonus: paid.bonus,
                atHours: nowHours,
            },
            { entity: quay },
        );
    return paid.coins + paid.bonus;
}

/** What `loadShip` takes: the carrier's wage and whose wallet takes the
 *  pay, as `addShipLoad` takes them. */
export type LoadShipOptions = Pick<ShipLoadOptions, "keepEvery" | "payee">;

/** Loads onto `quay`'s ship what `carrier`'s bag holds of what its order
 *  still asks, paid as `addShipLoad` says. Returns the goods loaded, or
 *  null where there was no ship or nothing to load. Any carrier with a
 *  bag loads alike, the player or the quay's villager. */
export function loadShip(
    step: AuthoritativeStep,
    quay: Entity,
    carrier: Entity,
    { keepEvery, payee }: LoadShipOptions = {},
) {
    const wants = readShipWants(step.world, quay);
    if (!wants) return null;
    const moved: Partial<Record<FarmItem, number>> = {};
    let isMoved = false;
    for (const [item, need] of Object.entries(wants) as [FarmItem, number][]) {
        const count = Math.min(need, countItem(carrier, item));
        if (count <= 0) continue;
        moved[item] = removeItem(step, carrier, { item, count });
        isMoved = true;
    }
    if (!isMoved) return null;
    addShipLoad(step, quay, { by: carrier, items: moved, keepEvery, payee });
    return moved;
}

/** The goods a quay with `record` still asks of the farm's `day` at
 *  `nowHours`: what the ship at the quay's order lacks, or, before the
 *  day's ship has docked, its whole order, or none once it has sailed. */
export function readQuayReserve(
    { ship, lastDockedDay }: QuayRecord,
    clock: QuayClockOptions,
): Partial<Record<FarmItem, number>> {
    const { day, nowHours } = clock;
    if (ship && ship.sailedAtHours === null) {
        const order = findShipOrder(ship.order);
        return order ? readOrderLeft(order, ship.loaded) : {};
    }
    const hour = nowHours - day * 24;
    if (lastDockedDay >= day || hour >= shipRules.sailHour) return {};
    return { ...readDayOrder(day, clock.isFoundryOpen).items };
}

/** The goods the harbour's ship still asks of the farm's day now, which
 *  the stall's keeper leaves in the store, as `readQuayReserve` reads
 *  them: none with no quay built. */
export function readShipReserve(
    world: World,
): Partial<Record<FarmItem, number>> {
    const quay = findQuay(world);
    const state = quay?.get(QuayTrait);
    if (!quay || !state || !isQuayBuilt(quay)) return {};
    return readQuayReserve(state, readQuayClock(world));
}

/** Raises the quay's site a stage at each press that pays one, and loads
 *  the ship at each press of its berth, with the farmer's hand over. */
export function takeQuayPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (!entity || !presser) continue;
        if (entity.has(QuayTrait) && !isQuayBuilt(entity)) {
            raiseRepairStage(step, entity, presser);
            if (isQuayBuilt(entity)) dockFirstShip(step, entity);
        }
        const quay = entity.get(BerthTrait)?.quay;
        if (!quay || isActing(step.world, presser)) continue;
        if (loadShip(step, quay, presser))
            playFieldAct(step, presser, entity, FieldAct.HandOver);
    }
}
