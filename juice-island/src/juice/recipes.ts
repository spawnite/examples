import {
    type CargoFilterInput,
    type CargoHandle,
} from "@spawnite/engine/carrying";
import { type Fruit, PlotCrop } from "../land/layout";
import {
    basketCapacity,
    lime,
    limeJuice,
    orange,
    orangeJuice,
    mango,
    mangoJuice,
    citrusTwist,
    sunrisePunch,
    mangroveCooler,
    mangoTango,
} from "./cargo";

/** The island's upgrades, each a flag in the Juicery: its land and fruit,
 *  then the presses' upgrades in the order a crew meets them, then the
 *  blends the recipe board learns. A press upgrade applies to every
 *  press, owned and future. */
export enum IslandUpgrade {
    /** Clears the west orange plot and opens orange juice: sold on the
     *  Orchard tab and at the plot's For sale sign. */
    OrangeOrchard = "orange-orchard",
    /** Clears the mango terrace and opens mango juice, from the level
     *  that opens the shore, once the opening's boats have sailed. */
    MangoOrchard = "mango-orchard",
    /** The east side's plots, each bought before it stands. */
    NorthEastLimes = "north-east-limes",
    EastOranges = "east-oranges",
    SouthEastPlot = "south-east-plot",
    FasterHandle = "faster-handle",
    LimeLabels = "lime-labels",
    BetterGearing = "better-gearing",
    OrangeLabels = "orange-labels",
    /** The east press, beside the west one: an island opens with the
     *  west press alone. */
    SecondPress = "second-press",
    ThirdPress = "third-press",
    MangoLabels = "mango-labels",
    PremiumBottles = "premium-bottles",
    CitrusTwist = "citrus-twist",
    SunrisePunch = "sunrise-punch",
    MangoTango = "mango-tango",
}

/** What a press makes: plain juice of whichever fruit it holds, or a
 *  blend of two. */
export enum Recipe {
    Plain = "plain",
    CitrusTwist = "citrus-twist",
    SunrisePunch = "sunrise-punch",
    MangroveCooler = "mangrove-cooler",
    MangoTango = "mango-tango",
}

export type Blend = Exclude<Recipe, Recipe.Plain>;

/** One fruit of a blend, and how many a batch takes. */
export interface BlendIngredient {
    fruit: Fruit;
    count: number;
}

/** How the Juicery learns a blend: the shop's purchase, whose price is
 *  its learn price, or the mangrove trail's pages, each by its find's id,
 *  all filed, which set the Juicery's flag `field`. */
export type BlendLearning =
    | { upgrade: IslandUpgrade }
    | { pages: readonly string[]; field: "mangroveCooler" };

/** A row of the recipe table. A batch takes `west` from the
 *  press's west hopper and `east` from its east one, and pours one bottle
 *  a fruit, each `pressTimeScale` times a plain bottle's time. */
export interface BlendRow {
    name: string;
    juice: CargoHandle;
    west: BlendIngredient;
    east: BlendIngredient;
    bottlePrice: number;
    learn: BlendLearning;
    pressTimeScale: number;
}

/** The recipe table: the next blend is a row here, a purchase
 *  and a flag in the Juicery, and its bottle's two models. */
export const blends: Record<Blend, BlendRow> = {
    [Recipe.CitrusTwist]: {
        name: "Citrus Twist",
        juice: citrusTwist,
        west: { fruit: PlotCrop.Lime, count: 2 },
        east: { fruit: PlotCrop.Orange, count: 1 },
        bottlePrice: 10,
        learn: { upgrade: IslandUpgrade.CitrusTwist },
        pressTimeScale: 2,
    },
    [Recipe.SunrisePunch]: {
        name: "Sunrise Punch",
        juice: sunrisePunch,
        west: { fruit: PlotCrop.Lime, count: 1 },
        east: { fruit: PlotCrop.Orange, count: 2 },
        bottlePrice: 12,
        learn: { upgrade: IslandUpgrade.SunrisePunch },
        pressTimeScale: 2,
    },
    [Recipe.MangroveCooler]: {
        name: "Mangrove Cooler",
        juice: mangroveCooler,
        west: { fruit: PlotCrop.Lime, count: 1 },
        east: { fruit: PlotCrop.Orange, count: 1 },
        bottlePrice: 11,
        learn: {
            pages: ["page-1", "page-2", "page-3"],
            field: "mangroveCooler",
        },
        pressTimeScale: 2,
    },
    [Recipe.MangoTango]: {
        name: "Mango Tango",
        juice: mangoTango,
        west: { fruit: PlotCrop.Mango, count: 1 },
        east: { fruit: PlotCrop.Orange, count: 1 },
        bottlePrice: 15,
        learn: { upgrade: IslandUpgrade.MangoTango },
        pressTimeScale: 2,
    },
};

/** Throws for a row whose batch could never start: a count that is not
 *  a whole number from one to a hopper's capacity, or one fruit on both
 *  sides, which would make a press's two hoppers take the same fruit. */
