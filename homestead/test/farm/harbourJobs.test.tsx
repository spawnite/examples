// @vitest-environment node
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { addItem, countItem, removeItem } from "@spawnite/engine/inventory";
import { OrderTrait } from "@spawnite/engine/orders";
import { removePlayer } from "@spawnite/engine/testing";
import {
    quayJobRules,
    readTillPay,
    stallJobRules,
} from "../../src/farm/harbourJobs";
import { FarmItem } from "../../src/farm/items";
import {
    findBoxStand,
    findStationPlace,
    JobBlock,
    JobTrait,
    VillagerJob,
    VillagerJobTrait,
} from "../../src/farm/jobs";
import { stallGoods } from "../../src/farm/plot";
import {
    findShipOrder,
    readShipCoins,
    readShipReserve,
    shipRules,
} from "../../src/farm/quay";
import { DayTallyTrait } from "../../src/farm/tally";
import { findTill, TillTrait } from "../../src/farm/till";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { it, openSavedHarbour, readCoins, readRecord } from "./farmyard";
import {
    findFreeGood,
    readShip,
    readQuayShip,
    readStore,
    requireStore,
    stockStore,
    type HillJobYard,
    openQuay,
    openStall,
    standWorker,
} from "./harbourYard";
import { addTrait, removeTrait, setTrait } from "../writes";

//  The hill's two standing jobs on the harbour: the stallkeeper sells the
//  store's goods at the produce stall, never what the day's ship asks,
//  and the quay hand carries them to the docked ship, each paying the
//  wallet less a wage of one coin in six, live and through the time away.

/** The ship coins the day's tally has counted. */
const readShipTally = (yard: HillJobYard) =>
    yard.farm.world.get(DayTallyTrait)?.shipCoins ??
    expect.unreachable("no day tally");

function standWorkerAtStore(yard: HillJobYard) {
    const [x, y, z] =
        findBoxStand(requireStore(yard)) ??
        expect.unreachable("no store stand");
    standWorker(yard, [x, y + 0.5, z]);
}

/** Lets the current station's act finish before moving to the next one. */
function finishStationWork(yard: HillJobYard) {
    const station = yard.villager.get(OrderTrait)?.station;
    stepUntil(
        yard.farm,
        () => yard.villager.get(OrderTrait)?.station !== station,
        { maxSeconds: 2 },
    );
}

/** Lets Posy pick up a tray and sell its first good. */
function sellFirstGood(yard: HillJobYard, good: FarmItem) {
    const { world } = yard.farm;
    const till = findTill(world) ?? expect.unreachable("no produce stall till");
    const [x, y, z] =
        findStationPlace(till) ?? expect.unreachable("no till position");
    stockStore(yard, { [good]: stallJobRules.tray });
    standWorkerAtStore(yard);
    stepUntil(yard.farm, () => countItem(yard.villager, good) > 0, {
        maxSeconds: 4,
    });
    finishStationWork(yard);
    standWorker(yard, [x, y + 0.5, z]);
    const before = readCoins(yard);
    stepUntil(yard.farm, () => readCoins(yard) > before, { maxSeconds: 4 });
    return till;
}

//  The extended file sells her whole tray at the same pace.
it("sells the store's goods one at a time at the produce stall, a sale each half minute, each paying the stall's price less her wage", async ({
    scene,
}) => {
    const yard = await openStall(scene);
    const good = findFreeGood(yard);
    const { world } = yard.farm;
    const before = readCoins(yard);
    const till = sellFirstGood(yard, good);
    expect(readCoins(yard) - before).toBe(readTillPay(good, 1));
    //  The day's tally counts the sale under its good and her job both.
    const tally = world.get(DayTallyTrait) ?? expect.unreachable("no tally");
    expect(tally.jobGoods[VillagerJob.Stall]).toEqual({ [good]: 1 });
    expect(tally.jobCoins[VillagerJob.Stall]).toBe(readTillPay(good, 1));
    expect(tally.goodsCoins[good]).toBe(readTillPay(good, 1));
    const now = readGameSeconds(world);
    const sale = till.get(TillTrait) ?? expect.unreachable("no till record");
    expect(sale.readyAtSeconds - now).toBeCloseTo(stallJobRules.saleSeconds, 1);
    //  Resume just before the next sale. The extended case waits out the
    //  whole interval on the harbour.
    setTrait(requireAuthority(world), till, TillTrait, {
        readyAtSeconds: now + 2,
    });
    stepSeconds(yard.farm, 1.9);
    expect(readCoins(yard) - before).toBe(readTillPay(good, 1));
    stepSeconds(yard.farm, 0.2);
    expect(readCoins(yard) - before).toBe(readTillPay(good, 2));
    expect(readTillPay(good, 1)).toBeLessThan(
        stallGoods.find(({ item }) => item === good)?.price ?? 0,
    );
}, 300_000);

