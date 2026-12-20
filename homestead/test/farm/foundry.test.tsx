import { act } from "react";
import { expect } from "vitest";
import { stepSeconds, stepUntil } from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { isFoundryOpen } from "../../src/farm/foundry";
import { FarmItem } from "../../src/farm/items";
import { findSaleLock, SaleLock } from "../../src/farm/book";
import { JobBlock, JobTrait } from "../../src/farm/jobs";
import { HillHouse } from "../../src/farm/hill";
import { readLarderFill } from "../../src/farm/larder";
import { readStallWorth } from "../../src/farm/orders";
import { findSale, readStallPrice } from "../../src/farm/plot";
import {
    foundryOrder,
    readDayOrder,
    readQuayReserve,
    readSettledQuay,
    readShipCoins,
    shipOrders,
    shipRules,
    type DockedShip,
    type QuayRecord,
} from "../../src/farm/quay";
import { readTillPay } from "../../src/farm/harbourJobs";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { FarmMap } from "../../src/farm/maps";
import { MineDoor } from "../../src/farm/mineRooms";
import { readDaySeconds } from "../../src/farm/workHours";
import { openMine, openMouth } from "./mineYard";
import {
    closeSaveFor,
    give,
    it,
    leaveEarlier,
    onRoad,
    walkRoad,
    openSavedHarbour,
    press,
    readCoins,
    readRecord,
    standAt,
    type Farmyard,
} from "./farmyard";
import {
    findBerth,
    forgeEveryTool,
    openBuiltQuay,
    openFoundry,
    openGalleryDoor,
    openHillJob,
    readShip,
    readStore,
    requireStore,
    setClock,
    stockStore,
} from "./harbourYard";

//  The foundry's ship and the ores' sale: once the three tools are
//  forged and the gallery's door is open, a docking ship may bring the
//  foundry's order, and copper and iron ore sell at the stall, at Posy's
//  till and into the store. A ship already at the quay keeps its order.

type Yard = Pick<Farmyard, "farm" | "character" | "player">;

/** The farm's day whose ship brings the foundry's order once it opens:
 *  the fifth of the rotation of five. */
const foundryDay = 4;

/** Stands at the pier's head and presses the berth. */
async function loadFromBag(yard: Yard) {
    await standAt(yard, harbourPlaces.berthSide);
    press(yard, findBerth(yard));
}

it("prices the foundry's order at the stall's prices, 217 as it loads and 434 full", () => {
    expect(foundryOrder.items).toEqual({
        [FarmItem.CopperOre]: 8,
        [FarmItem.Coal]: 4,
        [FarmItem.IronOre]: 4,
        [FarmItem.Amethyst]: 3,
    });
    expect(readStallWorth(foundryOrder.items)).toBe(217);
    expect(readShipCoins(foundryOrder)).toBe(434);
});

it("brings the foundry's order one day in five once the foundry opens, and never before", () => {
    const days = Array.from({ length: 20 }, (_, day) => day);
    expect(
        days.filter((day) => readDayOrder(day, false) === foundryOrder),
    ).toEqual([]);
    expect(
        days.filter((day) => readDayOrder(day, true) === foundryOrder),
    ).toEqual([4, 9, 14, 19]);
    for (const day of days)
        expect(shipOrders).toContain(readDayOrder(day, false));
});

/** A ship that docked at 7:00 of `day` with `order` and `loaded`. */
const dockedOn = (
    day: number,
    order: string,
    loaded: DockedShip["loaded"],
): QuayRecord => ({
    ship: {
        order,
        dockedAtHours: day * 24 + shipRules.dockHour,
        sailsAtHours: day * 24 + shipRules.sailHour,
        loaded,
        sailedAtHours: null,
    },
    lastDockedDay: day,
});

it("keeps the order and cargo of a ship at the quay as the foundry opens, and brings the foundry's order at the next docking on its day", () => {
    const steady = readDayOrder(foundryDay, false);
    const record = dockedOn(foundryDay, steady.name, { [FarmItem.Bread]: 2 });
    const noon = {
        day: foundryDay,
        nowHours: foundryDay * 24 + 12,
        isFoundryOpen: true,
    };
    expect(readSettledQuay(record, noon)).toEqual(record);
    expect(readQuayReserve(record, noon)).toEqual(
        readQuayReserve(record, { ...noon, isFoundryOpen: false }),
    );

    //  The quay's choice and the goods set aside for the next ship read
    //  the same rule, so nothing waits for a ship that will not come.
    const next = foundryDay + 5;
    const lastSailed = dockedOn(
        next - 1,
        readDayOrder(next - 1, true).name,
        {},
    );
    const dawn = { day: next, nowHours: next * 24 + 6.5 };
    expect(
        readQuayReserve(
            { ...lastSailed, ship: null },
            { ...dawn, isFoundryOpen: true },
        ),
    ).toEqual(foundryOrder.items);
    expect(
        readQuayReserve(
            { ...lastSailed, ship: null },
            { ...dawn, isFoundryOpen: false },
        ),
    ).toEqual(readDayOrder(next, false).items);
    const docked = readSettledQuay(
        { ...lastSailed, ship: null },
        { day: next, nowHours: next * 24 + 7.5, isFoundryOpen: true },
    );
    expect(docked.ship?.order).toBe(foundryOrder.name);
});

