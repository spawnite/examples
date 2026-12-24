import { expect, it } from "vitest";
import { createCarrier, MarketSession } from "../../src/market/session";
import {
    cashierOffset,
    counterSize,
    marketSites,
    marketSpots,
    type MarketSpot,
} from "../../src/market/layout";
import {
    isProductEligible,
    Shopper,
    type Customers,
} from "../../src/market/customers";
import { readStockSeconds, stockSeconds } from "../../src/market/products";
import { displays } from "../../src/market/MarketFloor";
import { ledge } from "../../src/market/stand/anchors";
import { pierPosts, postRadius } from "../../src/market/stand/fixtures";
import {
    MarketAction,
    MarketProduct,
    MarketStage,
    MarketSite,
    findOffer,
    findPlotOffer,
    isBuilt,
    remainingPrice,
} from "../../src/market/market";

function play(players = 1) {
    const session = new MarketSession();
    const crew = Array.from({ length: players }, () => createCarrier());
    const [me, friend] = crew;
    const { market } = session;
    const events: MarketAction[] = [];
    function wait(seconds: number) {
        for (let tick = 0; tick < Math.round(seconds * 60); tick++) {
            session.advance(crew, 1 / 60);
            for (const move of session.moves) events.push(move.action);
        }
    }
    function go(spot: MarketSpot, seconds = 1.6) {
        [me.x, me.z] = spot;
        wait(seconds);
    }
    return { session, market, crew, me, friend, events, go, wait };
}

it("charges a shared footprint once, only while stopped and recently active", () => {
    const { market, go, friend, events, wait } = play(2);
    [friend.x, friend.z] = marketSpots.pile;
    go(marketSpots.pile, 0.1);
    expect(market.coins).toBe(30);
    [friend.x, friend.z] = marketSpots.till;
    go(marketSpots.till, 0.2);
    expect(market.paid).toBe(0);
    wait(0.2);
    expect(market.paid).toBe(2);
    expect(market.coins).toBe(28);
    wait(1);
    expect(market.built).toBe(1);
    expect(market.coins).toBe(25);
    expect(
        events.filter((action) => action === MarketAction.Build),
    ).toHaveLength(1);
    market.coins = 1;
    go(marketSpots.shelf, 6);
    expect(market.paid).toBe(1);
    market.coins = 10;
    wait(2);
    expect(market.paid).toBe(1);
    go(marketSpots.spawn, 0.2);
    go(marketSpots.shelf);
    expect(market.coins).toBe(4);
    expect(market.built).toBe(2);
});

it("keeps a begun payment through tiny corrections at the edge but cancels a departure", () => {
    const { market, go, me, wait } = play();
    market.coins = 30;
    const [x, z] = marketSpots.till;
    go([x + 0.89, z], 0.15);
    const deadline = me.load.buyAtSeconds;
    expect(deadline).toBeGreaterThan(0);
    me.x += 0.04;
    wait(0.25);
    expect(me.load.buyAtSeconds).toBe(deadline);
    expect(market.paid).toBe(2);
    me.x += 0.2;
    wait(1);
    expect([market.paid, me.load.buying]).toEqual([2, ""]);
    me.x = x + 0.93;
    wait(1);
    expect(market.paid).toBe(2);
});

it("stops a slow crossing instead of moving the payment centre on every tick", () => {
    const { market, me, go, wait } = play();
    market.coins = 30;
    go(marketSpots.till, 0.2);
    for (let frame = 0; frame < 36; frame++) {
        me.x += 0.012;
        wait(1 / 60);
    }
    expect([market.paid, market.coins]).toEqual([0, 30]);
});

it("gives a pair to each nearby player as the first tree opens", () => {
    const { market, go, me, friend } = play(2);
    go(marketSpots.pile);
    go(marketSpots.till);
    go(marketSpots.shelf);
    [friend.x, friend.z] = marketSpots.tree;
    go(marketSpots.tree);
    expect([me.load.goods, friend.load.goods]).toEqual(["LL", "LL"]);
    expect(market.firstFruit).toBe(0);
    expect(market.capacity).toBe(8);
    expect(market.coins).toBe(10);
});

it("sends one shopper to the empty lime plot as soon as the counter stands", () => {
    const { session, market, go, me, events, wait } = play();
    const { shoppers } = session.customers;
    go(marketSpots.pile, 0.5);
    expect(shoppers).toHaveLength(0);
    go(marketSpots.till);
    expect(isBuilt(market, MarketSite.Shelf)).toBe(false);
    expect(shoppers.map(({ body }) => body.product)).toEqual([
        MarketProduct.Lime,
    ]);
    // She stands behind the plot before anyone has paid for the crates.
    [me.x, me.z] = marketSpots.spawn;
    wait(4);
    const [{ body }] = shoppers;
    const [x, z] = marketSites[MarketSite.Shelf];
    expect(body.stage).toBe(MarketStage.Wait);
    expect(Math.abs(body.x - x)).toBeLessThan(1.6);
    expect(z - body.z).toBeCloseTo(1.95);
    expect([market.fruitBuyers, market.built, body.count]).toEqual([1, 1, 0]);
    go(marketSpots.shelf);
    expect([market.built, shoppers.length]).toEqual([2, 1]);
    go(marketSpots.tree);
    go(marketSpots.shelf);
    go(marketSpots.till, 6);
    expect(market.sales).toBe(1);
    expect(events).toContain(MarketAction.Sell);
});

it("transfers only matching goods and never collects a bottle through the hopper", () => {
    const { market, me, go, wait, events } = play();
    market.built = 7;
    market.firstFruit = 3;
    go(marketSpots.tree, 0.6);
    expect(me.load.goods).toBe("LLL");
    go(marketSpots.rack, 0.8);
    expect(
        events.filter((action) => action === MarketAction.Wrong),
    ).toHaveLength(1);
    expect(me.load.goods).toBe("LLL");
    go(marketSpots.hopper, 0.6);
    expect([market.hopper, market.spout, me.load.goods]).toEqual([3, 0, ""]);
    wait(2.3);
    expect(market.spout).toBe(0);
    wait(0.2);
    expect([market.hopper, market.spout, me.load.goods]).toEqual([2, 1, ""]);
    go(marketSpots.spout, 0.3);
    market.secondFruit = 2;
    go(marketSpots.secondTree, 0.5);
    expect(me.load.goods).toBe("JLL");
    go(marketSpots.shelf, 0.2);
    expect([
        market.shelfFruit,
        me.load.goods,
        me.load.fruit,
        me.load.bottles,
    ]).toEqual([2, "J", 0, 1]);
    go(marketSpots.rack, 0.19);
    expect([market.shelfBottles, me.load.goods]).toEqual([1, ""]);
});

it("pauses growth and the press at capacity without banking missed production", () => {
    const { market, go, wait } = play();
    market.built = 7;
    market.hopper = 2;
    market.spout = 4;
    wait(30);
    expect([
        market.firstFruit,
        market.secondFruit,
        market.spout,
        market.hopper,
    ]).toEqual([4, 4, 4, 2]);
    go(marketSpots.spout, 0.1);
    go(marketSpots.spawn, 2.65);
    expect(market.hopper).toBe(2);
    wait(0.4);
    expect(market.hopper).toBe(1);
    go(marketSpots.tree, 0.1);
    go(marketSpots.spawn, 6);
    expect(market.firstFruit).toBe(3);
    wait(2);
    expect(market.firstFruit).toBe(4);
});

it("reveals compost on blockage and discards only the top item per visit", () => {
    const { market, go, me } = play();
    market.built = 7;
    market.spout = 2;
    market.shelfBottles = 4;
    expect(market.compost).toBe(false);
    go(marketSpots.spout, 0.5);
    expect(market.compost).toBe(true);
    go(marketSpots.compost, 0.7);
    expect(me.load.goods).toBe("JJ");
    go(marketSpots.compost, 3);
    expect(me.load.goods).toBe("J");
    go(marketSpots.spawn, 0.1);
    go(marketSpots.compost, 1.2);
    expect(me.load.goods).toBe("");
});

