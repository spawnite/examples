import type { Entity } from "@spawnite/engine/core";
import { countItem, defineItem } from "@spawnite/engine/inventory";

//  What the farm's character carries, in the engine's bag: the sheaves,
//  carrots and ears of corn a harvest cuts, the materials clearing gives,
//  what the mill and the bakery make, and the tree seeds the woodlot's
//  spots are planted with. Each stacks high, as Stardew's 999 to a slot, so the bag,
//  a slot for every good, never fills on them.

/** What the farm gives, by the name its bag keeps it under. */
export enum FarmItem {
    Wheat = "wheat",
    Carrot = "carrot",
    Corn = "corn",
    Wood = "wood",
    Stone = "stone",
    CopperOre = "copper-ore",
    Coal = "coal",
    IronOre = "iron-ore",
    Glowcaps = "glowcaps",
    Amethyst = "amethyst",
    Ruby = "ruby",
    Fossil = "fossil",
    Flour = "flour",
    Bread = "bread",
    TreeSeed = "tree-seed",
    Egg = "egg",
    Milk = "milk",
    Apple = "apple",
    Pear = "pear",
    ApplePie = "apple-pie",
    BreadPudding = "bread-pudding",
    CarrotCake = "carrot-cake",
    CornMuffin = "corn-muffin",
}

/** The most of one good a bag's slot holds. */
export const itemMaxStack = 999;

/** What one of an item is called, and a count of several. */
export interface ItemName {
    one: string;
    many: string;
}

//  A mass noun, such as wheat, reads alike for one and many, as Stardew's
//  "Wheat" counts 1 or 24.
/** What each item is called: the bag's display name is the one, and the
 *  corner's count reads the many, "Carrots". */
export const itemNames: Record<FarmItem, ItemName> = {
    [FarmItem.Wheat]: { one: "Wheat", many: "Wheat" },
    [FarmItem.Carrot]: { one: "Carrot", many: "Carrots" },
    [FarmItem.Corn]: { one: "Corn", many: "Corn" },
    [FarmItem.Wood]: { one: "Wood", many: "Wood" },
    [FarmItem.Stone]: { one: "Stone", many: "Stone" },
    [FarmItem.CopperOre]: { one: "Copper ore", many: "Copper ore" },
    [FarmItem.Coal]: { one: "Coal", many: "Coal" },
    [FarmItem.IronOre]: { one: "Iron ore", many: "Iron ore" },
    [FarmItem.Glowcaps]: { one: "Glowcap", many: "Glowcaps" },
    [FarmItem.Amethyst]: { one: "Amethyst", many: "Amethyst" },
    [FarmItem.Ruby]: { one: "Ruby", many: "Rubies" },
    [FarmItem.Fossil]: { one: "Fossil", many: "Fossils" },
    [FarmItem.Flour]: { one: "Flour", many: "Flour" },
    [FarmItem.Bread]: { one: "Bread", many: "Bread" },
    [FarmItem.TreeSeed]: { one: "Tree seed", many: "Tree seeds" },
    [FarmItem.Egg]: { one: "Egg", many: "Eggs" },
    [FarmItem.Milk]: { one: "Milk", many: "Milk" },
    [FarmItem.Apple]: { one: "Apple", many: "Apples" },
    [FarmItem.Pear]: { one: "Pear", many: "Pears" },
    [FarmItem.ApplePie]: { one: "Apple pie", many: "Apple pies" },
    [FarmItem.BreadPudding]: { one: "Bread pudding", many: "Bread puddings" },
    [FarmItem.CarrotCake]: { one: "Carrot cake", many: "Carrot cakes" },
    [FarmItem.CornMuffin]: { one: "Corn muffin", many: "Corn muffins" },
};

for (const item of Object.values(FarmItem))
    defineItem(item, {
        displayName: itemNames[item].one,
        maxStack: itemMaxStack,
    });

