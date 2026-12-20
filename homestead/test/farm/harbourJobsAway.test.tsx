// @vitest-environment node
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { HillHouse } from "../../src/farm/hill";
import { readTillPay, stallJobRules } from "../../src/farm/harbourJobs";
import { FarmItem } from "../../src/farm/items";
import { readDayOrder } from "../../src/farm/quay";
import { findTill, TillTrait } from "../../src/farm/till";
import { it } from "./farmyard";
import {
    findFreeGood,
    openHillJob,
    setClock,
    readShip,
    readHarbourAway,
    readStore,
    stockStore,
    openStall,
} from "./harbourYard";

it.for([45, 10])(
    "sells what she already carries through the time away at the till's pace, never at once, %s s away",
    { timeout: 300_000 },
    async (seconds, { scene }) => {
        //  Left just after the first sale of a full tray, her next sale
        //  half a minute off: the time away sells none in 10 s, and one at
        //  most in 45 s. The extended file compares each with waiting.
        let good = FarmItem.BreadPudding;
        const { away, back } = await readHarbourAway(scene, {
            open: async (each) => {
                const yard = await openStall(each);
                good = findFreeGood(yard);
                const { world } = yard.farm;
                const authority = requireAuthority(world);
                const till = findTill(world) ?? expect.unreachable("no till");
                addItem(authority, yard.villager, {
                    item: good,
                    count: stallJobRules.tray - 1,
                });
                setTrait(authority, till, TillTrait, {
                    readyAtSeconds:
                        readGameSeconds(world) + stallJobRules.saleSeconds,
                });
                return yard;
            },
            seconds,
        });
        await back.farm.unmount();

        if (seconds > stallJobRules.saleSeconds)
            expect(away).toBeLessThanOrEqual(
                readTillPay(
                    good,
                    Math.floor(seconds / stallJobRules.saleSeconds),
                ),
            );
        else expect(away).toBe(0);
    },
);

it("charges a lone good in the store its whole walk through the time away", async ({
    scene,
}) => {
    const { away, back } = await readHarbourAway(scene, {
        open: async (each) => {
            const yard = await openStall(each);
            stockStore(yard, { [findFreeGood(yard)]: 1 });
            return yard;
        },
        seconds: 40,
    });
    await back.farm.unmount();
    expect(away).toBe(0);
}, 300_000);

it("sells a lone good in the store through the time away", async ({
    scene,
}) => {
    const { away, back } = await readHarbourAway(scene, {
        open: async (each) => {
            const yard = await openStall(each);
            stockStore(yard, { [findFreeGood(yard)]: 1 });
            return yard;
        },
        seconds: 600,
    });
    await back.farm.unmount();

    expect(away).toBeGreaterThan(0);
}, 300_000);

it("sells none of the stock the day's ship asks through time away it sails in, and what it leaves free", async ({
    scene,
}) => {
    let free = FarmItem.BreadPudding;
    const { away, back } = await readHarbourAway(scene, {
        open: async (each) => {
            const yard = await openHillJob(each, HillHouse.Stallkeeper, {
                day: 2,
                hour: 8,
            });
            //  The opening ship sails at 20:00, and day 3's docks at 7:00.
            setClock(yard, 3, 13.5);
            expect(readShip(yard)?.order).toBe(readDayOrder(3, false).name);
            free = findFreeGood(yard);
            stockStore(yard, { [FarmItem.Bread]: 6, [free]: 6 });
            return yard;
        },
        //  From 13:30 to 19:18, past the 19:00 sailing.
        seconds: (5.8 * farmDaySeconds) / 24,
    });
    const store = readStore(back);
    await back.farm.unmount();

    expect(away).toBeGreaterThan(0);
    expect(store[FarmItem.Bread]).toBe(6);
    expect(store[free] ?? 0).toBeLessThan(6);
}, 300_000);