/** Each half of the foundry's rule alone. */
const halves = [
    {
        half: "the three tools forged",
        open: forgeEveryTool,
        waits: SaleLock.Gallery,
    },
    {
        half: "the gallery's door open",
        open: openGalleryDoor,
        waits: SaleLock.Tools,
    },
];

it.for(halves)(
    "brings no foundry ship and buys no ore at the stall, the store or the book with $half alone",
    { timeout: 120_000 },
    async ({ open, waits }, { scene }) => {
        const yard = await openBuiltQuay(scene, { day: foundryDay - 1 });
        open(yard);
        const { world } = yard.farm;
        expect(isFoundryOpen(world)).toBe(false);
        setClock(yard, foundryDay, 7.5);
        expect(readShip(yard)?.order).toBe(
            readDayOrder(foundryDay, false).name,
        );

        give(yard, { [FarmItem.CopperOre]: 5, [FarmItem.IronOre]: 3 });
        expect(findSale(world, yard.character)).toBeNull();
        expect(readStallPrice(world, FarmItem.CopperOre)).toBeUndefined();
        expect(readStallPrice(world, FarmItem.IronOre)).toBeUndefined();
        expect(findSaleLock(world, FarmItem.CopperOre)).toBe(waits);
        expect(findSaleLock(world, FarmItem.IronOre)).toBe(waits);
        expect(
            readLarderFill(world, requireStore(yard), yard.character),
        ).toEqual({});
    },
);

it("docks the foundry's ship on its day once the foundry opens, loads its ores, and buys them at the stall and the store", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, {
        day: foundryDay,
        isFoundryOpen: true,
    });
    const { world } = yard.farm;
    expect(isFoundryOpen(world)).toBe(true);
    expect(readShip(yard)).toMatchObject({
        order: foundryOrder.name,
        loaded: {},
    });

    give(yard, { [FarmItem.CopperOre]: 3 });
    expect(findSale(world, yard.character)).toEqual({
        item: FarmItem.CopperOre,
        price: 10,
        count: 3,
    });
    expect(readStallPrice(world, FarmItem.IronOre)).toBe(15);
    expect(readLarderFill(world, requireStore(yard), yard.character)).toEqual({
        [FarmItem.CopperOre]: 3,
    });

    give(yard, { ...foundryOrder.items, [FarmItem.CopperOre]: 5 });
    await loadFromBag(yard);
    expect(readCoins(yard)).toBe(readShipCoins(foundryOrder));
    expect(countItem(yard.character, FarmItem.CopperOre)).toBe(0);
}, 120_000);

it("keeps a ship's order and cargo through the foundry's opening and a save, and docks the foundry's ship at the next docking on its day", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: foundryDay });
    const steady = readDayOrder(foundryDay, false);
    expect(readShip(yard)?.order).toBe(steady.name);
    const [item] = Object.keys(steady.items) as FarmItem[];
    if (!item) expect.unreachable("an order with no goods");
    give(yard, { [item]: 2 });
    await loadFromBag(yard);
    const aboard = readShip(yard);
    expect(aboard?.loaded).toEqual({ [item]: 2 });

    openFoundry(yard);
    stepSeconds(yard.farm, 1);
    expect(readShip(yard)).toEqual(aboard);

    const record = readRecord(yard.session);
    await yard.farm.unmount();
    const back = await openSavedHarbour(scene, record);
    expect(isFoundryOpen(back.farm.world)).toBe(true);
    expect(readShip(back)).toEqual(aboard);

    setClock(back, foundryDay + 5, 7.5);
    expect(readShip(back)).toMatchObject({
        order: foundryOrder.name,
        loaded: {},
    });
    give(back, { [FarmItem.IronOre]: 2 });
    await loadFromBag(back);
    const loaded = readRecord(back.session);
    await back.farm.unmount();
    const reloaded = await openSavedHarbour(scene, loaded);
    expect(readShip(reloaded)).toMatchObject({
        order: foundryOrder.name,
        loaded: { [FarmItem.IronOre]: 2 },
    });
    await reloaded.farm.unmount();
}, 300_000);