//  Littlewood's Items menu and Hay Day's silo and barn group goods by
//  where they come from, so a player finds a good by asking where to get
//  it. Sixteen goods fit one panel, so the groups are headings, not tabs.
//  The mine inside's design adds a fifth group, Finds, for what the mine
//  gives that nothing builds with, as Stardew Valley's collections keep
//  its minerals and artifacts apart.
/** The kinds of goods, in the chain's order: what is grown, what the
 *  animals give, what is baked, what is built with, and what the mine
 *  turns up. */
export enum ItemGroup {
    Crops = "crops",
    AnimalGoods = "animal-goods",
    Baking = "baking",
    Materials = "materials",
    Finds = "finds",
}

/** Each group's heading. */
export const itemGroupNames: Record<ItemGroup, string> = {
    [ItemGroup.Crops]: "Crops",
    [ItemGroup.AnimalGoods]: "Animal goods",
    [ItemGroup.Baking]: "Baking",
    [ItemGroup.Materials]: "Materials",
    [ItemGroup.Finds]: "Finds",
};

/** Each group's goods, raw goods before the goods made from them. */
export const itemGroupItems: Record<ItemGroup, readonly FarmItem[]> = {
    [ItemGroup.Crops]: [
        FarmItem.Wheat,
        FarmItem.Carrot,
        FarmItem.Corn,
        FarmItem.Apple,
        FarmItem.Pear,
    ],
    [ItemGroup.AnimalGoods]: [FarmItem.Egg, FarmItem.Milk],
    [ItemGroup.Baking]: [
        FarmItem.Flour,
        FarmItem.Bread,
        FarmItem.ApplePie,
        FarmItem.BreadPudding,
        FarmItem.CornMuffin,
        FarmItem.CarrotCake,
    ],
    [ItemGroup.Materials]: [
        FarmItem.Wood,
        FarmItem.Stone,
        FarmItem.CopperOre,
        FarmItem.Coal,
        FarmItem.IronOre,
        FarmItem.TreeSeed,
    ],
    [ItemGroup.Finds]: [
        FarmItem.Glowcaps,
        FarmItem.Amethyst,
        FarmItem.Ruby,
        FarmItem.Fossil,
    ],
};

/** Every good, group by group: the order every list of stock takes. */
export const itemOrder: readonly FarmItem[] = Object.values(ItemGroup).flatMap(
    (group) => itemGroupItems[group],
);

const itemRanks = new Map(itemOrder.map((item, rank) => [item, rank]));

/** Sorts `a` before `b` where it comes first in `itemOrder`. */
export const compareItems = (a: FarmItem, b: FarmItem) =>
    (itemRanks.get(a) ?? 0) - (itemRanks.get(b) ?? 0);

/** So many of one good. */
export interface FarmItemCount {
    item: FarmItem;
    count: number;
}

/** The goods `counts` holds, in `itemOrder`, each with its count. */
export const listItemCounts = (
    counts: Readonly<Partial<Record<FarmItem, number>>>,
): FarmItemCount[] =>
    itemOrder.flatMap((item) => {
        const count = counts[item] ?? 0;
        return count > 0 ? [{ item, count }] : [];
    });

/** `count` of `item` as a prompt reads it: "1 carrot", "24 carrots". */
export const nameItemCount = (item: FarmItem, count: number) =>
    `${count} ${itemNames[item][count === 1 ? "one" : "many"].toLowerCase()}`;

