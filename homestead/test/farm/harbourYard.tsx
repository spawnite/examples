import { act } from "react";
import type { Position } from "@spawnite/engine";
import { expect } from "vitest";
import {
    DayClockTrait,
    findTimeOfDay,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { BuildStageTrait } from "../../src/kits/diorama-village";
import {
    findHillSite,
    HillHouse,
    hillHouseRules,
    hillRules,
} from "../../src/farm/hill";
import { craftStreetRules, findCraftStreet } from "../../src/farm/craftStreet";
import { HouseRepairTrait } from "../../src/farm/houses";
import { JobTrait, VillagerJobTrait } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { findLarder, LarderKind, LarderTrait } from "../../src/farm/larder";
import type { FarmItem } from "../../src/farm/items";
import { stallJobRules } from "../../src/farm/harbourJobs";
import { findTill, TillTrait } from "../../src/farm/till";
import { stallGoods } from "../../src/farm/plot";
import {
    BerthTrait,
    findQuay,
    findShipOrder,
    QuayTrait,
    quayRules,
    readShipReserve,
} from "../../src/farm/quay";
import { FarmCalendarTrait } from "../../src/farm/weather";
import { ForgedTrait, ForgeTool } from "../../src/farm/forged";
import { MineDoor } from "../../src/farm/mineRooms";
import { keepMouthOpen } from "../../src/farm/save";
import {
    closeSaveFor,
    holdToWait,
    leaveEarlier,
    leavingSeconds,
    onRoad,
    openSavedHarbour,
    readCoins,
    readRecord,
    walkRoad,
    type Farmyard,
    standAtPost,
} from "./farmyard";
import { addTrait, setTrait } from "../writes";

//  The harbour's yard for its tests: the quay, its ship, its berth and
//  the store, on a new farm's harbour.

export const requireQuay = ({ farm }: Pick<Farmyard, "farm">) =>
    findQuay(farm.world) ?? expect.unreachable("no quay on the harbour");

/** The quay's ship record, whether at the berth or sailing out. */
export const readQuayShip = (yard: Pick<Farmyard, "farm">) =>
    requireQuay(yard).get(QuayTrait)?.ship ?? null;

/** The ship at the quay, null once it has cast off. */
export function readShip(yard: Pick<Farmyard, "farm">) {
    const ship = readQuayShip(yard);
    return ship?.sailedAtHours === null ? ship : null;
}

export const findBerth = ({ farm }: Pick<Farmyard, "farm">): Entity =>
    farm.world.query(BerthTrait)[0] ?? expect.unreachable("no berth");

/** Stands the farm's clock at `hour` of the farm's `day`. */
export function setClock(
    { farm }: Pick<Farmyard, "farm">,
    day: number,
    hour: number,
) {
    const authority = requireAuthority(farm.world);
    setTrait(authority, farm.world, FarmCalendarTrait, {
        day,
        isNight: hour < 6 || hour >= 18,
    });
    setTimeOfDay(authority, hour);
    stepSeconds(farm, 0.1);
}

/** The harbour on a new farm with its quay built outright at `hour` of
 *  `day`, as the last stage leaves it, the foundry open first where
 *  `isFoundryOpen`, and the day's ship docked. */
export async function openBuiltQuay(
    scene: Parameters<typeof openSavedHarbour>[0],
    { day = 1, hour = 8, isFoundryOpen = false }: HarbourOptions = {},
) {
    const yard = await openSavedHarbour(scene, null);
    setClock(yard, day, hour);
    if (isFoundryOpen) openFoundry(yard);
    buildQuay(yard);
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    return yard;
}

/** Builds `yard`'s quay outright. */
export function buildQuay(yard: Pick<Farmyard, "farm">) {
    setTrait(
        requireAuthority(yard.farm.world),
        requireQuay(yard),
        BuildStageTrait,
        { stage: quayRules.buildStages },
    );
}

/** Builds `yard`'s craft street outright. */
export function buildCraftStreet({ farm }: Pick<Farmyard, "farm">) {
    setTrait(
        requireAuthority(farm.world),
        findCraftStreet(farm.world) ??
            expect.unreachable("no craft street on the harbour"),
        BuildStageTrait,
        { stage: craftStreetRules.buildStages },
    );
}

/** The harbour's store, once the quay stands. */
export const requireStore = ({ farm }: Pick<Farmyard, "farm">): Entity =>
    findLarder(farm.world, LarderKind.Store) ??
    expect.unreachable("no store on the harbour");

/** What the store holds. */
export const readStore = (yard: Pick<Farmyard, "farm">) =>
    requireStore(yard).get(LarderTrait)?.goods ?? {};

/** Puts `goods` in the store outright. */
export function stockStore(
    yard: Pick<Farmyard, "farm">,
    goods: Partial<Record<FarmItem, number>>,
) {
    setTrait(
        requireAuthority(yard.farm.world),
        requireStore(yard),
        LarderTrait,
        { goods },
    );
    stepSeconds(yard.farm, 0.05);
}

/** The farm's day and hour a yard opens at. */
export interface ClockOptions {
    day?: number;
    hour?: number;
}

/** What the harbour's yard opens with: its farm day and hour, and
 *  whether the foundry stands open before the first ship docks. */
export interface HarbourOptions extends ClockOptions {
    isFoundryOpen?: boolean;
}

/** Has the smith forge all three tools on `yard`'s world. */
export function forgeEveryTool({ farm }: Pick<Farmyard, "farm">) {
    setTrait(requireAuthority(farm.world), farm.world, ForgedTrait, {
        tools: Object.values(ForgeTool),
    });
}

/** Opens the gallery's door, the ledge mouth, as its last stage does. */
export function openGalleryDoor({ farm }: Pick<Farmyard, "farm">) {
    keepMouthOpen(requireAuthority(farm.world), farm.world, MineDoor.Ledge);
}

/** Opens the foundry on `yard`'s world: the three tools forged and the
 *  gallery's door open. */
export function openFoundry(yard: Pick<Farmyard, "farm">) {
    forgeEveryTool(yard);
    openGalleryDoor(yard);
}

/** Takes the hill's bridge fence down on `yard`'s harbour. */
export function openHillSite({ farm }: Pick<Farmyard, "farm">) {
    const site = findHillSite(farm.world) ?? expect.unreachable("no hill site");
    setTrait(requireAuthority(farm.world), site, BuildStageTrait, {
        stage: hillRules.buildStages,
    });
}

/** Repairs `house` on `yard`'s harbour, so its villager moves in. */
export async function repairHillHouse(
    { farm }: Pick<Farmyard, "farm">,
    house: HillHouse,
) {
    const home =
        farm.world
            .query(HouseRepairTrait)
            .find((entity) => entity.get(HouseRepairTrait)?.house === house) ??
        expect.unreachable(`no ${house} house on the harbour`);
    setTrait(requireAuthority(farm.world), home, BuildStageTrait, {
        stage: hillHouseRules[house].buildStages,
    });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
}

/** Repairs `house` on `yard`'s harbour and hires its villager once at
 *  their post; the villager. */
export async function hireHillVillager(
    yard: Pick<Farmyard, "farm">,
    house: HillHouse,
) {
    await repairHillHouse(yard, house);
    const { world } = yard.farm;
    const job = hillHouseRules[house].job;
    const villager =
        world
            .query(VillagerJobTrait)
            .find((entity) => entity.get(VillagerJobTrait)?.job === job) ??
        expect.unreachable(`no ${job} villager on the harbour`);
    standAtPost(yard.farm, villager);
    addTrait(requireAuthority(world), villager, JobTrait);
    return villager;
}

/** The harbour with its quay built at `hour` of `day`, as
 *  `openBuiltQuay` leaves it, the hill open and `house` repaired, its
 *  villager moved in, at their post and hired. */
export async function openHillJob(
    scene: Parameters<typeof openSavedHarbour>[0],
    house: HillHouse,
    options: HarbourOptions = {},
) {
    const yard = await openBuiltQuay(scene, options);
    openHillSite(yard);
    const villager = await hireHillVillager(yard, house);
    return { ...yard, villager };
}

/** The harbour as the mine road's first two steps leave it: the quay
 *  built, Posy and Corin hired, Isla moved in and the craft street
 *  built, with no ship loaded by Corin yet. */
export async function openRunningTown(
    scene: Parameters<typeof openSavedHarbour>[0],
) {
    const yard = await openBuiltQuay(scene);
    openHillSite(yard);
    const posy = await hireHillVillager(yard, HillHouse.Stallkeeper);
    const corin = await hireHillVillager(yard, HillHouse.QuayHand);
    await repairHillHouse(yard, HillHouse.Carter);
    buildCraftStreet(yard);
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    return { ...yard, posy, corin };
}

/** A hill job's yard, as `openHillJob` opens it. */
export type HillJobYard = Awaited<ReturnType<typeof openHillJob>>;

export const openStall = (scene: Parameters<typeof openHillJob>[0]) =>
    openHillJob(scene, HillHouse.Stallkeeper);

/** The stallkeeper just after the first sale of a full tray, her next sale
 *  half a minute off. */
export async function openAfterFirstSale(
    scene: Parameters<typeof openHillJob>[0],
) {
    const yard = await openStall(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const till = findTill(world) ?? expect.unreachable("no till");
    addItem(authority, yard.villager, {
        item: findFreeGood(yard),
        count: stallJobRules.tray - 1,
    });
    setTrait(authority, till, TillTrait, {
        readyAtSeconds: readGameSeconds(world) + stallJobRules.saleSeconds,
    });
    return yard;
}

export const openQuay = (scene: Parameters<typeof openHillJob>[0]) =>
    openHillJob(scene, HillHouse.QuayHand);

export function standWorker(yard: HillJobYard, [x, y, z]: Readonly<Position>) {
    teleport(requireAuthority(yard.farm.world), yard.villager, {
        position: { x, y, z },
        keepVelocity: false,
    });
}

/** Walks off the harbour to the village and back, `seconds` away from
 *  it, the hour at the return the one `seconds` waited would reach. */
async function spendAwayFromHarbour(
    scene: Parameters<typeof openSavedHarbour>[0],
    yard: HillJobYard,
    seconds: number,
) {
    const there = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    leaveEarlier(there, FarmMap.Harbour, seconds);
    const day = there.farm.world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock");
    //  The time away ends at the hour the wait does, so both span the same
    //  hours of the villagers' day. The clock moves six hours a step at
    //  most, so the calendar meets every night and dawn of a span of days.
    for (let hours = (seconds * 24) / day.dayLengthSeconds; ; hours -= 6) {
        setTimeOfDay(
            requireAuthority(there.farm.world),
            (findTimeOfDay(there.farm.world) ?? 0) + Math.min(hours, 6),
        );
        if (hours <= 6) break;
        stepSeconds(there.farm, 0.05);
    }
    const back = await walkRoad(
        scene,
        there,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    stepSeconds(back.farm, 0.5);
    return back;
}

/** A time away from the harbour, held to the same seconds waited there. */
export interface HarbourAwayRow {
    seconds: number;
    /** The most coins the time away may pay under waiting.
     *  @defaultValue no most */
    within?: number;
}

/** What `holdHarbourToWait` takes: how to open the harbour with its job
 *  working, and each time away held to one wait of it. */
export interface HoldHarbourOptions extends Pick<HarbourPaceOptions, "open"> {
    rows: HarbourAwayRow[];
    /** Whether the wait jumps the night's still hours, as `holdToWait` takes
     *  it. */
    isNightJumped?: boolean;
}

/** Holds what a hill job pays the wallet through each of `rows`' times away
 *  to one wait on the harbour: never more, and no less than a row's
 *  `within` allows, each world opened fresh by `open`. Returns what each
 *  time away paid, and the seconds waiting first paid at, where the wait
 *  ran to it. */
export async function holdHarbourToWait(
    scene: Parameters<typeof openSavedHarbour>[0],
    { open, rows, isNightJumped }: HoldHarbourOptions,
) {
    const aways: number[] = [];
    for (const { seconds } of rows) {
        const { away, back } = await readHarbourAway(scene, { open, seconds });
        await back.farm.unmount();
        aways.push(away);
    }
    const stayed = await open(scene);
    const before = readCoins(stayed);
    const from = readGameSeconds(stayed.farm.world);
    let firstPaidSeconds: number | null = null;
    holdToWait({
        farm: stayed.farm,
        isNightJumped,
        count: () => {
            const paid = readCoins(stayed) - before;
            if (paid > 0)
                firstPaidSeconds ??= readGameSeconds(stayed.farm.world) - from;
            return paid;
        },
        rows: rows.map(({ seconds, within }, index) => ({
            name: `${seconds} s waited on the harbour`,
            atLeast: aways[index],
            bySeconds: seconds,
            within,
        })),
    });
    await stayed.farm.unmount();
    return { aways, firstPaidSeconds: firstPaidSeconds as number | null };
}

/** What a hill job pays the wallet through `seconds` spent away from the
 *  harbour on the village, opened fresh by `open`, and the walk back,
 *  which the caller unmounts. The walk back settles the span in one step,
 *  so it costs seconds where waiting it costs minutes. */
export async function readHarbourAway(
    scene: Parameters<typeof openSavedHarbour>[0],
    { open, seconds }: HarbourPaceOptions,
) {
    const left = await open(scene);
    const start = readCoins(left);
    const back = await spendAwayFromHarbour(scene, left, seconds);
    return { away: readCoins(back) - start, back };
}

/** What a hill job pays the wallet through `seconds` the game stood
 *  closed with the player on the harbour, opened fresh by `open`, and the
 *  load that followed, which the caller unmounts. The load runs the span
 *  in one settle, so it costs seconds where waiting it costs minutes. */
export async function readHarbourClosed(
    scene: Parameters<typeof openSavedHarbour>[0],
    { open, seconds }: HarbourPaceOptions,
) {
    const left = await open(scene);
    const start = readCoins(left);
    const record = readRecord(left.session);
    await left.farm.unmount();
    closeSaveFor(record, seconds);
    const back = await openSavedHarbour(scene, record);
    return { closed: readCoins(back) - start, back };
}

/** How to open the harbour with its job working, and the seconds spent away
 *  from it or closed. */
export interface HarbourPaceOptions {
    open: (
        scene: Parameters<typeof openSavedHarbour>[0],
    ) => Promise<HillJobYard>;
    seconds: number;
}

/** What `readHarbourAwayBeforePay` takes: how to open the harbour with its
 *  job working, and the seconds waiting on it first pays at. */
export interface BeforePayOptions extends Pick<HarbourPaceOptions, "open"> {
    firstPaidSeconds: number;
}

/** What a hill job pays the wallet through a time away that ends a second
 *  before waiting first pays, at `firstPaidSeconds`: nothing, since the time
 *  away never pays a sale or a load sooner than waiting, as
 *  `compareFirstLanding` finds for a crate. */
export async function readHarbourAwayBeforePay(
    scene: Parameters<typeof openSavedHarbour>[0],
    { open, firstPaidSeconds }: BeforePayOptions,
) {
    const { away, back } = await readHarbourAway(scene, {
        open,
        seconds: firstPaidSeconds - 1 - leavingSeconds,
    });
    await back.farm.unmount();
    return away;
}

/** The harbour with `house`'s villager at work and the store stocked:
 *  for the stall a good the day's ship does not ask, and for the quay
 *  what it asks. */
export async function openStockedHarbour(
    scene: Parameters<typeof openSavedHarbour>[0],
    house: HillHouse,
) {
    const yard = await openHillJob(scene, house);
    const ship = readShip(yard) ?? expect.unreachable("no ship");
    stockStore(
        yard,
        house === HillHouse.QuayHand
            ? (findShipOrder(ship.order)?.items ??
                  expect.unreachable("no order"))
            : { [findFreeGood(yard)]: 24 },
    );
    return yard;
}

/** The dearest good the stall buys that the day's ship does not ask. */
export function findFreeGood(yard: HillJobYard) {
    const reserve = readShipReserve(yard.farm.world);
    return (
        stallGoods.find(({ item }) => !reserve[item])?.item ??
        expect.unreachable("the ship asks every good")
    );
}
