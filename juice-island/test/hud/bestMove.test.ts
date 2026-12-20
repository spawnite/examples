import { WorldStanding } from "@spawnite/engine/core";
import { LevelGoal, topLevel } from "../../src/land/levels";
import { setWorldStanding } from "@spawnite/engine/testing";
import { expect, it } from "vitest";
import { findNearestEmptySocket } from "../../src/juice/chain";
import { IslandUpgrade } from "../../src/juice/recipes";
import { JuiceryTrait, type Juicery } from "../../src/juice/upgrades";
import {
    HelpersTrait,
    OrderKind,
    readChoreBit,
    type Helpers,
} from "../../src/workers/helpers";
import {
    calculateIncome,
    chooseBestMove,
    findBestMove,
    IncomeLimit,
    listMoves,
    readIncomeLimit,
    type IslandEconomy,
    type MoveTarget,
} from "../../src/hud/bestMove";
import { ShopItemKind, ShopTab } from "../../src/hud/shopCatalog";
import { plotsMiddle } from "../../src/land/layout";
import { PlotCrop } from "../../src/land/layout";
import { saleSites } from "../../src/land/forSale";
import {
    levelGoalStations,
    readTapSpot,
    TapKind,
} from "../../src/controls/tap";
import { join, openBareIslandAt } from "../island";

//  The one move the HUD's button names: among the purchases the island
//  can afford, the one whose added coins a minute pay its price back
//  soonest, read from the game's own fruit, press and price tables.

interface EconomyOptions {
    coins: number;
    trees?: Partial<IslandEconomy["trees"]>;
    juicery?: Partial<Juicery>;
    helpers?: Partial<Helpers>;
    emptySockets?: Partial<IslandEconomy["emptySockets"]>;
}

function createEconomy(options: EconomyOptions): IslandEconomy {
    return {
        coins: options.coins,
        trees: { lime: 0, orange: 0, mango: 0, ...options.trees },
        //  At level 3, which sells every move these tests rank; the
        //  levels' own moves are tested with a level of their own.
        juicery: {
            ...JuiceryTrait.schema,
            level: topLevel,
            ...options.juicery,
        },
        helpers: { ...HelpersTrait.schema, ...options.helpers },
        emptySockets: {
            lime: 3,
            orange: null,
            mango: null,
            ...options.emptySockets,
        },
    };
}

function readUpgrade(economy: IslandEconomy) {
    const item = chooseBestMove(economy)?.item;
    return item?.kind === ShopItemKind.IslandUpgrade
        ? item.upgrade
        : item?.kind;
}

it("names the first lime tree on a fresh island, at its socket", () => {
    const move = chooseBestMove(createEconomy({ coins: 30 }));

    expect(move?.item.name).toBe("Lime tree");
    expect(move?.price).toBe(30);
    expect(move?.gain).toBe(12);
    expect(move?.missing).toBe(0);
    expect(move?.target).toEqual({ kind: TapKind.Socket, index: 3 });
});

it("reads the island's income through its presses: fruit past their bottles earns nothing", () => {
    //  One press makes four bottles a minute; three lime trees grow six
    //  limes.
    expect(
        calculateIncome(createEconomy({ coins: 0, trees: { lime: 2 } })),
    ).toBe(24);
    expect(
        calculateIncome(createEconomy({ coins: 0, trees: { lime: 3 } })),
    ).toBe(24);
});

it("plans the faster handle with a third tree over labels that pay back later", () => {
    //  Two lime trees fill the plain press, so a tree alone waits for it
    //  and the faster handle alone waits for fruit: together they add 12
    //  coins a minute for 76, where the labels add 4 for 42.
    const economy = createEconomy({ coins: 60, trees: { lime: 2 } });

    const move = chooseBestMove(economy);

    expect(readUpgrade(economy)).toBe(IslandUpgrade.FasterHandle);
    expect(move?.gain).toBe(12);
    expect(move?.pairedWith?.name).toBe("Lime tree");
    expect(move?.paybackMinutes).toBeCloseTo((36 + 40) / 12);
});

it("plans a tree with the press's gearing when each alone would add nothing, and names the cheaper first", () => {
    //  Three lime trees grow six limes a minute, all the faster handle's
    //  press takes: a fourth tree waits for the press and better gearing
    //  waits for fruit, so the button falls back on neither.
    const economy = createEconomy({
        coins: 40,
        trees: { lime: 3 },
        juicery: { level: 2, fasterHandle: true, limeLabels: true },
    });

    const move = chooseBestMove(economy);

    expect(move?.item.name).toBe("Lime tree");
    expect(move?.missing).toBe(6);
    expect(move?.gain).toBe(14);
    expect(move?.pairedWith?.name).toBe("Better gearing");
    expect(move?.paybackMinutes).toBeCloseTo((46 + 120) / 14);
    expect(move?.goal).toBeNull();
});

