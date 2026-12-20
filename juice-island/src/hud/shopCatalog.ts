import {
    betterGearingSeconds,
    blendRecipes,
    blends,
    bottleSeconds,
    type Blend,
    fasterHandleSeconds,
    fruits,
    IslandUpgrade,
} from "../juice/recipes";
import { findLearnUpgrade, islandUpgrades } from "../juice/upgrades";
import {
    findNextLevel,
    findOpeningLevel,
    IslandFeature,
    isFeatureOpenAt,
    LevelGoal,
    type LevelGoalRow,
} from "../land/levels";
import {
    HelperJob,
    HelperTraining,
    hireSpeed,
    pickerPlots,
    prepRate,
    readPlotName,
    readPressName,
    trainedCapacity,
    trainedSpeed,
    nameTraining,
    type JobTraining,
} from "../workers/helpers";
import { PlotCrop, type Fruit } from "../land/layout";

//  What the shop shows on each tab. A row
//  whose mechanic waits shows as coming soon, without a price, so the
//  player sees where the island goes.

//  The Juicery, not Press: "press" reads as the button's action and as
//  one machine, and the tab sells the whole juice-making side.
export enum ShopTab {
    Orchard = "orchard",
    Juicery = "juicery",
    Helpers = "helpers",
    Decor = "decor",
    Island = "island",
}

/** A tab and the label its button reads. */
export interface ShopTabLabel {
    tab: ShopTab;
    label: string;
}

/** The tabs in the order the shop shows them. */
export const shopTabs: ShopTabLabel[] = [
    { tab: ShopTab.Orchard, label: "Orchard" },
    { tab: ShopTab.Juicery, label: "Juicery" },
    { tab: ShopTab.Helpers, label: "Helpers" },
    { tab: ShopTab.Decor, label: "Decor" },
    { tab: ShopTab.Island, label: "Island" },
];

/** How a row is bought. */
export enum ShopItemKind {
    /** A tree for the nearest empty socket of its fruit, at the next
     *  tree's price. */
    Tree = "tree",
    /** A palm, paid as it is set down. */
    Palm = "palm",
    /** An island upgrade: land, a fruit, a press upgrade for every press,
     *  owned and future, or a blend. */
    IslandUpgrade = "island-upgrade",
    /** One more islander at a job, at the next hire's price. */
    Helper = "helper",
    /** One more of the island's workers, who do the chores the island was
     *  taught and go where a tap sends them. */
    Worker = "worker",
    /** A job's one training, for every hire of it, for good. */
    Training = "training",
    /** Opens the recipe board, where a press is set to a blend. */
    RecipeBoard = "recipe-board",
    /** Opens the beach pavilion's sheet, where the crew builds it. */
    Pavilion = "pavilion",
    /** "Upgrade island": the island's next level, once its goal is met. */
    IslandLevel = "island-level",
    /** No mechanic yet: shown, never bought. */
    ComingSoon = "coming-soon",
}

interface ShopRow {
    name: string;
    /** The file under the game's `assets/ui` folder. */
    picture: string;
    /** What it adds, shown before the player buys it. */
    effect?: string;
    /** The part of the island it belongs to, whose level shows it; none
     *  shows from level 1. An upgrade's row reads its upgrade's. */
    feature?: IslandFeature;
}

/** A row bought by its kind alone: a palm, or one coming soon. */
export interface PlainShopItem extends ShopRow {
    kind: Exclude<
        ShopItemKind,
        | ShopItemKind.Tree
        | ShopItemKind.IslandUpgrade
        | ShopItemKind.Helper
        | ShopItemKind.Training
        | ShopItemKind.IslandLevel
    >;
}

/** The Island tab's "Upgrade island" row, and the level it buys: set as
 *  the card is drawn from the island's level, so a question left open
 *  while a crewmate buys that level never buys the one after it. The
 *  catalog's own row leaves it unset. */
export interface LevelShopItem extends ShopRow {
    kind: ShopItemKind.IslandLevel;
    level?: number;
}

/** An Orchard row, and the fruit its tree bears. */
export interface TreeShopItem extends ShopRow {
    kind: ShopItemKind.Tree;
    fruit: Fruit;
}

/** A Juicery row, and the press upgrade it buys. */
export interface UpgradeShopItem extends ShopRow {
    kind: ShopItemKind.IslandUpgrade;
    upgrade: IslandUpgrade;
}

/** A Helpers row, and the job each purchase hires one more for. */
export interface HelperShopItem extends ShopRow {
    kind: ShopItemKind.Helper;
    job: HelperJob;
    /** Where the hire works: the plot a Picker card names, or, unset, the
     *  next place its job has work. */
    place?: number;
}

/** A Helpers row's training, and the job it trains. */
export type TrainingShopItem = ShopRow & {
    kind: ShopItemKind.Training;
} & JobTraining;

