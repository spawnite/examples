import {
    createQuery,
    readEach,
    usePlayer,
    useWorldRead,
    type Entity,
    type World,
} from "@spawnite/engine";
import { useActiveTutorial } from "@spawnite/engine/tutorials";
import {
    plotPurchases,
    findNearestEmptySocket,
    readGoalProgress,
} from "../juice/chain";
import {
    isTreasuryOpenTo,
    readHelpers,
    readJuicery,
    SocketTrait,
} from "../juice/stations";
import { fruits, IslandUpgrade } from "../juice/recipes";
import {
    calculateTreePrice,
    isFruitOpen,
    isUpgradeOwned,
    pressPurchases,
    islandUpgrades,
    readBottleSeconds,
    JuiceryTrait,
    type Juicery,
    isFeatureOpen,
    isUpgradeForSale,
    readIslandLevel,
} from "../juice/upgrades";
import { countOpenPresses } from "../juice/hoppers";
import { readCoins } from "../juice/treasury";
import { findNextLevel, IslandFeature } from "../land/levels";
import { saleSites } from "../land/forSale";
import {
    calculateHirePrice,
    HelperJob,
    HelperTraining,
    HelpersTrait,
    isChoreTaught,
    OrderKind,
    prepRate,
    trainingPrices,
    type Helpers,
} from "../workers/helpers";
import { PlotCrop, plotsMiddle, sockets, type Fruit } from "../land/layout";
import { levelGoalStations, TapKind, type TapTarget } from "../controls/tap";
import { readWorkerPrice } from "../workers/workers";
import { findSeated } from "./crew";
import {
    findUpgradeCard,
    readLevelItem,
    ShopItemKind,
    shopItems,
    ShopTab,
    type LevelShopItem,
    type ShopItem,
} from "./shopCatalog";

//  The best next move, the one purchase the HUD's button names: among the
//  moves the treasury can pay for now, the one whose added coins a minute
//  pay its price back soonest, as Hay Day's and Township's players work
//  out by hand. A move is read from the island's coins a minute at full
//  work: every tree's fruit through the presses' bottle rate, each bottle
//  at its price with its labels and premium glass. Where the trees fill
//  the presses exactly, a tree alone and a press upgrade alone add
//  nothing, so a pair of purchases is a move too, named by its cheaper
//  step. A move too far off names the level's goal instead, and the
//  button marks the stage that caps the rate, as Idle Miner Tycoon flags
//  its slowest stage.
//  ponytail: pickers, bottlers, the workers past the first and the carriers' trainings
//  are left out, since they save taps rather than add coins a minute at
//  full work; so are the blends, which pay only on a press the crew sets
//  at the recipe board, the pavilion and decor. The weather's heat and
//  golden fruit are left out of the rate too. Each joins when the rate
//  models who carries and what a press is set to.

/** Where a move is bought: the bubble over a thing, or a shop tab,
 *  since a bubble sells only its own thing's next upgrade. */
export type MoveTarget = TapTarget | ShopTab;

/** What the ranking reads of the island. */
export interface IslandEconomy {
    coins: number;
    juicery: Juicery;
    helpers: Helpers;
    /** The planted trees of each fruit. */
    trees: Record<Fruit, number>;
    /** The socket each fruit's next tree takes, null where none stands
     *  open and empty. */
    emptySockets: Record<Fruit, number | null>;
}

/** A purchase and what it earns. */
export interface Move {
    /** The shop's row, whose picture and name the button shows. */
    item: ShopItem;
    /** What the move's card asks the treasury. */
    price: number;
    /** The coins a minute the island gains. */
    gain: number;
    /** The minutes the gain takes to pay back the price, and a plot's
     *  first tree with it, since the plot earns nothing until one stands. */
    paybackMinutes: number;
    /** Where the move's buy button stands: the thing a tap selects, whose
     *  bubble holds it, or for a hire or a training the shop's tab. */
    target: MoveTarget;
    /** The purchase this one is planned with, whose gain and payback the
     *  move counts too, or null for a move on its own. */
    pairedWith: ShopItem | null;
    /** What the move costs before it earns: its price, its partner's,
     *  and a plot's first tree. */
    planPrice: number;
}

/** How far the island has come toward its next level's goal. */
export type GoalProgress = NonNullable<ReturnType<typeof readGoalProgress>>;

/** The stage that holds the island's coins a minute back. */
export enum IncomeLimit {
    /** The trees grow more fruit than the presses take. */
    Press = "press",
    /** The presses wait for fruit. */
    Trees = "trees",
}