it("names the level's goal over a move more than ten minutes of income away, and the move once it is nearer", () => {
    //  Four lime trees fill the geared press at 56 coins a minute, every
    //  lime spot planted, and premium bottles, the one move left, costs
    //  768.
    const economy = (coins: number) =>
        createEconomy({
            coins,
            trees: { lime: 4 },
            emptySockets: { lime: null },
            juicery: {
                level: 3,
                goalCount: 1,
                fasterHandle: true,
                betterGearing: true,
                limeLabels: true,
            },
        });

    const far = chooseBestMove(economy(0));
    const near = chooseBestMove(economy(300));

    expect(far?.item.kind).toBe(ShopItemKind.IslandLevel);
    expect(far?.goal).toEqual({
        kind: LevelGoal.BoatsLoaded,
        done: 1,
        count: 3,
    });
    expect(far?.target).toEqual({
        kind: levelGoalStations[LevelGoal.BoatsLoaded],
        index: 0,
    });
    expect(readUpgrade(economy(300))).toBe(IslandUpgrade.PremiumBottles);
    expect(near?.goal).toBeNull();
});

it("names the presser alone once the trees outgrow the press, never another tree to wait for it", () => {
    //  Five lime trees grow ten limes a minute for a geared press that
    //  takes eight, so a presser alone adds 14 coins a minute. A sixth
    //  tree with the presser would add 28 and pay back sooner, but the
    //  tree adds nothing until the presser comes.
    const economy = createEconomy({
        coins: 150,
        trees: { lime: 5 },
        juicery: {
            level: 3,
            fasterHandle: true,
            betterGearing: true,
            limeLabels: true,
        },
    });

    const move = chooseBestMove(economy);

    expect(move?.item.kind).toBe(ShopItemKind.Helper);
    expect(move?.pairedWith).toBeNull();
    expect(move?.limit).toBe(IncomeLimit.Press);
});

it("passes over a pair whose two prices together stand too far off, though its first step is near", () => {
    //  A fifth lime tree and a presser together add 14 coins a minute,
    //  but cost 653 at 56 coins a minute, so the goal stands in.
    const move = chooseBestMove(
        createEconomy({
            coins: 0,
            trees: { lime: 4 },
            juicery: {
                level: 3,
                fasterHandle: true,
                betterGearing: true,
                limeLabels: true,
            },
        }),
    );

    expect(move?.item.kind).toBe(ShopItemKind.IslandLevel);
});

it("reads what holds the island's income back: the press, the trees, or both at once", () => {
    const limit = (lime: number, level = topLevel) =>
        readIncomeLimit(
            createEconomy({
                coins: 0,
                trees: { lime },
                juicery: { level, fasterHandle: true },
            }),
        );

    expect(limit(4)).toBe(IncomeLimit.Press);
    expect(limit(2)).toBe(IncomeLimit.Trees);
    expect(limit(3)).toBeNull();
    //  The fruit stand buys every fruit.
    expect(limit(4, 1)).toBeNull();
    expect(
        chooseBestMove(createEconomy({ coins: 200, trees: { lime: 4 } }))
            ?.limit,
    ).toBe(IncomeLimit.Press);
});

it("names the faster handle once the trees outgrow the press", () => {
    const economy = createEconomy({ coins: 200, trees: { lime: 3 } });

    const move = chooseBestMove(economy);

    expect(readUpgrade(economy)).toBe(IslandUpgrade.FasterHandle);
    expect(move?.gain).toBe(12);
    expect(move?.target).toEqual({ kind: TapKind.Press, index: 0 });
});

it("names the nearest move and the coins it lacks when none is affordable", () => {
    const economy = createEconomy({ coins: 21, trees: { lime: 3 } });

    const move = chooseBestMove(economy);

    expect(readUpgrade(economy)).toBe(IslandUpgrade.FasterHandle);
    expect(move?.missing).toBe(15);
});

it("counts a plot's first tree in its payback once the orchard is full", () => {
    const economy = createEconomy({
        coins: 700,
        trees: { lime: 4 },
        juicery: {
            fasterHandle: true,
            betterGearing: true,
            limeLabels: true,
            secondPress: true,
        },
        emptySockets: { lime: null },
    });

    const move = chooseBestMove(economy);

    expect(readUpgrade(economy)).toBe(IslandUpgrade.OrangeOrchard);
    expect(move?.price).toBe(400);
    expect(move?.gain).toBe(18);
    expect(move?.paybackMinutes).toBeCloseTo((400 + 52) / 18);
    expectAtSign(move?.target, IslandUpgrade.OrangeOrchard);
});