it.each([
    [1, 4, 56],
    [2, 8, 112],
    [3, 9, 126],
    [4, 10, 140],
])(
    "grows enough for the lime orders of %i players",
    (players, supply, demand) => {
        const { market, session, crew, wait } = play(players);
        market.built = 5;
        wait(15);
        expect.soft(market.firstFruit).toBe(supply);
        // Keep the display stocked to measure orders independently of delivery.
        // Omit the first buyer, who always asks for two limes.
        let sold = 0;
        for (let tick = 0; tick < 225 * 60 + 1; tick++) {
            market.shelfFruit = market.capacity;
            session.advance(crew, 1 / 60);
            for (const move of session.moves)
                if (move.action === MarketAction.Sell) sold += move.count;
        }
        const waiting = session.customers.shoppers.reduce(
            (sum, shopper) =>
                sum +
                (shopper.body.stage === MarketStage.Leave
                    ? 0
                    : shopper.body.wanted),
            0,
        );
        expect(sold + waiting - 2).toBe(demand);
    },
);

it("does not delete a shared buffer when a player leaves", () => {
    const { market, crew, wait } = play(4);
    market.built = 7;
    wait(0.2);
    expect(market.capacity).toBe(10);
    market.spout = 9;
    market.hopper = 8;
    crew.length = 1;
    wait(6);
    expect([market.capacity, market.spout, market.hopper]).toEqual([4, 9, 8]);
    crew[0].x = marketSpots.spout[0];
    crew[0].z = marketSpots.spout[1];
    wait(1);
    expect(market.spout).toBe(6);
});

it("packs the first bag only while staffed, preserving a partial pack until someone returns", () => {
    const { market, go, wait, events } = play();
    for (const spot of [
        marketSpots.pile,
        marketSpots.till,
        marketSpots.shelf,
        marketSpots.tree,
    ])
        go(spot);
    wait(2);
    expect(market.fruitBuyers).toBeGreaterThan(0);
    go(marketSpots.shelf, 3);
    expect(market.shelfFruit).toBe(0);
    expect(market.sales).toBe(0);
    go(marketSpots.till, 0.5);
    expect(market.packingAtSeconds).toBeGreaterThan(0);
    go(marketSpots.spawn, 3);
    expect(market.packingRemainingSeconds).toBeCloseTo(0.3, 1);
    expect(market.sales).toBe(0);
    go(marketSpots.till, 0.5);
    expect([market.sales, market.coins, market.tillCoins]).toEqual([1, 16, 0]);
    expect(events.slice(-2)).toEqual([MarketAction.Sell, MarketAction.Sweep]);
    go(marketSpots.secondTree);
    expect(market.coins).toBe(0);
    expect(market.built).toBe(4);
});

it("hurries only the island's first bag", () => {
    const { market, go, wait } = play();
    for (const spot of [
        marketSpots.pile,
        marketSpots.till,
        marketSpots.shelf,
        marketSpots.tree,
    ])
        go(spot);
    wait(2);
    go(marketSpots.shelf, 3);
    const packs: number[] = [];
    let began = 0;
    [market.shelfFruit, market.firstFruit] = [4, 4];
    [market.packingAtSeconds] = [0];
    go(marketSpots.till, 0);
    for (let tick = 0; tick < 1800 && packs.length < 2; tick++) {
        const sales = market.sales;
        wait(1 / 60);
        if (market.packingAtSeconds && !began) began = tick;
        if (market.sales === sales) continue;
        packs.push((tick - began) / 60);
        began = 0;
    }
    expect(packs[0]).toBeCloseTo(0.8, 1);
    expect(packs[1]).toBeCloseTo(1.5, 1);
});

it("keeps serving limes around a preview buyer and sweeps the cashier's pile once", () => {
    const { market, go, wait, friend, events } = play(2);
    market.coins = 100;
    for (const spot of [
        marketSpots.till,
        marketSpots.shelf,
        marketSpots.tree,
        marketSpots.secondTree,
        marketSpots.cashier,
        marketSpots.rack,
    ])
        go(spot);
    go(marketSpots.shelf, 1);
    go(marketSpots.spawn, 10);
    expect(market.tillCoins).toBe(6);
    expect(market.juiceBuyers).toBe(1);
    expect(market.fruitBuyers).toBeGreaterThan(0);
    const coins = market.coins;
    [friend.x, friend.z] = marketSpots.till;
    go(marketSpots.till, 1);
    expect(market.coins).toBe(coins + 6);
    expect(
        events.filter((action) => action === MarketAction.Sweep),
    ).toHaveLength(1);
    [friend.x, friend.z] = marketSpots.spawn;
    go(marketSpots.press);
    go(marketSpots.secondTree);
    go(marketSpots.hopper, 3.3);
    go(marketSpots.spout, 0.3);
    go(marketSpots.rack);
    wait(6);
    expect(market.juiceSales).toBe(1);
    expect(market.tillCoins).toBe(6);
});

it("stocks from the trees after a hire without feeding the press", () => {
    const { market, go, wait } = play();
    market.coins = 500;
    for (const spot of [
        marketSpots.till,
        marketSpots.shelf,
        marketSpots.tree,
        marketSpots.secondTree,
        marketSpots.cashier,
        marketSpots.rack,
        marketSpots.press,
        marketSpots.basket,
        marketSpots.runner,
    ])
        go(spot);
    go(marketSpots.spawn, 0.2);
    wait(40);
    expect(market.tillCoins).toBeGreaterThanOrEqual(12);
    expect(market.slots).toBe(5);
    expect(market.hopper).toBe(0);
    expect(market.juiceSales).toBe(0);
});

it("keeps a pair on the new tree for a friend arriving within a second", () => {
    const { market, friend, me, go, wait } = play(2);
    market.built = 2;
    market.coins = 8;
    go(marketSpots.tree, 1.3);
    expect(me.load.goods).toBe("LL");
    expect(market.firstFruit).toBe(2);
    [friend.x, friend.z] = marketSpots.tree;
    wait(0.35);
    expect(friend.load.goods).toBe("LL");
    expect(market.firstFruit).toBe(0);
});

it("requires a new arrival when a second site opens under a friend", () => {
    const { market, friend, go, wait } = play(2);
    market.coins = 12;
    [friend.x, friend.z] = marketSpots.shelf;
    go(marketSpots.till, 2);
    expect(market.built).toBe(1);
    expect(market.coins).toBe(7);
    [friend.x, friend.z] = marketSpots.spawn;
    wait(0.1);
    [friend.x, friend.z] = marketSpots.shelf;
    wait(1);
    expect(market.built).toBe(2);
});

it("counts a paid bag once for sixty seconds and clears the smoothed rate on expiry", () => {
    const { market, go, wait } = play();
    for (const spot of [
        marketSpots.pile,
        marketSpots.till,
        marketSpots.shelf,
        marketSpots.tree,
    ])
        go(spot);
    go(marketSpots.shelf, 4);
    go(marketSpots.till, 2);
    expect(market.lastMinute).toBe(6);
    go(marketSpots.secondTree, 1);
    expect(market.lastMinute).toBe(6);
    wait(5);
    expect(market.rate).toBeGreaterThan(0);
    expect(market.rate).toBeLessThan(6);
    wait(54);
    expect([market.lastMinute, market.rate]).toEqual([0, 0]);
});

it("leaves room by the till when a bottle shopper waits", () => {
    const { market, session, wait } = play();
    market.built = 6;
    wait(6);
    const buyer = session.customers.shoppers.find(
        ({ body }) => body.product === MarketProduct.Bottle,
    );
    expect(buyer?.body.stage).toBe(MarketStage.Wait);
    expect(buyer?.body.x).toBeGreaterThan(marketSpots.rack[0]);
});