/** The move the button names, and the coins the treasury lacks for it,
 *  0 when it can pay. */
export interface BestMove extends Move {
    missing: number;
    /** The level's goal, when the button names it in place of a purchase
     *  too far off: work to do, not a purchase. Null otherwise. */
    goal: GoalProgress | null;
    /** What caps the island's income, which the button marks, or null
     *  when nothing or both do. */
    limit: IncomeLimit | null;
}

/** Whether the treasury can buy `move` now: no coins short, and no goal
 *  still to play toward. */
export function isMoveReady(move: Pick<BestMove, "missing" | "goal">) {
    return move.missing === 0 && move.goal === null;
}

/** The most minutes of the island's income a purchase the button names
 *  may stand away while the level's goal is open. Past it, the goal is
 *  the nearer thing to do. */
const farMinutes = 10;

/** The fruit in order of what a bottle of it sells for, dearest first,
 *  which the presses take first when they cannot take every fruit. */
function readBottleValue(juicery: Juicery, fruit: Fruit) {
    const { bottlePrice, labels } = fruits[fruit];
    return (
        bottlePrice +
        (isUpgradeOwned(juicery, labels) ? 1 : 0) +
        (juicery.premiumBottles ? 1 : 0)
    );
}

const fruitKinds = Object.keys(fruits) as Fruit[];

/** The fruit a minute the island's trees of `fruit` grow. */
function calculateGrown(economy: IslandEconomy, fruit: Fruit) {
    const { perHarvest, growSeconds } = fruits[fruit];
    return (economy.trees[fruit] * perHarvest * 60) / growSeconds;
}

/** The fruit a minute all the island's trees grow. */
function calculateGrownTotal(economy: IslandEconomy) {
    return fruitKinds.reduce(
        (sum, fruit) => sum + calculateGrown(economy, fruit),
        0,
    );
}

/** The bottles a minute every press can pour: each press's plain rate,
 *  twice that where a presser holds its handle, and a quarter more again
 *  with batch prep. */
function calculatePressRate({ juicery, helpers }: IslandEconomy) {
    const each = 60 / readBottleSeconds(juicery);
    const held =
        each *
        2 *
        (helpers.presserTraining === HelperTraining.BatchPrep ? prepRate : 1);
    const presses = countOpenPresses(juicery);
    const pressers = Math.min(helpers.pressers, presses);
    return pressers * held + (presses - pressers) * each;
}

/** The island's coins a minute at full work: the fruit its trees grow,
 *  sold raw at the fruit stand while it buys, or else pressed up to the
 *  presses' rate, the dearest bottles first. */
export function calculateIncome(economy: IslandEconomy): number {
    if (isFeatureOpen(economy.juicery, IslandFeature.FruitStand))
        return fruitKinds.reduce(
            (income, fruit) =>
                income +
                calculateGrown(economy, fruit) * fruits[fruit].standPrice,
            0,
        );
    let room = calculatePressRate(economy);
    let income = 0;
    const byValue = fruitKinds
        .map((fruit) => ({
            fruit,
            value: readBottleValue(economy.juicery, fruit),
        }))
        .sort((a, b) => b.value - a.value);
    for (const { fruit, value } of byValue) {
        const pressed = Math.min(calculateGrown(economy, fruit), room);
        room -= pressed;
        income += pressed * value;
    }
    return income;
}

/** The difference under which two rates count as equal. */
const rateTolerance = 1e-9;

/** What holds the island's coins a minute back: the presses while the
 *  trees grow more than they take, the trees while the presses wait,
 *  null where the two match or the fruit stand buys every fruit. */
export function readIncomeLimit(economy: IslandEconomy): IncomeLimit | null {
    if (isFeatureOpen(economy.juicery, IslandFeature.FruitStand)) return null;
    const grown = calculateGrownTotal(economy);
    const room = calculatePressRate(economy);
    if (grown > room + rateTolerance) return IncomeLimit.Press;
    if (grown < room - rateTolerance) return IncomeLimit.Trees;
    return null;
}

/** Whether the island may buy `upgrade` now: its level sells it, not
 *  owned, what it needs owned, and the recipe board open where it waits
 *  for it. */
