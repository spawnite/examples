import { readChoreMarkerSpot } from "../../src/hud/ChoreMarkers";
import { addCargo, hasCargoRoom, removeCargo } from "@spawnite/engine/carrying";
import { islandLevels, topLevel } from "../../src/land/levels";
import {
    addTrait,
    findCharacter,
    findEntity,
    createQuery,
    readUnixSeconds,
    removeTrait,
    requireAuthority,
    setTrait,
    WorldStanding,
} from "@spawnite/engine/core";
import { setWorldStanding } from "@spawnite/engine/testing";
import { completeTutorial, skipTutorials } from "@spawnite/engine/tutorials";
import { expect, it } from "vitest";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { findNearestRipeTree, isSocketOpen } from "../../src/juice/chain";
import {
    findHelpers,
    findJuicery,
    findPressPart,
    findSocket,
    HandleTrait,
    PressTrait,
    readJuicery,
    SocketTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { lime, limeJuice } from "../../src/juice/cargo";
import { calculateTreePrice, JuiceryTrait } from "../../src/juice/upgrades";
import { findHopper } from "../../src/juice/hoppers";
import { findTreasury } from "../../src/juice/treasury";
import {
    addWorker,
    OrderQueueTrait,
    OrderTrait,
} from "@spawnite/engine/orders";
import {
    HelperJob,
    HelpersTrait,
    HopperSide,
    HelperTraining,
    OrderKind,
    OrderStage,
    trainingPrices,
} from "../../src/workers/helpers";
import { findBestMove } from "../../src/hud/bestMove";
import {
    findGuideStep,
    GuideAction,
    GuideStepKind,
    isGuideMarkerShown,
    type GuideStep,
} from "../../src/hud/OpeningGuide";
import { ShopItemKind } from "../../src/hud/shopCatalog";
import {
    fruitStandSpot,
    handleSpot,
    plateau,
    PlotCrop,
    plotsMiddle,
    sockets,
    spoutSpot,
    westHopperSpot,
} from "../../src/land/layout";
import { TapKind } from "../../src/controls/tap";
import {
    choreTutorials,
    levelTutorials,
    SpendStep,
    spendTutorials,
} from "../../src/controls/tutorials";
import {
    join,
    openBareIslandAt,
    spawnWorker,
    step,
    wait,
    type World,
} from "../island";

//  The step the opening guide shows, read from the island as it stands:
//  the next thing to tap, until the opening's two boats have sailed.

const start = 1_000_000;

/** Where a work step's marker stands, or undefined for any other step. */
function readMarkerSpot(step: GuideStep | null) {
    return step?.kind === GuideStepKind.Work ? step.marker.spot : undefined;
}

async function openFresh() {
    const { world } = await openBareIslandAt(topLevel, null, start);
    const { player } = join(world);
    return { world, player };
}

/** The first lime socket planted, and its first harvest grown, with the
 *  seed spent, as the opening's trees spend it. */
function plantAndGrow(world: World) {
    setTrait(requireAuthority(world), findSocket(world, 0)!, SocketTrait, {
        planted: true,
        growStartedAtSeconds: start,
    });
    setCoins(world, 0);
    wait(world, 61);
}

it("shows the plant step on a fresh island, at a lime socket", async () => {
    const { world, player } = await openFresh();

    const step = findGuideStep(world, player);

    expect(step?.action).toBe(GuideAction.Plant);
    expect(step?.line).toBe("Plant a lime tree: 30");
});

it("shows the ripe tree once one stands, and the tree growing once a worker picks it", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);

    const ripe = findGuideStep(world, player);
    const worker = spawnWorker(world, 0, [0, plateau, 0]);
    addTrait(requireAuthority(world), worker, OrderTrait, {
        kind: OrderKind.Pick,
        station: findSocket(world, 0)!,
        stage: OrderStage.Fetch,
    });
    const picking = findGuideStep(world, player);

    expect(ripe?.action).toBe(GuideAction.Pick);
    expect(ripe?.line).toBe("Pick the ripe limes");
    expect(picking?.action).toBe(GuideAction.Grow);
});