it("takes a separate lane back to the ferry after checkout", () => {
    const { market, session, wait } = play();
    market.built = 5;
    market.shelfFruit = 2;
    wait(8);
    const buyer = session.customers.shoppers[0].body;
    expect(buyer.stage).toBe(MarketStage.Leave);
    expect(buyer.targetX).toBeGreaterThan(marketSpots.jetty[0]);
    wait(2);
    expect(buyer.targetZ).toBe(marketSpots.ferry[1]);
    expect(buyer.targetX).toBeGreaterThan(marketSpots.ferry[0]);
});

it("leaves a lane for the first hire while the paying shopper heads back to the ferry", () => {
    const { market, session, go, wait } = play();
    market.built = 3;
    market.coins = 10;
    market.shelfFruit = 2;
    go(marketSpots.till, 7.5);
    expect(market.sales).toBe(1);
    const { shoppers, cashier } = session.customers;
    const paid = shoppers[0];
    go(marketSpots.cashier, 1.5);
    expect(isBuilt(market, MarketSite.Cashier)).toBe(true);
    let gap = Infinity;
    for (let tick = 0; tick < 180 && shoppers.includes(paid); tick++) {
        wait(1 / 60);
        gap = Math.min(
            gap,
            Math.hypot(paid.body.x - cashier.x, paid.body.z - cashier.z),
        );
    }
    expect(gap).toBeGreaterThan(0.6);
    expect(shoppers).not.toContain(paid);
});

it("walks around the lime display on the runner's first trip from the jetty", () => {
    const { market, session, wait } = play();
    market.built = 9;
    market.firstFruit = 4;
    const runner = session.customers.runner;
    const [x, z] = marketSpots.shelf;
    let clearance = Infinity;
    for (let tick = 0; tick < 600 && !runner.count; tick++) {
        wait(1 / 60);
        const across = Math.max(0, Math.abs(runner.x - x) - 1.08);
        const along = Math.max(0, Math.abs(runner.z - (z - 1)) - 0.46);
        clearance = Math.min(clearance, Math.hypot(across, along));
    }
    expect(runner.count).toBe(1);
    expect(clearance).toBeGreaterThan(0.3);
});

it("prevents an unseen till charging a friend already there when the pile is swept", () => {
    const { market, friend, go, wait, events } = play(2);
    [friend.x, friend.z] = marketSpots.till;
    wait(1);
    expect(events).toEqual([]);
    go(marketSpots.pile);
    expect(market.coins).toBe(30);
    [friend.x, friend.z] = marketSpots.spawn;
    wait(0.1);
    [friend.x, friend.z] = marketSpots.till;
    wait(1);
    expect(market.coins).toBe(25);
});

it("marks the first lime stocked even after the shopper takes it", () => {
    const { market, go } = play();
    for (const spot of [
        marketSpots.pile,
        marketSpots.till,
        marketSpots.shelf,
        marketSpots.tree,
    ])
        go(spot);
    expect(market.stocked).toBe(false);
    go(marketSpots.shelf, 4);
    expect(market.shelfFruit).toBe(0);
    expect(market.stocked).toBe(true);
});

it("lets the first 16 coins hire the cashier while the second tree is still empty", () => {
    const { market, go, session } = play();
    for (const spot of [
        marketSpots.pile,
        marketSpots.till,
        marketSpots.shelf,
        marketSpots.tree,
    ])
        go(spot);
    go(marketSpots.shelf, 4);
    go(marketSpots.till, 2);
    go(marketSpots.cashier);
    expect(market.coins).toBe(0);
    expect(isBuilt(market, MarketSite.Cashier)).toBe(true);
    expect(isBuilt(market, MarketSite.SecondTree)).toBe(false);
    expect(findOffer(market, true)).toBeUndefined();
    expect(findOffer(market)?.site).toBe(MarketSite.SecondTree);
    go(marketSpots.tree, 1);
    go(marketSpots.shelf, 8);
    expect(session.customers.cashier.stage).toBe(MarketStage.Idle);
    expect(market.tillCoins).toBeGreaterThan(0);
    market.coins = 16;
    go(marketSpots.secondTree);
    expect(findOffer(market)?.site).toBe(MarketSite.Rack);
    expect(market.coins).toBe(0);
});

it("keeps both deposits when two friends stop on different prices together", () => {
    const { market, friend, me, go, wait, events } = play(2);
    market.built = 3;
    market.coins = 32;
    [friend.x, friend.z] = marketSpots.cashier;
    go(marketSpots.secondTree, 0.4);
    expect(market.coins).toBe(28);
    expect(remainingPrice(market, MarketSite.SecondTree)).toBe(14);
    expect(remainingPrice(market, MarketSite.Cashier)).toBe(14);
    [me.x, me.z] = marketSpots.spawn;
    wait(1);
    expect(market.coins).toBe(14);
    expect(isBuilt(market, MarketSite.Cashier)).toBe(true);
    go(marketSpots.secondTree);
    expect(market.coins).toBe(0);
    expect(market.built).toBe(5);
    expect(
        events.filter((action) => action === MarketAction.Build),
    ).toHaveLength(2);
});

it("preserves a running payment when its neighbour finishes first", () => {
    const { market, friend, go, wait } = play(2);
    market.built = 7;
    market.coins = 168;
    go(marketSpots.basket, 0.25);
    [friend.x, friend.z] = marketSpots.runner;
    wait(0.8);
    expect(market.slots).toBe(5);
    expect(friend.load.paying).toBe(true);
    expect(remainingPrice(market, MarketSite.Runner)).toBe(29);
    wait(0.4);
    expect(market.coins).toBe(0);
    expect(market.built).toBe(9);
});

it("lets a runner work before the larger basket is paid for", () => {
    const { market, go, wait, session } = play();
    market.built = 7;
    market.coins = 96;
    go(marketSpots.runner);
    expect(market.coins).toBe(0);
    expect(market.slots).toBe(3);
    expect(findOffer(market)?.site).toBe(MarketSite.Basket);
    wait(10);
    expect(session.customers.runner.stage).not.toBe(MarketStage.Arrive);
});

it.each([1, 2])(
    "admits a juice shopper in the first vacancy after the lime line fills (crew %i)",
    (players) => {
        const { session, market, crew, wait } = play(players);
        market.built = 5;
        wait(60);
        expect(session.customers.shoppers).toHaveLength(4 + 2 * players);
        crew.length = 1;
        market.built = 7;
        market.shelfBottles = 1;
        for (let bag = 0; bag < 6; bag++) {
            market.shelfFruit = 2;
            wait(12);
        }
        expect(market.juiceSales).toBe(1);
        expect(market.fruitBuyers).toBeGreaterThan(0);
    },
);

// Sample the same physical outlines the scene uses, including every pile
// along both sides of the landing. The rim restricts players to land only.
function readClearance({ shoppers, cashier }: Customers) {
    let fixture = Infinity;
    let post = Infinity;
    let staff = Infinity;
    let pair = Infinity;
    for (let index = 0; index < shoppers.length; index++) {
        const { x, z } = shoppers[index].body;
        for (let other = 0; other < index; other++) {
            const next = shoppers[other].body;
            pair = Math.min(pair, (x - next.x) ** 2 + (z - next.z) ** 2);
        }
        for (const { at, width, depth } of displays) {
            const across = Math.max(0, Math.abs(x - at[0]) - width / 2);
            const along = Math.max(0, Math.abs(z - at[2]) - depth / 2);
            fixture = Math.min(fixture, across ** 2 + along ** 2);
        }
        for (const [postX, postZ] of pierPosts)
            post = Math.min(post, (x - postX) ** 2 + (z - postZ) ** 2);
        if (cashier.stage === MarketStage.Idle)
            staff = Math.min(
                staff,
                (x - cashier.x - cashierOffset[0]) ** 2 +
                    (z - cashier.z - cashierOffset[1]) ** 2,
            );
    }
    return {
        pair: Math.sqrt(pair),
        fixture: Math.min(Math.sqrt(fixture), Math.sqrt(post) - postRadius),
        staff: Math.sqrt(staff),
    };
}

