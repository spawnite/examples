// @vitest-environment node
import { it, expect } from "vitest";
import { MarketAction, MarketSite } from "../../../src/market/market";
import {
    createCrateArrivals,
    landSeconds,
} from "../../../src/market/controls/crate";
import { giftSeconds } from "../../../src/market/grove/growth";

const pair = {
    action: MarketAction.Pick,
    site: MarketSite.Tree,
    count: 2,
    loadIndex: 0,
};

it("waits for the tree to sprout only for a pair picked on the build tick", () => {
    const first = createCrateArrivals();
    first.move(
        { ...pair, action: MarketAction.Build },
        { tick: 1, seconds: 1 },
    );
    first.move(pair, { tick: 1, seconds: 1 });
    const landing = 1 + giftSeconds + landSeconds;
    expect(first.isFlying(0, landing - 0.001)).toBe(true);
    expect(first.isFlying(1, landing + 0.001)).toBe(false);
    first.move({ ...pair, loadIndex: 2 }, { tick: 2, seconds: 2 });
    expect(first.isFlying(2, 2 + landSeconds - 0.001)).toBe(true);
    expect(first.isFlying(3, 2 + landSeconds)).toBe(false);
});
it("keeps the incoming bottle in flight as an older lime leaves", () => {
    const carry = createCrateArrivals();
    carry.move(
        {
            ...pair,
            action: MarketAction.Collect,
            site: MarketSite.Press,
            count: 1,
            loadIndex: 2,
        },
        { tick: 1, seconds: 0 },
    );
    carry.move(
        {
            ...pair,
            action: MarketAction.Stock,
            site: MarketSite.Shelf,
            count: 1,
        },
        { tick: 2, seconds: 0.1 },
    );
    expect(carry.isFlying(0, 0.11)).toBe(false);
    expect(carry.isFlying(1, 0.11)).toBe(true);
    expect(carry.isFlying(2, 0.11)).toBe(false);
    expect(carry.isFlying(1, landSeconds)).toBe(false);
});

it("settles only a newly landed item and keeps its timing as an older one leaves", () => {
    const carry = createCrateArrivals();
    expect(carry.readSettle(0, 5)).toBe(1);
    carry.move(
        { ...pair, action: MarketAction.Collect, count: 1, loadIndex: 1 },
        { tick: 1, seconds: 0 },
    );
    expect(carry.readSettle(0, 0.3)).toBe(1);
    expect(carry.readSettle(1, landSeconds + 0.01)).toBeLessThan(0.1);
    carry.move(
        { ...pair, action: MarketAction.Stock, count: 1 },
        { tick: 2, seconds: landSeconds + 0.06 },
    );
    expect(carry.readSettle(0, landSeconds + 0.06)).toBeGreaterThan(0.2);
    expect(carry.readSettle(0, landSeconds + 0.06)).toBeLessThan(1);
    expect(carry.readSettle(0, landSeconds + 0.36)).toBe(1);
});
