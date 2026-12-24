import { expect, it } from "vitest";
import {
    findOffer,
    findPlotOffer,
    findRunnerOffer,
    isBuilt,
    remainingPrice,
    MarketSite,
    MarketTrait,
} from "../../src/market/market";
import { marketSites, marketSpots, workRadius } from "../../src/market/layout";

it("offers the next footprint even if a rich returning crew has made no sales", () => {
    const progress = { ...MarketTrait.schema, coins: 30 };
    let coins = 30;
    for (const site of [MarketSite.Till, MarketSite.Shelf, MarketSite.Tree]) {
        const offer = findOffer(progress);
        expect(offer?.site).toBe(site);
        expect(isBuilt(progress, site)).toBe(false);
        coins -= offer!.price;
        progress.built++;
        expect(isBuilt(progress, site)).toBe(true);
    }
    expect(coins).toBe(10);
    expect(findOffer(progress)).toEqual({
        site: MarketSite.SecondTree,
        price: coins + 6,
    });
});

it("shows the destination before its source through the orchard", () => {
    for (const [index, site] of [
        MarketSite.Cashier,
        MarketSite.Rack,
        MarketSite.Press,
        MarketSite.Basket,
        MarketSite.Runner,
        MarketSite.Shore,
        MarketSite.PopCase,
        MarketSite.Freezer,
        MarketSite.OrangeBin,
        MarketSite.OrangeTree,
        MarketSite.Picker,
    ].entries()) {
        const offer = findOffer({ ...MarketTrait.schema, built: index + 4 });
        expect(offer).toEqual({
            site,
            price: [16, 12, 14, 72, 96, 108, 108, 108, 168, 192, 210][index],
        });
        expect(marketSites[site]).toBeDefined();
    }
    expect(findOffer({ ...MarketTrait.schema, built: 15 })).toBeUndefined();
});

it("keeps the hopper and pickup far enough apart to carry a load past a finished bottle", () => {
    const [x, z] = marketSpots.hopper;
    const [otherX, otherZ] = marketSpots.spout;
    expect(Math.hypot(x - otherX, z - otherZ)).toBeLessThan(3);
    expect(Math.hypot(x - otherX, z - otherZ)).toBeGreaterThan(
        2 * workRadius + 0.5,
    );
});

it("opens both choices on the first full bag instead of directing the next purchase", () => {
    const market = {
        ...MarketTrait.schema,
        started: true,
        built: 3,
        coins: 10,
    };
    expect(findOffer(market)).toBeUndefined();
    expect(findOffer(market, true)).toBeUndefined();
    market.sales++;
    market.coins += 6;
    expect(findOffer(market)).toEqual({
        site: MarketSite.SecondTree,
        price: 16,
    });
    expect(findOffer(market, true)).toEqual({
        site: MarketSite.Cashier,
        price: 16,
    });
    market.built = 7;
    expect(findOffer(market)).toEqual({ site: MarketSite.Basket, price: 72 });
    expect(findOffer(market, true)).toEqual({
        site: MarketSite.Runner,
        price: 96,
    });
});

it("keeps each optional site separate from the main price", () => {
    const market = {
        ...MarketTrait.schema,
        started: true,
        built: 14,
        orangeTrees: 1,
        paid: 31,
        orchardPaid: 277,
    };
    expect(remainingPrice(market, MarketSite.SecondOrangeTree)).toBe(23);
    expect(remainingPrice(market, MarketSite.Picker)).toBe(179);
    expect(remainingPrice(market, MarketSite.ThirdOrangeTree)).toBe(0);
    expect(remainingPrice(market, MarketSite.SecondRunner)).toBe(0);
    market.built = 15;
    market.orangeTrees = 2;
    market.orchardPaid = 351;
    market.runnerPaid = 350;
    expect(isBuilt(market, MarketSite.SecondOrangeTree)).toBe(true);
    expect(isBuilt(market, MarketSite.ThirdOrangeTree)).toBe(false);
    expect(remainingPrice(market, MarketSite.ThirdOrangeTree)).toBe(129);
    expect(remainingPrice(market, MarketSite.SecondRunner)).toBe(130);
});
it("offers no second runner to an island that has not begun to pay for one", () => {
    const market = {
        ...MarketTrait.schema,
        started: true,
        built: 15,
        orangeTrees: 1,
    };
    expect(findRunnerOffer(market)).toBeUndefined();
    expect(findPlotOffer(market)?.site).toBe(MarketSite.SecondOrangeTree);
    // One runner and all three trees are a finished island.
    market.orangeTrees = 3;
    expect(findOffer(market)).toBeUndefined();
    expect(findOffer(market, true)).toBeUndefined();
    expect(findPlotOffer(market)).toBeUndefined();
    expect(findRunnerOffer({ ...market, runnerPaid: 1 })?.site).toBe(
        MarketSite.SecondRunner,
    );
    expect(
        findRunnerOffer({ ...market, runnerPaid: 1, secondRunner: true }),
    ).toBeUndefined();
});