export type ShopItem =
    | PlainShopItem
    | LevelShopItem
    | TreeShopItem
    | UpgradeShopItem
    | HelperShopItem
    | TrainingShopItem;

/** A bottle's seconds as a card reads them: "7.5 s". */
function formatSeconds(seconds: number) {
    return `${seconds} s`;
}

/** What a fruit's labels change: its bottle's price, one more. */
function readLabelEffect(fruit: Fruit) {
    const { bottlePrice } = fruits[fruit];
    return `${fruit} bottles ${bottlePrice} to ${bottlePrice + 1}`;
}

/** What learning a blend adds: its bottles' price, from its ratio. */
function readBlendEffect(recipe: Blend) {
    const { west, east, bottlePrice } = blends[recipe];
    return `${west.count} ${west.fruit} + ${east.count} ${east.fruit}, ${bottlePrice} a bottle`;
}

/** Coins a minute a tree of `fruit` earns once its fruit is sold: its
 *  harvest at the fruit stand's price while the stand buys, else pressed
 *  into bottles at their price, over its grow time. */
function readTreeIncome(fruit: Fruit, isStandOpen = false) {
    const { perHarvest, bottlePrice, standPrice, growSeconds } = fruits[fruit];
    const price = isStandOpen ? standPrice : bottlePrice;
    return Math.round((perHarvest * price * 60) / growSeconds);
}

/** A tree's card as island `level` shows it: what it earns where the
 *  island sells its fruit at that level, the stand or the counter. */
export function readTreeItem(item: TreeShopItem, level: number): TreeShopItem {
    const income = readTreeIncome(
        item.fruit,
        isFeatureOpenAt(level, IslandFeature.FruitStand),
    );
    return { ...item, effect: `+${income} / min` };
}

