// @vitest-environment node
import { describe, expect } from "vitest";
import { requireAuthority, setTrait, stepUntil } from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { holdSeason } from "../seasonHold";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { HillHouse } from "../../src/farm/hill";
import { FarmItem } from "../../src/farm/items";
import {
    findShipOrder,
    QuayTrait,
    readDayOrder,
    readShipCoins,
    readShipPhase,
    ShipPhase,
} from "../../src/farm/quay";
import { readFarmHours } from "../../src/farm/farmHours";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { it, readCoins } from "./farmyard";
import {
    openHillJob,
    readShip,
    readHarbourAway,
    requireQuay,
    stockStore,
    openQuay,
    readQuayShip,
    readStore,
    setClock,
    standWorker,
} from "./harbourYard";

it("charges both legs of the quay hand's first walk when his bag is empty", async ({
    scene,
}) => {
    const { away, back } = await readHarbourAway(scene, {
        open: async (each) => {
            const yard = await openQuay(each);
            const ship = readShip(yard) ?? expect.unreachable("no ship docked");
            const order =
                findShipOrder(ship.order) ?? expect.unreachable("no order");
            //  Start Corin at the berth so his bag stays empty until the
            //  player leaves.
            standWorker(yard, harbourPlaces.berthSide);
            stockStore(yard, order.items);
            return yard;
        },
        //  One leg takes about 13 seconds. Both take longer than this.
        seconds: 20,
    });
    await back.farm.unmount();
    expect(away).toBe(0);
}, 300_000);

it.for([false, true])(
    "pays a mixed load he carries through the time away with one wage, as waiting does, the load filling the ship: %s",
    { timeout: 600_000 },
    async (isFilling, { scene }) => {
        //  Two pies and a cake keep a wage of 8 of 48 coins in one load,
        //  paying 40, and of 7 in two, 4 of 28 and 3 of 20, paying 41.
        const load = { [FarmItem.ApplePie]: 2, [FarmItem.CarrotCake]: 1 };
        const open = async (each: Parameters<typeof openHillJob>[0]) => {
            const yard = await openQuay(each);
            const authority = requireAuthority(yard.farm.world);
            const quay = requireQuay(yard);
            const ship = readShip(yard) ?? expect.unreachable("no ship docked");
            const order =
                findShipOrder(ship.order) ?? expect.unreachable("no order");
            expect(order.items).toMatchObject({
                [FarmItem.ApplePie]: 6,
                [FarmItem.CarrotCake]: 4,
            });
            if (isFilling)
                setTrait(authority, quay, QuayTrait, {
                    ship: {
                        ...ship,
                        loaded: {
                            [FarmItem.ApplePie]: 4,
                            [FarmItem.CarrotCake]: 3,
                        },
                    },
                });
            for (const [item, count] of Object.entries(load))
                addItem(authority, yard.villager, { item, count });
            return yard;
        };
        const stayed = await open(scene);
        const before = readCoins(stayed);
        standWorker(stayed, harbourPlaces.berthSide);
        stepUntil(stayed.farm, () => readCoins(stayed) > before, {
            maxSeconds: 4,
        });
        const waited = readCoins(stayed) - before;
        await stayed.farm.unmount();
        const { away, back } = await readHarbourAway(scene, {
            open,
            seconds: 60,
        });
        await back.farm.unmount();
        expect(waited).toBeGreaterThanOrEqual(40);
        expect(away).toBe(waited);
    },
);

