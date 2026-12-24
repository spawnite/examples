import { expect, it } from "vitest";
import {
    MarketProduct,
    MarketRole,
    MarketStage,
    type MarketPerson,
} from "../../../src/market/market";
import {
    readOrder,
    readPackingShare,
    isAtCounter,
} from "../../../src/market/stand/service";

const shopper: MarketPerson = {
    kind: MarketRole.Shopper,
    isFirst: false,
    stage: MarketStage.Wait,
    number: 1,
    product: MarketProduct.Lime,
    count: 0,
    wanted: 2,
    x: -15.5,
    z: -3,
    targetX: -15.5,
    targetZ: -3,
};

it("counts down a pair then lets the goods show the filled order", () => {
    expect(readOrder(shopper)).toEqual({ product: "lime", missing: 2 });
    expect(readOrder({ ...shopper, count: 1 })).toEqual({
        product: "lime",
        missing: 1,
    });
    const filled = {
        ...shopper,
        count: 2,
        stage: MarketStage.Queue,
        isFirst: true,
    };
    expect(readOrder(filled)).toBeNull();
    expect(readOrder({ ...filled, stage: MarketStage.Leave })).toBeNull();
});
it("counts a good down once it lands in the bag, not as it leaves the shelf", () => {
    const taking = { ...shopper, count: 1 };
    expect(readOrder(taking, { flying: 1 })).toMatchObject({ missing: 2 });
    expect(readOrder(taking)).toMatchObject({ missing: 1 });
    expect(readOrder({ ...shopper, count: 2 }, { flying: 1 })).toMatchObject({
        missing: 1,
    });
    expect(readOrder({ ...shopper, count: 2 })).toBeNull();
});
it("keeps the bottle request visible during a lime checkout", () => {
    const preview = { ...shopper, product: MarketProduct.Bottle, wanted: 1 };
    const first = {
        ...shopper,
        stage: MarketStage.Queue,
        isFirst: true,
        count: 2,
        x: -10,
        z: -5.55,
    };
    expect(isAtCounter(first)).toBe(true);
    expect(isAtCounter({ ...first, x: -9.27 })).toBe(false);
    expect(isAtCounter({ ...first, stage: MarketStage.Leave })).toBe(false);
    expect(readOrder(preview)).toEqual({ product: "bottle", missing: 1 });
});
it("shows no order for the staff carrying stock", () => {
    expect(
        readOrder({
            ...shopper,
            kind: MarketRole.Runner,
            count: 1,
            stage: MarketStage.Stock,
        }),
    ).toBeNull();
    expect(
        readOrder({
            ...shopper,
            kind: MarketRole.Cashier,
            stage: MarketStage.Arrive,
        }),
    ).toBeNull();
});
it("holds the fold where packing stopped until someone resumes", () => {
    const active = {
        sales: 1,
        cashierLevel: 1,
        packingAtSeconds: 12,
        packingRemainingSeconds: 1.5,
    };
    expect(readPackingShare(active, 11)).toBeCloseTo(1 / 3);
    const paused = {
        sales: 1,
        cashierLevel: 1,
        packingAtSeconds: 0,
        packingRemainingSeconds: 1,
    };
    expect(readPackingShare(paused, 80)).toBeCloseTo(1 / 3);
    expect(
        readPackingShare({ ...paused, packingAtSeconds: 81 }, 80.75),
    ).toBeCloseTo(5 / 6);
    expect(readPackingShare({ ...paused, packingAtSeconds: 81 }, 81.1)).toBe(1);
});

it("shows just the earliest unfilled request for each product regardless of model load order", () => {
    const queued = {
        ...shopper,
        number: 0,
        count: 2,
        stage: MarketStage.Queue,
    };
    const second = { ...shopper, number: 2 };
    const incoming = { ...shopper, number: 3, stage: MarketStage.Arrive };
    const firstBottle = {
        ...incoming,
        number: 4,
        product: MarketProduct.Bottle,
        wanted: 1,
    };
    const visits = [second, firstBottle, incoming, queued, shopper].map(
        (person) => ({ person }),
    );
    expect(readOrder(second, { visits })).toBeNull();
    expect(readOrder(incoming, { visits })).toBeNull();
    expect(readOrder(shopper, { visits })).toEqual({
        product: "lime",
        missing: 2,
    });
    expect(readOrder(firstBottle, { visits })).toEqual({
        product: "bottle",
        missing: 1,
    });
    const firstPop = {
        ...incoming,
        number: 5,
        product: MarketProduct.Pop,
    };
    expect(
        readOrder(firstPop, { visits: [...visits, { person: firstPop }] }),
    ).toEqual({
        product: "pop",
        missing: 2,
    });
    expect(readOrder(second, { visits: visits.slice(0, -1) })).toEqual({
        product: "lime",
        missing: 2,
    });
});

it.each([-12.05, -10, -7.95])(
    "leaves the buyer's hands in view at %f without a checkout picture",
    (x) => {
        const buyer = {
            ...shopper,
            stage: MarketStage.Queue,
            count: 2,
            isFirst: true,
            x,
            z: -5.55,
        };
        expect(readOrder(buyer)).toBeNull();
        expect(isAtCounter(buyer)).toBe(x === -10);
        expect(isAtCounter({ ...buyer, isFirst: false })).toBe(false);
    },
);

it("times the packing ring from the faster cashier", () => {
    const market = {
        packingAtSeconds: 102.9,
        packingRemainingSeconds: 0.9,
        cashierLevel: 4,
        sales: 1,
    };
    expect(readPackingShare(market, 102.45)).toBeCloseTo(0.5);
});
