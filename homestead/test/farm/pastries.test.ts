// @vitest-environment node
import { expect, it } from "vitest";
import {
    readGoodInputs,
    type WorkshopGood,
} from "../../src/kits/diorama-village";
import { FarmItem, isFarmItem, itemPrices } from "../../src/farm/items";
import { readWage } from "../../src/farm/jobs";
import { mill, villageBakery } from "../../src/farm/workshops";

const pastries: readonly WorkshopGood[] = [
    villageBakery,
    ...(villageBakery.alsoMakes ?? []),
];

/** `name` as a farm item; throws for any other name. */
function requireFarmItem(name: string) {
    if (!isFarmItem(name)) throw new Error(`${name} is no farm item`);
    return name;
}

/** What an input is worth at the stall, flour at the wheat it takes. */
function readInputWorth(name: string) {
    const item = requireFarmItem(name);
    if (item === FarmItem.Flour)
        return (
            (mill.input.count * (itemPrices[FarmItem.Wheat] ?? 0)) /
            mill.output.count
        );
    const price = itemPrices[item];
    if (price === undefined) throw new Error(`the stall prices no ${item}`);
    return price;
}

it("bakes the four pastries: apple pie, bread pudding, carrot cake and corn muffin", () => {
    expect(pastries.map(({ output }) => output.item).sort()).toEqual(
        [
            FarmItem.ApplePie,
            FarmItem.BreadPudding,
            FarmItem.CarrotCake,
            FarmItem.CornMuffin,
        ].sort(),
    );
});

it("sells each pastry for more than its ingredients", () => {
    for (const good of pastries) {
        const worth = readGoodInputs(good).reduce(
            (sum, { item, count }) => sum + count * readInputWorth(item),
            0,
        );
        expect(
            itemPrices[requireFarmItem(good.output.item)],
            good.name,
        ).toBeGreaterThan(worth);
    }
});

it("keeps the baker's wage of one in six from a full batch of each", () => {
    for (const good of pastries) expect(readWage(good.most)).toBe(1);
});

//  A press bakes the first of `alsoMakes` the bag holds, else the oven's
//  own good, so that order, the own good last, is dearest first.
it("tries the dearest pastry first for a bag that holds several, the oven's own good last", () => {
    const prices = [...(villageBakery.alsoMakes ?? []), villageBakery].map(
        ({ output }) => itemPrices[requireFarmItem(output.item)] ?? 0,
    );
    expect(prices).toEqual([...prices].sort((one, other) => other - one));
});
