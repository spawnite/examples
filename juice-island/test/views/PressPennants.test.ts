// @vitest-environment node
import { expect, it } from "vitest";
import { type Juicery, JuiceryTrait } from "../../src/juice/upgrades";
import { PlotCrop } from "../../src/land/layout";
import { readPressPennants } from "../../src/views/PressPennants";

//  Each press's roof flies a pennant for each fruit whose labels the island
//  bought, in the fruit table's order, and a gold finial once it bought the
//  premium bottles, so the tycoon camera's overview shows them.

const fresh: Juicery = JuiceryTrait.schema;

it("flies nothing before a label or the premium glass is bought", () => {
    expect(readPressPennants(undefined)).toBeUndefined();
    expect(readPressPennants({ ...fresh, fasterHandle: true })).toBeUndefined();
});

it("flies a pennant for each label bought, in the fruit table's order", () => {
    expect(readPressPennants({ ...fresh, orangeLabels: true })).toEqual({
        fruits: [PlotCrop.Orange],
        isPremium: false,
    });
    expect(
        readPressPennants({ ...fresh, orangeLabels: true, limeLabels: true }),
    ).toEqual({ fruits: [PlotCrop.Lime, PlotCrop.Orange], isPremium: false });
});

it("crowns the pole in gold once the premium bottles are bought", () => {
    expect(readPressPennants({ ...fresh, premiumBottles: true })).toEqual({
        fruits: [],
        isPremium: true,
    });
    expect(
        readPressPennants({ ...fresh, limeLabels: true, premiumBottles: true }),
    ).toEqual({ fruits: [PlotCrop.Lime], isPremium: true });
});