export function isUpgradeOffered(juicery: Juicery, upgrade: IslandUpgrade) {
    const { needs, needsBoard } = islandUpgrades[upgrade];
    return (
        isUpgradeForSale(juicery, upgrade) &&
        !isUpgradeOwned(juicery, upgrade) &&
        (!needs || isUpgradeOwned(juicery, needs)) &&
        (!needsBoard || juicery.recipeBoard)
    );
}

function withUpgrade(economy: IslandEconomy, upgrade: IslandUpgrade) {
    return {
        ...economy,
        juicery: { ...economy.juicery, [islandUpgrades[upgrade].field]: true },
    };
}

function withTree(economy: IslandEconomy, fruit: Fruit) {
    return {
        ...economy,
        trees: { ...economy.trees, [fruit]: economy.trees[fruit] + 1 },
    };
}

function countTrees({ trees }: IslandEconomy) {
    return fruitKinds.reduce((count, fruit) => count + trees[fruit], 0);
}

const westPress: TapTarget = { kind: TapKind.Press, index: 0 };

/** The upgrades bought for every press, whose card a press's bubble
 *  holds, and the west press's for the next move. A new press is no
 *  press's upgrade: its For sale sign sells it. */
export const pressWideUpgrades: readonly IslandUpgrade[] = [
    IslandUpgrade.FasterHandle,
    IslandUpgrade.BetterGearing,
    IslandUpgrade.LimeLabels,
    IslandUpgrade.OrangeLabels,
    IslandUpgrade.MangoLabels,
    IslandUpgrade.PremiumBottles,
];

function findTreeItem(fruit: Fruit) {
    return shopItems[ShopTab.Orchard].find(
        (item) => item.kind === ShopItemKind.Tree && item.fruit === fruit,
    );
}

const presserItem = shopItems[ShopTab.Helpers].find(
    (item) =>
        item.kind === ShopItemKind.Helper && item.job === HelperJob.Presser,
);

const workerItem = shopItems[ShopTab.Helpers].find(
    (item) => item.kind === ShopItemKind.Worker,
);

const batchPrepItem = shopItems[ShopTab.Helpers].find(
    (item) =>
        item.kind === ShopItemKind.Training &&
        item.training === HelperTraining.BatchPrep,
);

/** The fruit a plot for sale grows once bought. */
function readPlotFruit(upgrade: IslandUpgrade): Fruit | undefined {
    for (const [zone, purchase] of plotPurchases)
        if (purchase === upgrade)
            return sockets.find((socket) => socket.plot === zone)?.fruit;
    return undefined;
}

function findSaleTarget(upgrade: IslandUpgrade): TapTarget {
    return {
        kind: TapKind.Sale,
        index: saleSites.findIndex((site) => site.purchase === upgrade),
    };
}

/** A purchase the ranking weighs, and the island it leaves. */
interface Candidate {
    item: ShopItem;
    price: number;
    /** The island with the purchase bought. */
    apply: (economy: IslandEconomy) => IslandEconomy;
    target: MoveTarget;
    /** Coins it needs past its price before it earns: a plot's first
     *  tree. */
    extra: number;
}

/** Every purchase the ranking weighs, whether or not it adds coins a
 *  minute on its own. */
function listCandidates(economy: IslandEconomy): Candidate[] {
    const treePrice = calculateTreePrice(countTrees(economy));
    const candidates: Candidate[] = [];
    function add(
        item: ShopItem | undefined,
        price: number,
        apply: Candidate["apply"],
        target: MoveTarget,
        extra = 0,
    ) {
        if (item) candidates.push({ item, price, apply, target, extra });
    }
    for (const fruit of fruitKinds) {
        const socket = economy.emptySockets[fruit];
        if (socket === null || !isFruitOpen(economy.juicery, fruit)) continue;
        add(findTreeItem(fruit), treePrice, (from) => withTree(from, fruit), {
            kind: TapKind.Socket,
            index: socket,
        });
    }
    for (const upgrade of plotPurchases.values()) {
        const fruit = readPlotFruit(upgrade);
        if (!fruit || !isUpgradeOffered(economy.juicery, upgrade)) continue;
        add(
            findUpgradeCard(upgrade)?.item,
            islandUpgrades[upgrade].price,
            (from) => withTree(withUpgrade(from, upgrade), fruit),
            findSaleTarget(upgrade),
            treePrice,
        );
    }
    for (const upgrade of pressPurchases)
        if (isUpgradeOffered(economy.juicery, upgrade))
            add(
                findUpgradeCard(upgrade)?.item,
                islandUpgrades[upgrade].price,
                (from) => withUpgrade(from, upgrade),
                findSaleTarget(upgrade),
            );
    for (const upgrade of pressWideUpgrades)
        if (isUpgradeOffered(economy.juicery, upgrade))
            add(
                findUpgradeCard(upgrade)?.item,
                islandUpgrades[upgrade].price,
                (from) => withUpgrade(from, upgrade),
                westPress,
            );
    const { helpers } = economy;
    if (!isFeatureOpen(economy.juicery, IslandFeature.Workers))
        return candidates;
    if (helpers.pressers < countOpenPresses(economy.juicery))
        add(
            presserItem,
            calculateHirePrice(HelperJob.Presser, helpers.pressers),
            (from) => ({
                ...from,
                helpers: {
                    ...from.helpers,
                    pressers: from.helpers.pressers + 1,
                },
            }),
            ShopTab.Helpers,
        );
    if (helpers.pressers > 0 && helpers.presserTraining === HelperTraining.None)
        add(
            batchPrepItem,
            trainingPrices[HelperJob.Presser],
            (from) => ({
                ...from,
                helpers: {
                    ...from.helpers,
                    presserTraining: HelperTraining.BatchPrep,
                },
            }),
            ShopTab.Helpers,
        );
    return candidates;
}

