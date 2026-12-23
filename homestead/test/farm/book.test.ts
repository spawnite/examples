// @vitest-environment node
import { expect, it } from "vitest";
import {
    BookPlace,
    readGoodUses,
    readGoodWays,
    readJobVillager,
    readSourceJobs,
} from "../../src/farm/book";
import { FarmItem, itemOrder, itemPrices } from "../../src/farm/items";
import { FarmMap } from "../../src/farm/maps";
import { ForgeTool } from "../../src/farm/forged";

/** One way a good comes, as the design page's content table gives it:
 *  the place and its maps, what a run takes, what it gives, how long it
 *  runs, and who can run it. */
interface PageWay {
    place: BookPlace;
    maps: FarmMap[];
    inputs: Partial<Record<FarmItem, number>>;
    gives: number;
    upTo?: number;
    seconds: number | null;
    coins?: number;
    chance?: number;
    isOnce?: boolean;
    runners: string[];
}

/** A good's row of the page's table: what it sells for, and each way it
 *  comes. */
interface PageGood {
    price?: number;
    ways: PageWay[];
}

const { Farm, Village, Harbour, Mine, MineInside } = FarmMap;
const plotWay = (
    item: FarmItem,
    seconds: number,
    runners: string[],
    maps: FarmMap[],
): PageWay => ({
    place: BookPlace.Plot,
    maps,
    inputs: {},
    gives: 1,
    seconds,
    runners,
});
const orchard = (item: FarmItem): PageWay => ({
    place: BookPlace.Orchard,
    maps: [Village],
    inputs: {},
    gives: 3,
    seconds: 1200,
    runners: [],
});
const barn = (item: FarmItem, gives: number): PageWay => ({
    place: BookPlace.Barn,
    maps: [Village],
    inputs: { [FarmItem.Wheat]: 3 },
    gives,
    seconds: null,
    runners: [],
});
const villageBakery = (
    item: FarmItem,
    inputs: Partial<Record<FarmItem, number>>,
): PageWay => ({
    place: BookPlace.VillageBakery,
    maps: [Village],
    inputs,
    gives: 1,
    seconds: 30,
    runners: ["Elsie"],
});
const oaks = (item: FarmItem, extra: Partial<PageWay>): PageWay => ({
    place: BookPlace.Oaks,
    maps: [Farm, Village, Harbour],
    inputs: {},
    gives: 1,
    seconds: 180,
    runners: [],
    ...extra,
});
const woodlot = (item: FarmItem, extra: Partial<PageWay>): PageWay => ({
    place: BookPlace.Woodlot,
    maps: [Village],
    inputs: { [FarmItem.TreeSeed]: 1 },
    gives: 1,
    seconds: 180,
    runners: ["Alder"],
    ...extra,
});
/** A way in the mine's inside that gives at the next dawn, by chance or
 *  once. */
const insideFind = (
    place: BookPlace,
    item: FarmItem,
    gives: number,
    extra: Partial<PageWay> = {},
): PageWay => ({
    place,
    maps: [MineInside],
    inputs: {},
    gives,
    seconds: null,
    runners: [],
    ...extra,
});
/** A seam or a cluster of the inside, regrowing over its seconds. */
const insideSeam = (
    place: BookPlace,
    item: FarmItem,
    { gives, upTo, seconds }: Pick<PageWay, "gives" | "upTo" | "seconds">,
): PageWay => ({
    place,
    maps: [MineInside],
    inputs: {},
    gives,
    upTo,
    seconds,
    runners: [],
});
const meadow = (place: BookPlace, item: FarmItem): PageWay => ({
    place,
    maps: [Farm],
    inputs: {},
    gives: 1,
    upTo: 2,
    seconds: null,
    isOnce: true,
    runners: [],
});

/** The page's section "The book's content", row by row, with the stands
 *  and the meadow's debris each map holds. */
