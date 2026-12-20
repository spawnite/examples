// @vitest-environment node
import { expect } from "vitest";
import {
    findTimeOfDay,
    readGameSeconds,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { addItem } from "@spawnite/engine/inventory";
import { readAreaCoins } from "../../src/farm/areaCoins";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { readFarmHours } from "../../src/farm/farmHours";
import { readTillPay, stallJobRules } from "../../src/farm/harbourJobs";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { settleKeptMaps } from "../../src/farm/keptRun";
import { FarmMap } from "../../src/farm/maps";
import { listCoinShares } from "../../src/farm/NightReport";
import {
    createEmptyNightRun,
    DayTallyTrait,
    fileNightReport,
    NightReportTrait,
} from "../../src/farm/tally";
import { findTill, TillTrait } from "../../src/farm/till";
import { it, leaveEarlier, onRoad, readCoins, walkRoad } from "./farmyard";
import {
    findFreeGood,
    openQuay,
    openStall,
    readHarbourAway,
    stockStore,
    type HillJobYard,
} from "./harbourYard";
import { runInStep } from "./jobLandYard";

//  A sale the stallkeeper settles while the player is off the harbour
//  counts in the next morning's report where its own farm hour falls
//  after the last wake, and the arrival card and the world map's chip
//  count it as they did.

/** The coins the morning report leads with, filed at this step. */
function readMorningCoins(yard: Pick<HillJobYard, "farm">) {
    runInStep(yard, (step) =>
        fileNightReport(step, { night: createEmptyNightRun(), bedCoins: 0 }),
    );
    const report = yard.farm.world.get(NightReportTrait);
    if (!report) throw new Error("no night report");
    return listCoinShares(report.day, report.night).reduce(
        (sum, { coins }) => sum + coins,
        0,
    );
}

/** The coins the arrival card and the world map's chip show for the
 *  harbour. */
const readOtherCards = ({ farm }: Pick<HillJobYard, "farm">) => ({
    arrival: farm.world.get(ArrivalReportTrait)?.coins,
    map: readAreaCoins(farm.world, FarmMap.Harbour),
});

it("counts a stall sale settled on a same-day return in the next morning's report", async ({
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
    expect(away).toBeGreaterThan(0);
    expect(readOtherCards(back)).toEqual({ arrival: away, map: away });
    expect(readMorningCoins(back)).toBe(away);
    await back.farm.unmount();
}, 300_000);

/** The morning report filed at this step, its coins in all, and what it
 *  counts under `job`'s row. */
function readMorning(yard: Pick<HillJobYard, "farm">, job: VillagerJob) {
    const coins = readMorningCoins(yard);
    const day = yard.farm.world.get(NightReportTrait)?.day;
    return {
        coins,
        jobCoins: day?.jobCoins[job] ?? 0,
        goods: day?.jobGoods[job],
    };
}

/** The last wake, `seconds` of the day clock from now, as a sleep on
 *  another map would set it. */
function setLastWake({ farm }: Pick<HillJobYard, "farm">, seconds: number) {
    setTrait(requireAuthority(farm.world), farm.world, DayTallyTrait, {
        fromHours: readFarmHours(farm.world) + (seconds * 24) / farmDaySeconds,
    });
}

//  Her tray sells a good every half minute from the open, five in all: a
//  wake 75 s on leaves the first two to the arrival card alone, and a
//  wake after the return leaves them all.
it.for([
    {
        wakeSeconds: 75,
        sales: 3,
        span: "only the part after a wake inside the span",
    },
    {
        wakeSeconds: 300,
        sales: 0,
        span: "none of a span the last wake came after",
    },
])(
    "counts $span in the morning's report",
    { timeout: 300_000 },
    async ({ wakeSeconds, sales }, { scene }) => {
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
                setLastWake(yard, wakeSeconds);
                return yard;
            },
            seconds: 240,
        });
        const pay = readTillPay(good, 1);
        expect(away).toBe(pay * (stallJobRules.tray - 1));
        expect(readOtherCards(back)).toEqual({ arrival: away, map: away });
        expect(readMorning(back, VillagerJob.Stall)).toEqual({
            coins: pay * sales,
            jobCoins: pay * sales,
            goods: sales > 0 ? { [good]: sales } : undefined,
        });
        await back.farm.unmount();
    },
);

//  Two pies and a cake Corin carries load at the berth as the return
//  settles the time away, paying 40 coins less his wage. A wake between
//  the load and the return leaves it out, so the load's own hour counts.
it.for([
    { wakeSeconds: -60, isCounted: true },
    { wakeSeconds: 55, isCounted: false },
    { wakeSeconds: 120, isCounted: false },
])(
    "counts Corin's load a return settles only where it came after the last wake, %o",
    { timeout: 300_000 },
    async ({ wakeSeconds, isCounted }, { scene }) => {
        const { away, back } = await readHarbourAway(scene, {
            open: async (each) => {
                const yard = await openQuay(each);
                const authority = requireAuthority(yard.farm.world);
                for (const [item, count] of Object.entries({
                    [FarmItem.ApplePie]: 2,
                    [FarmItem.CarrotCake]: 1,
                }))
                    addItem(authority, yard.villager, { item, count });
                setLastWake(yard, wakeSeconds);
                return yard;
            },
            seconds: 60,
        });
        expect(away).toBeGreaterThan(0);
        expect(readOtherCards(back)).toEqual({ arrival: away, map: away });
        const { coins, jobCoins } = readMorning(back, VillagerJob.Quay);
        expect({ coins, jobCoins }).toEqual(
            isCounted
                ? { coins: away, jobCoins: away }
                : { coins: 0, jobCoins: 0 },
        );
        await back.farm.unmount();
    },
);

it("counts a load the kept quay settles in the day's tally, as a live load's event counts it", async ({
    scene,
}) => {
    const load = { [FarmItem.ApplePie]: 2, [FarmItem.CarrotCake]: 1 };
    const yard = await openQuay(scene);
    for (const [item, count] of Object.entries(load))
        addItem(requireAuthority(yard.farm.world), yard.villager, {
            item,
            count,
        });
    const there = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    const { world } = there.farm;
    const wallet = readCoins(there);
    const seconds = 60;
    leaveEarlier(there, FarmMap.Harbour, seconds);
    setTimeOfDay(
        requireAuthority(world),
        (findTimeOfDay(world) ?? expect.unreachable("no farm clock")) +
            (seconds * 24) / farmDaySeconds,
    );
    runAuthoritativeSystemForTest(
        {
            world,
            step: (steps = 1) =>
                stepSeconds(there.farm, steps / readTickRate(world)),
        },
        settleKeptMaps,
    );
    const coins = readCoins(there) - wallet;
    expect(coins).toBeGreaterThan(0);
    expect(readMorning(there, VillagerJob.Quay)).toEqual({
        coins,
        jobCoins: coins,
        goods: load,
    });
    await there.farm.unmount();
}, 300_000);