/** The rate a purchase raises: the presses' as `IncomeLimit.Press`, the
 *  trees' as `IncomeLimit.Trees`, or null for neither, such as labels. */
function readRaisedStage(before: IslandEconomy, after: IslandEconomy) {
    if (calculatePressRate(after) > calculatePressRate(before))
        return IncomeLimit.Press;
    if (calculateGrownTotal(after) > calculateGrownTotal(before))
        return IncomeLimit.Trees;
    return null;
}

/** Every move that would add coins a minute, each pair of purchases that
 *  adds more together than apart, and the first worker, unranked. */
export function listMoves(economy: IslandEconomy): Move[] {
    const income = calculateIncome(economy);
    const candidates = listCandidates(economy);
    const gains = candidates.map(
        ({ apply }) => calculateIncome(apply(economy)) - income,
    );
    const moves: Move[] = [];
    candidates.forEach(({ item, price, target, extra }, index) => {
        const gain = gains[index];
        if (gain > 0)
            moves.push({
                item,
                price,
                gain,
                paybackMinutes: (price + extra) / gain,
                target,
                pairedWith: null,
                planPrice: price + extra,
            });
    });
    //  A pair joins a purchase that grows fruit with one that presses
    //  faster, where the trees fill the presses exactly and neither adds
    //  anything alone. Where one does, it is the move on its own, so the
    //  button never leads the player into trees that wait for a press it
    //  never names. Labels raise a bottle's price but neither rate.
    const stages = candidates.map(({ apply }) =>
        readRaisedStage(economy, apply(economy)),
    );
    for (let first = 0; first < candidates.length; first++)
        for (let second = first + 1; second < candidates.length; second++) {
            if (!stages[first] || !stages[second]) continue;
            if (stages[first] === stages[second]) continue;
            if (gains[first] > rateTolerance || gains[second] > rateTolerance)
                continue;
            const one = candidates[first];
            const other = candidates[second];
            const gain =
                calculateIncome(other.apply(one.apply(economy))) - income;
            if (gain <= gains[first] + gains[second] + rateTolerance) continue;
            const [lead, partner] =
                one.price <= other.price ? [one, other] : [other, one];
            const planPrice = one.price + one.extra + other.price + other.extra;
            moves.push({
                item: lead.item,
                price: lead.price,
                gain,
                paybackMinutes: planPrice / gain,
                target: lead.target,
                pairedWith: partner.item,
                planPrice,
            });
        }
    const { helpers } = economy;
    if (!isFeatureOpen(economy.juicery, IslandFeature.Workers)) return moves;
    //  The first worker saves taps and adds no coins a minute, so it is
    //  ranked ahead of every move once the players have closed the loop
    //  by hand and the treasury can pay. Short of its price it is no
    //  move, so the button never asks the player to save up for it.
    //  ponytail: the first worker alone; the later ones join with the
    //  pickers once the rate models who carries.
    const workerPrice = readWorkerPrice(0);
    if (
        workerItem &&
        helpers.workers === 0 &&
        economy.coins >= workerPrice &&
        isChoreTaught(helpers, OrderKind.Pick) &&
        isChoreTaught(helpers, OrderKind.Carry)
    )
        moves.push({
            item: workerItem,
            price: workerPrice,
            gain: 0,
            paybackMinutes: 0,
            target: ShopTab.Helpers,
            pairedWith: null,
            planPrice: workerPrice,
        });
    return moves;
}