function followShoppers(session: MarketSession) {
    let pair = Infinity;
    let fixture = Infinity;
    let staff = Infinity;
    return {
        sample() {
            const gaps = readClearance(session.customers);
            pair = Math.min(pair, gaps.pair);
            fixture = Math.min(fixture, gaps.fixture);
            staff = Math.min(staff, gaps.staff);
        },
        check() {
            expect(pair).toBeGreaterThan(0.6);
            expect(fixture).toBeGreaterThan(0.3);
            expect(staff).toBeGreaterThan(0.7);
            if (session.customers.cashier.stage === MarketStage.Idle)
                expect(Number.isFinite(staff)).toBe(true);
        },
    };
}

const lines = [1, 4].flatMap((players) =>
    [false, true].flatMap((bottles) =>
        Array.from({ length: 4 + 2 * players }, (_, index) => ({
            players,
            bottles,
            length: index + 1,
        })),
    ),
);

it.each(lines)(
    "keeps $length shoppers apart from ferry to ferry (juice $bottles, crew $players)",
    ({ players, bottles, length }) => {
        const { session, market, me, wait } = play(players);
        // Open only the till to suppress scheduled arrivals, and clear the
        // welcome buyer it brings. Send a fixed cohort from the ferry, even
        // for orders the scheduler interleaves.
        market.built = 1;
        const { shoppers } = session.customers;
        wait(1 / 60);
        expect(shoppers).toHaveLength(1);
        shoppers.length = 0;
        const cohort = Array.from(
            { length },
            (_, index) =>
                new Shopper(
                    index + 2,
                    bottles ? MarketProduct.Bottle : MarketProduct.Lime,
                    bottles ? 1 : 2,
                ),
        );
        const stockTick = (length + 6) * 60;
        const clearance = followShoppers(session);
        for (let tick = 0; tick < 60 * 60; tick++) {
            if (tick % 60 === 0 && tick / 60 < length)
                shoppers.push(cohort[tick / 60]);
            if (tick === stockTick) {
                expect(
                    shoppers.filter(
                        ({ body }) => body.stage === MarketStage.Wait,
                    ),
                ).toHaveLength(length);
                [me.x, me.z] = marketSpots.till;
            }
            if (tick >= stockTick)
                market[bottles ? "shelfBottles" : "shelfFruit"] = 4;
            wait(1 / 60);
            clearance.sample();
            if (!shoppers.length) break;
        }
        expect(market.sales).toBe(length);
        expect(shoppers).toHaveLength(0);
        for (const { body } of cohort) {
            expect(body.stage).toBe(MarketStage.Leave);
            expect(body.z).toBe(marketSpots.ferry[1]);
        }
        clearance.check();
    },
);

it.each([false, true])(
    "keeps both lines clear as a full display line advances past the staffed checkout (juice %s)",
    (bottles) => {
        const players = 4;
        const { session, market, wait } = play(players);
        market.built = 7;
        market.shelfBottles = 1;
        const clearance = followShoppers(session);
        let longest = 0;
        for (let tick = 0; tick < 260 * 60; tick++) {
            if (tick % 60 === 0) {
                if (!bottles || tick > 180 * 60) market.shelfBottles = 10;
                if (bottles || tick > 180 * 60) market.shelfFruit = 10;
            }
            wait(1 / 60);
            clearance.sample();
            let waiting = 0;
            for (const { body } of session.customers.shoppers)
                if (
                    (body.product === MarketProduct.Bottle) === bottles &&
                    body.stage === MarketStage.Wait
                )
                    waiting++;
            longest = Math.max(longest, waiting);
        }
        expect(longest).toBe(9);
        expect(session.customers.cashier.stage).toBe(MarketStage.Idle);
        expect(market.sales).toBeGreaterThan(4 + players * 2);
        expect(market.juiceSales).toBeGreaterThan(1);
        clearance.check();
    },
);

it.each([false, true])(
    "identifies exactly one checkout leader through the turn (juice %s)",
    (bottles) => {
        const { session, market, wait } = play();
        market.built = 7;
        if (bottles) market.shelfBottles = 1;
        else market.shelfFruit = 2;
        let passedTurn = false;
        for (let tick = 0; tick < 600; tick++) {
            wait(1 / 60);
            const lead = session.customers.queue[0]?.body;
            if (!lead) continue;
            if (lead.z < -4.9 && lead.targetX !== -10) passedTurn = true;
            expect(lead.isFirst).toBe(true);
        }
        expect(passedTurn).toBe(true);
    },
);

it("hands the checkout cue to the next basket only when the first leaves", () => {
    const { session, market, wait } = play();
    market.built = 7;
    market.shelfFruit = 2;
    market.shelfBottles = 1;
    const { queue } = session.customers;
    for (let tick = 0; tick < 600 && queue.length < 2; tick++) wait(1 / 60);
    expect(queue).toHaveLength(2);
    const [first, second] = queue.map(({ body }) => body);
    expect(first.product).not.toBe(second.product);
    expect([first.isFirst, second.isFirst]).toEqual([true, false]);
    for (let tick = 0; tick < 300 && !market.sales; tick++) wait(1 / 60);
    expect(first.stage).toBe(MarketStage.Leave);
    expect(second.stage).toBe(MarketStage.Queue);
    expect([first.isFirst, second.isFirst]).toEqual([false, true]);
});

it.each([
    [1, 2, 5, 4],
    [2, 3, 10, 8],
    [3, 3, 11, 9],
    [4, 4, 14, 10],
])(
    "expands both tree crowns for %i players at level %i without enlarging the shelf",
    (players, treeLevel, expected, shelf) => {
        const { market, wait } = play(players);
        Object.assign(market, { built: 7, treeLevel });
        wait(48);
        expect([
            market.firstFruit,
            market.secondFruit,
            market.capacity,
        ]).toEqual([expected, expected, shelf]);
    },
);

it("presses the next stocked lime in 2.1 seconds at the top hut level", () => {
    const { market, wait } = play();
    Object.assign(market, { built: 7, pressLevel: 4, hopper: 2 });
    wait(2);
    expect(market.spout).toBe(0);
    wait(0.2);
    expect([market.spout, market.hopper]).toEqual([1, 1]);
    wait(2.1);
    expect(market.spout).toBe(2);
});

it("rings up a bag in 0.9 seconds at the top cashier level", () => {
    const { market, wait, session } = play();
    Object.assign(market, {
        built: 7,
        cashierLevel: 4,
        shelfFruit: 2,
        sales: 1,
    });
    for (let frame = 0; frame < 600 && !market.packingAtSeconds; frame++)
        wait(1 / 60);
    expect(market.packingAtSeconds - session.seconds).toBeCloseTo(0.9);
    wait(0.9);
    expect([market.tillCoins, market.sales]).toEqual([6, 2]);
});

it.each([1, 2])(
    "adds slots to both displays without changing the press for %i players",
    (players) => {
        const { market, go, me } = play(players);
        market.built = 9;
        market.displayLevel = 2;
        const base = players === 1 ? 4 : 8;
        market.shelfFruit = market.shelfBottles = market.hopper = base;
        Object.assign(me.load, { goods: "LLJJ", fruit: 2, bottles: 2 });
        go(marketSpots.shelf, 0.25);
        go(marketSpots.rack, 0.25);
        go(marketSpots.hopper, 0.25);
        expect([
            market.shelfFruit,
            market.shelfBottles,
            market.hopper,
            me.load.goods,
        ]).toEqual([base + 1, base + 1, base, "LJ"]);
    },
);

