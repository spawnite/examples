// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    addTrait,
    readGameSeconds,
    requireAuthority,
    setTrait,
    stepSeconds,
    WalletTrait,
    type Entity,
} from "@spawnite/engine/core";
import { removeItem } from "@spawnite/engine/inventory";
import {
    DebrisKind,
    DebrisTrait,
    GatherableKind,
    GatherableTrait,
    RequestBoardTrait,
} from "../../src/kits/diorama-village";
import {
    findGuideWaypoint,
    findMarkedTarget,
    GuideReveal,
    GuideStep,
    GuideTrait,
    guideSteps,
    isMilestone,
    isRevealed,
    readLedStep,
} from "../../src/farm/guide";
import { coinsNeed } from "../../src/farm/guide/buildCosts";
import { FarmMap, RoadTrait } from "../../src/farm/maps";
import { jobRules } from "../../src/farm/farmJob";
import { JobTrait, VillagerJobTrait } from "../../src/farm/jobs";
import { FarmItem } from "../../src/farm/items";
import { StallTrait, WateredTrait } from "../../src/farm/plot";
import { bakery, mill } from "../../src/farm/workshops";
import {
    counterSidePosition,
    millSidePosition,
    plotSidePosition,
    spawnPosition,
} from "../../src/scenes/Farm";
import {
    findBoard,
    findNearest,
    findWorkshop,
    give,
    it,
    openFarm,
    openMeadow,
    openSavedFarm,
    standWorkshopBuilt,
    press,
    readRecord,
    ripen,
    sow,
    standAt,
    type Farmyard,
    passFirstSale,
} from "./farmyard";
import { readStep, readTarget, settle, writePlot, pinBoard } from "./guideYard";

/** Ripens, harvests and sells the home plot: the first loop closed. */
async function closeFirstLoop(yard: Farmyard) {
    await ripen(yard);
    await sow(yard);
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
    await settle(yard);
}

/** Whether `entity` gives wood: a stump standing in a patch, or an oak. */
const isWoodSource = (entity: Entity | undefined) =>
    entity?.get(DebrisTrait)?.kind === DebrisKind.Stump ||
    entity?.get(GatherableTrait)?.kind === GatherableKind.Tree;

it("marks the home plot to sow on a fresh farm, and reveals nothing else", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    expect(readStep(yard)).toBe(GuideStep.Sow);
    expect(readTarget(yard)).toBe(yard.plot);
    for (const reveal of Object.values(GuideReveal))
        expect(isRevealed(yard.farm.world, reveal)).toBe(false);
}, 60_000);

it("keeps the plot marked while it grows once it is sown", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await sow(yard);
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.Grow);
    expect(readTarget(yard)).toBe(yard.plot);
}, 60_000);

it("marks the stall once the first harvest is in the bag", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await ripen(yard);
    await sow(yard);
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.Sell);
    expect(readTarget(yard)?.has(StallTrait)).toBe(true);
    expect(isRevealed(yard.farm.world, GuideReveal.Board)).toBe(false);
}, 60_000);

it("marks the nearest stone or wood and shows the board once the first sale pays", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await closeFirstLoop(yard);

    expect(readStep(yard)).toBe(GuideStep.Gather);
    const target = readTarget(yard);
    expect(target?.has(DebrisTrait) || target?.has(GatherableTrait)).toBe(true);
    expect(isRevealed(yard.farm.world, GuideReveal.Board)).toBe(true);
    expect(isRevealed(yard.farm.world, GuideReveal.MillGhost)).toBe(false);
}, 60_000);

it("keeps the plot marked when wood comes before the first sale", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    give(yard, { [FarmItem.Wood]: 2, [FarmItem.Stone]: 1 });
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.Sow);
}, 60_000);

it("shows the mill's ghost once the player holds wood and stone, and points at wood while the mill still lacks it", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await passFirstSale(yard);

    give(yard, { [FarmItem.Stone]: mill.cost.items[FarmItem.Stone] });
    await settle(yard);

    //  The gathering goal asks for both, and leads to the wood it lacks.
    expect(readStep(yard)).toBe(GuideStep.Gather);
    expect(isWoodSource(readTarget(yard))).toBe(true);
    expect(isRevealed(yard.farm.world, GuideReveal.MillGhost)).toBe(false);

    give(yard, { [FarmItem.Wood]: 1 });
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.BuildMill);
    expect(isWoodSource(readTarget(yard))).toBe(true);
    expect(findGuideWaypoint(yard.farm.world)?.need).toBe(FarmItem.Wood);
    expect(isRevealed(yard.farm.world, GuideReveal.MillGhost)).toBe(true);
    expect(isRevealed(yard.farm.world, GuideReveal.BakeryGhost)).toBe(false);
}, 60_000);