it("counts a plot's first tree in how far off it stands while the level's goal is open", () => {
    //  Level 4 with its sixteen lime spots planted and one geared press:
    //  the orange orchard costs 400 and earns only once its first tree,
    //  at 281, is planted, so it stands within ten minutes of income only
    //  once 681 coins are. Short of that the presser stands nearer.
    const economy = (coins: number) =>
        createEconomy({
            coins,
            trees: { lime: 16 },
            juicery: {
                level: 4,
                fasterHandle: true,
                betterGearing: true,
                limeLabels: true,
            },
            helpers: { workers: 1 },
            emptySockets: { lime: null },
        });
    const reach = 681 - 10 * calculateIncome(economy(0));

    expect(reach).toBeGreaterThan(0);
    expect(readUpgrade(economy(reach - 1))).toBe(ShopItemKind.Helper);
    expect(readUpgrade(economy(reach))).toBe(IslandUpgrade.OrangeOrchard);
});

/** Expects `target` to be the sign that sells `upgrade`, and its tap's
 *  spot to stand at that sign rather than the site's middle. */
function expectAtSign(target: MoveTarget | undefined, upgrade: IslandUpgrade) {
    const index = saleSites.findIndex(({ purchase }) => purchase === upgrade);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(target).toEqual({ kind: TapKind.Sale, index });
    if (!target || typeof target === "string") return;
    const [x, , z] = readTapSpot(target);
    expect([x, z]).toEqual(saleSites[index].sign);
}

it("names a new press at its For sale sign, never at a press", () => {
    //  The west press's upgrades owned and its handle outgrown, so the
    //  east press pays back soonest.
    const economy = createEconomy({
        coins: 2_000,
        trees: { lime: 13 },
        juicery: {
            fasterHandle: true,
            betterGearing: true,
            limeLabels: true,
            premiumBottles: true,
        },
        emptySockets: { lime: null },
    });
    const third = createEconomy({
        ...economy,
        juicery: { ...economy.juicery, secondPress: true },
    });

    const move = chooseBestMove(economy);

    expect(readUpgrade(economy)).toBe(IslandUpgrade.SecondPress);
    expectAtSign(move?.target, IslandUpgrade.SecondPress);
    expect(readUpgrade(third)).toBe(IslandUpgrade.ThirdPress);
    expectAtSign(chooseBestMove(third)?.target, IslandUpgrade.ThirdPress);
});

it("names the mango terrace at its sign only once its sign is up", () => {
    const economy = createEconomy({
        coins: 2_000,
        trees: { lime: 4, orange: 4 },
        juicery: {
            fasterHandle: true,
            betterGearing: true,
            limeLabels: true,
            orangeLabels: true,
            premiumBottles: true,
            secondPress: true,
            thirdPress: true,
            orangeOrchard: true,
        },
        emptySockets: { lime: null, orange: null },
    });
    const findTerrace = (from: IslandEconomy) =>
        listMoves(from).find(
            ({ item }) =>
                item.kind === ShopItemKind.IslandUpgrade &&
                item.upgrade === IslandUpgrade.MangoOrchard,
        );

    const before = findTerrace(economy);
    const after = findTerrace(
        createEconomy({
            ...economy,
            juicery: { ...economy.juicery, recipeBoard: true },
        }),
    );

    expect(before).toBeUndefined();
    expectAtSign(after?.target, IslandUpgrade.MangoOrchard);
});

it("hires a presser on the shop's Helpers tab once every press is bought and still holds the island back", () => {
    //  Three presses at eight bottles a minute take 24 of 26 limes. Every
    //  plot is bought, so no new orchard pairs with the presser.
    const economy = createEconomy({
        coins: 2_000,
        trees: { lime: 13 },
        juicery: {
            fasterHandle: true,
            betterGearing: true,
            limeLabels: true,
            secondPress: true,
            thirdPress: true,
            premiumBottles: true,
            orangeOrchard: true,
            mangoOrchard: true,
            northEastLimes: true,
            eastOranges: true,
            southEastPlot: true,
        },
        emptySockets: { lime: null },
    });

    const move = chooseBestMove(economy);

    expect(move?.item.kind).toBe(ShopItemKind.Helper);
    expect(move?.price).toBe(600);
    expect(move?.gain).toBe(16);
    expect(move?.target).toBe(ShopTab.Helpers);
});