it.each([
    {
        product: "pop",
        site: marketSpots.popCase,
        goods: "P",
        fruit: 0,
        bottles: 0,
    },
    {
        product: "lime",
        site: marketSpots.shelf,
        goods: "LL",
        fruit: 2,
        bottles: 0,
    },
    {
        product: "bottle",
        site: marketSpots.rack,
        goods: "J",
        fruit: 0,
        bottles: 1,
    },
])(
    "keeps the $product kind from the stocking hand through the sale",
    ({ product, site, goods, fruit, bottles }) => {
        const { session, market, me, wait } = play();
        Object.assign(market, {
            built: product === "pop" ? 12 : 7,
            started: true,
        });
        Object.assign(me.load, { goods, fruit, bottles });
        [me.x, me.z] = site;
        wait(1 / 60);
        expect(
            session.moves.find((move) => move.action === MarketAction.Stock),
        ).toMatchObject({ product });
        // The lime and ice pop buyers step off the same side of the ferry.
        wait(0.4);
        expect(
            session.customers.shoppers.some(
                ({ body }) => body.product === product,
            ),
        ).toBe(true);
        for (let tick = 0; tick < 60 * 18; tick++) {
            wait(1 / 60);
            const sale = session.moves.find(
                (move) => move.action === MarketAction.Sell,
            );
            if (sale) {
                expect(sale).toMatchObject({
                    product,
                    coins: product === "pop" ? 9 : 6,
                });
                return;
            }
        }
        throw new Error("No sale");
    },
);

it.each([1, 2])(
    "freezes only the limes left at the inlet and returns pops at the other end (crew %i)",
    (players) => {
        const { market, go, me, wait, events, session } = play(players);
        Object.assign(market, {
            started: true,
            built: 12,
            slots: 5,
            popSales: 1,
        });
        Object.assign(me.load, { goods: "JLPL", fruit: 2, bottles: 1 });
        go(marketSpots.freezerIn, 0.4);
        expect([
            market.freezerFruit,
            me.load.goods,
            me.load.fruit,
            me.load.bottles,
        ]).toEqual([2, "JP", 0, 1]);
        wait(4.6);
        expect([market.freezerFruit, market.frozenPops]).toEqual([2, 0]);
        wait(1 / 60);
        expect([market.freezerFruit, market.frozenPops]).toEqual([
            2 - players,
            players,
        ]);
        expect(
            events.filter((action) => action === MarketAction.Freeze),
        ).toHaveLength(players);
        go(marketSpots.freezerOut, 0.4);
        expect(me.load.goods).toBe(players === 1 ? "JPP" : "JPPP");
        go(marketSpots.popCase, 1 / 60);
        expect(me.load.goods).toBe(players === 1 ? "JP" : "JPP");
        expect(
            session.moves.find((move) => move.action === MarketAction.Stock),
        ).toMatchObject({ product: "pop", loadIndex: 1, stockIndex: 0 });
        wait(0.6);
        expect(me.load.goods).toBe("J");
        expect(me.load.bottles).toBe(1);
    },
);

it("freezes the first pops in two seconds, until one has sold", () => {
    const { market, go, wait } = play();
    Object.assign(market, { started: true, built: 12, freezerFruit: 2 });
    go(marketSpots.spawn, 1.9);
    expect(market.frozenPops).toBe(0);
    wait(0.2);
    expect(market.frozenPops).toBe(1);
    // The sale stretches the pop already under way to the full wait.
    market.popSales = 1;
    wait(4);
    expect(market.frozenPops).toBe(1);
    wait(1);
    expect(market.frozenPops).toBe(2);
});

it("holds a shopper at the display until the last good is in the bag", () => {
    const { market, session, wait } = play();
    Object.assign(market, { started: true, built: 7, juiceSales: 1 });
    wait(20);
    const buyer = session.customers.shoppers.find(
        ({ body }) => body.product === MarketProduct.Bottle,
    );
    if (!buyer) throw new Error("No juice buyer");
    expect(buyer.body.stage).toBe(MarketStage.Wait);
    market.shelfBottles = buyer.body.wanted;
    session.customers.stock(MarketProduct.Bottle, session.seconds);
    wait(readStockSeconds(MarketProduct.Bottle) - 0.03);
    expect(buyer.body.count).toBe(0);
    wait(0.05);
    expect(buyer.body.count).toBe(1);
    wait((buyer.body.wanted - 1) * stockSeconds + 0.03);
    expect(buyer.body.count).toBe(buyer.body.wanted);
    expect(buyer.body.stage).toBe(MarketStage.Wait);
    wait(stockSeconds);
    expect(buyer.body.stage).toBe(MarketStage.Queue);
});

it("leaves frozen goods in a full outlet and starts a fresh cycle when space opens", () => {
    const { market, go, me, wait } = play();
    Object.assign(market, {
        started: true,
        built: 12,
        slots: 5,
        freezerFruit: 2,
        frozenPops: 4,
        shelfPops: 4,
        popSales: 1,
    });
    wait(0.2);
    expect(market.popAtSeconds).toBe(0);
    go(marketSpots.freezerOut, 1 / 60);
    go(marketSpots.spawn, 4.9);
    expect([market.freezerFruit, market.frozenPops, me.load.goods]).toEqual([
        2,
        3,
        "P",
    ]);
    wait(0.2);
    expect([market.freezerFruit, market.frozenPops]).toEqual([1, 4]);
});

it("discards only the top pop without subtracting another product", () => {
    const { market, go, me, session } = play();
    Object.assign(market, { started: true, built: 12, slots: 5, shelfPops: 4 });
    Object.assign(me.load, { goods: "LJP", fruit: 1, bottles: 1 });
    go(marketSpots.compost, 1.05);
    expect(market.compost).toBe(true);
    expect(me.load).toMatchObject({ goods: "LJ", fruit: 1, bottles: 1 });
    expect(session.market.shelfPops).toBe(4);
});

it("introduces one pop buyer before the freezer without crowding out raw sales", () => {
    const { market, session, wait } = play();
    Object.assign(market, { built: 11, started: true, juiceSales: 1 });
    let popRequests = 0;
    for (let second = 0; second < 90; second++) {
        market.shelfFruit = 4;
        market.shelfBottles = 4;
        wait(1);
        popRequests = Math.max(popRequests, market.popBuyers);
    }
    expect(popRequests).toBe(1);
    expect(market.sales).toBeGreaterThan(7);
    const preview = session.customers.shoppers.find(
        ({ body }) => body.product === MarketProduct.Pop,
    );
    expect(preview?.body).toMatchObject({
        wanted: 1,
        stage: MarketStage.Wait,
        x: -21,
    });
    market.built = 12;
    market.frozenPops = 1;
    wait(42);
    expect(market.popSales).toBe(1);
    expect(market.frozenPops).toBe(0);
});

it.each([1, 4])(
    "keeps all three lines moving around the case and checkout (crew %i)",
    (players) => {
        const { market, session, wait } = play(players);
        Object.assign(market, { started: true, built: 12, juiceSales: 1 });
        const clearance = followShoppers(session);
        for (let tick = 0; tick < 120 * 60; tick++) {
            if (tick % 60 === 0) {
                market.shelfFruit = 10;
                market.shelfBottles = 10;
                market.shelfPops = 10;
            }
            wait(1 / 60);
            clearance.sample();
        }
        expect(market.popSales).toBeGreaterThanOrEqual(4);
        expect(market.juiceSales).toBeGreaterThanOrEqual(8);
        expect(market.sales).toBeGreaterThan(16);
        clearance.check();
    },
);