it("shows a running press's free handle, and moves on once someone holds it", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    const press = findEntity(world, createQuery(PressTrait))!;
    const index = press.get(PressTrait)!.press;
    setTrait(requireAuthority(world), press, PressTrait, {
        startedAtSeconds: start,
    });

    const free = findGuideStep(world, player);
    const worker = spawnWorker(world, 0, handleSpot(index));
    setTrait(
        requireAuthority(world),
        findPressPart(world, { part: "handle", press: index })!,
        HandleTrait,
        { holder: worker },
    );
    const held = findGuideStep(world, player);

    expect(readMarkerSpot(free)).toEqual(handleSpot(index));
    expect(free?.line).toBe("Hold the handle: 2x faster");
    expect(held?.action).not.toBe(GuideAction.Handle);
});

/** Puts `count` limes in `player`'s character's basket, or fills it. */
function carry(
    world: World,
    player: Parameters<typeof findCharacter>[1],
    count = Infinity,
) {
    const character = findCharacter(world, player)!;
    for (let added = 0; added < count && hasCargoRoom(character, 1); added++)
        addCargo(requireAuthority(world), character, [{ cargo: lime }]);
}

it("sends a player's first fruit to the press before the next ripe tree", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    carry(world, player, 2);

    const step = findGuideStep(world, player);

    expect(step?.action).toBe(GuideAction.Deposit);
    expect(step?.line).toBe("Drop 2 at the press");
});

it("keeps the first batch headed to the press when another harvest ripens", async () => {
    const { world } = await openBareIslandAt(2, null, start);
    const { player } = join(world);
    const writer = requireAuthority(world);
    const tree = findSocket(world, 0)!;
    setTrait(writer, tree, SocketTrait, { planted: true });
    addCargo(writer, tree, [{ cargo: lime }]);
    completeTutorial(writer, player, choreTutorials[OrderKind.Pick]);
    carry(world, player, 2);
    expect(findGuideStep(world, player)?.action).toBe(GuideAction.Deposit);
});

it("sends a basket with room on to the next ripe tree once the player dropped fruit off, and to the press once it is full", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    completeTutorial(
        requireAuthority(world),
        player,
        choreTutorials[OrderKind.Pick],
    );
    carry(world, player, 2);
    const room = findGuideStep(world, player);
    carry(world, player);
    const full = findGuideStep(world, player);

    expect(room?.action).toBe(GuideAction.Pick);
    expect(full?.action).toBe(GuideAction.Deposit);
    expect(full?.line).toBe("Full: drop 12 at the press");
    expect(readMarkerSpot(full)).toEqual(westHopperSpot(0));
});

it("sends a basket to the press once no tree is ripe, before the tree growing", async () => {
    const { world, player } = await openFresh();
    plantGrowing(world);
    carry(world, player, 2);

    const step = findGuideStep(world, player);

    expect(step?.action).toBe(GuideAction.Deposit);
    expect(step?.line).toBe("Drop 2 at the press");
});

it("sends the basket to the fruit stand on a level 1 island", async () => {
    const { world } = await openBareIslandAt(1, null, start);
    const { player } = join(world);
    plantGrowing(world);
    carry(world, player, 3);

    const step = findGuideStep(world, player);

    expect(step?.line).toBe("Sell 3 at the stand");
    expect(readMarkerSpot(step)).toEqual(fruitStandSpot);
});

it("keeps a full basket a step after the opening's boats have sailed", async () => {
    const { world, player } = await openFresh();
    plantGrowing(world);
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
    });
    setCoins(world, 0);
    completeTutorial(
        requireAuthority(world),
        player,
        choreTutorials[OrderKind.Pick],
    );
    carry(world, player, 2);
    const some = findGuideStep(world, player);
    carry(world, player);

    expect(some).toBeNull();
    expect(findGuideStep(world, player)?.action).toBe(GuideAction.Deposit);
});