for (const isDismissed of [false, true])
    it(`waits out the till's wait after a reload with no time skipped, her tray in hand${isDismissed ? ", dismissed before the save and hired again after" : ""}`, async ({
        scene,
    }) => {
        const yard = await openStall(scene);
        const good = findFreeGood(yard);
        sellFirstGood(yard, good);
        expect(countItem(yard.villager, good)).toBeGreaterThan(0);
        //  Her tray's last good sold, so the save keeps her nothing.
        if (isDismissed) {
            const writer = requireAuthority(yard.farm.world);
            removeItem(writer, yard.villager, {
                item: good,
                count: countItem(yard.villager, good),
            });
            removeTrait(writer, yard.villager, JobTrait);
        }
        const record = readRecord(yard.session);
        const coins = readCoins(yard);
        await yard.farm.unmount();

        const back = await openSavedHarbour(scene, record);
        const posy =
            back.farm.world
                .query(VillagerJobTrait)
                .find(
                    (each) =>
                        each.get(VillagerJobTrait)?.job === VillagerJob.Stall,
                ) ?? expect.unreachable("no stallkeeper after the reload");
        //  Hired again, with a good brought from the store.
        if (isDismissed) {
            const writer = requireAuthority(back.farm.world);
            addTrait(writer, posy, JobTrait);
            addItem(writer, posy, { item: good, count: 1 });
        }
        stepSeconds(back.farm, stallJobRules.saleSeconds - 2);

        expect(readCoins(back)).toBe(coins);
    }, 300_000);

it("never sells a good the day's ship still asks, and waits on the store", async ({
    scene,
}) => {
    const yard = await openStall(scene);
    const reserve = readShipReserve(yard.farm.world);
    expect(Object.keys(reserve).length).toBeGreaterThan(0);
    stockStore(yard, reserve);
    const before = readCoins(yard);
    standWorkerAtStore(yard);
    stepSeconds(yard.farm, 1);
    expect(readCoins(yard)).toBe(before);
    expect(readStore(yard)).toEqual(reserve);
    expect(yard.villager.get(JobTrait)?.blocked).toBe(
        JobBlock.StoreKeptForShip,
    );
}, 300_000);

it("carries the store's goods the ship asks to the berth, paid at the stall's price and the full ship's bonus, less his wage", async ({
    scene,
}) => {
    const yard = await openQuay(scene);
    const ship = readShip(yard) ?? expect.unreachable("no ship docked");
    const order = findShipOrder(ship.order) ?? expect.unreachable("no order");
    stockStore(yard, order.items);
    const before = readCoins(yard);
    const tallied = readShipTally(yard);
    for (const [item, count] of Object.entries(order.items)) {
        for (
            let remaining = count;
            remaining > 0;
            remaining -= quayJobRules.load
        ) {
            standWorkerAtStore(yard);
            stepUntil(yard.farm, () => countItem(yard.villager, item) > 0, {
                maxSeconds: 4,
            });
            finishStationWork(yard);
            standWorker(yard, harbourPlaces.berthSide);
            stepUntil(yard.farm, () => countItem(yard.villager, item) === 0, {
                maxSeconds: 4,
            });
            if (readShip(yard)) finishStationWork(yard);
        }
    }
    const paid = readCoins(yard) - before;
    //  The day's tally counts what the wallet took, the wage left out.
    expect(readShipTally(yard) - tallied).toBe(paid);
    expect(readQuayShip(yard)?.loaded).toEqual(order.items);
    expect(readShip(yard)).toBeNull();
    expect(paid).toBeLessThan(readShipCoins(order));
    expect(paid).toBeGreaterThanOrEqual(
        readShipCoins(order) - Math.ceil(readShipCoins(order) / 6),
    );
    expect(readStore(yard)).toEqual({});
}, 300_000);

it("says whether the store is empty or holds nothing the ship asks", async ({
    scene,
}) => {
    const yard = await openQuay(scene);
    stepSeconds(yard.farm, 0.2);
    expect(yard.villager.get(JobTrait)?.blocked).toBe(JobBlock.StoreEmpty);
    stockStore(yard, { [findFreeGood(yard)]: quayJobRules.load });
    stepSeconds(yard.farm, 0.2);
    expect(yard.villager.get(JobTrait)?.blocked).toBe(
        JobBlock.StoreLacksShipGoods,
    );
}, 300_000);

it("loads nothing while the land has no player to pay", async ({ scene }) => {
    const yard = await openQuay(scene);
    const ship = readShip(yard) ?? expect.unreachable("no ship docked");
    const order = findShipOrder(ship.order) ?? expect.unreachable("no order");
    for (const [item, count] of Object.entries(order.items))
        addItem(requireAuthority(yard.farm.world), yard.villager, {
            item,
            count,
        });
    standWorker(yard, harbourPlaces.berthSide);
    removePlayer(yard.farm.world, yard.player);
    stockStore(yard, order.items);
    stepSeconds(yard.farm, 1);
    expect(readShip(yard)?.loaded).toEqual({});
}, 300_000);

it("waits for a ship while none stands at the berth", async ({ scene }) => {
    const yard = await openQuay(scene);
    setTimeOfDay(requireAuthority(yard.farm.world), shipRules.sailHour + 0.5);
    stepUntil(
        yard.farm,
        () => yard.villager.get(JobTrait)?.blocked === JobBlock.NoShip,
        { maxSeconds: 3 },
    );
    expect(yard.villager.get(JobTrait)?.blocked).toBe(JobBlock.NoShip);
}, 300_000);
