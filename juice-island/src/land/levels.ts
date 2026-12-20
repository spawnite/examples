//  The island's levels: one table that says what each "Upgrade island"
//  purchase costs, the goal the level before it sets, and the parts of
//  the island it opens. The rules, the shop, the signs, the opening guide
//  and the next move all read it, so a creator's copy changes the
//  island's opening here. Hay Day and Township keep their whole map and
//  clear locked land at a level, and Clash of Clans gates by one
//  building's level: an island level is the second kind, on the first
//  kind's map.

/** A part of the island a level opens. Each stays open at every later
 *  level, unless a later row closes it. */
export enum IslandFeature {
    /** The fruit stand by the west press's site, which buys raw fruit. */
    FruitStand = "fruit-stand",
    /** The west press, the counter that buys its juice, and the press
     *  upgrades on the shop's Juicery tab. */
    Juicery = "juicery",
    /** The dock's trade: the boat and its orders, and the dock's tasks. */
    Dock = "dock",
    /** The workers, the hires and their trainings, and the tool rack. */
    Workers = "workers",
    /** The west side past the lime plot: the west bare plot, the orange
     *  orchard and its trees, and the orange labels. */
    WestSide = "west-side",
    /** The east side: its three plots, and the east and third presses. */
    EastSide = "east-side",
    /** The recipe board and the blends the shop sells. */
    Recipes = "recipes",
    /** The north terrace and the shore: the mango orchard and its labels,
     *  the beach pavilion, the mangrove trail, the tasting stand, the
     *  fair, the bottle book, the brand and decoration. */
    Island = "island",
}

/** What a level's goal counts, which the level before it plays toward.
 *  The Juicery counts it from the level before on, so each goal starts
 *  at 0. */
export enum LevelGoal {
    /** Raw fruit sold at the fruit stand. */
    FruitSold = "fruit-sold",
    /** Bottles sold at the counter. */
    BottlesSold = "bottles-sold",
    /** Boats that cast off with their order loaded in full. */
    BoatsLoaded = "boats-loaded",
    /** Loads a worker carried into a hopper, the counter or the boat. */
    WorkerTrips = "worker-trips",
    /** Blend bottles sold at the counter or loaded onto the boat. */
    BlendsSold = "blends-sold",
}

/** A level's goal: what it counts and how many. */
export interface LevelGoalRow {
    kind: LevelGoal;
    count: number;
}

/** The camera a level frames the island with. The framing itself lives
 *  with the camera's view, keyed by this, so a row moved in the table
 *  carries its camera and the room loads no view's numbers. */
export enum LevelView {
    FruitStand = "fruit-stand",
    Press = "press",
    Dock = "dock",
    WestSide = "west-side",
    EastSide = "east-side",
    FullIsland = "full-island",
}

/** A row of the level table. Level 1 is a fresh island's, and has no
 *  price or goal. */
export interface IslandLevelRow {
    /** What the level opens, as the shop's card and the guide name it. */
    name: string;
    /** The card's picture, a file under the game's `assets/ui` folder. */
    picture: string;
    /** Coins "Upgrade island" costs to reach this level. */
    price: number;
    /** What the island must have done at the level before, and how much. */
    goal?: LevelGoalRow;
    opens: readonly IslandFeature[];
    closes?: readonly IslandFeature[];
    view: LevelView;
}

/** The levels in order: index 0 is level 1. Each price and goal is a
 *  first guess for the play check, so each level takes longer than the
 *  one before: about 4, 10, 20, 40 and 60 minutes from a fresh island,
 *  estimates the design page's levels give. */
export const islandLevels: readonly IslandLevelRow[] = [
    {
        name: "Fruit stand",
        picture: "lime-tree",
        price: 0,
        opens: [IslandFeature.FruitStand],
        view: LevelView.FruitStand,
    },
    {
        name: "Press and counter",
        picture: "third-press",
        price: 30,
        goal: { kind: LevelGoal.FruitSold, count: 10 },
        opens: [IslandFeature.Juicery],
        closes: [IslandFeature.FruitStand],
        view: LevelView.Press,
    },
    {
        name: "Dock, boats and workers",
        picture: "boat",
        price: 100,
        goal: { kind: LevelGoal.BottlesSold, count: 24 },
        opens: [IslandFeature.Dock, IslandFeature.Workers],
        view: LevelView.Dock,
    },
    {
        name: "The west plots and the orange orchard",
        picture: "orange-tree",
        price: 300,
        goal: { kind: LevelGoal.BoatsLoaded, count: 3 },
        opens: [IslandFeature.WestSide],
        view: LevelView.WestSide,
    },
    {
        name: "The east side and blends",
        picture: "citrus-twist",
        price: 900,
        goal: { kind: LevelGoal.WorkerTrips, count: 40 },
        opens: [IslandFeature.EastSide, IslandFeature.Recipes],
        view: LevelView.EastSide,
    },
    {
        name: "The north terrace and the shore",
        picture: "pavilion-bar",
        price: 2400,
        goal: { kind: LevelGoal.BlendsSold, count: 30 },
        opens: [IslandFeature.Island],
        view: LevelView.FullIsland,
    },
];

/** The highest level the table holds. */
export const topLevel = islandLevels.length;

/** The level at which `feature` opens. */
export function findOpeningLevel(feature: IslandFeature) {
    const index = islandLevels.findIndex((row) => row.opens.includes(feature));
    if (index < 0)
        throw new Error(
            `levels.ts: no level opens ${feature}; add it to a row.`,
        );
    return index + 1;
}

/** Whether `feature` stands at `level`: opened by it or a level before,
 *  and closed by none since. */
export function isFeatureOpenAt(level: number, feature: IslandFeature) {
    let isOpen = false;
    for (let index = 0; index < Math.min(level, topLevel); index++) {
        const row = islandLevels[index];
        if (row.opens.includes(feature)) isOpen = true;
        if (row.closes?.includes(feature)) isOpen = false;
    }
    return isOpen;
}

/** The row "Upgrade island" buys next from `level`, or undefined at the
 *  top. */
export function findNextLevel(level: number) {
    return islandLevels[level];
}