it("shows a press's bottles until the boat moors, then the boat with its order", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        [{ cargo: limeJuice }],
    );

    const sell = findGuideStep(world, player);
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        asks: [4],
        loaded: [1],
    });
    const load = findGuideStep(world, player);

    expect(sell?.action).toBe(GuideAction.Take);
    expect(readMarkerSpot(sell)).toEqual(spoutSpot(0));
    expect(load?.action).toBe(GuideAction.Load);
    expect(load?.line).toBe("Load the boat: 1 of 4");
});

it("still guides after the first boat sails, and stops once the second has", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    const boat = findBoat(world)!;

    setTrait(requireAuthority(world), boat, BoatTrait, { sailed: 1 });
    const afterFirst = findGuideStep(world, player);
    setTrait(requireAuthority(world), boat, BoatTrait, { sailed: 2 });
    const afterSecond = findGuideStep(world, player);

    expect(afterFirst?.action).toBe(GuideAction.Pick);
    expect(afterSecond).toBeNull();
});

it("keeps the boat to load after the opening while the level's goal counts boats", async () => {
    const { world } = await openBareIslandAt(3, null, start);
    const { player } = join(world);
    plantAndGrow(world);
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        [{ cargo: limeJuice }],
    );
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
        state: BoatState.Moored,
        asks: [4],
        loaded: [1],
    });

    const boats = findGuideStep(world, player);
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        level: 4,
        goalCount: 0,
    });
    const trips = findGuideStep(world, player);

    expect(boats?.action).toBe(GuideAction.Load);
    expect(boats?.line).toBe("Load the boat: 1 of 4");
    expect(trips).toBeNull();
});

//  The spend steps: the line under the next move's button the first time
//  the treasury can pay for a tree, a press upgrade or a hire.

function setCoins(world: World, coins: number) {
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins,
    });
}

/** The first lime socket planted, its harvest still growing. */
function plantGrowing(world: World) {
    setTrait(requireAuthority(world), findSocket(world, 0)!, SocketTrait, {
        planted: true,
        growStartedAtSeconds: readUnixSeconds(world),
    });
    step(world);
}

/** Every socket of `crop` the island has open planted and growing, so
 *  none of its plots is empty. */
function plantEvery(world: World, crop: PlotCrop) {
    const juicery = readJuicery(world);
    sockets.forEach(({ fruit }, socket) => {
        if (fruit === crop && isSocketOpen(juicery, socket))
            setTrait(
                requireAuthority(world),
                findSocket(world, socket)!,
                SocketTrait,
                { planted: true, growStartedAtSeconds: readUnixSeconds(world) },
            );
    });
    step(world);
}

it("points at an empty lime plot once the treasury pays for another tree, and goes once it cannot", async () => {
    const { world, player } = await openFresh();
    plantGrowing(world);

    setCoins(world, calculateTreePrice(1));
    const spend = findGuideStep(world, player);
    setCoins(world, calculateTreePrice(1) - 1);
    const short = findGuideStep(world, player);

    expect(spend?.action).toBe(GuideAction.PlantMore);
    expect(spend?.line).toBe("Plant at the lime plot");
    expect(short?.action).toBe(GuideAction.Grow);
});

it("shows each spend step once: a player who saw it is not shown it again", async () => {
    const { world, player } = await openFresh();
    plantGrowing(world);
    setCoins(world, calculateTreePrice(1));

    completeTutorial(
        requireAuthority(world),
        player,
        spendTutorials[SpendStep.Tree],
    );

    expect(findGuideStep(world, player)?.action).toBe(GuideAction.Grow);
});

it("shows each level's upgrade at its own station, though the player saw an earlier level's", async () => {
    const { world } = await openBareIslandAt(3, null, start);
    const { player } = join(world);
    plantGrowing(world);
    completeTutorial(
        requireAuthority(world),
        player,
        spendTutorials[SpendStep.Level],
    );
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        goalCount: islandLevels[3].goal!.count,
    });
    setCoins(world, islandLevels[3].price);

    const boat = findGuideStep(world, player);
    completeTutorial(requireAuthority(world), player, levelTutorials.get(4)!);
    const seen = findGuideStep(world, player);

    expect(boat).toMatchObject({
        action: GuideAction.UpgradeIsland,
        line: "Upgrade at the boat",
        tutorial: levelTutorials.get(4),
    });
    expect(seen?.action).not.toBe(GuideAction.UpgradeIsland);
});

