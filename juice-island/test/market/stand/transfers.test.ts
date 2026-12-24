import { expect, it } from "vitest";
import {
    MarketProduct,
    MarketAction,
    MarketSite,
} from "../../../src/market/market";
import {
    freezerOutAnchor,
    fruitAnchor,
    trayAnchor,
} from "../../../src/market/grove/anchors";
import { readStockSeconds, stockSeconds } from "../../../src/market/products";
import { createTransfers } from "../../../src/market/stand/transfers";

const sale = {
    tick: 1,
    action: MarketAction.Sell,
    coins: 6,
    count: 2,
    site: MarketSite.Till,
    product: MarketProduct.Lime,
    character: null,
    loadIndex: 0,
    stockIndex: 0,
};
const delivery = {
    ...sale,
    helper: 1,
    action: MarketAction.Stock,
    site: MarketSite.Shelf,
    count: 1,
    coins: 0,
};

it("lands the new payment beside an older pile then clears both on sweep", () => {
    const transfers = createTransfers();
    expect(transfers.pile(6, 0)).toBe(6);
    transfers.move(sale, 1);
    expect(transfers.pile(12, 1.1)).toBe(6);
    expect(transfers.pile(12, 1.5)).toBe(12);
    expect(transfers.pile(0, 1.51)).toBe(0);
});
it("holds the rack's place until a player's slower bottle lands", () => {
    const transfers = createTransfers();
    const bottle = {
        ...delivery,
        site: MarketSite.Rack,
        product: MarketProduct.Bottle,
    };
    const lands = 1 + readStockSeconds(MarketProduct.Bottle);
    transfers.move({ ...bottle, helper: undefined }, 1);
    transfers.move({ ...bottle, stockIndex: 1 }, 1);
    expect(transfers.isLanding(bottle.product, 0, lands - 0.01)).toBe(true);
    expect(transfers.isLanding(bottle.product, 0, lands + 0.01)).toBe(false);
    // A runner sets one down as fast as any other good.
    expect(
        transfers.isLanding(bottle.product, 1, 1 + stockSeconds + 0.01),
    ).toBe(false);
});
it("keeps two shelf deliveries distinct even when one shopper takes both at once", () => {
    const transfers = createTransfers();
    transfers.move(delivery, 1);
    transfers.move({ ...delivery, stockIndex: 1 }, 1.02);
    expect(transfers.isLanding(MarketProduct.Lime, 0, 1.1)).toBe(true);
    expect(transfers.isLanding(MarketProduct.Bottle, 0, 1.1)).toBe(false);
    const pickups = transfers.take({
        product: MarketProduct.Lime,
        remaining: 0,
        count: 2,
        nowSeconds: 1.1,
    });
    expect(pickups).toEqual([
        { index: 0, startSeconds: 1 + stockSeconds },
        { index: 1, startSeconds: 1.02 + stockSeconds },
    ]);
    expect(
        transfers.isLanding(MarketProduct.Lime, 0, 1.01 + stockSeconds),
    ).toBe(false);
    expect(
        transfers.isLanding(MarketProduct.Lime, 1, 1.01 + stockSeconds),
    ).toBe(true);
});
it("shows a single runner drop from their hands to the correct rack", () => {
    const transfers = createTransfers();
    transfers.move(
        { ...delivery, product: MarketProduct.Bottle, site: MarketSite.Rack },
        2,
    );
    expect(transfers.drops(2.1)).toMatchObject([
        { index: 0, product: MarketProduct.Bottle },
    ]);
    expect(transfers.drops(2.01 + stockSeconds)).toEqual([]);
});

it("moves a runner's juice from the real outlet", () => {
    const transfers = createTransfers();
    transfers.move(
        {
            ...delivery,
            action: MarketAction.Collect,
            product: MarketProduct.Bottle,
            site: MarketSite.Press,
            stockIndex: 2,
            loadIndex: 1,
        },
        3,
    );
    expect(
        transfers.runnerPickup({ runner: 1, slot: 1, nowSeconds: 3.1 }),
    ).toMatchObject({
        from: [
            expect.closeTo(-6.75),
            expect.closeTo(1.63),
            expect.closeTo(6.08),
        ],
        startSeconds: 3,
    });
    expect(
        transfers.runnerPickup({ runner: 1, slot: 0, nowSeconds: 3.1 }),
    ).toBeUndefined();
    expect(
        transfers.runnerPickup({
            runner: 1,
            slot: 1,
            nowSeconds: 3.01 + stockSeconds,
        }),
    ).toBeUndefined();
});

it("hands off the payment to an early sweep without leaving a second flight", () => {
    const transfers = createTransfers();
    transfers.move(sale, 2);
    transfers.move({ ...sale, action: MarketAction.Sweep }, 2);
    expect(transfers.saleProgress(2.1)).toBeCloseTo(0.1 / 0.48);
    transfers.move(sale, 5);
    transfers.move({ ...sale, action: MarketAction.Sweep, tick: 2 }, 5.08);
    expect(transfers.saleProgress(5.08)).toBe(1);
});