const pageTable: Record<FarmItem, PageGood> = {
    [FarmItem.Wheat]: {
        price: 2,
        ways: [
            plotWay(FarmItem.Wheat, 11, ["Hazel", "Rowan"], [Farm, Village]),
        ],
    },
    [FarmItem.Carrot]: {
        price: 3,
        ways: [plotWay(FarmItem.Carrot, 16, ["Rowan"], [Village])],
    },
    [FarmItem.Corn]: {
        price: 5,
        ways: [plotWay(FarmItem.Corn, 22, ["Rowan"], [Village])],
    },
    [FarmItem.Apple]: { price: 3, ways: [orchard(FarmItem.Apple)] },
    [FarmItem.Pear]: { price: 4, ways: [orchard(FarmItem.Pear)] },
    [FarmItem.Egg]: { price: 4, ways: [barn(FarmItem.Egg, 2)] },
    [FarmItem.Milk]: { price: 10, ways: [barn(FarmItem.Milk, 2)] },
    [FarmItem.Flour]: {
        ways: [
            {
                place: BookPlace.Mill,
                maps: [Farm],
                inputs: { [FarmItem.Wheat]: 2 },
                gives: 1,
                seconds: 20,
                runners: ["Hazel"],
            },
        ],
    },
    [FarmItem.Bread]: {
        price: 20,
        ways: [
            {
                place: BookPlace.Bakery,
                maps: [Farm],
                inputs: { [FarmItem.Flour]: 2 },
                gives: 1,
                seconds: 30,
                runners: ["Hazel"],
            },
        ],
    },
    [FarmItem.ApplePie]: {
        price: 14,
        ways: [
            villageBakery(FarmItem.ApplePie, {
                [FarmItem.Flour]: 1,
                [FarmItem.Apple]: 2,
            }),
        ],
    },
    [FarmItem.BreadPudding]: {
        price: 48,
        ways: [
            villageBakery(FarmItem.BreadPudding, {
                [FarmItem.Bread]: 1,
                [FarmItem.Milk]: 1,
                [FarmItem.Egg]: 1,
            }),
        ],
    },
    [FarmItem.CornMuffin]: {
        price: 34,
        ways: [
            villageBakery(FarmItem.CornMuffin, {
                [FarmItem.Flour]: 1,
                [FarmItem.Corn]: 2,
                [FarmItem.Milk]: 1,
            }),
        ],
    },
    [FarmItem.CarrotCake]: {
        price: 20,
        ways: [
            villageBakery(FarmItem.CarrotCake, {
                [FarmItem.Flour]: 1,
                [FarmItem.Carrot]: 2,
                [FarmItem.Egg]: 1,
            }),
        ],
    },
    [FarmItem.Wood]: {
        ways: [
            oaks(FarmItem.Wood, { maps: [Farm, Harbour], upTo: 2 }),
            //  The village's oaks give a sure 2, so they read on a row of
            //  their own.
            oaks(FarmItem.Wood, { maps: [Village], gives: 2, upTo: 2 }),
            meadow(BookPlace.Stumps, FarmItem.Wood),
            woodlot(FarmItem.Wood, { upTo: 2 }),
        ],
    },
    [FarmItem.Stone]: {
        ways: [
            {
                place: BookPlace.Boulders,
                //  The inside's boulders stand in the workings and the
                //  gallery, behind two doors.
                maps: [Farm, Village, Mine, MineInside, MineInside],
                inputs: {},
                gives: 2,
                upTo: 3,
                seconds: 120,
                //  Isla mines the workings' two.
                runners: ["Isla"],
            },
            meadow(BookPlace.Rocks, FarmItem.Stone),
        ],
    },
    [FarmItem.CopperOre]: {
        price: 10,
        ways: [
            {
                place: BookPlace.Seams,
                maps: [Mine],
                inputs: {},
                gives: 2,
                upTo: 3,
                seconds: 180,
                runners: [],
            },
            {
                place: BookPlace.Workings,
                maps: [MineInside],
                inputs: {},
                gives: 1,
                upTo: 2,
                seconds: 120,
                runners: ["Isla"],
            },
            insideFind(BookPlace.Vein, FarmItem.CopperOre, 4),
            insideFind(BookPlace.Geodes, FarmItem.CopperOre, 3, {
                chance: 1 / 4,
            }),
        ],
    },
    [FarmItem.Coal]: {
        price: 8,
        ways: [
            insideSeam(BookPlace.Drift, FarmItem.Coal, {
                gives: 1,
                upTo: 2,
                seconds: 180,
            }),
            {
                place: BookPlace.Workings,
                maps: [MineInside],
                inputs: {},
                gives: 1,
                upTo: 2,
                seconds: 180,
                runners: ["Isla"],
            },
        ],
    },
    [FarmItem.IronOre]: {
        price: 15,
        ways: [
            insideSeam(BookPlace.Drift, FarmItem.IronOre, {
                gives: 1,
                upTo: 2,
                seconds: 300,
            }),
        ],
    },
    [FarmItem.Glowcaps]: {
        price: 12,
        ways: [insideFind(BookPlace.Grotto, FarmItem.Glowcaps, 5)],
    },
    [FarmItem.Amethyst]: {
        price: 15,
        ways: [
            insideSeam(BookPlace.Crystals, FarmItem.Amethyst, {
                gives: 1,
                upTo: 1,
                seconds: 900,
            }),
            insideFind(BookPlace.Vein, FarmItem.Amethyst, 2),
            insideFind(BookPlace.Geodes, FarmItem.Amethyst, 1, {
                chance: 1 / 2,
            }),
        ],
    },
    [FarmItem.Ruby]: {
        price: 60,
        ways: [
            insideFind(BookPlace.Vein, FarmItem.Ruby, 1, { chance: 1 / 5 }),
            insideFind(BookPlace.Geodes, FarmItem.Ruby, 1, { chance: 1 / 20 }),
            insideFind(BookPlace.Caches, FarmItem.Ruby, 2, { isOnce: true }),
        ],
    },
    [FarmItem.Fossil]: {
        ways: [
            insideFind(BookPlace.Geodes, FarmItem.Fossil, 1, { chance: 1 / 5 }),
            insideFind(BookPlace.Caches, FarmItem.Fossil, 1, { isOnce: true }),
        ],
    },
    [FarmItem.TreeSeed]: {
        ways: [
            oaks(FarmItem.TreeSeed, { chance: 0.5 }),
            woodlot(FarmItem.TreeSeed, { chance: 0.5 }),
            {
                place: BookPlace.SeedBin,
                maps: [Farm],
                inputs: {},
                gives: 1,
                seconds: null,
                coins: 8,
                runners: [],
            },
        ],
    },
};

