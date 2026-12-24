import { expect, it } from "vitest";
import { MarketProduct } from "../../../src/market/market";
import { displaySlot } from "../../../src/market/stand/anchors";

it("routes each first product to its own display", () => {
    const first = { capacity: 4, index: 0 };
    expect(displaySlot({ ...first, product: MarketProduct.Lime })).toEqual([
        expect.closeTo(-16.295),
        expect.closeTo(1.64),
        -2.1,
    ]);
    expect(displaySlot({ ...first, product: MarketProduct.Bottle })).toEqual([
        expect.closeTo(-9.095),
        expect.closeTo(1.64),
        -1.5,
    ]);
    // Pops stand a little higher so the stick shows above the snow.
    expect(displaySlot({ ...first, product: MarketProduct.Pop })).toEqual([
        expect.closeTo(-21.795),
        expect.closeTo(1.71),
        -2.4,
    ]);
});

it("keeps fourteen goods on the stand with a clear view of every row", () => {
    const seen: number[][] = [];
    for (let index = 0; index < 14; index++) {
        const [x, y, z] = displaySlot({
            capacity: 14,
            index,
            product: MarketProduct.Bottle,
        });
        expect(Math.abs(x + 8.3)).toBeLessThan(0.94);
        const up = y * Math.cos(0.7) - z * Math.sin(0.7);
        for (const [left, height] of seen)
            expect(Math.hypot(x - left, up - height)).toBeGreaterThan(0.4);
        seen.push([x, up]);
    }
});