it("leads the sale's step to the plot, not the stall, while the bag holds only the mill's first grind", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, GuideTrait, {
        step: GuideStep.Sell,
    });
    give(yard, { [FarmItem.Wheat]: mill.input.count });
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.Sell);
    expect(readTarget(yard)).toBe(yard.plot);

    give(yard, { [FarmItem.Wheat]: 1 });
    await settle(yard);

    expect(readTarget(yard)?.has(StallTrait)).toBe(true);
}, 60_000);

it("points at the stall while the mill lacks coins and the bag holds goods, and at the mill once the cost is held", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await passFirstSale(yard);
    //  A harvest sells for more than the mill's coins, so some are spent.
    setTrait(requireAuthority(yard.farm.world), yard.player, WalletTrait, {
        coins: mill.cost.coins - 10,
    });

    give(yard, { ...mill.cost.items, [FarmItem.Wheat]: 4 });
    await settle(yard);

    expect(readTarget(yard)?.has(StallTrait)).toBe(true);

    give(yard, {}, 10);
    await settle(yard);

    expect(readTarget(yard)).toBe(findWorkshop(yard, mill.name));
    expect(findGuideWaypoint(yard.farm.world)?.need).toBeUndefined();
}, 60_000);

it("leads a goal short of coins to the stall, then a ripe plot, a crop to water, a tilled plot and ground to till, and back to the goal once the coins are held", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await passFirstSale(yard);
    const authority = requireAuthority(yard.farm.world);
    setTrait(authority, yard.player, WalletTrait, {
        coins: mill.cost.coins - 10,
    });
    const meadow = await openMeadow(yard);
    give(yard, { ...mill.cost.items, [FarmItem.Wheat]: 4 });
    await settle(yard);
    const waypoint = () => findGuideWaypoint(yard.farm.world);

    expect(waypoint()).toEqual({
        entity: findNearest(yard, StallTrait),
        need: coinsNeed,
    });

    //  Each kind of plot before the next, whichever stands nearer.
    removeItem(authority, yard.character, {
        item: FarmItem.Wheat,
        count: 4,
    });
    writePlot(yard, yard.plot, "tilled");
    writePlot(yard, meadow, "ripe");
    expect(waypoint()).toEqual({ entity: meadow, need: coinsNeed });
    writePlot(yard, meadow, "stubble");
    writePlot(yard, yard.plot, "growing");
    expect(waypoint()?.entity).toBe(yard.plot);
    writePlot(yard, yard.plot, "tilled");
    expect(waypoint()?.entity).toBe(yard.plot);
    //  A crop watered for its stage takes nothing until it ripens.
    writePlot(yard, yard.plot, "seeded");
    addOrSetTrait(authority, yard.plot, WateredTrait, {
        state: "seeded",
        atSeconds: readGameSeconds(yard.farm.world),
    });
    expect(waypoint()?.entity).toBe(meadow);

    give(yard, {}, 10);
    await settle(yard);
    expect(waypoint()).toEqual({ entity: findWorkshop(yard, mill.name) });
}, 60_000);

it("names the mill, the bakery, the move-in, the job, the road, the walk to each greeter, each house's repair and hire, the village bakery, the harbour road's steps and walk, each step of the harbour's chapter, the walk to the mine and Isla's hire the guide's milestones, and the best-paying order everyday", () => {
    expect(guideSteps.filter(isMilestone)).toEqual([
        GuideStep.BuildMill,
        GuideStep.BuildBakery,
        GuideStep.FillRequests,
        GuideStep.Hire,
        GuideStep.Travel,
        GuideStep.MeetElder,
        GuideStep.RepairFarmhand,
        GuideStep.HireFarmhand,
        GuideStep.RepairWoodcutter,
        GuideStep.HireWoodcutter,
        GuideStep.BuildVillageBakery,
        GuideStep.RepairBaker,
        GuideStep.HireBaker,
        GuideStep.RepairCartDriver,
        GuideStep.HireCartDriver,
        GuideStep.CartRun,
        GuideStep.FillOrder,
        GuideStep.TravelHarbour,
        GuideStep.MeetHarbour,
        GuideStep.BuildQuay,
        GuideStep.LoadShip,
        GuideStep.OpenHill,
        GuideStep.RepairStallkeeper,
        GuideStep.HireStallkeeper,
        GuideStep.RepairQuayHand,
        GuideStep.HireQuayHand,
        GuideStep.RepairCarter,
        GuideStep.BuildCraftStreet,
        GuideStep.ShipOnItsOwn,
        GuideStep.TravelMine,
        GuideStep.HireMiner,
    ]);
});