/** `item`'s ways as the book reads them, in the page's shape. */
const readPageWays = (item: FarmItem): PageWay[] =>
    readGoodWays(item).map((way) => {
        const { place, sources } = way;
        const [first] = sources;
        const runners = new Set(
            sources.flatMap((source) =>
                readSourceJobs(source).map(readJobVillager),
            ),
        );
        return {
            place,
            maps: sources.map(({ map }) => map),
            inputs: Object.fromEntries(
                (first?.inputs ?? []).map(({ item: input, count }) => [
                    input,
                    count,
                ]),
            ),
            gives: first?.output.count ?? 0,
            ...(first?.upTo !== undefined && { upTo: first.upTo }),
            seconds: first?.seconds ?? null,
            ...(first?.coins !== undefined && { coins: first.coins }),
            ...(first?.chance !== undefined && { chance: first.chance }),
            ...(first?.isOnce && { isOnce: true }),
            runners: [...runners].sort(),
        };
    });

it.each(itemOrder)(
    "reads %s's price, and every way it comes from the game's tables",
    (item) => {
        const row = pageTable[item];
        expect(itemPrices[item]).toBe(row.price);
        expect(readPageWays(item)).toEqual(row.ways);
    },
);

it("says what each good goes into: other goods, each request that asks for it, the smith's tools and the ships", () => {
    const bread = readGoodUses(FarmItem.Bread, { isFoundryOpen: false });
    expect(bread.goods).toEqual([FarmItem.BreadPudding]);
    expect(bread.requests).toContainEqual({
        name: "loaves",
        giver: "Wren",
        map: FarmMap.Farm,
        items: [{ item: FarmItem.Bread, count: 3 }],
        coins: 80,
    });
    const names = bread.requests.map(({ name }) => name);
    expect(names).toContain("inn-loaves");
    expect(new Set(names).size).toBe(names.length);
    expect(bread.isShipped).toBe(true);
    expect(
        readGoodUses(FarmItem.Flour, { isFoundryOpen: false }).goods,
    ).toEqual([
        FarmItem.Bread,
        FarmItem.ApplePie,
        FarmItem.CornMuffin,
        FarmItem.CarrotCake,
    ]);
    //  The most coins first, the figure each order's row shows.
    expect(
        readGoodUses(FarmItem.Wheat, { isFoundryOpen: false }).requests.map(
            ({ giver, coins }) => [giver, coins],
        ),
    ).toEqual([
        ["Bram", 64],
        ["Marigold", 44],
        ["Marigold", 33],
        ["Marigold", 22],
    ]);
    expect(readGoodUses(FarmItem.Pear, { isFoundryOpen: false })).toEqual({
        goods: [],
        requests: [],
        tools: [],
        isShipped: false,
    });
    //  Copper ore goes to the smith's forge alone, into each tool.
    expect(readGoodUses(FarmItem.CopperOre, { isFoundryOpen: false })).toEqual({
        goods: [],
        requests: [],
        tools: [ForgeTool.Pickaxe, ForgeTool.Axe, ForgeTool.WateringCan],
        isShipped: false,
    });
    //  The foundry's ship asks for the mine's goods once it opens.
    for (const item of [
        FarmItem.CopperOre,
        FarmItem.Coal,
        FarmItem.IronOre,
        FarmItem.Amethyst,
    ]) {
        expect(
            readGoodUses(item, { isFoundryOpen: false }).isShipped,
            item,
        ).toBe(false);
        expect(
            readGoodUses(item, { isFoundryOpen: true }).isShipped,
            item,
        ).toBe(true);
    }
    expect(
        readGoodUses(FarmItem.Bread, { isFoundryOpen: true }).isShipped,
    ).toBe(true);
    expect(readGoodUses(FarmItem.Ruby, { isFoundryOpen: true }).isShipped).toBe(
        false,
    );
});