/** The move the button names: the affordable move that pays back
 *  soonest, or, when none is affordable, the one the treasury is nearest,
 *  and then the soonest. While the level's goal is open, a move whose
 *  plan stands more than `farMinutes` of income away is passed over,
 *  and with none left the goal stands in. Null when no purchase would
 *  earn more and no goal is open. */
export function chooseBestMove(economy: IslandEconomy): BestMove | null {
    const progress = readGoalProgress(economy.juicery);
    if (progress && progress.done >= progress.count)
        return readLevelMove(economy, null);
    //  With no income yet, no move is minutes away, so every move stands.
    const income = calculateIncome(economy);
    const isFar = (move: Move) =>
        progress !== null &&
        income > 0 &&
        move.planPrice - economy.coins > farMinutes * income;
    let best: (Move & { missing: number }) | null = null;
    for (const move of listMoves(economy)) {
        if (isFar(move)) continue;
        const missing = Math.max(0, move.price - economy.coins);
        if (
            !best ||
            missing < best.missing ||
            (missing === best.missing &&
                move.paybackMinutes < best.paybackMinutes)
        )
            best = { ...move, missing };
    }
    if (progress && !best) return readLevelMove(economy, progress);
    return best && { ...best, goal: null, limit: readIncomeLimit(economy) };
}

const levelItem = shopItems[ShopTab.Island].find(
    (item): item is LevelShopItem => item.kind === ShopItemKind.IslandLevel,
);

/** "Upgrade island" as the move, bought at the station whose goal it
 *  counts, as `levelGoalStations` names it. Ahead of every other once
 *  its goal is met, even short of its price, since the level is what the
 *  island plays toward; with `goal`, the goal still to play toward. Null
 *  at the top level. */
function readLevelMove(
    economy: IslandEconomy,
    goal: GoalProgress | null,
): BestMove | null {
    const level = readIslandLevel(economy.juicery);
    const next = findNextLevel(level);
    if (!next?.goal || !levelItem) return null;
    return {
        item: readLevelItem(levelItem, level),
        price: next.price,
        gain: 0,
        paybackMinutes: 0,
        target: { kind: levelGoalStations[next.goal.kind], index: 0 },
        pairedWith: null,
        planPrice: next.price,
        missing: Math.max(0, next.price - economy.coins),
        goal,
        limit: null,
    };
}

const socketQuery = createQuery(SocketTrait);

/** The island as the ranking reads it. */
export function readEconomy(world: World): IslandEconomy {
    const trees: Record<Fruit, number> = {
        [PlotCrop.Lime]: 0,
        [PlotCrop.Orange]: 0,
        [PlotCrop.Mango]: 0,
    };
    readEach(world, socketQuery, ([socket]) => {
        if (socket.planted) trees[sockets[socket.socket].fruit]++;
    });
    //  Each fruit's next tree goes nearest the plots' middle, as the
    //  opening guide's first step and the shop's do.
    const findEmpty = (fruit: Fruit) =>
        findNearestEmptySocket(world, { from: plotsMiddle, fruit });
    const emptySockets: Record<Fruit, number | null> = {
        [PlotCrop.Lime]: findEmpty(PlotCrop.Lime),
        [PlotCrop.Orange]: findEmpty(PlotCrop.Orange),
        [PlotCrop.Mango]: findEmpty(PlotCrop.Mango),
    };
    return {
        coins: readCoins(world) ?? 0,
        juicery: readJuicery(world) ?? JuiceryTrait.schema,
        helpers: readHelpers(world) ?? HelpersTrait.schema,
        trees,
        emptySockets,
    };
}

/** The move for `player`, or null for none, as on an island whose
 *  treasury the player may not spend. */
export function findBestMove(world: World, player: Entity) {
    const self = findSeated(world, player);
    if (!self || !isTreasuryOpenTo(world, self)) return null;
    return chooseBestMove(readEconomy(world));
}

/** The move for the page's own player, or null for none, and none while
 *  a tutorial teaches, which shows its own step. */
export function useBestMove() {
    const player = usePlayer();
    const isTeaching = useActiveTutorial() !== null;
    const move = useWorldRead((world) =>
        player ? findBestMove(world, player) : null,
    );
    return isTeaching ? null : move;
}
