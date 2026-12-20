// @vitest-environment node
import { expect, onTestFinished, vi } from "vitest";
import { stepSeconds } from "@spawnite/engine/core";
import {
    GatherableKind,
    GatherableMachine,
    sleepBeats,
    swingBeats,
} from "../../src/kits/diorama-village";
import { FarmItem, itemPrices } from "../../src/farm/items";
import { StallTrait } from "../../src/farm/plot";
import { bedtimeHour, reportSeconds } from "../../src/farm/sleep";
import {
    createEmptyDayTally,
    DayTallyTrait,
    NightReportTrait,
    shareCoins,
} from "../../src/farm/tally";
import { mill } from "../../src/farm/workshops";
import { counterSidePosition, millSidePosition } from "../../src/scenes/Farm";
import {
    build,
    findDoor,
    findNearest,
    findWorkshop,
    give,
    it,
    openFarm,
    openSavedFarm,
    press,
    pressFromPath,
    readSwingStand,
    readRecord,
    requireGatherable,
    ripen,
    sow,
    standAt,
    standAtDoorAt,
    type Farmyard,
    firstSaleCount,
    harvestCount,
} from "./farmyard";

const wheatPrice = itemPrices[FarmItem.Wheat] ?? 0;

const readTally = ({ farm }: Farmyard) =>
    farm.world.get(DayTallyTrait) ?? expect.unreachable("no day's tally");

const readReport = ({ farm }: Farmyard) =>
    farm.world.get(NightReportTrait) ?? expect.unreachable("no night report");

/** Ripens the home plot, cuts it into the bag and sells the sheaves. */
async function harvestAndSell(yard: Farmyard) {
    await ripen(yard);
    await pressFromPath(yard, yard.plot);
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
}

/** Sleeps at the door from `hour`, stepped to the dark's end, where the
 *  morning stands under the night's report. */
async function sleepFrom(yard: Farmyard, hour: number) {
    await standAtDoorAt(yard, hour);
    press(yard, findDoor(yard));
    stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);
}

it("counts a harvest and a sale by item, and the sale's coins", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await harvestAndSell(yard);

    expect(readTally(yard)).toMatchObject({
        taken: { [FarmItem.Wheat]: harvestCount },
        sold: { [FarmItem.Wheat]: firstSaleCount },
        saleCoins: firstSaleCount * wheatPrice,
        goodsCoins: { [FarmItem.Wheat]: firstSaleCount * wheatPrice },
    });
}, 60_000);

it("shares a mixed load's coins out by each good's worth, to the coin", () => {
    const corn = itemPrices[FarmItem.Corn] ?? 0;
    const bread = itemPrices[FarmItem.Bread] ?? 0;
    const items = { [FarmItem.Corn]: 3, [FarmItem.Bread]: 2 };
    //  A loader's wage keeps one coin in ten, so the load pays under its
    //  worth and the shares round.
    const worth = 3 * corn + 2 * bread;
    const paid = worth - Math.floor(worth / 10);

    const shares = shareCoins(items, paid);

    expect((shares[FarmItem.Corn] ?? 0) + (shares[FarmItem.Bread] ?? 0)).toBe(
        paid,
    );
    expect(shares[FarmItem.Corn]).toBeGreaterThan(0);
    expect(shares[FarmItem.Bread]).toBeGreaterThan(shares[FarmItem.Corn] ?? 0);
});

it("files the day in the night's report and starts the morning empty", async ({
    scene,
}) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warn.mockRestore());
    const yard = await openFarm(scene);
    await harvestAndSell(yard);

    await sleepFrom(yard, 21);

    expect(readReport(yard).day).toMatchObject({
        taken: { [FarmItem.Wheat]: harvestCount },
        sold: { [FarmItem.Wheat]: firstSaleCount },
        saleCoins: firstSaleCount * wheatPrice,
    });
    //  The new day's tally starts empty, from the wake.
    expect({ ...readTally(yard), fromHours: null }).toEqual(
        createEmptyDayTally(),
    );
    expect(readTally(yard)?.fromHours).toBeGreaterThan(0);

    //  The next day's sale alone goes in the next night's report.
    stepSeconds(yard.farm, reportSeconds + sleepBeats.riseSeconds + 0.2);
    give(yard, { [FarmItem.Carrot]: 3 });
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
    await sleepFrom(yard, 21);

    expect(readReport(yard).day).toEqual({
        ...createEmptyDayTally(),
        fromHours: expect.any(Number),
        sold: { [FarmItem.Carrot]: 3 },
        saleCoins: 3 * (itemPrices[FarmItem.Carrot] ?? 0),
        goodsCoins: {
            [FarmItem.Carrot]: 3 * (itemPrices[FarmItem.Carrot] ?? 0),
        },
    });
    //  A day between the sleeps leaves no barn's dawn unread.
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining("barnLaid"));
}, 60_000);

it("lists what the night ran on the farm: crops, a batch and a tree", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    await standAt(yard, readSwingStand(oak));
    for (let swing = 0; swing < 4; swing += 1) {
        stepSeconds(yard.farm, swingBeats.swingSeconds + 0.05);
        press(yard, oak);
    }
    expect(GatherableMachine.read(oak).value).not.toBe("whole");
    await build(yard, mill, millSidePosition);
    stepSeconds(yard.farm, swingBeats.swingSeconds + 0.05);
    give(yard, { [FarmItem.Wheat]: mill.most * mill.input.count });
    press(yard, findWorkshop(yard, mill.name));
    await sow(yard);

    await sleepFrom(yard, bedtimeHour);

    expect(readReport(yard).night).toEqual({
        ripened: { [FarmItem.Wheat]: 1 },
        made: { [FarmItem.Flour]: mill.most },
        regrown: { [GatherableKind.Tree]: 1 },
        //  The village's barn and orchard run on as the player walks back
        //  there: maps.test counts them on its card.
        laid: {},
        fruit: {},
        carted: {},
        //  No hand holds the job, so the crate takes none, and no job
        //  sells.
        stacked: {},
        earned: {},
    });
}, 60_000);

it("keeps a mid-day tally through a reload", async ({ scene }) => {
    const first = await openSavedFarm(scene, null);
    await harvestAndSell(first);

    const next = await openSavedFarm(scene, readRecord(first.session));

    expect(readTally(next)).toMatchObject({
        taken: { [FarmItem.Wheat]: harvestCount },
        sold: { [FarmItem.Wheat]: firstSaleCount },
        saleCoins: firstSaleCount * wheatPrice,
        goodsCoins: { [FarmItem.Wheat]: firstSaleCount * wheatPrice },
    });
}, 60_000);
