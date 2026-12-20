// @vitest-environment node
import { requireAuthority, stepSeconds } from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { describe, expect } from "vitest";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { FarmItem } from "../../src/farm/items";
import { mineJobRules } from "../../src/farm/mineJob";
import { closeSaveFor, it, openResumedFarm, readRecord } from "./farmyard";
import {
    countLoad,
    countMinerGoods,
    findIsla,
    spendAwayFromWorkings,
    openPreparedMiner,
} from "./minerYard";

/** Seconds of a farm hour. */
const hourSeconds = farmDaySeconds / 24;

/** The farm hour her overnight tests open at, so the hours to her
 *  shift's end at nine, with its noon hour, hold several loads. */
const morningHour = 9;

describe("Isla's time away", () => {
    it("mines as much through two short departures as through one as long, within a load", async ({
        scene,
    }) => {
        const seconds = 5 * 60;
        const twice = await openPreparedMiner(scene);
        const first = await spendAwayFromWorkings(scene, twice, { seconds });
        const second = await spendAwayFromWorkings(scene, first, { seconds });
        const short = countMinerGoods(second);
        await second.farm.unmount();
        const once = await openPreparedMiner(scene);
        const back = await spendAwayFromWorkings(scene, once, {
            seconds: 2 * seconds,
        });
        const long = countMinerGoods(back);
        await back.farm.unmount();

        expect(long).toBeGreaterThan(0);
        expect(Math.abs(short - long)).toBeLessThanOrEqual(
            mineJobRules.loadUnits,
        );
    }, 240_000);

    //  A night slept on another map counts toward the workings' time
    //  away, as `mapsAway.test.tsx` shows for the farm.
    it("mines nothing through a night away past her shift's end", async ({
        scene,
    }) => {
        const day = await openPreparedMiner(scene, morningHour);
        //  To ten at night, past the shift's end, where she tips what
        //  her cart holds.
        const toEnd = await spendAwayFromWorkings(scene, day, {
            seconds: 13 * hourSeconds,
        });
        const shift = countMinerGoods(toEnd);
        await toEnd.farm.unmount();
        const night = await openPreparedMiner(scene, morningHour);
        //  To six in the morning, before her day brings her back at half
        //  past.
        const back = await spendAwayFromWorkings(scene, night, {
            seconds: 21 * hourSeconds,
        });

        expect(shift).toBeGreaterThan(0);
        expect(countMinerGoods(back)).toBe(shift);
        await back.farm.unmount();
    }, 240_000);

    it("mines nothing through a reload overnight past her shift's end", async ({
        scene,
    }) => {
        /** What she holds after the game stood closed `hours` from her
         *  morning. */
        async function closeFor(hours: number) {
            const yard = await openPreparedMiner(scene, morningHour);
            const record = readRecord(yard.session);
            await yard.farm.unmount();
            closeSaveFor(record, hours * hourSeconds);
            const loaded = await openResumedFarm(scene, record);
            stepSeconds(loaded.farm, 0.5);
            const goods = countMinerGoods(loaded);
            await loaded.farm.unmount();
            return goods;
        }
        const shift = await closeFor(12);
        expect(shift).toBeGreaterThan(0);
        expect(await closeFor(21)).toBe(shift);
    }, 240_000);

    it("keeps her cart through a save made before she tips", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        addItem(requireAuthority(yard.farm.world), findIsla(yard), {
            item: FarmItem.Coal,
            count: mineJobRules.loadUnits - 2,
        });
        const carried = countLoad(yard);
        const goods = countMinerGoods(yard);
        const record = readRecord(yard.session);
        await yard.farm.unmount();
        const loaded = await openResumedFarm(scene, record);
        stepSeconds(loaded.farm, 0.1);
        expect(countLoad(loaded)).toBe(carried);
        expect(countMinerGoods(loaded)).toBe(goods);
        await loaded.farm.unmount();
    }, 60_000);
});