it("points at the press's next upgrade once no lime plot is empty and the treasury pays for it", async () => {
    const { world, player } = await openFresh();
    plantEvery(world, PlotCrop.Lime);

    setCoins(world, 40);
    const upgrade = findGuideStep(world, player);
    setCoins(world, 35);
    const short = findGuideStep(world, player);
    //  Bought with coins to spare: the next upgrade is in reach, and the
    //  step names it, a new offer the page treats as the old one's end.
    setCoins(world, 80);
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        fasterHandle: true,
    });
    const bought = findGuideStep(world, player);

    expect(upgrade?.action).toBe(GuideAction.Upgrade);
    expect(upgrade?.line).toBe("Buy at the press");
    expect(short?.action).toBe(GuideAction.Grow);
    expect(bought?.line).toBe("Buy at the press");
    expect(bought?.kind === GuideStepKind.Spend && bought.offer).not.toBe(
        upgrade?.kind === GuideStepKind.Spend && upgrade.offer,
    );
});

it("points at the For sale sign, never the press, once the next move is a press's site", async () => {
    const { world, player } = await openFresh();
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        fasterHandle: true,
        betterGearing: true,
        limeLabels: true,
        premiumBottles: true,
    });
    plantEvery(world, PlotCrop.Lime);
    setCoins(world, 2_000);
    //  A press upgrade's step, seen, is another step's record.
    completeTutorial(
        requireAuthority(world),
        player,
        spendTutorials[SpendStep.Upgrade],
    );

    const site = findGuideStep(world, player);

    expect(findBestMove(world, player)?.item.name).toBe("Second press");
    expect(site?.action).toBe(GuideAction.BuySite);
    expect(site?.line).toBe("Buy at the For sale sign");
});

it("points at the For sale sign once the next move is a plot", async () => {
    const { world, player } = await openFresh();
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        fasterHandle: true,
        betterGearing: true,
        limeLabels: true,
        premiumBottles: true,
        secondPress: true,
        thirdPress: true,
    });
    plantEvery(world, PlotCrop.Lime);
    setCoins(world, 400);

    const plot = findGuideStep(world, player);

    expect(findBestMove(world, player)?.item.name).toBe("Orange orchard");
    expect(plot?.action).toBe(GuideAction.BuySite);
    expect(plot?.line).toBe("Buy at the For sale sign");
});

it("points at the shop for a hire once every press upgrade is owned, and at the next For sale sign once every hire the next move ranks is bought", async () => {
    const { world, player } = await openFresh();
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        fasterHandle: true,
        betterGearing: true,
        limeLabels: true,
        premiumBottles: true,
        secondPress: true,
        thirdPress: true,
    });
    plantEvery(world, PlotCrop.Lime);
    setCoins(world, 2_000);

    const hire = findGuideStep(world, player);
    setTrait(requireAuthority(world), findHelpers(world)!, HelpersTrait, {
        pressers: 3,
        presserTraining: HelperTraining.BatchPrep,
    });
    const hired = findGuideStep(world, player);

    expect(hire?.action).toBe(GuideAction.Hire);
    expect(hire?.line).toBe("Hire Presser in the shop");
    expect(hire?.kind).toBe(GuideStepKind.Spend);
    //  A hire stands in the shop: the guide stands no marker for it.
    expect(isGuideMarkerShown(findBestMove(world, player), hire)).toBe(false);
    expect(hired?.action).toBe(GuideAction.BuySite);
    expect(hired?.line).toBe("Buy at the For sale sign");
});

it("puts a step of work that waits before a spend step", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    setCoins(world, calculateTreePrice(1));

    const ripe = findGuideStep(world, player);
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 0 })!,
        [{ cargo: limeJuice }],
    );
    const bottles = findGuideStep(world, player);

    expect(ripe?.action).toBe(GuideAction.Pick);
    expect(bottles?.action).toBe(GuideAction.Take);
});

