import { defineTrait, type TraitRecord } from "@spawnite/engine/core";
import { type CargoData } from "@spawnite/engine/carrying";
import { Palette } from "../brand/palettes";
import {
    findOpeningLevel,
    IslandFeature,
    isFeatureOpenAt,
} from "../land/levels";
import { type Fruit } from "../land/layout";
import {
    IslandUpgrade,
    Recipe,
    type Blend,
    blends,
    isBlend,
    fruits,
    bottleSeconds,
    fasterHandleSeconds,
    betterGearingSeconds,
} from "./recipes";

/** The first tree's price, and how much more each next one costs: the
 *  design's route buys about a dozen in phase one. */
const firstTreePrice = 30;
const treePriceGrowth = 1.15;
/** A fresh island's treasury: the first three trees' prices, so a new
 *  crew plants three at once rather than one and a wait. */
export const startingCoins = [0, 1, 2].reduce(
    (sum, bought) => sum + calculateTreePrice(bought),
    0,
);

/** Seconds each of an island's first harvests takes to grow, whatever
 *  its fruit, capped at its fruit's `growSeconds`, so a new crew's first
 *  picks come while the opening still teaches and the wait climbs to the
 *  lime's minute over its first ten, as Hay Day's and Township's first
 *  crops grow in seconds. Every later harvest takes its fruit's time. */
export const harvestRampSeconds = [8, 12, 16, 20, 25, 30, 36, 42, 50];

/** A bound on a tree's price the shop may send, past any the island
 *  reaches. */
export const mostTreePrice = 1_000_000;
/** A bound on a hire's price the shop may send. */
export const mostHirePrice = 1_000_000;

/** The price of the next tree, with `bought` trees bought. */
export function calculateTreePrice(bought: number): number {
    return Math.round(firstTreePrice * treePriceGrowth ** bought);
}

/** Whether the island may plant `fruit`: its unlock bought, or none. */
export function isFruitOpen(juicery: Juicery | undefined, fruit: Fruit) {
    const { unlock } = fruits[fruit];
    return !unlock || (!!juicery && isUpgradeOwned(juicery, unlock));
}

/** The island's press upgrades, one flag each, which every press reads,
 *  owned and future. */
export const JuiceryTrait = defineTrait(
    "islandJuicery",
    {
        /** The island's level, which "Upgrade island" raises: a fresh island
         *  opens at level 1, as `levels.ts` sets. */
        level: 1,
        /** What the island has done toward its next level's goal since it
         *  reached its level, as `countLevelGoal` counts it. */
        goalCount: 0,
        orangeOrchard: false,
        mangoOrchard: false,
        northEastLimes: false,
        eastOranges: false,
        southEastPlot: false,
        fasterHandle: false,
        limeLabels: false,
        betterGearing: false,
        orangeLabels: false,
        mangoLabels: false,
        secondPress: false,
        thirdPress: false,
        premiumBottles: false,
        citrusTwist: false,
        sunrisePunch: false,
        mangoTango: false,
        /** Whether the island has filed the mangrove trail's three pages,
         *  which teach Mangrove Cooler. */
        mangroveCooler: false,
        /** Whether the recipe board is open: the second boat, the first
         *  mixed one, has cast off. */
        recipeBoard: false,
        /** Whether a player has picked the island's first golden fruit. */
        goldenPicked: false,
        /** Whether a player has picked the island's first fruit, which shows
         *  the boat order card. */
        isFirstFruitPicked: false,
        /** Whether the island started its tutorials for the player who made
         *  it, which it does once, as that player first arrives. */
        isOwnerWelcomed: false,
        /** The island's harvests counted along `harvestRampSeconds`, up to
         *  its length, past which every harvest takes its fruit's time. */
        rampHarvests: 0,
        /** Whether the island has been paid for its first tree planted,
         *  its first bottle pressed and its first bottle sold. */
        isFirstTreePaid: false,
        isFirstBottlePaid: false,
        isFirstSalePaid: false,
    },
    {
        types: { level: "uint8", goalCount: "uint32", rampHarvests: "uint8" },
    },
);