describe("the time away's return hour against the day's ship", () => {
    /** Corin hired on day 3 at 18:30 with day 3's ship gone, so the next
     *  ship is day 4's, and the store holding `goods`. */
    async function openAfterSailing(
        scene: Parameters<typeof openHillJob>[0],
        goods: Partial<Record<FarmItem, number>>,
    ) {
        const yard = await openHillJob(scene, HillHouse.QuayHand, {
            day: 2,
            hour: 8,
        });
        setClock(yard, 3, 18.5);
        setTrait(
            requireAuthority(yard.farm.world),
            requireQuay(yard),
            QuayTrait,
            { ship: null, lastDockedDay: 3 },
        );
        stockStore(yard, goods);
        return yard;
    }

    const hours = (count: number) => (count * farmDaySeconds) / 24;

    //  The ship berths at 7:10. Out of the season Corin's first load lands
    //  just before 8:00. The season's route from his house to the quay
    //  runs 2.3 m longer, round its solid pieces, so it lands just after, and
    //  the ship is gone by 9:00 in both.
    it.for([
        { name: "out of the season", isChristmas: false, back: 8 },
        { name: "in the season", isChristmas: true, back: 8.5 },
    ])(
        "loads the ship that berthed before the return, $name",
        { timeout: 300_000 },
        async ({ isChristmas, back: backHour }, { scene }) => {
            holdSeason(isChristmas);
            const order = readDayOrder(4, false);
            const { away, back } = await readHarbourAway(scene, {
                open: (each) => openAfterSailing(each, order.items),
                //  From 18:30 to the return hour the next day.
                seconds: hours(24 + backHour - 18.5),
            });
            const ship = readQuayShip(back);
            await back.farm.unmount();
            expect(ship?.order).toBe(order.name);
            expect(Object.keys(ship?.loaded ?? {})).not.toHaveLength(0);
            expect(away).toBeGreaterThan(0);
        },
    );

    it("loads nothing onto a ship still coming in at the return", async ({
        scene,
    }) => {
        const order = readDayOrder(4, false);
        const { away, back } = await readHarbourAway(scene, {
            open: (each) => openAfterSailing(each, order.items),
            //  From 18:30 to 7:05, before the ship berths.
            seconds: hours(12.58),
        });
        const ship = readQuayShip(back);
        const phase =
            ship && readShipPhase(ship, readFarmHours(back.farm.world));
        await back.farm.unmount();
        expect(ship?.order).toBe(order.name);
        expect(phase).toBe(ShipPhase.Coming);
        expect(ship?.loaded).toEqual({});
        expect(away).toBe(0);
    }, 300_000);

    it("loads a ship that sailed before the return up to its sail hour", async ({
        scene,
    }) => {
        const order = readDayOrder(3, false);
        const { away, back } = await readHarbourAway(scene, {
            open: async (each) => {
                const yard = await openHillJob(each, HillHouse.QuayHand, {
                    day: 2,
                    hour: 8,
                });
                setClock(yard, 3, 16);
                expect(readShip(yard)?.order).toBe(order.name);
                stockStore(yard, order.items);
                return yard;
            },
            //  From 16:00 to 19:30, past the sail hour.
            seconds: hours(3.5),
        });
        const standing = readShip(back);
        const record = requireQuay(back).get(QuayTrait);
        const store = readStore(back);
        await back.farm.unmount();
        expect(standing).toBeNull();
        expect(record?.lastDockedDay).toBe(3);
        expect(away).toBeGreaterThan(0);
        for (const [item, count] of Object.entries(order.items) as [
            FarmItem,
            number,
        ][])
            expect(store[item] ?? 0).toBeLessThan(count);
    }, 300_000);

    it("loads each day's ship through two days away", async ({ scene }) => {
        const first = readDayOrder(4, false);
        const second = readDayOrder(5, false);
        const { away, back } = await readHarbourAway(scene, {
            open: (each) =>
                openAfterSailing(each, { ...first.items, ...second.items }),
            //  From 18:30 on day 3 to 10:00 on day 5.
            seconds: hours(39.5),
        });
        const record = requireQuay(back).get(QuayTrait);
        const store = readStore(back);
        await back.farm.unmount();
        //  Each ship docks on its own day and leaves full, the second
        //  sailed early by 10:00, paid less Corin's wage of a coin in six.
        const full = readShipCoins(first) + readShipCoins(second);
        expect(record?.lastDockedDay).toBe(5);
        expect(store).toEqual({});
        expect(away).toBeLessThan(full);
        expect(away).toBeGreaterThanOrEqual(Math.floor((full * 5) / 6));
    }, 300_000);
});
