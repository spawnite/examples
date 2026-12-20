// @vitest-environment node
import { expect } from "vitest";
import { stepSeconds } from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { HillHouse } from "../../src/farm/hill";
import { FarmItem } from "../../src/farm/items";
import { stallGoods } from "../../src/farm/plot";
import { readDayOrder } from "../../src/farm/quay";
import { WelcomeBackTrait } from "../../src/farm/closedTime";
import { VillagerJob, VillagerJobTrait } from "../../src/farm/jobs";
import { readLand } from "./landYard";
import { DayTallyTrait } from "../../src/farm/tally";
import {
    closeSaveFor,
    it,
    openSavedHarbour,
    readCoins,
    readRecord,
} from "./farmyard";
import {
    openStockedHarbour,
    readHarbourClosed,
    readStore,
    stockStore,
    findFreeGood,
} from "./harbourYard";
import {
    dawnReserveSpan,
    dockedSpan,
    earlierShipSpan,
    quaySpan,
    sailedShipSpan,
    stallSpan,
} from "./closedTimeYard";
import { readTillPay } from "../../src/farm/harbourJobs";

const hourSeconds = 60 * 60;

it("credits the stall's sales to the wallet and the welcome-back card through 90 seconds closed", async ({
    scene,
}) => {
    const opened = await stallSpan.open(scene);
    const good = findFreeGood(opened);
    const stock = readStore(opened)[good] ?? 0;
    const start = readCoins(opened);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, 90);

    const back = await openSavedHarbour(scene, record);
    const { world } = back.farm;
    const keeper =
        world
            .query(VillagerJobTrait)
            .find(
                (entity) =>
                    entity.get(VillagerJobTrait)?.job === VillagerJob.Stall,
            ) ?? expect.unreachable("no stallkeeper on the harbour");
    const unsold = (readStore(back)[good] ?? 0) + countItem(keeper, good);
    const closed = readCoins(back) - start;
    const card = world.get(WelcomeBackTrait);
    await back.farm.unmount();

    //  Fetching the tray leaves time for two sales at the till, as live
    //  play's at 52 s and 82 s.
    expect(closed).toBe(readTillPay(good, 2));
    expect(unsold).toBe(stock - 2);
    expect(unsold).toBeGreaterThan(0);
    expect(card).toMatchObject({ isShown: true, coins: closed });
}, 600_000);

//  The span runs to 10:00, three and a half of her working hours past the
//  dawn the next day's ship reserves its order at, so she sells a good the
//  ship leaves free and none of the order beside it.
it("sells through closed time that crosses a dawn none of the stock the next day's ship reserves, and what it leaves free", async ({
    scene,
}) => {
    const order = readDayOrder(4, false).items;
    const free =
        stallGoods.find(
            ({ item }) => !order[item] && !readDayOrder(3, false).items[item],
        )?.item ?? expect.unreachable("the ships ask every good");
    const { closed, back } = await readHarbourClosed(scene, {
        ...dawnReserveSpan,
        open: async (each) => {
            const yard = await dawnReserveSpan.open(each);
            stockStore(yard, { ...order, [free]: 6 });
            return yard;
        },
    });
    const store = readStore(back);
    await back.farm.unmount();

    expect(closed).toBeGreaterThan(0);
    expect(store[free] ?? 0).toBeLessThan(6);
    expect(store).toMatchObject(order);
}, 300_000);

it.for([
    ["the quay hand's loads", quaySpan],
    ["the loads of a ship that docked during them", dockedSpan],
    [
        "the loads of the next day's ship, though an earlier ship stood in them and sailed later than the day's hour",
        earlierShipSpan,
    ],
    [
        "the stall's sales of the stock of a ship that sailed before they began",
        sailedShipSpan,
    ],
] as const)(
    "pays through the hours the game stood closed %s",
    { timeout: 300_000 },
    async ([, span], { scene }) => {
        const { closed, back } = await readHarbourClosed(scene, span);
        await back.farm.unmount();

        expect(closed).toBeGreaterThan(0);
    },
);

it("starts the day a load turns to with an empty tally, its own sales left to the card", async ({
    scene,
}) => {
    const opened = await openStockedHarbour(scene, HillHouse.Stallkeeper);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    readLand(record).tally.sold = { [FarmItem.Bread]: 3 };
    closeSaveFor(record, hourSeconds);

    const back = await openSavedHarbour(scene, record);
    stepSeconds(back.farm, 0.5);
    const { world } = back.farm;

    expect(world.get(WelcomeBackTrait)?.coins).toBeGreaterThan(0);
    expect(world.get(DayTallyTrait)).toMatchObject({ sold: {}, saleCoins: 0 });
    await back.farm.unmount();
}, 600_000);