it("keeps the hire step for a hire: Batch prep, the next move, takes none", async () => {
    const { world, player } = await openFresh();
    //  Every plot and press bought and planted, and every press held, so
    //  Batch prep is the one move the treasury can pay for.
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        fasterHandle: true,
        betterGearing: true,
        limeLabels: true,
        orangeLabels: true,
        mangoLabels: true,
        premiumBottles: true,
        secondPress: true,
        thirdPress: true,
        orangeOrchard: true,
        mangoOrchard: true,
        northEastLimes: true,
        eastOranges: true,
        southEastPlot: true,
    });
    setTrait(requireAuthority(world), findHelpers(world)!, HelpersTrait, {
        pressers: 3,
    });
    for (const crop of [PlotCrop.Lime, PlotCrop.Orange, PlotCrop.Mango])
        plantEvery(world, crop);
    setCoins(world, trainingPrices[HelperJob.Presser]);

    const move = findBestMove(world, player);

    expect(move?.item.kind).toBe(ShopItemKind.Training);
    expect(findGuideStep(world, player)?.action).toBe(GuideAction.Grow);
});

it("passes over a ripe tree a worker picks for the next ripe one", async () => {
    const { world, player } = await openFresh();
    plantEvery(world, PlotCrop.Lime);
    wait(world, 61);
    const nearest = findNearestRipeTree(world, { from: plotsMiddle })!;
    const worker = spawnWorker(world, 0, [0, plateau, 0]);
    addTrait(requireAuthority(world), worker, OrderTrait, {
        kind: OrderKind.Pick,
        station: findSocket(world, nearest)!,
        stage: OrderStage.Fetch,
    });

    const step = findGuideStep(world, player);

    expect(step?.action).toBe(GuideAction.Pick);
    expect(step?.kind === GuideStepKind.Work && step.marker.target).not.toEqual(
        { kind: TapKind.Socket, index: nearest },
    );
});

it("stands waiting work before an affordable move only while a spend step waits behind it", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    setCoins(world, calculateTreePrice(1));

    const before = findGuideStep(world, player);
    completeTutorial(
        requireAuthority(world),
        player,
        spendTutorials[SpendStep.Tree],
    );
    const after = findGuideStep(world, player);
    const move = findBestMove(world, player);

    expect(isGuideMarkerShown(move, before)).toBe(true);
    expect(after?.action).toBe(GuideAction.Pick);
    expect(isGuideMarkerShown(move, after)).toBe(false);
});

it("shows a full basket's drop-off beside an affordable move", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    setCoins(world, calculateTreePrice(1));
    for (const tutorial of [
        choreTutorials[OrderKind.Pick],
        spendTutorials[SpendStep.Tree],
    ])
        completeTutorial(requireAuthority(world), player, tutorial);
    carry(world, player, 2);
    const room = findGuideStep(world, player);
    carry(world, player);
    const full = findGuideStep(world, player);
    const move = findBestMove(world, player);

    expect(isGuideMarkerShown(move, room)).toBe(false);
    expect(full?.action).toBe(GuideAction.Deposit);
    expect(isGuideMarkerShown(move, full)).toBe(true);
});

it("passes over a ripe tree whose fruit no hopper can take", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    setCoins(world, calculateTreePrice(1));
    const before = findGuideStep(world, player);

    for (const side of [HopperSide.West, HopperSide.East]) {
        const hopper = findHopper(world, { press: 0, side });
        while (hopper && hasCargoRoom(hopper, 1))
            addCargo(requireAuthority(world), hopper, [{ cargo: lime }]);
    }

    expect(before?.action).toBe(GuideAction.Pick);
    expect(findGuideStep(world, player)?.action).toBe(GuideAction.PlantMore);
});

it("shows a player who skipped the tutorials no spend step", async () => {
    const { world, player } = await openFresh();
    plantGrowing(world);
    setCoins(world, calculateTreePrice(1));

    skipTutorials(requireAuthority(world), player);

    expect(findGuideStep(world, player)?.action).toBe(GuideAction.Grow);
});

