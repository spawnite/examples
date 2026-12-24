import { expect } from "vitest";
import {
    createTransform,
    InputTrait,
    readPlayerId,
    requireAuthority,
    spawn,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    dropPlayer,
    it,
    rejoinPlayer,
} from "@spawnite/engine/testing";
import {
    MarketLoadTrait,
    MarketSite,
    MarketTrait,
} from "../../../src/market/market";
import { marketSpots } from "../../../src/market/layout";
import {
    findDestination,
    createSignMotion,
    createCollectionLesson,
    findPayerId,
    readActiveLoad,
    isTillStaffed,
    readPayment,
    OfferSlot,
    type RouteOptions,
} from "../../../src/market/guidance/route";

it("identifies a remote payer when the page only knows their controller", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    addPlayer(world, { name: "Ada" });
    const body = spawn(requireAuthority(world), {
        traits: [InputTrait, MarketLoadTrait],
    });
    const friend = addPlayer(world, { name: "Bo", controlled: body });
    expect(findPayerId(world, body)).toBe(readPlayerId(friend));
});

it("ignores a held friend's work until they rejoin without shifting another payer", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const step = requireAuthority(world);
    const till = spawn(step, {
        traits: [
            InputTrait,
            MarketLoadTrait({
                fruit: 2,
                goods: "LL",
                buying: MarketSite.Till,
                paying: true,
                buyAtSeconds: 1,
            }),
        ],
    });
    const friend = addPlayer(world, { name: "Bo", controlled: till });
    const next = spawn(step, {
        traits: [
            InputTrait,
            MarketLoadTrait({
                buying: MarketSite.Till,
                paying: true,
                buyAtSeconds: 1,
            }),
        ],
    });
    addPlayer(world, { name: "Ada", controlled: next });
    const crew = () => [till, next].map((body) => readActiveLoad(world, body));
    expect(crew()[0]?.fruit).toBe(2);
    dropPlayer(world, friend);
    expect(crew()[0]).toBeUndefined();
    expect(
        readPayment({ market: empty.market, loads: crew(), nowSeconds: 2 })
            ?.payer,
    ).toBe(1);
    rejoinPlayer(world, friend);
    expect(crew()[0]).toMatchObject({ fruit: 2, paying: true });
});

const empty: RouteOptions = {
    market: { ...MarketTrait.schema, started: true, coins: 30 },
    load: { ...MarketLoadTrait.schema, buying: "" },
};

it("leads from the pile to the till once a shopper is ready", () => {
    const market = { ...empty.market, started: false };
    const route = { ...empty, market };
    expect(findDestination(route)).toBe(marketSpots.pile);
    market.started = true;
    for (const destination of [
        marketSpots.till,
        marketSpots.shelf,
        marketSpots.tree,
    ]) {
        expect(findDestination(route)).toBe(destination);
        market.built++;
    }
    market.coins = 10;
    market.firstFruit = 2;
    expect(findDestination(route)).toBe(marketSpots.tree);
    const load = { ...empty.load, fruit: 2 };
    expect(findDestination({ market, load })).toBe(marketSpots.shelf);
    market.stocked = true;
    market.shelfFruit = 1;
    expect(
        findDestination({ market, load: { ...load, fruit: 1 } }),
    ).toBeUndefined();
    market.shelfFruit = 0;
    expect(findDestination({ ...route, waitingAtTill: true })).toBe(
        marketSpots.till,
    );
    expect(findDestination(route)).toBeUndefined();
    market.sales = 1;
    market.coins = 16;
    expect(findDestination(route)).toBeUndefined();
});

const press = {
    ...empty.market,
    stocked: true,
    built: 7,
    sales: 8,
    juiceBuyers: 1,
    firstFruit: 2,
    secondFruit: 2,
    coins: 100,
};

it("leaves later trips unmarked for a new player even with open offers or unswept coins", () => {
    for (const load of [
        empty.load,
        { ...empty.load, fruit: 1 },
        { ...empty.load, bottles: 2 },
    ]) {
        expect(findDestination({ market: press, load })).toBeUndefined();
        expect(
            findDestination({
                market: { ...press, coins: 0, tillCoins: 18 },
                load,
            }),
        ).toBeUndefined();
    }
});

it("keeps the two deposits and dwell clocks separate through either purchase order", () => {
    const market = { ...press, paid: 7, extraPaid: 17 };
    const loads = [
        {
            ...empty.load,
            buying: MarketSite.Runner,
            paying: true,
            buyAtSeconds: 1,
        },
        { ...empty.load, buying: MarketSite.Basket, buyAtSeconds: 2.15 },
    ];
    const read = (alternate = false) =>
        readPayment({
            market,
            loads,
            nowSeconds: 2,
            slot: alternate ? OfferSlot.Alternate : OfferSlot.Main,
        });
    expect(read(true)).toMatchObject({
        site: MarketSite.Runner,
        remaining: 79,
        progress: 1,
        payer: 0,
    });
    expect(read()).toMatchObject({
        site: MarketSite.Basket,
        remaining: 65,
        progress: expect.closeTo(0.5),
        payer: -1,
    });
    market.extraBuilt = true;
    market.extraPaid = 0;
    expect(read(true)).toBeUndefined();
    expect(read()?.remaining).toBe(65);
    market.extraBuilt = false;
    market.built++;
    market.paid = 17;
    expect(read(true)).toBeUndefined();
    expect(read()).toMatchObject({
        site: MarketSite.Runner,
        remaining: 79,
        progress: 1,
        payer: 0,
    });
});