it.each(["shelfPops", "shelfFruit", "shelfBottles"] as const)(
    "leaves a path to the till while %s is empty",
    (empty) => {
        const { market, session, wait } = play(4);
        Object.assign(market, { started: true, built: 12, juiceSales: 1 });
        const clearance = followShoppers(session);
        for (let tick = 0; tick < 210 * 60; tick++) {
            if (tick % 60 === 0) {
                market.shelfFruit = 10;
                market.shelfBottles = 10;
                market.shelfPops = 10;
                if (tick < 150 * 60) market[empty] = 0;
            }
            wait(1 / 60);
            clearance.sample();
        }
        expect(market.popSales).toBeGreaterThan(1);
        expect(market.juiceSales).toBeGreaterThan(2);
        expect(market.sales).toBeGreaterThan(12);
        clearance.check();
    },
);

it.each([
    { product: MarketProduct.Bottle, key: "shelfBottles" },
    { product: MarketProduct.Pop, key: "shelfPops" },
] as const)(
    "still sells $product after a long shortage on the other two lines",
    ({ product, key }) => {
        const { market, session, crew } = play();
        Object.assign(market, {
            started: true,
            built: 12,
            players: 1,
            juiceSales: 1,
        });
        let sold = 0;
        for (let step = 0; step < 180 * 60; step++) {
            market[key] = 4;
            session.seconds += 1 / 60;
            session.moves.length = 0;
            session.customers.advance(session, crew, 1 / 60);
            if (step > 120 * 60)
                for (const move of session.moves)
                    if (
                        move.action === MarketAction.Sell &&
                        move.product === product
                    )
                        sold++;
        }
        expect(sold).toBeGreaterThan(0);
    },
);

it.each([
    [0, 9, 1, MarketProduct.Pop, false],
    [0, 9, 1, MarketProduct.Bottle, false],
    [0, 9, 1, MarketProduct.Lime, true],
    [1, 9, 0, MarketProduct.Lime, false],
    [1, 9, 0, MarketProduct.Pop, true],
    [9, 0, 1, MarketProduct.Pop, false],
    [9, 0, 1, MarketProduct.Bottle, true],
    [0, 8, 1, MarketProduct.Pop, true],
    [0, 9, 0, MarketProduct.Bottle, false],
    [1, 8, 1, MarketProduct.Bottle, true],
] as const)(
    "reserves a place per display with %i lime, %i juice and %i pop buyers before a %s order",
    (fruitBuyers, juiceBuyers, popBuyers, product, allowed) => {
        const { market } = play();
        Object.assign(market, {
            built: 12,
            fruitBuyers,
            juiceBuyers,
            popBuyers,
            shelfFruit: 1,
            shelfBottles: 1,
            shelfPops: 1,
        });
        expect(isProductEligible(market, product)).toBe(allowed);
    },
);

function openCaseWithBacklog(players: number, backlog?: number) {
    const game = play(players);
    const { market, crew, go, wait } = game;
    market.coins = 600;
    for (const spot of [
        marketSpots.till,
        marketSpots.shelf,
        marketSpots.tree,
        marketSpots.secondTree,
        marketSpots.cashier,
        marketSpots.rack,
        marketSpots.press,
        marketSpots.basket,
        marketSpots.runner,
    ])
        go(spot);
    go(marketSpots.hopper);
    go(marketSpots.spawn);
    for (
        let second = 0;
        second < 140 && market.juiceBuyers < (backlog ?? Infinity);
        second++
    )
        wait(1);
    expect(market.juiceSales).toBeGreaterThan(0);
    expect(market.juiceBuyers).toBeGreaterThanOrEqual(backlog ?? 9);
    crew.length = 1;
    go(marketSpots.shore);
    go(marketSpots.popCase);
    go(marketSpots.freezer);
    return game;
}

it("keeps selling limes while the last pop delivery only fills half an order", () => {
    const { market, session, me, go, wait } = openCaseWithBacklog(4);
    me.load.goods = "P";
    go(marketSpots.popCase, 1 / 60);
    go(marketSpots.spawn, 49);
    expect(market.popSales).toBe(1);
    expect(market.popBuyers).toBe(1);
    expect(market.fruitBuyers).toBe(0);
    expect(market.shelfFruit).toBeGreaterThan(0);
    // The delivery is still landing as the next pop order comes due.
    me.load.goods = "P";
    go(marketSpots.popCase, 0.4);
    const buyer = session.customers.shoppers.find(
        ({ body }) => body.product === MarketProduct.Pop,
    );
    expect(buyer?.body).toMatchObject({ count: 1, wanted: 2 });
    const receipts: number[] = [];
    for (let step = 0; step < 70 * 60; step++) {
        wait(1 / 60);
        for (const move of session.moves)
            if (move.action === MarketAction.Sell) receipts.push(move.coins);
    }
    expect(receipts.slice(0, 2)).toEqual([6, 6]);
    expect(market.juiceBuyers).toBe(9);
    expect(market.popBuyers).toBe(1);
});

it("sells pops through a backlog of juice orders after a friend leaves", () => {
    const { market, session, me, go, wait } = openCaseWithBacklog(2, 5);
    go(marketSpots.tree, 9);
    expect(me.load.fruit).toBeGreaterThanOrEqual(3);
    go(marketSpots.freezerIn);
    go(marketSpots.spawn);
    const before = market.sales;
    const receipts: number[] = [];
    for (let step = 0; step < 90 * 60; step++) {
        wait(1 / 60);
        for (const move of session.moves)
            if (
                move.action === MarketAction.Sell &&
                move.product === MarketProduct.Pop
            )
                receipts.push(move.coins);
    }
    expect(receipts.slice(0, 2)).toEqual([9, 18]);
    expect(market.sales - before).toBeGreaterThan(receipts.length);
    expect(market.juiceBuyers).toBeGreaterThanOrEqual(5);
});

it("keeps one buyer at the orange bin until the first plot opens", () => {
    const { market, session, wait } = play();
    Object.assign(market, { built: 13, started: true, juiceSales: 1 });
    for (let second = 0; second < 90; second++) {
        market.shelfFruit = market.shelfBottles = market.shelfPops = 4;
        wait(1);
    }
    const orders = session.customers.shoppers.filter(
        ({ body }) => body.product === MarketProduct.Orange,
    );
    expect(orders).toHaveLength(1);
    expect(orders[0].body).toMatchObject({
        wanted: 1,
        stage: MarketStage.Wait,
        x: 0,
    });
    expect(market.sales).toBeGreaterThan(8);
    market.built = 14;
    market.orangeTrees = 1;
    market.shelfOranges = 1;
    wait(20);
    expect(market.orangeSales).toBe(1);
});

it.each([
    [14, 1],
    [15, 1],
    [15, 4],
])(
    "serves all four products at the orchard pace from site %i (crew %i)",
    (built, players) => {
        const { market, session, wait } = play(players);
        Object.assign(market, {
            started: true,
            built,
            orangeTrees: 1,
            juiceSales: 1,
        });
        const clearance = followShoppers(session);
        const receipts: number[] = [];
        for (let tick = 0; tick < 150 * 60; tick++) {
            if (tick % 60 === 0)
                market.shelfOranges =
                    market.shelfFruit =
                    market.shelfBottles =
                    market.shelfPops =
                        market.capacity;
            wait(1 / 60);
            clearance.sample();
            for (const move of session.moves)
                if (
                    move.action === MarketAction.Sell &&
                    move.product === MarketProduct.Orange
                )
                    receipts.push(move.coins);
        }
        expect(receipts.slice(0, 3)).toEqual(
            players === 1 ? [6, 12, 12] : [6, 24, 24],
        );
        expect(market.sales).toBeGreaterThanOrEqual(30);
        expect(market.popSales).toBeGreaterThanOrEqual(6);
        expect(market.juiceSales).toBeGreaterThanOrEqual(7);
        clearance.check();
    },
);

