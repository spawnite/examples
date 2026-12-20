import { defineTrait, type World } from "@spawnite/engine/core";
import { FarmItem } from "./items";
import { FarmMap } from "./maps";

//  The craft street's upgrades, the farm's rules and not the kit's.
//  Stardew Valley's gold buys tools and buildings early and conveniences
//  later; Moonlighter's shop upgrades and Hay Day's barn and silo buy
//  room. Gold stays worth earning where a purchase adds capacity, a route
//  or a capability, so each shop on the street sells
//  one kind: the cooper's room, the cartwright's loads and the tinker's
//  reach. Each upgrade is bought a step at
//  a time, in order, and changes one named rule its system reads here.
//  Every price was chosen by the dispatcher for the maintainer to tune
//  after playing.

/** A shop on the craft street, by its trade. */
export enum Shop {
    Cooper = "cooper",
    Cartwright = "cartwright",
    Tinker = "tinker",
}

/** What the craft street sells, each a step at a time. */
export enum Upgrade {
    Larder = "larder",
    Crates = "crates",
    Sprinklers = "sprinklers",
    Cart = "cart",
}

/** One step of an upgrade: its price in coins and in goods, and what it
 *  raises its rule to. */
interface UpgradeStep<Effect> {
    coins: number;
    /** The goods it takes beside its coins.
     *  @defaultValue none */
    items?: Partial<Record<FarmItem, number>>;
    effect: Effect;
}

/** An upgrade: the shop that sells it, its name on the shop's card, and
 *  its steps, bought in order. */
interface UpgradeRules<Effect> {
    shop: Shop;
    name: string;
    steps: readonly UpgradeStep<Effect>[];
}

/** The larder's room at a step: every good together, and any one good. */
export interface LarderRoom {
    room: number;
    goodRoom: number;
}

/** What each upgrade sells, step by step. */
export interface UpgradeTable {
    [Upgrade.Larder]: UpgradeRules<LarderRoom>;
    /** The share of its first room each job's crate holds. */
    [Upgrade.Crates]: UpgradeRules<number>;
    /** The map whose plots each step's sprinklers water. */
    [Upgrade.Sprinklers]: UpgradeRules<FarmMap>;
    /** The loaves Tobin's cart carries a trip at each step. */
    [Upgrade.Cart]: UpgradeRules<number>;
}

//  A step costs about one to two of Hazel's full crates of bread, 480
//  coins, and the next twice or more the last, as Moonlighter's and Hay
//  Day's upgrades climb. The mine inside's design gives the second steps
//  the mine's iron and coal beside their coins, as Stardew Valley's sprinklers ask for iron.
/** Each upgrade's shop, name and steps. */
export const upgradeRules: UpgradeTable = {
    [Upgrade.Larder]: {
        shop: Shop.Cooper,
        name: "A bigger larder",
        steps: [
            { coins: 400, effect: { room: 90, goodRoom: 36 } },
            {
                coins: 900,
                items: { [FarmItem.IronOre]: 4, [FarmItem.Coal]: 2 },
                effect: { room: 120, goodRoom: 48 },
            },
        ],
    },
    [Upgrade.Crates]: {
        shop: Shop.Cooper,
        name: "Bigger crates",
        steps: [
            { coins: 500, effect: 1.5 },
            {
                coins: 1100,
                items: { [FarmItem.IronOre]: 4, [FarmItem.Coal]: 2 },
                effect: 2,
            },
        ],
    },
    [Upgrade.Sprinklers]: {
        shop: Shop.Tinker,
        name: "Sprinklers",
        steps: [
            { coins: 450, effect: FarmMap.Farm },
            {
                coins: 1000,
                items: { [FarmItem.IronOre]: 6, [FarmItem.Coal]: 3 },
                effect: FarmMap.Village,
            },
        ],
    },
    //  The crates' half again and double on the cart's 12 loaves, so two
    //  trips a day still empty one day of Hazel's crate at each step.
    [Upgrade.Cart]: {
        shop: Shop.Cartwright,
        name: "A bigger cart",
        steps: [
            { coins: 600, effect: 18 },
            { coins: 1200, effect: 24 },
        ],
    },
};

/** Where each good a step takes comes from nearest, as a shop's card
 *  names it. */
export const upgradeGoodSources: Partial<Record<FarmItem, string>> = {
    [FarmItem.IronOre]: "Iron from the drift's seams",
    [FarmItem.Coal]: "Coal from the workings' seams",
};

/** The goods a step takes, each with its count, in the bag's order. */
export const listStepGoods = (step: Pick<UpgradeStep<unknown>, "items">) =>
    Object.values(FarmItem).flatMap((item) => {
        const count = step.items?.[item] ?? 0;
        return count > 0 ? [{ item, count }] : [];
    });

/** The most steps any upgrade sells, which bounds a purchase's count of
 *  the steps its card showed bought. */
export const mostUpgradeSteps = Math.max(
    ...Object.values(upgradeRules).map(({ steps }) => steps.length),
);

/** The upgrades each shop sells, in the order its card lists them. */
export const shopUpgrades: Record<Shop, readonly Upgrade[]> = {
    [Shop.Cooper]: [Upgrade.Larder, Upgrade.Crates],
    [Shop.Cartwright]: [Upgrade.Cart],
    [Shop.Tinker]: [Upgrade.Sprinklers],
};

/** On the world: the steps of each upgrade the player has bought. The
 *  player's, not a map's, so the land save keeps it beside the maps. */
export const UpgradesTrait = defineTrait("upgrades", {
    steps: (): Partial<Record<Upgrade, number>> => ({}),
});

/** The steps of `upgrade` bought on `world`, 0 for none. */
export const readUpgradeStep = (world: World, upgrade: Upgrade) =>
    world.get(UpgradesTrait)?.steps[upgrade] ?? 0;

/** The step of `upgrade` a purchase buys next, or null once every step
 *  is bought. */
export function findNextStep(world: World, upgrade: Upgrade) {
    const rules: UpgradeRules<unknown> = upgradeRules[upgrade];
    return rules.steps[readUpgradeStep(world, upgrade)] ?? null;
}

/** `room`, a job crate's first room, as the steps bought raise it, to
 *  the whole unit. */
export function readCrateRules(world: World, room: number) {
    const step = readUpgradeStep(world, Upgrade.Crates);
    const share =
        step > 0 ? upgradeRules[Upgrade.Crates].steps[step - 1].effect : 1;
    return Math.round(room * share);
}

/** Whether a sprinkler stands on `map`'s plots: a step bought for it. */
export function isSprinkled(world: World, map: FarmMap) {
    const bought = readUpgradeStep(world, Upgrade.Sprinklers);
    return upgradeRules[Upgrade.Sprinklers].steps
        .slice(0, bought)
        .some((step) => step.effect === map);
}