export type Juicery = TraitRecord<typeof JuiceryTrait>;

/** The Juicery's yes-or-no fields, each an upgrade or a milestone, which
 *  an upgrade's row names. */
export type JuiceryFlag = {
    [Field in keyof Juicery]: Juicery[Field] extends boolean ? Field : never;
}[keyof Juicery];

/** A press upgrade's row: the Juicery's flag it sets, its price from the
 *  design's route, the upgrade it needs first, and whether it waits for
 *  the recipe board, as a blend does. */
export interface IslandUpgradeRow {
    field: JuiceryFlag;
    price: number;
    /** The part of the island it belongs to, whose level opens it. */
    feature: IslandFeature;
    needs?: IslandUpgrade;
    needsBoard?: boolean;
}

export const islandUpgrades: Record<IslandUpgrade, IslandUpgradeRow> = {
    [IslandUpgrade.OrangeOrchard]: {
        field: "orangeOrchard",
        feature: IslandFeature.WestSide,
        price: 400,
    },
    //  The mango follows the orange, tier 3 after tier 2, so Mango Tango,
    //  which takes both, finds oranges on any island that learns it.
    [IslandUpgrade.MangoOrchard]: {
        field: "mangoOrchard",
        feature: IslandFeature.Island,
        price: 800,
        needs: IslandUpgrade.OrangeOrchard,
        needsBoard: true,
    },
    [IslandUpgrade.NorthEastLimes]: {
        field: "northEastLimes",
        feature: IslandFeature.EastSide,
        price: 600,
    },
    [IslandUpgrade.EastOranges]: {
        field: "eastOranges",
        feature: IslandFeature.EastSide,
        price: 900,
        needs: IslandUpgrade.OrangeOrchard,
    },
    [IslandUpgrade.SouthEastPlot]: {
        field: "southEastPlot",
        feature: IslandFeature.EastSide,
        price: 1200,
    },
    [IslandUpgrade.FasterHandle]: {
        field: "fasterHandle",
        feature: IslandFeature.Juicery,
        price: 36,
    },
    [IslandUpgrade.LimeLabels]: {
        field: "limeLabels",
        feature: IslandFeature.Juicery,
        price: 42,
    },
    [IslandUpgrade.BetterGearing]: {
        field: "betterGearing",
        feature: IslandFeature.Juicery,
        price: 120,
        needs: IslandUpgrade.FasterHandle,
    },
    [IslandUpgrade.OrangeLabels]: {
        field: "orangeLabels",
        feature: IslandFeature.WestSide,
        price: 150,
    },
    [IslandUpgrade.MangoLabels]: {
        field: "mangoLabels",
        feature: IslandFeature.Island,
        price: 240,
    },
    [IslandUpgrade.SecondPress]: {
        field: "secondPress",
        feature: IslandFeature.EastSide,
        price: 120,
    },
    [IslandUpgrade.ThirdPress]: {
        field: "thirdPress",
        feature: IslandFeature.EastSide,
        price: 280,
        needs: IslandUpgrade.SecondPress,
    },
    [IslandUpgrade.PremiumBottles]: {
        field: "premiumBottles",
        feature: IslandFeature.Juicery,
        price: 768,
    },
    [IslandUpgrade.CitrusTwist]: {
        field: "citrusTwist",
        feature: IslandFeature.Recipes,
        price: 240,
        needs: IslandUpgrade.OrangeOrchard,
        needsBoard: true,
    },
    [IslandUpgrade.SunrisePunch]: {
        field: "sunrisePunch",
        feature: IslandFeature.Recipes,
        price: 480,
        needs: IslandUpgrade.OrangeOrchard,
        needsBoard: true,
    },
    [IslandUpgrade.MangoTango]: {
        field: "mangoTango",
        feature: IslandFeature.Recipes,
        price: 720,
        needs: IslandUpgrade.MangoOrchard,
        needsBoard: true,
    },
};

