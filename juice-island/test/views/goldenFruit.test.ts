// @vitest-environment node
import { expect, it } from "vitest";
import { placeGoldenFruit } from "../../src/views/goldenFruit";

//  Where a tree's golden fruit hang on its crown: one spot each, chosen
//  from the fruit's own golden second, so a fruit stays put while the
//  tree's others are picked.

const golden = (goldenAtSeconds: number) => ({
    cargo: "lime",
    data: { goldenAtSeconds },
});

it("hangs each golden fruit on a spot of its own, and none of the rest", () => {
    const fruit = [golden(100), { cargo: "lime" }, golden(250), golden(9000)];
    const spots = placeGoldenFruit(fruit, 1000, 14);
    expect(spots).toHaveLength(2);
    expect(new Set(spots).size).toBe(2);
    for (const spot of spots) {
        expect(spot).toBeGreaterThanOrEqual(0);
        expect(spot).toBeLessThan(14);
    }
});

it("keeps a golden fruit on its spot when the fruit before it is picked", () => {
    const fruit = [golden(100), golden(250), golden(400)];
    const before = placeGoldenFruit(fruit, 1000, 14);
    const after = placeGoldenFruit(fruit.slice(1), 1000, 14);
    expect(after).toEqual(before.slice(1));
});

it("hangs no more golden fruit than the crown has spots", () => {
    const fruit = Array.from({ length: 20 }, (_, index) => golden(index));
    expect(new Set(placeGoldenFruit(fruit, 1000, 14)).size).toBe(14);
});