it("offers no labels for a fruit the island does not grow", () => {
    const economy = createEconomy({
        coins: 1_000,
        trees: { lime: 1 },
        juicery: { orangeOrchard: true },
        emptySockets: { orange: 40 },
    });

    const names = listMoves(economy).map((move) => move.item.name);

    expect(names).toContain("Lime labels");
    expect(names).toContain("Orange tree");
    expect(names).not.toContain("Orange labels");
});

it("names no move when nothing the island could buy would earn more", () => {
    const economy = createEconomy({
        coins: 1_000_000,
        trees: { lime: 0 },
        emptySockets: { lime: null },
        juicery: {
            orangeOrchard: true,
            mangoOrchard: true,
            northEastLimes: true,
            eastOranges: true,
            southEastPlot: true,
            recipeBoard: true,
        },
    });

    expect(chooseBestMove(economy)).toBeNull();
});

it("speeds the press its presser holds with batch prep, on the shop's Helpers tab", () => {
    //  A held press makes 16 bottles a minute and the other two 8 each,
    //  32 of 36 limes; batch prep adds four at 450, a second presser eight
    //  at 900.
    const economy = createEconomy({
        coins: 1_000,
        trees: { lime: 18 },
        emptySockets: { lime: null },
        juicery: {
            fasterHandle: true,
            betterGearing: true,
            limeLabels: true,
            premiumBottles: true,
            secondPress: true,
            thirdPress: true,
        },
        helpers: { pressers: 1 },
    });

    const move = chooseBestMove(economy);

    expect(move?.item.kind).toBe(ShopItemKind.Training);
    expect(move?.gain).toBe(32);
    expect(move?.target).toBe(ShopTab.Helpers);
});

it("reads a fresh island's lime tree at the guide's socket, for a player who spends the treasury alone", async () => {
    const { world } = await openBareIslandAt(topLevel, null, 1_000_000);
    const { player } = join(world);

    const owner = findBestMove(world, player);
    setWorldStanding(world, player, WorldStanding.Visitor);
    const visitor = findBestMove(world, player);

    expect(owner?.item.name).toBe("Lime tree");
    expect(owner?.missing).toBe(0);
    expect(owner?.target).toEqual({
        kind: TapKind.Socket,
        index: findNearestEmptySocket(world, {
            from: plotsMiddle,
            fruit: PlotCrop.Lime,
        }),
    });
    expect(visitor).toBeNull();
});

//  The first worker: offered once the players have closed the loop by
//  hand, as soon as the treasury can pay, and never before.

const loopTaught = readChoreBit(OrderKind.Pick) | readChoreBit(OrderKind.Carry);

it("offers the first worker ahead of every move once the loop was done by hand and the treasury can pay", () => {
    const move = chooseBestMove(
        createEconomy({
            coins: 150,
            trees: { lime: 2 },
            helpers: { taughtChores: loopTaught },
        }),
    );

    expect(move?.item.kind).toBe(ShopItemKind.Worker);
    expect(move?.price).toBe(150);
    expect(move?.target).toBe(ShopTab.Helpers);
});

it("names no worker the treasury cannot pay for, even when it can pay for nothing else", () => {
    //  No lime spot is left and both presses stand, so every move that
    //  earns costs more than 149 coins, and the worker is a coin away.
    const economy = (coins: number) =>
        createEconomy({
            coins,
            trees: { lime: 4 },
            juicery: {
                fasterHandle: true,
                limeLabels: true,
                secondPress: true,
            },
            helpers: { taughtChores: loopTaught },
            emptySockets: { lime: null },
        });

    const short = chooseBestMove(economy(149));
    expect(short?.item.kind).not.toBe(ShopItemKind.Worker);
    expect(short?.missing).toBeGreaterThan(0);
    expect(chooseBestMove(economy(150))?.item.kind).toBe(ShopItemKind.Worker);
});

it("offers no worker before the loop was done by hand, nor a second one", () => {
    const kinds = (helpers: Partial<Helpers>) =>
        listMoves(createEconomy({ coins: 1_000, helpers })).map(
            ({ item }) => item.kind,
        );

    expect(kinds({})).not.toContain(ShopItemKind.Worker);
    expect(kinds({ taughtChores: readChoreBit(OrderKind.Pick) })).not.toContain(
        ShopItemKind.Worker,
    );
    expect(kinds({ taughtChores: loopTaught, workers: 1 })).not.toContain(
        ShopItemKind.Worker,
    );
});