export function requireBlendRow(recipe: Blend, row: BlendRow) {
    for (const side of [row.west, row.east])
        if (
            !Number.isInteger(side.count) ||
            side.count < 1 ||
            side.count > basketCapacity
        )
            throw new Error(
                `chain.ts: blend ${recipe} takes ${side.count} ${side.fruit}; a batch takes 1 to ${basketCapacity} of each fruit, what a hopper holds.`,
            );
    if (row.west.fruit === row.east.fruit)
        throw new Error(
            `chain.ts: blend ${recipe} takes ${row.west.fruit} on both sides; give its east hopper another fruit.`,
        );
}

/** The blends in the table's order, which the boat asks for in turn.
 *  Cast, since `Object.keys` widens a record's keys to strings. */
export const blendRecipes = Object.keys(blends) as Blend[];

for (const recipe of blendRecipes) requireBlendRow(recipe, blends[recipe]);

export function isBlend(recipe: Recipe): recipe is Blend {
    return recipe !== Recipe.Plain;
}

/** A row of the fruit table: the fruit and its juice, the wall
 *  clock a harvest takes to grow, the fruit a harvest gives, what a
 *  bottle sells for, and the upgrade that labels its bottles. */
export interface FruitRow {
    fruit: CargoHandle;
    juice: CargoHandle;
    growSeconds: number;
    perHarvest: number;
    bottlePrice: number;
    /** What the fruit stand pays for one raw fruit, below its bottle's
     *  price, so the press adds to every fruit. */
    standPrice: number;
    labels: IslandUpgrade;
    /** The purchase that opens the fruit's plots and its trees; the lime
     *  grows from the start. */
    unlock?: IslandUpgrade;
    /** Hours ripe on its tree at which its golden draw's curve stands at
     *  63%, uncut. A slow fruit waits less of a night ripe, so it takes a
     *  shorter one or rarely turns. */
    goldenHours: number;
}

/** The fruit table: the next fruit is a row here and a crop in
 *  the layout. */
export const fruits: Record<Fruit, FruitRow> = {
    [PlotCrop.Lime]: {
        fruit: lime,
        juice: limeJuice,
        growSeconds: 60,
        perHarvest: 2,
        bottlePrice: 6,
        standPrice: 5,
        labels: IslandUpgrade.LimeLabels,
        goldenHours: 8,
    },
    [PlotCrop.Orange]: {
        fruit: orange,
        juice: orangeJuice,
        growSeconds: 120,
        perHarvest: 4,
        bottlePrice: 9,
        standPrice: 7,
        labels: IslandUpgrade.OrangeLabels,
        unlock: IslandUpgrade.OrangeOrchard,
        goldenHours: 8,
    },
    //  A harvest ripens in four minutes, so a night's mangoes wait about as
    //  long ripe as a lime's and take its scale.
    [PlotCrop.Mango]: {
        fruit: mango,
        juice: mangoJuice,
        growSeconds: 240,
        perHarvest: 8,
        bottlePrice: 12,
        standPrice: 10,
        labels: IslandUpgrade.MangoLabels,
        unlock: IslandUpgrade.MangoOrchard,
        goldenHours: 8,
    },
};

/** The harvests a tree holds, and the press's numbers: a bottle's
 *  seconds, then with the faster handle and with better gearing too. */
export const mostHarvests = 3;
export const bottleSeconds = 15;
export const fasterHandleSeconds = 10;
export const betterGearingSeconds = 7.5;
/** Metres from the handle a body stands to hold it. */
export const handleReach = 1;
/** Metres under the sea's surface at which a body has fallen in: the
 *  scene's `killBelowHeight`, below which `characters()` stands the body
 *  at the spawn and the carrying plugin sends the body's basket to
 *  the island crate. The south shelf slopes on down, so a body wading
 *  off the beach reaches it about 13 m out, with the water at its
 *  shoulders. */
export const fallDepth = -1;
/** Seconds a picked tree's fruit falls before it lands in the basket. */
export const fallSeconds = 0.5;
/** Metres from a tree's trunk a body stands to pick it or plant there. */
export const socketReach = 2.2;

/** Each fruit's harvest, each fruit's juice and each bottle's price by
 *  the good's name, and the hopper's fruit a bottle takes, kept so the
 *  step makes no array for them. */
export const juices = new Map(
    Object.values(fruits).map((row) => [row.fruit.name, row.juice]),
);
export const bottlePrices = new Map([
    ...Object.values(fruits).map(
        (row) => [row.juice.name, row.bottlePrice] as const,
    ),
    ...Object.values(blends).map(
        (row) => [row.juice.name, row.bottlePrice] as const,
    ),
]);
/** Each blend's bottle by its good's name, which wears its own label. */
export const blendJuices = new Set(
    Object.values(blends).map((row) => row.juice.name),
);
export const fruitFilter: CargoFilterInput = {
    cargo: Object.values(fruits).map((row) => row.fruit),
};