//  Stardew's wheat sells for 25 gold, its flour for 50 and its bread for
//  60; Hay Day's bread takes three wheat and sells for more than they do.
//  A loaf here takes four sheaves, 8 coins of wheat, and sells for 20, so
//  the chain pays two and a half times the sale of the wheat. Carrots
//  and corn sell whole, as no recipe takes them: Stardew's mill grinds
//  wheat, beets and rice, not corn, and Hay Day's corn feeds its hens.
//  Flour, wood and stone are for building and baking, and copper ore
//  for the smith's forge, and the stall takes none. Stardew's egg sells for twice its wheat and its milk for five
//  times; here an egg is 4 coins and a pail of milk 10, so a morning's
//  two eggs and two pails, 28 coins, pay over four times the three
//  sheaves the barn eats the evening before. Stardew's apple sells for 100 gold, four
//  of its wheat, and Hay Day's for up to about 40 coins. Here an apple is
//  a carrot's 3 coins and a pear 4, proposed for the maintainer's call.
//  An apple pie takes a sack of flour and two apples, 10 coins of wheat
//  and fruit, and sells for 14, under a loaf's 20, also proposed. The
//  village bakery's three other pastries sell for about 1.4 times the
//  stall's price of what they take, as the pie does, flour counted at its
//  two sheaves: a bread pudding's
//  loaf, pail and egg are 34 coins, a corn muffin's flour, two ears and
//  pail 24, and a carrot cake's flour, two carrots and egg 14.
/** The coins the stall pays for one of each item it buys, the
 *  `foundryOres` once the foundry opens. */
export const itemPrices: Partial<Record<FarmItem, number>> = {
    [FarmItem.Wheat]: 2,
    [FarmItem.Carrot]: 3,
    [FarmItem.Corn]: 5,
    [FarmItem.Bread]: 20,
    [FarmItem.Egg]: 4,
    [FarmItem.Milk]: 10,
    [FarmItem.Apple]: 3,
    [FarmItem.Pear]: 4,
    [FarmItem.ApplePie]: 14,
    [FarmItem.BreadPudding]: 48,
    [FarmItem.CornMuffin]: 34,
    [FarmItem.CarrotCake]: 20,
    //  The mine inside's design prices coal at 8 coins, 4 wheat, and sells
    //  it from the start.
    [FarmItem.Coal]: 8,
    //  The design's finds (call 10 a): glowcaps sell as pears do, an
    //  amethyst for 15 and a ruby for 60, about a bread pudding.
    [FarmItem.Glowcaps]: 12,
    [FarmItem.Amethyst]: 15,
    [FarmItem.Ruby]: 60,
    //  Copper ore sells for half a loaf and iron ore for an amethyst, but
    //  only once the foundry opens, as `foundryOres` says.
    [FarmItem.CopperOre]: 10,
    [FarmItem.IronOre]: 15,
};

/** The ores the stall, the harbour's till and the store take only once
 *  the foundry opens, as `isFoundryOpen` reads it, so the player never
 *  sells what the smith still needs. */
export const foundryOres: readonly FarmItem[] = [
    FarmItem.CopperOre,
    FarmItem.IronOre,
];

//  The Settlers' carriers show their load on the body, so a villager's
//  job load shows as a sack slung on the back, hands free, a size larger
//  at each step. The farmer, as Stardew Valley's, carries nothing the bag
//  holds.
/** The goods the bag holds from which the sack on a carrying villager's
 *  back shows, small, then a size larger, then full. */
export const sackSizeAt = [1, 12, 30] as const;

/** The size of sack `character`'s bag fills: 0 for none, 1 small, 2
 *  middling and 3 full. */
export function readSackSize(character: Entity) {
    let count = 0;
    for (const item of Object.values(FarmItem))
        count += countItem(character, item);
    let size = 0;
    for (const at of sackSizeAt) if (count >= at) size += 1;
    return size;
}

/** Whether `name` is one of the farm's items. */
export const isFarmItem = (name: string): name is FarmItem =>
    Object.values<string>(FarmItem).includes(name);

/** What `takeGoods` takes: the good and the most to take. */
export interface TakeGoodsOptions {
    item: FarmItem;
    count: number;
}

/** Takes up to `count` of `item` out of `goods` in place, as much as it
 *  holds, dropping a good it empties; the count taken. */
export function takeGoods(
    goods: Partial<Record<FarmItem, number>>,
    { item, count }: TakeGoodsOptions,
) {
    const taken = Math.min(count, goods[item] ?? 0);
    if (taken <= 0) return 0;
    goods[item] = (goods[item] ?? 0) - taken;
    if (goods[item] === 0) delete goods[item];
    return taken;
}