export const shopItems: Record<ShopTab, ShopItem[]> = {
    [ShopTab.Orchard]: [
        {
            name: "Lime tree",
            picture: "lime-tree",
            kind: ShopItemKind.Tree,
            fruit: PlotCrop.Lime,
            effect: `+${readTreeIncome(PlotCrop.Lime)} / min`,
        },
        {
            name: "Orange orchard",
            picture: "orange-tree",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.OrangeOrchard,
            effect: "Clears and fences 8 orange spots, opens their juice",
        },
        {
            name: "Orange tree",
            picture: "orange-tree",
            kind: ShopItemKind.Tree,
            fruit: PlotCrop.Orange,
            effect: `+${readTreeIncome(PlotCrop.Orange)} / min`,
            feature: IslandFeature.WestSide,
        },
        {
            name: "Mango orchard",
            picture: "mango-tree",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.MangoOrchard,
            effect: "Clears and fences 8 mango spots, opens their juice",
        },
        {
            name: "Mango tree",
            picture: "mango-tree",
            kind: ShopItemKind.Tree,
            fruit: PlotCrop.Mango,
            effect: `+${readTreeIncome(PlotCrop.Mango)} / min`,
            feature: IslandFeature.Island,
        },
        {
            name: "Pineapple",
            picture: "pineapple-tree",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
        {
            name: "Coconut palm",
            picture: "coconut-palm",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
    ],
    //  The press purchases in the order a crew meets them.
    [ShopTab.Juicery]: [
        {
            name: "Second press",
            picture: "third-press",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.SecondPress,
            effect: "+1 press",
        },
        {
            name: "Faster handle",
            picture: "faster-press",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.FasterHandle,
            effect: `${formatSeconds(bottleSeconds)} to ${formatSeconds(fasterHandleSeconds)} a bottle`,
        },
        {
            name: "Lime labels",
            picture: "lime-labels",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.LimeLabels,
            effect: readLabelEffect(PlotCrop.Lime),
        },
        {
            name: "Better gearing",
            picture: "better-gearing",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.BetterGearing,
            effect: `${formatSeconds(fasterHandleSeconds)} to ${formatSeconds(betterGearingSeconds)} a bottle`,
        },
        {
            name: "Orange labels",
            picture: "orange-labels",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.OrangeLabels,
            effect: readLabelEffect(PlotCrop.Orange),
        },
        {
            name: "Third press",
            picture: "third-press",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.ThirdPress,
            effect: "+1 press",
        },
        {
            name: "Mango labels",
            picture: "mango-labels",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.MangoLabels,
            effect: readLabelEffect(PlotCrop.Mango),
        },
        {
            name: "Premium bottles",
            picture: "premium-bottles",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.PremiumBottles,
            effect: "every bottle +1",
        },
        //  The blends, learned once for the island, then set on a press
        //  at the recipe board.
        {
            name: "Recipe board",
            picture: "citrus-twist",
            kind: ShopItemKind.RecipeBoard,
            feature: IslandFeature.Recipes,
        },
        //  A blend the trail's pages teach is never sold.
        ...blendRecipes.flatMap((recipe): UpgradeShopItem[] => {
            const upgrade = findLearnUpgrade(recipe);
            return upgrade
                ? [
                      {
                          name: blends[recipe].name,
                          picture: recipe,
                          kind: ShopItemKind.IslandUpgrade,
                          upgrade,
                          effect: readBlendEffect(recipe),
                      },
                  ]
                : [];
        }),
    ],
    //  The island's automation as islanders, in the order the chain
    //  runs: fruit off the trees, the handle, the bottles to the dock.
    [ShopTab.Helpers]: [
        {
            name: "Island worker",
            picture: "island-worker",
            kind: ShopItemKind.Worker,
            effect: "Does the chores you have done once",
            feature: IslandFeature.Workers,
        },
        {
            name: "Picker",
            picture: "picker",
            kind: ShopItemKind.Helper,
            job: HelperJob.Picker,
            feature: IslandFeature.Workers,
        },
        {
            name: "Presser",
            picture: "presser",
            kind: ShopItemKind.Helper,
            job: HelperJob.Presser,
            feature: IslandFeature.Workers,
        },
        {
            name: "Bottler",
            picture: "bottler",
            kind: ShopItemKind.Helper,
            job: HelperJob.Bottler,
            feature: IslandFeature.Workers,
        },
        //  Each job's training after the hires, a carrier's two side by
        //  side, so the crew sees the choice it makes for good.
        createTrainingRow({
            job: HelperJob.Picker,
            training: HelperTraining.Capacity,
        }),
        createTrainingRow({
            job: HelperJob.Picker,
            training: HelperTraining.Speed,
        }),
        createTrainingRow({
            job: HelperJob.Bottler,
            training: HelperTraining.Capacity,
        }),
        createTrainingRow({
            job: HelperJob.Bottler,
            training: HelperTraining.Speed,
        }),
        createTrainingRow({
            job: HelperJob.Presser,
            training: HelperTraining.BatchPrep,
        }),
    ],
    [ShopTab.Decor]: [
        {
            name: "Palm",
            picture: "palm",
            kind: ShopItemKind.Palm,
            feature: IslandFeature.Island,
        },
        {
            name: "Bench",
            picture: "bench",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
        {
            name: "Lantern",
            picture: "lantern",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
        {
            name: "Hammock",
            picture: "hammock",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
        {
            name: "Flag",
            picture: "flag",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
        {
            name: "Planter",
            picture: "planter",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
        {
            name: "Dock awning",
            picture: "dock-awning",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
    ],
    [ShopTab.Island]: [
        //  Its picture and effect are the next level's, which the shop
        //  reads from the level table as it draws the card.
        {
            name: "Upgrade island",
            picture: "plot-for-sale",
            kind: ShopItemKind.IslandLevel,
        },
        {
            name: "Beach pavilion",
            picture: "pavilion-bar",
            kind: ShopItemKind.Pavilion,
            feature: IslandFeature.Island,
        },
        //  The east side's plots, in the order the route buys them.
        {
            name: "North-east limes",
            picture: "plot-for-sale",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.NorthEastLimes,
            effect: "Clears and fences 8 lime spots",
        },
        {
            name: "East oranges",
            picture: "plot-for-sale",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.EastOranges,
            effect: "Clears and fences 8 orange spots",
        },
        {
            name: "South-east plot",
            picture: "plot-for-sale",
            kind: ShopItemKind.IslandUpgrade,
            upgrade: IslandUpgrade.SouthEastPlot,
            effect: "Clears and fences 8 lime spots",
        },
        {
            name: "Second cove",
            picture: "second-cove",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
        {
            name: "Lighthouse",
            picture: "lighthouse",
            kind: ShopItemKind.ComingSoon,
            feature: IslandFeature.Island,
        },
    ],
};

/** The Helpers row of a job's training, named as its card names it,
 *  with the trained islander's picture. */
function createTrainingRow(option: JobTraining): TrainingShopItem {
    const name = nameTraining(option);
    return {
        ...option,
        name,
        //  The trained islander in the gear: "picker-big-basket".
        picture: `${option.job}-${name.toLowerCase().replaceAll(" ", "-")}`,
        kind: ShopItemKind.Training,
        feature: IslandFeature.Workers,
    };
}

/** What a carrier's training changes, as the card and the confirm show
 *  it, before the treasury pays. */
export function readCarrierTrainingEffect(training: HelperTraining) {
    if (training === HelperTraining.Capacity)
        return `Carries 12 to ${trainedCapacity} a trip`;
    return `Walks ${hireSpeed} to ${trainedSpeed} m/s`;
}

/** What batch prep changes at each press with a presser, `plainSeconds`
 *  a plain bottle unheld: "West press: 16 to 20 a minute", held. */
export function readPrepEffect(pressers: number, plainSeconds: number) {
    const held = 60 / (plainSeconds / 2);
    return Array.from(
        { length: pressers },
        (_, press) =>
            `${readPressName(press).replace(/^./, (first) => first.toUpperCase())}: ${Math.round(held)} to ${Math.round(held * prepRate)} a minute`,
    ).join(", ");
}

/** What the next hire of `job` adds where it works, `place`: the plot a
 *  picker works, the press a presser speeds, or the press whose bottles a
 *  bottler sells; nothing where no hire has work. */
export function readHireEffect(
    job: HelperJob,
    place: number | null | undefined,
) {
    if (place === null || place === undefined) return undefined;
    if (job === HelperJob.Picker)
        return `picks the ${readPlotName(pickerPlots[place])}`;
    if (job === HelperJob.Presser)
        return `${readPressName(place)} twice as fast`;
    return `sells the ${readPressName(place)}'s bottles`;
}

/** Whether a purchase of `price` asks first: above a tenth of the
 *  treasury, so one tap never spends the crew's savings. */
export function isLargePurchase(price: number, coins: number) {
    return price > coins / 10;
}

/** A card that buys an upgrade, and the tab it stands on. */
export interface UpgradeCard {
    tab: ShopTab;
    item: UpgradeShopItem;
}

/** The card that buys `upgrade`, on whichever tab sells it, or undefined
 *  for one no shop sells, such as a blend the trail's pages teach. */
export function findUpgradeCard(upgrade: string): UpgradeCard | undefined {
    for (const { tab } of shopTabs)
        for (const item of shopItems[tab])
            if (
                item.kind === ShopItemKind.IslandUpgrade &&
                item.upgrade === upgrade
            )
                return { tab, item };
    return undefined;
}

/** The part of the island `item` belongs to: its upgrade's, or its own;
 *  undefined for one that shows from level 1. */
function readItemFeature(item: ShopItem): IslandFeature | undefined {
    if (item.kind === ShopItemKind.IslandUpgrade)
        return islandUpgrades[item.upgrade].feature;
    return item.feature;
}

/** Whether the shop shows `item` at island `level`: from the level that
 *  opens its part of the island on. */
function isItemShown(item: ShopItem, level: number) {
    const feature = readItemFeature(item);
    return !feature || findOpeningLevel(feature) <= level;
}

/** The rows `tab` shows at island `level`. */
export function listShownItems(tab: ShopTab, level: number) {
    return shopItems[tab].filter((item) => isItemShown(item, level));
}

/** The tabs the shop shows at island `level`: each with a row to show. */
export function listShownTabs(level: number) {
    return shopTabs.filter(({ tab }) => listShownItems(tab, level).length > 0);
}

/** A level's goal as its card and the guide say it: "Sell 10 fruit at
 *  the stand". */
export function describeGoal({ kind, count }: LevelGoalRow) {
    return goalLines[kind](count);
}

/** Each goal's picture: what it counts. */
export const goalPictures: Record<LevelGoal, string> = {
    [LevelGoal.FruitSold]: "lime-tree",
    [LevelGoal.BottlesSold]: "juice-bottle",
    [LevelGoal.BoatsLoaded]: "boat",
    [LevelGoal.WorkerTrips]: "island-worker",
    [LevelGoal.BlendsSold]: "citrus-twist",
};

/** What each goal counts, as a count's noun: "1 of 3 boats". */
export const goalNouns: Record<LevelGoal, string> = {
    [LevelGoal.FruitSold]: "fruit",
    [LevelGoal.BottlesSold]: "bottles",
    [LevelGoal.BoatsLoaded]: "boats",
    [LevelGoal.WorkerTrips]: "trips",
    [LevelGoal.BlendsSold]: "blend bottles",
};

/** Each goal's line, by what it counts. */
const goalLines: Record<LevelGoal, (count: number) => string> = {
    [LevelGoal.FruitSold]: (count) => `Sell ${count} fruit at the stand`,
    [LevelGoal.BottlesSold]: (count) => `Sell ${count} bottles at the counter`,
    [LevelGoal.BoatsLoaded]: (count) => `Load ${count} boats in full`,
    [LevelGoal.WorkerTrips]: (count) => `Workers make ${count} trips`,
    [LevelGoal.BlendsSold]: (count) => `Sell ${count} blend bottles`,
};

/** The "Upgrade island" card as island `level` shows it: the next level's
 *  picture, and what it opens; the card as it stands at the top level. */
export function readLevelItem(
    item: LevelShopItem,
    level: number,
): LevelShopItem {
    const next = findNextLevel(level);
    if (!next) return item;
    return {
        ...item,
        level: level + 1,
        picture: next.picture,
        effect: `Level ${level + 1}: ${next.name}`,
    };
}
