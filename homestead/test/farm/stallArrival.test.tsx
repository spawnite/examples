// @vitest-environment node
import { expect } from "vitest";
import { requireAuthority, stepUntil } from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { readTillPay, stallJobRules } from "../../src/farm/harbourJobs";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob, VillagerJobTrait } from "../../src/farm/jobs";
import { it, readCoins } from "./farmyard";
import {
    findFreeGood,
    openStall,
    readHarbourAway,
    readStore,
    setClock,
    stockStore,
    type HillJobYard,
} from "./harbourYard";

//  Live play's stallkeeper sells from the tray she carries as she reaches
//  the till, and the till's wait runs after the sale. The time away lands
//  that sale on her arrival too, after her walk from home along the
//  hill's lanes, never sooner than waiting does.

/** The hour the stall is left at: before dawn, with her shift's walk from
 *  home still ahead. */
const leavingHour = 5.5;

/** The good she carries home and back. */
let good = FarmItem.BreadPudding;

/** The stall on day 3 before dawn, Posy hired and carrying `count` of
 *  a good the store holds more of. */
async function openCarried(
    scene: Parameters<typeof openStall>[0],
    count: number,
) {
    const yard = await openStall(scene);
    setClock(yard, 3, leavingHour);
    good = findFreeGood(yard);
    addItem(requireAuthority(yard.farm.world), yard.villager, {
        item: good,
        count,
    });
    return yard;
}

/** Every unit of `goods`. */
const sumGoods = (goods: Readonly<Partial<Record<FarmItem, number>>>) =>
    Object.values(goods).reduce((sum, count) => sum + (count ?? 0), 0);

/** The stall on day 3 before dawn, Posy carrying a whole tray. */
const openCarriedTray = (scene: Parameters<typeof openStall>[0]) =>
    openCarried(scene, stallJobRules.tray);

/** The stall on day 3 before dawn, Posy carrying two goods and the store
 *  holding two trays more. */
async function openCarriedPair(scene: Parameters<typeof openStall>[0]) {
    const yard = await openCarried(scene, 2);
    stockStore(yard, { [good]: 2 * stallJobRules.tray });
    return yard;
}

/** The seconds from the leaving until live play's first sale. */
async function readWaitedFirstSale(scene: Parameters<typeof openStall>[0]) {
    const yard: HillJobYard = await openCarriedTray(scene);
    const before = readCoins(yard);
    const seconds = stepUntil(yard.farm, () => readCoins(yard) > before, {
        maxSeconds: 200,
    });
    await yard.farm.unmount();
    return seconds;
}

/** The coins the time away pays through `seconds` from the leaving. */
async function readAwayCoins(
    scene: Parameters<typeof openStall>[0],
    seconds: number,
) {
    const { away, back } = await readHarbourAway(scene, {
        open: openCarriedTray,
        seconds,
    });
    await back.farm.unmount();
    return away;
}

it("lands her first morning sale from a carried tray as live play's does, as she reaches the till", async ({
    scene,
}) => {
    const waited = await readWaitedFirstSale(scene);
    expect(await readAwayCoins(scene, waited - 1)).toBe(0);
    expect(await readAwayCoins(scene, waited + 1)).toBe(readTillPay(good, 1));
}, 240_000);

it("keeps her last carried good and the store's stock through a return inside the till's wait after a sale", async ({
    scene,
}) => {
    const waited = await readWaitedFirstSale(scene);
    const left = await openCarriedPair(scene);
    const stock = { ...readStore(left) };
    expect(sumGoods(stock)).toBeGreaterThan(stallJobRules.tray);
    const { away, back } = await readHarbourAway(scene, {
        open: async () => left,
        seconds: waited + 10,
    });
    const { world } = back.farm;
    const keeper =
        world
            .query(VillagerJobTrait)
            .find(
                (entity) =>
                    entity.get(VillagerJobTrait)?.job === VillagerJob.Stall,
            ) ?? expect.unreachable("no stallkeeper on the harbour");
    const store = { ...readStore(back) };
    const carried = countItem(keeper, good);
    await back.farm.unmount();

    //  Live play sells her first good as she reaches the till and her
    //  second only once the till's wait is over, so 10 s after the first
    //  she still carries the second and has fetched nothing.
    expect(away).toBe(readTillPay(good, 1));
    expect(carried).toBe(1);
    expect(store).toEqual(stock);
}, 240_000);