it("uses the sale tick when two room steps arrive in one frame", () => {
    const transfers = createTransfers();
    transfers.move({ ...sale, tick: 8 }, 1);
    transfers.move({ ...sale, action: MarketAction.Sweep, tick: 9 }, 1);
    expect(transfers.saleProgress(1)).toBe(1);
});
it("preserves the existing tray under a same-tick payment until the sweep takes over", () => {
    const transfers = createTransfers();
    transfers.move(sale, 1);
    transfers.move({ ...sale, action: MarketAction.Sweep, coins: 18 }, 1);
    expect(transfers.pile(0, 1.2)).toBe(12);
    expect(transfers.pile(0, 1.5)).toBe(0);
});

it("keeps a pop delivery apart from the limes and juice at the same place", () => {
    const transfers = createTransfers();
    transfers.move(
        {
            ...delivery,
            product: MarketProduct.Pop,
            site: MarketSite.PopCase,
            stockIndex: 1,
        },
        4,
    );
    expect(transfers.isLanding(MarketProduct.Pop, 1, 4.1)).toBe(true);
    expect(transfers.isLanding(MarketProduct.Lime, 1, 4.1)).toBe(false);
    expect(transfers.isLanding(MarketProduct.Bottle, 1, 4.1)).toBe(false);
});

it("moves a runner's pop from the freezer tray", () => {
    const transfers = createTransfers();
    transfers.move(
        {
            ...delivery,
            action: MarketAction.Collect,
            product: MarketProduct.Pop,
            site: MarketSite.Freezer,
            stockIndex: 2,
        },
        3,
    );
    expect(
        transfers.runnerPickup({ runner: 1, slot: 0, nowSeconds: 3.1 })?.from,
    ).toEqual(freezerOutAnchor(2));
});

it("chills the case once as a pop lands and again as a shopper takes it", () => {
    const transfers = createTransfers();
    const pop = {
        ...delivery,
        product: MarketProduct.Pop,
        site: MarketSite.PopCase,
        stockIndex: 3,
    };
    transfers.move(delivery, 1);
    expect(transfers.puffs(1.35)).toEqual([]);
    transfers.move(pop, 1);
    expect(transfers.puffs(1.35)).toEqual([
        { index: 3, startSeconds: 1 + stockSeconds, lands: true },
    ]);
    transfers.take({
        product: MarketProduct.Pop,
        remaining: 3,
        count: 1,
        nowSeconds: 2,
    });
    expect(transfers.puffs(2.1)).toEqual([
        { index: 3, startSeconds: 2, lands: false },
    ]);
    expect(transfers.puffs(3)).toEqual([]);
});

it("keeps each runner's load and delivery with the runner who carries it", () => {
    const transfers = createTransfers();
    const pick = {
        ...delivery,
        action: MarketAction.Pick,
        site: MarketSite.Tree,
        stockIndex: 1,
    };
    const orange = {
        ...pick,
        product: MarketProduct.Orange,
        site: MarketSite.OrangeTree,
        tray: true,
    };
    transfers.move({ ...pick, helper: 1 }, 1);
    transfers.move({ ...orange, helper: 2 }, 1.05);
    const from = (runner: number) =>
        transfers.runnerPickup({ runner, slot: 0, nowSeconds: 1.1 })?.from;
    expect(from(1)).toEqual(fruitAnchor(MarketSite.Tree, 1));
    expect(from(2)).toEqual(trayAnchor(MarketSite.OrangeTree, 1));
    transfers.move({ ...delivery, helper: 1 }, 2);
    transfers.move(
        {
            ...delivery,
            helper: 2,
            site: MarketSite.OrangeBin,
            product: MarketProduct.Orange,
        },
        2,
    );
    expect(
        transfers.drops(2.1).map(({ product, runner }) => [product, runner]),
    ).toEqual([
        [MarketProduct.Lime, 1],
        [MarketProduct.Orange, 2],
    ]);
});

it("leaves the runners' hands empty while the picker fills a tray", () => {
    const transfers = createTransfers();
    expect(transfers.pickerSeconds()).toBe(-Infinity);
    transfers.move(
        {
            ...delivery,
            action: MarketAction.Pick,
            site: MarketSite.Tree,
            helper: 3,
        },
        4,
    );
    for (const runner of [1, 2, 3])
        expect(
            transfers.runnerPickup({ runner, slot: 0, nowSeconds: 4.1 }),
        ).toBeUndefined();
    expect(transfers.drops(4.1)).toEqual([]);
    expect(transfers.pickerSeconds()).toBe(4);
});

it("takes a fresh delivery at a place another just landed on", () => {
    const transfers = createTransfers();
    const orange = { ...delivery, product: MarketProduct.Orange };
    const take = (nowSeconds: number) =>
        transfers.take({
            product: MarketProduct.Orange,
            remaining: 0,
            count: 1,
            nowSeconds,
        });
    transfers.move(orange, 1);
    transfers.move(orange, 1.25);
    expect(take(1.3)).toEqual([
        { index: 0, startSeconds: 1.25 + stockSeconds },
    ]);
});

it("does not give a departed player's handoff to a runner", () => {
    const transfers = createTransfers();
    const orphan = {
        ...delivery,
        helper: 0,
        product: MarketProduct.Orange,
        site: MarketSite.OrangeBin,
    };
    transfers.move(
        { ...orphan, action: MarketAction.Pick, site: MarketSite.OrangeTree },
        1,
    );
    transfers.move(orphan, 1.04);
    expect(
        transfers.runnerPickup({ runner: 1, slot: 0, nowSeconds: 1.1 }),
    ).toBeUndefined();
    expect(transfers.drops(1.1)).toEqual([]);
});