it("leaves the mill unmarked while the player stands at its door, where its own prompt shows", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await passFirstSale(yard);
    give(yard, mill.cost.items, mill.cost.coins);
    await standAt(yard, spawnPosition);
    expect(findMarkedTarget(yard.farm.world)).toBe(
        findWorkshop(yard, mill.name),
    );

    await standAt(yard, millSidePosition);

    expect(readTarget(yard)).toBe(findWorkshop(yard, mill.name));
    expect(findMarkedTarget(yard.farm.world)).toBeUndefined();
}, 60_000);

it("leaves the home plot unmarked while the player stands at its side, where a part of it takes the press", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await standAt(yard, millSidePosition);
    expect(findMarkedTarget(yard.farm.world)).toBe(yard.plot);

    await standAt(yard, plotSidePosition);

    expect(readTarget(yard)).toBe(yard.plot);
    expect(findMarkedTarget(yard.farm.world)).toBeUndefined();
}, 60_000);

it("points at the plot to grind with no wheat, at the mill with it, then shows the bakery's ghost once flour exists", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await passFirstSale(yard);

    standWorkshopBuilt(yard, mill.name);
    await settle(yard);
    expect(readStep(yard)).toBe(GuideStep.Grind);
    expect(readTarget(yard)).toBe(yard.plot);

    give(yard, { [FarmItem.Wheat]: mill.input.count });
    await settle(yard);
    expect(readTarget(yard)).toBe(findWorkshop(yard, mill.name));

    give(yard, { [FarmItem.Flour]: 1 });
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.BuildBakery);
    expect(findGuideWaypoint(yard.farm.world)?.need).toBeDefined();
    give(yard, bakery.cost.items, bakery.cost.coins);
    await settle(yard);
    expect(readTarget(yard)).toBe(findWorkshop(yard, bakery.name));
    expect(isRevealed(yard.farm.world, GuideReveal.BakeryGhost)).toBe(true);
}, 60_000);

it("marks the bakery's first bake once it stands, then the board, then the villager once she moves in, then the road once she takes the job", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    standWorkshopBuilt(yard, bakery.name);
    await settle(yard);

    //  No flour and no wheat: an idle mill's press starts nothing, so the
    //  plot that grows its wheat comes first, then the mill.
    expect(readStep(yard)).toBe(GuideStep.Bake);
    expect(readTarget(yard)).toBe(yard.plot);
    give(yard, { [FarmItem.Wheat]: mill.input.count });
    await settle(yard);
    expect(readTarget(yard)).toBe(findWorkshop(yard, mill.name));
    give(yard, { [FarmItem.Flour]: bakery.input.count });
    await settle(yard);
    expect(readTarget(yard)).toBe(findWorkshop(yard, bakery.name));

    give(yard, { [FarmItem.Bread]: 3 });
    await settle(yard);
    expect(readStep(yard)).toBe(GuideStep.FillRequests);
    await pinBoard(yard, ["loaves", null, null]);
    expect(readTarget(yard)).toBe(findBoard(yard));

    const authority = requireAuthority(yard.farm.world);
    setTrait(authority, findBoard(yard), RequestBoardTrait, {
        reputation: jobRules.reputationMark,
    });
    stepSeconds(yard.farm, 0.5);
    await settle(yard);
    const [hand] = yard.farm.world.query(VillagerJobTrait);

    expect(readStep(yard)).toBe(GuideStep.Hire);
    expect(hand).toBeDefined();
    //  Her handshake waits on the mill, so the goal leads there first.
    expect(readLedStep(yard.farm.world)).toBe(GuideStep.BuildMill);

    standWorkshopBuilt(yard, mill.name);
    await settle(yard);
    expect(readTarget(yard)).toBe(hand);
    if (hand) addTrait(authority, hand, JobTrait);
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.Travel);
    expect(readTarget(yard)?.get(RoadTrait)?.to).toBe(FarmMap.Village);
}, 60_000);

it("walks a farm from before the guide past every goal its buildings closed", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    standWorkshopBuilt(yard, mill.name);
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.Grind);
}, 60_000);

it("brings the guide's place back after a reload, past a goal whose mark is gone", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await passFirstSale(first);
    give(first, { [FarmItem.Wood]: 1, [FarmItem.Stone]: 1 });
    await settle(first);
    //  The goods that closed the gather goal are spent, so only the save
    //  can say the guide stood past it.
    for (const item of [FarmItem.Wood, FarmItem.Stone])
        removeItem(requireAuthority(first.farm.world), first.character, {
            item,
            count: 1,
        });
    expect(readStep(first)).toBe(GuideStep.BuildMill);

    const next = await openSavedFarm(scene, readRecord(first.session));

    expect(readStep(next)).toBe(GuideStep.BuildMill);
    expect(isRevealed(next.farm.world, GuideReveal.MillGhost)).toBe(true);
}, 60_000);