it.each([1, 2])(
    "lands boatloads of shoppers once oranges grow, with quiet between (crew %i)",
    (players) => {
        const { market, session, wait } = play(players);
        Object.assign(market, {
            started: true,
            stocked: true,
            built: 15,
            orangeTrees: 3,
            secondRunner: true,
            cashierLevel: 3,
            juiceSales: 1,
        });
        const clearance = followShoppers(session);
        const landings: number[] = [];
        const crowds: number[] = [];
        let newest = 0;
        for (let tick = 0; tick < 135 * 60; tick++) {
            if (tick % 60 === 0)
                market.shelfOranges =
                    market.shelfFruit =
                    market.shelfBottles =
                    market.shelfPops =
                        market.capacity;
            wait(1 / 60);
            clearance.sample();
            const { shoppers } = session.customers;
            crowds.push(shoppers.length);
            for (const { body } of shoppers)
                if (body.number > newest) {
                    newest = body.number;
                    landings.push(tick / 60);
                }
        }
        const landed = (from: number, to: number) =>
            landings.filter((at) => at >= from && at < to).length;
        for (const start of [0, 45, 90]) {
            expect(landed(start, start + 15)).toBeGreaterThanOrEqual(9);
            expect(landed(start + 18, start + 44)).toBeLessThan(8);
        }
        expect(Math.max(...crowds)).toBeGreaterThanOrEqual(9);
        expect(Math.max(...crowds)).toBeLessThanOrEqual(12);
        clearance.check();
    },
);

it("lets orange shoppers pass a stalled juice line after the other players leave", () => {
    const { market, session, wait } = openCaseWithBacklog(4);
    Object.assign(market, { built: 14, orangeTrees: 1 });
    const initial = market.sales;
    const clearance = followShoppers(session);
    for (let tick = 0; tick < 210 * 60; tick++) {
        market.shelfFruit = 4;
        if (tick > 40 * 60) market.shelfPops = 4;
        if (tick > 62 * 60) market.shelfOranges = 4;
        if (tick === 40 * 60) expect(market.sales).toBeGreaterThan(initial);
        if (tick === 95 * 60) expect(market.orangeSales).toBeGreaterThan(0);
        if (tick > 95 * 60) market.shelfBottles = 4;
        wait(1 / 60);
        clearance.sample();
    }
    expect(market.orangeSales).toBeGreaterThan(1);
    expect(market.juiceBuyers).toBeLessThan(9);
    clearance.check();
});

it.each([false, true])(
    "keeps both stocked displays selling after friends leave a full juice line (stock pops %s)",
    (stockPops) => {
        const { market, session, wait } = openCaseWithBacklog(4);
        market.built = stockPops ? 13 : 14;
        market.orangeTrees = stockPops ? 0 : 1;
        const receipts = new Set<MarketProduct>();
        for (let tick = 0; tick < 100 * 60; tick++) {
            market.shelfFruit = 4;
            if (stockPops) market.shelfPops = 4;
            else market.shelfOranges = 4;
            wait(1 / 60);
            if (tick > 40 * 60)
                for (const move of session.moves)
                    if (move.action === MarketAction.Sell)
                        receipts.add(move.product);
        }
        expect(receipts).toEqual(
            new Set([
                MarketProduct.Lime,
                stockPops ? MarketProduct.Pop : MarketProduct.Orange,
            ]),
        );
        expect(market[stockPops ? "orangeBuyers" : "popBuyers"]).toBe(1);
    },
);

it.each([15, 6, 5])(
    "spaces staff and eastbound buyers from ferry to fork starting at site %i",
    (built) => {
        const reopen = built === 15;
        const { session, market, wait } = play();
        Object.assign(market, {
            started: true,
            built,
            secondRunner: reopen,
            orangeTrees: reopen ? 1 : 0,
        });
        const { cashier, staff, shoppers } = session.customers;
        const hires = [cashier, staff.runner, staff.secondRunner, staff.picker];
        const seen = new Set<MarketProduct>();
        let gap = Infinity;
        for (let tick = 0; tick < 9 * 60; tick++) {
            if (!reopen && tick === 8) market.built = 9;
            wait(1 / 60);
            for (const { body } of shoppers) {
                if (
                    body.product !== MarketProduct.Bottle &&
                    body.product !== MarketProduct.Orange
                )
                    continue;
                seen.add(body.product);
                for (const hire of hires) {
                    if (
                        hire.z === marketSpots.ferry[1] ||
                        hire.z > marketSpots.jetty[1]
                    )
                        continue;
                    gap = Math.min(
                        gap,
                        Math.hypot(hire.x - body.x, hire.z - body.z),
                    );
                }
            }
        }
        expect(seen.has(MarketProduct.Bottle)).toBe(true);
        expect(seen.has(MarketProduct.Orange)).toBe(reopen);
        for (const hire of reopen ? hires : [cashier, staff.runner])
            expect(hire.stage).not.toBe(MarketStage.Arrive);
        expect(gap).toBeGreaterThan(0.6);
    },
);

const deliveries = [
    {
        product: MarketProduct.Lime,
        source: "firstFruit",
        start: marketSpots.tree,
        shelf: "shelfFruit",
        spot: marketSpots.shelf,
        load: "L",
    },
    {
        product: MarketProduct.Bottle,
        source: "spout",
        start: marketSpots.spout,
        shelf: "shelfBottles",
        spot: marketSpots.rack,
        load: "J",
    },
    {
        product: MarketProduct.Pop,
        source: "frozenPops",
        start: marketSpots.freezerOut,
        shelf: "shelfPops",
        spot: marketSpots.popCase,
        load: "P",
    },
] as const;

for (const leaving of [false, true])
    it.each(deliveries)(
        "keeps stocking other lines after " +
            (leaving ? "a departure shrinks" : "a player fills") +
            " the $product display in transit",
        ({ product, source, start, shelf, spot, load }) => {
            const { session, market, crew, me, wait } = play(leaving ? 2 : 1);
            const { runner } = session.customers;
            Object.assign(market, {
                started: true,
                built: 12,
                slots: 5,
                [source]: 1,
                [shelf]: leaving ? 4 : 3,
            });
            Object.assign(runner, {
                stage: MarketStage.Idle,
                x: start[0],
                z: start[1],
            });
            // Hold the last delivery at the display so no shopper can free a slot.
            session.customers.stock(product, 60);
            wait(0.3);
            expect(runner).toMatchObject({
                product,
                count: 1,
                stage: MarketStage.Stock,
            });
            if (leaving) crew.pop();
            else {
                Object.assign(me.load, {
                    goods: load,
                    fruit: Number(load === "L"),
                    bottles: Number(load === "J"),
                });
                [me.x, me.z] = spot;
                wait(1 / 60);
                expect(me.load.goods).toBe("");
                session.customers.stock(product, 60);
            }
            const other =
                product === MarketProduct.Bottle ? "frozenPops" : "spout";
            market[other] = 1;
            wait(1 / 60);
            // Advance shoppers without a new harvest. Account for every unit in flight.
            const stocks: MarketProduct[] = [];
            for (let step = 0; step < 20 * 60; step++) {
                session.seconds += 1 / 60;
                session.moves.length = 0;
                session.customers.advance(session, crew, 1 / 60);
                for (const move of session.moves)
                    if (move.action === MarketAction.Stock)
                        stocks.push(move.product);
                if (stocks.length) break;
            }
            expect(stocks[0]).toBe(
                product === MarketProduct.Bottle
                    ? MarketProduct.Pop
                    : MarketProduct.Bottle,
            );
            expect(market[shelf]).toBe(4);
            expect(market[source]).toBe(1);
            expect(runner.count).toBe(0);
            session.customers.stock(product, 0);
            wait(18);
            expect(market[shelf]).toBeLessThanOrEqual(4);
            if (product !== MarketProduct.Lime) expect(market[source]).toBe(0);
        },
    );

