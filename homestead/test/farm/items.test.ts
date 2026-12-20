// @vitest-environment node
import { expect, it } from "vitest";
import {
    compareItems,
    FarmItem,
    ItemGroup,
    itemGroupItems,
    itemGroupNames,
    itemOrder,
    listItemCounts,
    nameItemCount,
} from "../../src/farm/items";

it("names one carrot in the singular, more in the plural, and a mass noun alike", () => {
    expect(nameItemCount(FarmItem.Carrot, 1)).toBe("1 carrot");
    expect(nameItemCount(FarmItem.Carrot, 24)).toBe("24 carrots");
    expect(nameItemCount(FarmItem.Wheat, 1)).toBe("1 wheat");
    expect(nameItemCount(FarmItem.Bread, 6)).toBe("6 bread");
});

it("groups the goods by where they come from, raw goods before what is made of them", () => {
    expect(
        Object.values(ItemGroup).map((group) => [
            itemGroupNames[group],
            itemGroupItems[group],
        ]),
    ).toEqual([
        [
            "Crops",
            [
                FarmItem.Wheat,
                FarmItem.Carrot,
                FarmItem.Corn,
                FarmItem.Apple,
                FarmItem.Pear,
            ],
        ],
        ["Animal goods", [FarmItem.Egg, FarmItem.Milk]],
        [
            "Baking",
            [
                FarmItem.Flour,
                FarmItem.Bread,
                FarmItem.ApplePie,
                FarmItem.BreadPudding,
                FarmItem.CornMuffin,
                FarmItem.CarrotCake,
            ],
        ],
        [
            "Materials",
            [
                FarmItem.Wood,
                FarmItem.Stone,
                FarmItem.CopperOre,
                FarmItem.Coal,
                FarmItem.IronOre,
                FarmItem.TreeSeed,
            ],
        ],
        [
            "Finds",
            [
                FarmItem.Glowcaps,
                FarmItem.Amethyst,
                FarmItem.Ruby,
                FarmItem.Fossil,
            ],
        ],
    ]);
});

it("puts every good in exactly one group", () => {
    expect([...itemOrder].sort()).toEqual(Object.values(FarmItem).sort());
});

it("sorts goods into the groups' order", () => {
    expect(
        [FarmItem.Wood, FarmItem.Bread, FarmItem.Egg, FarmItem.Wheat].sort(
            compareItems,
        ),
    ).toEqual([FarmItem.Wheat, FarmItem.Egg, FarmItem.Bread, FarmItem.Wood]);
});

it("lists the goods a count holds in the groups' order, leaving out what it holds none of", () => {
    expect(
        listItemCounts({
            [FarmItem.Wood]: 2,
            [FarmItem.Bread]: 8,
            [FarmItem.Flour]: 0,
            [FarmItem.Apple]: 6,
        }),
    ).toEqual([
        { item: FarmItem.Apple, count: 6 },
        { item: FarmItem.Bread, count: 8 },
        { item: FarmItem.Wood, count: 2 },
    ]);
});