it("leaves the store's ore to the smith at Posy's till until the gallery's door opens, then sells it at the stall's price less her wage", async ({
    scene,
}) => {
    const yard = await openHillJob(scene, HillHouse.Stallkeeper);
    forgeEveryTool(yard);
    stockStore(yard, { [FarmItem.CopperOre]: 6 });
    const before = readCoins(yard);
    //  She finds nothing she may sell in it, and holds there.
    stepUntil(
        yard.farm,
        () => yard.villager.get(JobTrait)?.blocked === JobBlock.StoreEmpty,
        { maxSeconds: 120 },
    );
    stepSeconds(yard.farm, 10);
    expect(readCoins(yard)).toBe(before);
    expect(readStore(yard)).toEqual({ [FarmItem.CopperOre]: 6 });
    expect(yard.villager.get(JobTrait)?.blocked).toBe(JobBlock.StoreEmpty);

    openGalleryDoor(yard);
    stepUntil(yard.farm, () => readCoins(yard) > before, { maxSeconds: 200 });
    expect(readCoins(yard) - before).toBe(readTillPay(FarmItem.CopperOre, 1));
    expect(readTillPay(FarmItem.CopperOre, 1)).toBe(9);
}, 300_000);

//  A load runs the closed hours on the kept harbour's timeline, so the
//  ship it reserves for at dawn is the foundry's.
it("sells none of the foundry's order through closed time that crosses its dawn, and sells the ore past it", async ({
    scene,
}) => {
    const yard = await openHillJob(scene, HillHouse.Stallkeeper, {
        day: foundryDay - 1,
        hour: 22,
        isFoundryOpen: true,
    });
    const spare = 6;
    stockStore(yard, {
        ...foundryOrder.items,
        [FarmItem.CopperOre]:
            (foundryOrder.items[FarmItem.CopperOre] ?? 0) + spare,
    });
    const before = readCoins(yard);
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    closeSaveFor(record, 600);
    const back = await openSavedHarbour(scene, record);
    await act(async () => undefined);
    expect(isFoundryOpen(back.farm.world)).toBe(true);
    //  She sells the spare ore, never past what the ship asks.
    const sold = readCoins(back) - before;
    expect(sold).toBeGreaterThan(0);
    expect(sold).toBeLessThanOrEqual(readTillPay(FarmItem.CopperOre, spare));
    const { [FarmItem.CopperOre]: copper, ...rest } = readStore(back);
    const { [FarmItem.CopperOre]: asked, ...restAsked } = foundryOrder.items;
    expect(copper).toBeGreaterThanOrEqual(asked ?? 0);
    expect(rest).toEqual(restAsked);
    expect(readShip(back)?.order).toBe(foundryOrder.name);
    await back.farm.unmount();
}, 600_000);

/** The mountainside loaded again from the record `session` keeps, the
 *  mine yard `mine` unmounted first. */
async function reopenMine(
    scene: Parameters<typeof openMine>[0],
    session: Parameters<typeof readRecord>[0],
    mine: Pick<Yard, "farm">,
) {
    const record = readRecord(session);
    await mine.farm.unmount();
    return { ...(await openMine(scene, record)), map: FarmMap.Mine };
}

//  The harbour left behind runs on only when something reads it, so the
//  door's press settles it under the rules it had: the ship that docked
//  before the door opened keeps the bakery's order.
it.for([
    { way: "a return by road", isReloaded: false },
    { way: "a reload while still away", isReloaded: true },
])(
    "keeps the bakery's order of a ship that docked on the harbour left behind before the gallery's door opened, through $way",
    { timeout: 300_000 },
    async ({ isReloaded }, { scene }) => {
        const yard = await openBuiltQuay(scene, {
            day: foundryDay - 1,
            hour: 20,
        });
        forgeEveryTool(yard);
        const mine = await walkRoad(
            scene,
            yard,
            onRoad(FarmMap.Harbour, FarmMap.Mine),
        );
        //  Left at 20:00 the evening before, back at noon: day 4's ship
        //  docked at 7:00 while the door was shut.
        setClock(mine, foundryDay, 12);
        const daySeconds =
            readDaySeconds(mine.farm.world) ?? expect.unreachable("no day");
        leaveEarlier(mine, FarmMap.Harbour, (16 * daySeconds) / 24);
        await openMouth({ ...mine, session: yard.session }, MineDoor.Ledge);
        expect(isFoundryOpen(mine.farm.world)).toBe(true);

        //  The save session stays the one the harbour opened with.
        const away = isReloaded
            ? await reopenMine(scene, yard.session, mine)
            : mine;
        const back = await walkRoad(
            scene,
            away,
            onRoad(FarmMap.Mine, FarmMap.Harbour),
        );
        expect(readShip(back)?.order).toBe(
            readDayOrder(foundryDay, false).name,
        );
        await back.farm.unmount();
    },
);