it("keeps room in a full outlet for the runner's undelivered bottle", () => {
    const { market, session, me, wait } = play(4);
    const { runner } = session.customers;
    Object.assign(market, {
        started: true,
        built: 12,
        slots: 5,
        spout: 10,
        shelfBottles: 9,
        hopper: 3,
    });
    Object.assign(runner, {
        stage: MarketStage.Idle,
        x: marketSpots.spout[0],
        z: marketSpots.spout[1],
    });
    session.customers.stock(MarketProduct.Bottle, 60);
    wait(0.3);
    expect(runner.count).toBe(1);
    Object.assign(me.load, { goods: "J", bottles: 1 });
    [me.x, me.z] = marketSpots.rack;
    wait(1 / 60);
    session.customers.stock(MarketProduct.Bottle, 60);
    wait(6);
    expect([
        market.spout,
        market.hopper,
        market.shelfBottles,
        runner.count,
    ]).toEqual([10, 3, 10, 0]);
});

it("takes the first orange pair to the new bin without disturbing limes", () => {
    const { market, go, me } = play();
    Object.assign(market, { started: true, built: 12, coins: 570, slots: 5 });
    go([0, -1.5]);
    expect(market.built).toBe(13);
    go([-1, 5.8]);
    expect(me.load.goods).toBe("OO");
    me.load.goods += "L";
    me.load.fruit++;
    go([0, -1.5], 0.21);
    expect(me.load.goods).toBe("L");
    expect(market.shelfOranges).toBe(2);
    go([-18.5, 1.6]);
    expect(market.built).toBe(15);
    expect(market.coins).toBe(0);
});
it("keeps two plot payments separate from the picker and runner", () => {
    const { market, go, friend } = play(2);
    Object.assign(market, {
        started: true,
        built: 14,
        orangeTrees: 1,
        coins: 1469,
        runnerPaid: 1,
        slots: 5,
    });
    [friend.x, friend.z] = [-18.5, 1.6];
    go([3, 5.8]);
    expect([market.built, market.orangeTrees, market.coins]).toEqual([
        15, 2, 959,
    ]);
    [friend.x, friend.z] = [2.5, -0.7];
    go([7, 5.8]);
    expect([
        market.built,
        market.orangeTrees,
        market.secondRunner,
        market.coins,
    ]).toEqual([15, 3, true, 0]);
});
it("earns the last two trees with a cashier, a picker and one runner", () => {
    const { market, go } = play();
    Object.assign(market, {
        started: true,
        stocked: true,
        built: 15,
        orangeTrees: 1,
        slots: 5,
    });
    let laps = 0;
    while (market.orangeTrees < 3 && laps < 60) {
        laps++;
        go(marketSpots.tree);
        go(marketSpots.hopper);
        go(marketSpots.secondTree);
        go(marketSpots.freezerIn);
        go(marketSpots.till);
        if (market.coins > 0) go(marketSites[findPlotOffer(market)!.site], 4);
    }
    expect(market.orangeTrees).toBe(3);
    expect(market.secondRunner).toBe(false);
    expect(findOffer(market)).toBeUndefined();
    // Each lap stands for about a quarter of a minute of work.
    expect(laps).toBeLessThan(45);
});

it("draws tray fruit before picking by hand at either trunk", () => {
    const { market, me, go, session } = play();
    Object.assign(market, {
        started: true,
        built: 15,
        orangeTrees: 1,
        firstFruit: 3,
        firstOrange: 3,
        firstTray: 1,
        firstOrangeTray: 1,
        slots: 5,
    });
    go([-1, 5.8], 1 / 60);
    expect(session.moves).toContainEqual(
        expect.objectContaining({
            action: MarketAction.Pick,
            tray: true,
            product: "orange",
        }),
    );
    go([-21, 4.5], 0.19);
    expect(me.load.goods).toBe("OL");
    expect([
        market.firstFruit,
        market.firstOrange,
        market.firstTray,
        market.firstOrangeTray,
    ]).toEqual([3, 3, 0, 0]);
});

it("moves oranges from the picker through both runners to paying shoppers", () => {
    const { market, session, wait } = play(2);
    Object.assign(market, {
        built: 15,
        started: true,
        stocked: true,
        slots: 5,
        secondRunner: true,
        orangeTrees: 3,
        juiceSales: 3,
        firstOrange: 4,
        secondOrange: 4,
        thirdOrange: 4,
    });
    const crew = new Set<number>();
    let collected = 0;
    let delivered = 0;
    for (let tick = 0; tick < 160 * 60; tick++) {
        wait(1 / 60);
        for (const move of session.moves) {
            if (move.action === MarketAction.Stock && move.helper)
                crew.add(move.helper);
            if (move.product !== MarketProduct.Orange) continue;
            if (move.action === MarketAction.Pick && move.helper === 3)
                collected++;
            if (move.action === MarketAction.Stock) delivered++;
        }
    }
    expect(crew).toEqual(new Set([1, 2]));
    expect(collected).toBeGreaterThanOrEqual(delivered);
    expect(delivered).toBeGreaterThan(3);
    expect(market.orangeSales).toBeGreaterThan(1);
});

it("brings returning helpers off the ferry one at a time, cashier included", () => {
    const { market, session, wait } = play();
    Object.assign(market, {
        started: true,
        built: 15,
        slots: 5,
        orangeTrees: 1,
        secondRunner: true,
    });
    const { cashier, runner, staff } = session.customers;
    const people = [cashier, runner, staff.picker, staff.secondRunner];
    let closest = Infinity;
    for (let tick = 0; tick < 5 * 60; tick++) {
        wait(1 / 60);
        for (const body of people) {
            if (
                body.z === marketSpots.ferry[1] ||
                body.z > marketSpots.jetty[1]
            )
                continue;
            for (const other of people)
                if (other !== body && other.z > marketSpots.ferry[1])
                    closest = Math.min(
                        closest,
                        Math.hypot(body.x - other.x, body.z - other.z),
                    );
        }
    }
    expect(closest).toBeGreaterThan(0.6);
});

const headings = Array.from({ length: 8 }, (_, index) => {
    const angleRadians = (index * Math.PI) / 4;
    return [Math.cos(angleRadians), Math.sin(angleRadians)] as const;
});

it("gives the starting pile from every side of the ring drawn round it", () => {
    const [x, z] = marketSpots.pile;
    for (const [across, along] of headings) {
        const { market, go } = play();
        go([x + across * 2, z + along * 2], 0.1);
        expect(market.coins).toBe(0);
        go([x + across * 1.35, z + along * 1.35], 0.1);
        expect(market.coins, `${across}, ${along}`).toBe(30);
    }
});

it("collects the coins on the checkout from every side and along both ends", () => {
    const [coinsX, , coinsZ] = ledge;
    const [tillX, tillZ] = marketSpots.till;
    const body = 0.45;
    const east = counterSize.width / 2 + body;
    const south = counterSize.depth / 2 + body;
    // Against the counter on the way to the coins, wherever the walk began.
    const stops = headings.map(([across, along]): MarketSpot => {
        let [x, z] = [coinsX + across * 6, coinsZ + along * 6];
        while (
            Math.abs(x - across * 0.05 - tillX) > east ||
            Math.abs(z - along * 0.05 - tillZ + 1) > south
        ) {
            x -= across * 0.05;
            z -= along * 0.05;
        }
        return [x, z];
    });
    for (const x of [-east - 0.5, -east, -1.6, -0.7, 0, 1, east, east + 0.5])
        stops.push([tillX + x, tillZ - 1 + south]);
    for (const stop of stops) {
        const { market, go } = play();
        market.tillCoins = 12;
        go(stop, 0.1);
        expect([market.coins, market.tillCoins], stop.join()).toEqual([12, 0]);
    }
    const { market, go } = play();
    market.tillCoins = 12;
    for (const away of [marketSpots.jetty, marketSpots.rack, marketSpots.shelf])
        go(away, 0.1);
    expect(market.tillCoins).toBe(12);
});