it("shows a spend step after the opening's boats have sailed, and no other step", async () => {
    const { world, player } = await openFresh();
    plantGrowing(world);
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
    });

    setCoins(world, calculateTreePrice(1));
    const spend = findGuideStep(world, player);
    setCoins(world, 0);
    const short = findGuideStep(world, player);

    expect(spend?.action).toBe(GuideAction.PlantMore);
    expect(short).toBeNull();
});

it("shows a visitor who may not spend the treasury no spend step", async () => {
    const { world, player } = await openFresh();
    plantGrowing(world);
    setCoins(world, 2_000);

    setWorldStanding(world, player, WorldStanding.Visitor);

    expect(findGuideStep(world, player)).toBeNull();
});

it("names the one purchase the next move names when two are affordable at once", async () => {
    const { world, player } = await openFresh();
    plantGrowing(world);
    //  Another tree and Lime labels both in reach, the tree paying back
    //  sooner.
    setCoins(world, 2_000);

    const move = findBestMove(world, player);
    const guide = findGuideStep(world, player);

    expect(move?.item.kind).toBe(ShopItemKind.Tree);
    expect(guide?.action).toBe(GuideAction.PlantMore);
});

it("waits for a held handle to free the press before suggesting a sale", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    const authority = requireAuthority(world);
    addCargo(authority, findPressPart(world, { part: "spout", press: 0 })!, [
        { cargo: limeJuice },
    ]);
    const worker = spawnWorker(world, 0, handleSpot(0));
    addTrait(authority, worker, OrderTrait, {
        kind: OrderKind.Hold,
        station: findPressPart(world, { part: "handle", press: 0 })!,
        stage: OrderStage.Fetch,
    });
    expect(findGuideStep(world, player)?.action).not.toBe(GuideAction.Take);
});

it("marks the handle and finished bottles on their own sides of the press", () => {
    expect(readChoreMarkerSpot(OrderKind.Hold, 0)).toEqual(handleSpot(0));
    expect(readChoreMarkerSpot(OrderKind.Carry, 0)).toEqual(spoutSpot(0));
});

it("does not suggest tapping a press whose sale is already in the player's queue", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    const authority = requireAuthority(world);
    const station = findPressPart(world, { part: "spout", press: 0 })!;
    addCargo(authority, station, [{ cargo: limeJuice }]);
    expect(findGuideStep(world, player)?.action).toBe(GuideAction.Take);
    addTrait(authority, player, OrderQueueTrait, {
        orders: [{ kind: OrderKind.Carry, station, hasStation: true, id: 1 }],
    });
    expect(findGuideStep(world, player)?.action).not.toBe(GuideAction.Take);
});

it("offers the boat again after a queued load is cancelled or an idle islander drops fruit", async () => {
    const { world, player } = await openFresh();
    plantAndGrow(world);
    const authority = requireAuthority(world);
    const own = findCharacter(world, player)!;
    addWorker(authority, own);
    completeTutorial(authority, player, choreTutorials[OrderKind.Pick]);
    const station = findPressPart(world, { part: "spout", press: 0 })!;
    addCargo(authority, station, [{ cargo: limeJuice }]);
    setTrait(authority, findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        asks: [4],
        loaded: [0],
    });
    const next = () => findGuideStep(world, player)?.action;
    expect(next()).toBe(GuideAction.Load);
    addTrait(authority, player, OrderQueueTrait, {
        orders: [{ kind: OrderKind.Load, station, hasStation: true, id: 1 }],
    });
    expect(next()).not.toBe(GuideAction.Load);
    removeTrait(authority, player, OrderQueueTrait);
    expect(next()).toBe(GuideAction.Load);
    carry(world, player, 1);
    expect(next()).not.toBe(GuideAction.Load);
    removeCargo(authority, own, { count: 1 });
    expect(next()).toBe(GuideAction.Load);
    carry(world, player, 1);
    spawnWorker(world, 0, handleSpot(0));
    expect(next()).toBe(GuideAction.Load);
});