/** Whether the island has learned `recipe`: plain juice it always has. */
export function isRecipeLearned(juicery: Juicery | undefined, recipe: Recipe) {
    if (!isBlend(recipe)) return true;
    const { learn } = blends[recipe];
    if (!juicery) return false;
    return "upgrade" in learn
        ? isUpgradeOwned(juicery, learn.upgrade)
        : juicery[learn.field];
}

/** The Juicery purchase that learns `recipe`, or undefined for a blend
 *  the mangrove trail's pages teach, which no shop sells. */
export function findLearnUpgrade(recipe: Blend): IslandUpgrade | undefined {
    const { learn } = blends[recipe];
    return "upgrade" in learn ? learn.upgrade : undefined;
}

/** Whether the island owns `upgrade`. */
export function isUpgradeOwned(juicery: Juicery, upgrade: IslandUpgrade) {
    return juicery[islandUpgrades[upgrade].field];
}

/** The level of an island saved before the levels: it had its press,
 *  its counter and its dock, so it loads at the level that opens them
 *  all, with or without a Juicery record. */
export const levelBeforeLevels = Math.max(
    findOpeningLevel(IslandFeature.Juicery),
    findOpeningLevel(IslandFeature.Dock),
);

/** The island's level: 1 before its Juicery mounts. */
export function readIslandLevel(juicery: Juicery | undefined) {
    return juicery?.level ?? 1;
}

/** Whether the island's level has opened `feature`, as `levels.ts`
 *  sets. */
export function isFeatureOpen(
    juicery: Juicery | undefined,
    feature: IslandFeature,
) {
    return isFeatureOpenAt(readIslandLevel(juicery), feature);
}

/** Whether the recipe board stands for the crew: the second boat opened
 *  it, and the island's level opens the recipes. */
export function isRecipeBoardOpen(juicery: Juicery | undefined) {
    return (
        !!juicery?.recipeBoard && isFeatureOpen(juicery, IslandFeature.Recipes)
    );
}

/** Whether the island's level sells `upgrade`, owned or not. */
export function isUpgradeForSale(
    juicery: Juicery | undefined,
    upgrade: IslandUpgrade,
) {
    return isFeatureOpen(juicery, islandUpgrades[upgrade].feature);
}

/** The seconds a press takes for a bottle with the island's upgrades. */
export function readBottleSeconds(juicery: Juicery | undefined) {
    if (juicery?.betterGearing) return betterGearingSeconds;
    if (juicery?.fasterHandle) return fasterHandleSeconds;
    return bottleSeconds;
}

/** The presses the Juicery sells, by their place in `presses`: the east
 *  press, then the third. The west press stands from the start. */
export const pressPurchases: readonly IslandUpgrade[] = [
    IslandUpgrade.SecondPress,
    IslandUpgrade.ThirdPress,
];

/** Whether press `press` stands: the west one once the island's level
 *  opens the Juicery, and each other once bought. */
export function isPressOpen(juicery: Juicery | undefined, press: number) {
    const purchase = pressPurchases[press - 1];
    if (!purchase) return isFeatureOpen(juicery, IslandFeature.Juicery);
    return !!juicery && isUpgradeOwned(juicery, purchase);
}

export interface DressOptions {
    labelled: boolean;
    premium: boolean;
    /** A blend always wears its label. */
    isBlend: boolean;
    palette: Palette;
}

/** The dresses, each made once, so the press makes no object a bottle. */
const dresses = new Map<string, CargoData | undefined>();

/** What a bottle wears: its fruit's label, the premium glass, and the
 *  brand's label on a labelled bottle or a blend, other than Classic, or
 *  undefined for a plain bottle in plain glass. */
export function dressBottle({
    labelled,
    premium,
    isBlend,
    palette,
}: DressOptions): CargoData | undefined {
    const branded = (labelled || isBlend) && palette !== Palette.Classic;
    const key = `${labelled}:${premium}:${branded ? palette : ""}`;
    if (!dresses.has(key)) {
        const dress: CargoData = {
            ...(labelled && { labelled: true }),
            ...(premium && { premium: true }),
            ...(branded && { palette }),
        };
        dresses.set(key, Object.keys(dress).length > 0 ? dress : undefined);
    }
    return dresses.get(key);
}
