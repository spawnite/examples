// @vitest-environment node
import { expect, it } from "vitest";
import { findProductiveRate, readWage } from "../../src/farm/jobs";
import { FarmItem } from "../../src/farm/items";

it("keeps one unit in six of a batch, rounded down, so a batch under six keeps none", () => {
    expect([0, 1, 5, 6, 7, 8, 11, 12, 35].map(readWage)).toEqual([
        0, 0, 0, 1, 1, 1, 1, 2, 5,
    ]);
});

it("takes a pace that lands its job's goods, and refuses one with a bad labour, wait or step, neither taking time, a bad count, a good not its job's or no whole unit a batch", () => {
    const goods = [FarmItem.Bread];
    const rate = {
        labourSeconds: 15,
        readySeconds: 25,
        longestStepSeconds: 4,
        batchGoods: { [FarmItem.Bread]: 7 },
    };

    expect(findProductiveRate(rate, goods)).toBe(rate);
    for (const refused of [
        { ...rate, labourSeconds: Infinity },
        { ...rate, labourSeconds: -1 },
        { ...rate, readySeconds: Number.NaN },
        { ...rate, readySeconds: -1 },
        { ...rate, longestStepSeconds: Number.NaN },
        { ...rate, longestStepSeconds: -1 },
        { ...rate, labourSeconds: 0, readySeconds: 0 },
        { ...rate, batchGoods: {} },
        { ...rate, batchGoods: { [FarmItem.Bread]: 0 } },
        { ...rate, batchGoods: { [FarmItem.Bread]: 0.5 } },
        { ...rate, batchGoods: { [FarmItem.Bread]: -1 } },
        {
            ...rate,
            batchGoods: {
                [FarmItem.Bread]: 1,
                [FarmItem.TreeSeed]: Number.NaN,
            },
        },
        {
            ...rate,
            batchGoods: { [FarmItem.Bread]: 0.5, [FarmItem.Flour]: 0.5 },
        },
        { ...rate, batchGoods: { [FarmItem.Wood]: 1 } },
    ])
        expect(findProductiveRate(refused, goods)).toBeNull();
    expect(
        findProductiveRate(
            {
                ...rate,
                batchGoods: { [FarmItem.Wood]: 1, [FarmItem.TreeSeed]: 0.5 },
            },
            [FarmItem.Wood, FarmItem.TreeSeed],
        ),
    ).not.toBeNull();
});