it("restores the footprints when a friend at checkout disconnects", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const [x, z] = marketSpots.till;
    const body = spawn(requireAuthority(world), {
        traits: [
            InputTrait,
            MarketLoadTrait,
            TransformTrait(createTransform({ position: [x, 0.8, z] })),
        ],
    });
    const friend = addPlayer(world, { name: "Bo", controlled: body });
    const staffed = () =>
        isTillStaffed({
            carriers: [body],
            loads: [readActiveLoad(world, body)],
            people: [],
        });
    expect(staffed()).toBe(true);
    dropPlayer(world, friend);
    expect(staffed()).toBe(false);
    rejoinPlayer(world, friend);
    expect(staffed()).toBe(true);
});

it("keeps the remaining price while a second player finishes the dwell", () => {
    const market = { ...press, paid: 54 };
    const load = { ...empty.load, buying: MarketSite.Basket, buyAtSeconds: 62 };
    const friend = { ...load, paying: true };
    expect(
        readPayment({ market, loads: [load, friend], nowSeconds: 61.85 }),
    ).toMatchObject({ payer: 1, remaining: 18, progress: expect.closeTo(0.5) });
    expect(
        readPayment({ market, loads: [load, friend], nowSeconds: 62.1 }),
    ).toMatchObject({ payer: 1, remaining: 18, progress: 1 });
    expect(readPayment({ market, loads: [], nowSeconds: 63 })).toMatchObject({
        payer: -1,
        remaining: 18,
        progress: 0,
    });
    expect(
        readPayment({
            market: { ...market, built: 8, paid: 0 },
            loads: [friend],
            nowSeconds: 64,
        }),
    ).toMatchObject({ payer: -1, remaining: 96, progress: 0 });
});

it("fills the ring before payment starts, then clears it when everyone walks away", () => {
    const market = { ...press, paid: 14 };
    const load = {
        ...empty.load,
        buying: MarketSite.Basket,
        buyAtSeconds: 4.15,
    };
    const loads = [{ ...load, buyAtSeconds: 4.35 }, load];
    expect(readPayment({ market, loads, nowSeconds: 4 })).toMatchObject({
        payer: -1,
        remaining: 58,
        progress: expect.closeTo(0.5),
    });
    expect(
        readPayment({ market, loads: [empty.load], nowSeconds: 4.1 }),
    ).toMatchObject({ payer: -1, remaining: 58, progress: 0 });
});

it("keeps the price available to a returning crew while guiding them to the untouched pile", () => {
    const market = { ...empty.market, started: false, coins: 25 };
    expect(findDestination({ ...empty, market })).toBe(marketSpots.pile);
    const read = () => readPayment({ market, loads: [], nowSeconds: 0 });
    expect(read()).toMatchObject({ site: MarketSite.Till, remaining: 5 });
    market.coins = 0;
    market.paid = 3;
    expect(read()).toMatchObject({ site: MarketSite.Till, remaining: 2 });
    market.paid = 0;
    expect(read()).toBeUndefined();
});

it("keeps both balances on empty sites without showing a completed payment ring", () => {
    const market = { ...press, coins: 0, paid: 10, extraPaid: 15 };
    const loads = [
        { ...empty.load, buying: MarketSite.Basket, buyAtSeconds: 1 },
        { ...empty.load, buying: MarketSite.Runner, buyAtSeconds: 1 },
    ];
    const payment = { market, loads, nowSeconds: 2 };
    expect(readPayment(payment)).toMatchObject({
        remaining: 62,
        payer: -1,
        progress: 0,
    });
    expect(
        readPayment({ ...payment, slot: OfferSlot.Alternate }),
    ).toMatchObject({
        remaining: 81,
        payer: -1,
        progress: 0,
    });
});

it("opens the two new signs once and keeps the untaken choice steady", () => {
    const scale = createSignMotion();
    for (const site of [MarketSite.SecondTree, MarketSite.Cashier]) {
        expect(scale(site, 12)).toBeLessThan(1);
        expect(scale(site, 12.1)).toBeGreaterThan(1);
        expect(scale(site, 12.45)).toBe(1);
    }
    expect(scale(MarketSite.Cashier, 15)).toBe(1);
    expect(scale(MarketSite.Rack, 18)).toBeLessThan(1);
});

it("teaches the first unswept pile until the shared till is cleared", () => {
    const collect = createCollectionLesson();
    const market = { ...empty.market, built: 5, stocked: true };
    const route = () =>
        findDestination({
            ...empty,
            market,
            collect: collect(market.tillCoins),
        });
    expect(route()).toBeUndefined();
    market.tillCoins = 6;
    expect(route()).toBe(marketSpots.till);
    market.tillCoins = 12;
    expect(route()).toBe(marketSpots.till);
    market.tillCoins = 0;
    expect(route()).toBeUndefined();
    market.tillCoins = 6;
    expect(route()).toBeUndefined();
});

it("quotes the next plot and extra runner from their separate deposits", () => {
    const market = {
        ...press,
        built: 15,
        orangeTrees: 2,
        orchardPaid: 323,
        runnerPaid: 472,
    };
    const prices = {
        market,
        loads: [
            {
                ...empty.load,
                buying: MarketSite.ThirdOrangeTree,
                paying: true,
                buyAtSeconds: 1,
            },
        ],
        nowSeconds: 2,
    };
    expect(readPayment({ ...prices, slot: OfferSlot.Plot })).toMatchObject({
        site: MarketSite.ThirdOrangeTree,
        payer: 0,
        remaining: 157,
        progress: 1,
    });
    expect(readPayment({ ...prices, slot: OfferSlot.Runner })).toMatchObject({
        site: MarketSite.SecondRunner,
        payer: -1,
        remaining: 8,
        progress: 0,
    });
    market.secondRunner = true;
    expect(readPayment({ ...prices, slot: OfferSlot.Runner })).toBeUndefined();
});
