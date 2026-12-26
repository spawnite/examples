// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    addOrSetTrait,
    InteractTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    DebrisKind,
    DebrisTrait,
    GatherableMachine,
    GatherableTrait,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import { barnRules, BarnTrait, readBarnWaitWords } from "../../src/farm/barn";
import { innNightPrice } from "../../src/farm/sleep";
import { VillagerJob } from "../../src/farm/jobs";
import {
    findLarder,
    openWorkingBakery,
    puddingLarder,
    stockCrate,
    stockLarder,
} from "./bakeryYard";
import { CartTrait } from "../../src/farm/cart";
import { OrderTrait } from "@spawnite/engine/orders";
import { buildWorkshops } from "./farmJobYard";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { harbourOrder } from "../../src/farm/harbourRoad";
import { FarmMap, RoadTrait } from "../../src/farm/maps";

import { farm } from "../../src/farm/farm.plugin";
import {
    findBarnWaypoint,
    findGuideWaypoint,
    findMarkedWaypoint,
    TrackedGoodTrait,
} from "../../src/farm/guide";
import { readGoalWaitWords, readTrackWaitWords } from "../../src/farm/track";
import { FarmItem } from "../../src/farm/items";
import { OrchardTrait } from "../../src/farm/orchard";
import {
    breadPudding,
    cornMuffin,
    mill,
    villageBakery,
} from "../../src/farm/workshops";
import { readPlotCrop } from "../../src/farm/fieldsJob";
import {
    PlotCropChoiceTrait,
    PlotTrait,
    WateredTrait,
} from "../../src/farm/plot";
import { CropChoice, FarmCrop } from "../../src/farm/crops";
import {
    findDoor,
    findJobCrate,
    findWorkshop,
    farmRoadPosition,
    give,
    harvestCount,
    it,
    openFarm,
    openRoad,
    openVillage,
    standAt,
    travel,
    villageRoadPosition,
    standWorkshopBuilt,
    type Farmyard,
} from "./farmyard";
import { commitWrites } from "../runInAct";
import { setTrait } from "../writes";

/** Presses the track icon on `item`, as a bag row or a page does, and
 *  lets the press land. */
async function track(yard: Farmyard, item: FarmItem, until = 0) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: farm.commands.trackGood,
        payload: { item, until },
    });
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
}

const readWaypoint = ({ farm }: Farmyard) => findGuideWaypoint(farm.world);
const readTracked = ({ farm }: Farmyard) =>
    farm.world.get(TrackedGoodTrait)?.item ?? null;

/** Whether `entity` is a rock or a whole boulder, which gives stone. */
const isStone = (entity: Entity) =>
    entity.get(DebrisTrait)?.kind === DebrisKind.Rock ||
    entity.get(GatherableTrait)?.item === FarmItem.Stone;

/** Whether `yard`'s guide leads to a rock or a boulder that gives stone. */
function isStoneSource(yard: Farmyard) {
    const entity = readWaypoint(yard)?.entity;
    return !!entity && isStone(entity);
}

/** The entity of `entities` nearest the character. */
function findNearestTo(yard: Farmyard, entities: Iterable<Entity>) {
    const from = yard.character.get(TransformTrait)?.position;
    let nearest: Entity | undefined;
    let best = Infinity;
    for (const entity of entities) {
        const at = entity.get(TransformTrait)?.position;
        const distance = from && at ? at.distanceTo(from) : Infinity;
        if (distance < best) [nearest, best] = [entity, distance];
    }
    return nearest;
}

it("leads to the tracked good's nearest source, naming the good it fetches, and back to the goal at a second press", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await track(yard, FarmItem.Stone);
    expect(readTracked(yard)).toBe(FarmItem.Stone);
    const stones = [
        ...yard.farm.world.query(DebrisTrait),
        ...yard.farm.world.query(GatherableTrait),
    ].filter(isStone);
    expect(stones.length).toBeGreaterThan(1);
    expect(readWaypoint(yard)?.entity).toBe(findNearestTo(yard, stones));
    expect(readWaypoint(yard)?.need).toBe(FarmItem.Stone);

    await track(yard, FarmItem.Stone);
    expect(readTracked(yard)).toBeNull();
    expect(readWaypoint(yard)?.entity).toBe(yard.plot);
}, 60_000);

it("tracks one good at a time, the latest press's", async ({ scene }) => {
    const yard = await openFarm(scene);

    await track(yard, FarmItem.Wood);
    await track(yard, FarmItem.Stone);

    expect(readTracked(yard)).toBe(FarmItem.Stone);
    expect(isStoneSource(yard)).toBe(true);
}, 60_000);

it("gives the guide's goal back once the bag holds the short count, or one more than it held", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await track(yard, FarmItem.Stone, 3);
    give(yard, { [FarmItem.Stone]: 2 });
    await track(yard, FarmItem.Wood);
    await track(yard, FarmItem.Stone, 3);
    expect(readTracked(yard)).toBe(FarmItem.Stone);
    give(yard, { [FarmItem.Stone]: 1 });
    stepSeconds(yard.farm, 0.1);
    expect(readTracked(yard)).toBeNull();
    expect(readWaypoint(yard)?.entity).toBe(yard.plot);

    //  From a bag row, which names no count: the next one gathered.
    await track(yard, FarmItem.Stone);
    give(yard, { [FarmItem.Stone]: 1 });
    stepSeconds(yard.farm, 0.1);
    expect(readTracked(yard)).toBeNull();
}, 60_000);

it("leads a good a workshop not built makes to its site, and one a shut map's chapter opens to the guide's goal", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await track(yard, FarmItem.Flour);
    expect(readWaypoint(yard)?.entity).toBe(findWorkshop(yard, mill.name));

    await track(yard, FarmItem.BreadPudding);
    expect(readTracked(yard)).toBe(FarmItem.BreadPudding);
    expect(readWaypoint(yard)?.entity).toBe(yard.plot);
}, 60_000);

it("leads to the nearest tree bearing the fruit tracked", async ({ scene }) => {
    const yard = await openVillage(scene);
    openRoad(yard);
    const apples = [...yard.farm.world.query(OrchardTrait)].filter(
        (tree) => tree.get(OrchardTrait)?.item === FarmItem.Apple,
    );
    expect(apples.length).toBeGreaterThan(1);
    for (const tree of apples) {
        const at = tree.get(TransformTrait)?.position;
        if (!at) continue;
        await standAt(yard, [at.x + 1.5, 1.5, at.z]);
        await track(yard, FarmItem.Apple);
        expect(readWaypoint(yard)?.entity).toBe(tree);
        await track(yard, FarmItem.Apple);
    }
}, 60_000);

/** The village's barn trough. */
function findBarn({ farm }: Farmyard) {
    const [barn] = farm.world.query(BarnTrait);
    if (!barn) throw new Error("no barn on the village");
    return barn;
}

it("marks nothing over a fed barn with nothing to gather, whose trough and plate say what dawn brings, and leads once it gives", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    openRoad(yard);
    const barn = findBarn(yard);
    const authority = requireAuthority(yard.farm.world);
    setTrait(authority, barn, BarnTrait, { fed: true, eggs: 0, milk: 0 });
    await track(yard, FarmItem.Milk);

    expect(readWaypoint(yard)).toMatchObject({
        entity: barn,
        need: FarmItem.Milk,
        isWaiting: true,
    });
    expect(findMarkedWaypoint(yard.farm.world)).toBeUndefined();
    //  Its tag says it; no tap and no key are offered.
    expect(barn.get(InteractTrait)).toBeUndefined();
    expect(readTrackWaitWords(yard.farm.world)).toEqual({
        title: "Milk at dawn",
        gain: "Milk tracked",
    });

    setTrait(authority, barn, BarnTrait, { milk: 1 });
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    expect(findMarkedWaypoint(yard.farm.world)?.entity).toBe(barn);
    expect(readWaypoint(yard)?.isWaiting).toBeFalsy();
    expect(readTrackWaitWords(yard.farm.world)).toBeNull();
    expect(barn.get(InteractTrait)?.prompt).toBe("Gather");
}, 60_000);

it("offers no press at a waiting trough, whose tag names eggs and milk while neither is tracked", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const barn = findBarn(yard);
    setTrait(requireAuthority(yard.farm.world), barn, BarnTrait, {
        fed: true,
        eggs: 0,
        milk: 0,
    });
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    expect(barn.get(InteractTrait)).toBeUndefined();
    expect(readBarnWaitWords(null)).toBe("Eggs and milk at dawn");
    expect(readBarnWaitWords(FarmItem.Egg)).toBe("Eggs at dawn");
}, 60_000);

it("marks no mill while it grinds, and the plate says the flour is being made, until the flour is ready", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    standWorkshopBuilt(yard, mill.name);
    const authority = requireAuthority(yard.farm.world);
    const grinder = findWorkshop(yard, mill.name);
    setTrait(authority, grinder, WorkshopTrait, {
        state: "working",
        units: 1,
        waitStartAtSeconds: readGameSeconds(yard.farm.world),
        waitHeldAtSeconds: null,
    });
    await track(yard, FarmItem.Flour);

    expect(readWaypoint(yard)).toMatchObject({
        entity: grinder,
        isWaiting: true,
    });
    expect(findMarkedWaypoint(yard.farm.world)).toBeUndefined();
    expect(readTrackWaitWords(yard.farm.world)?.title).toBe(
        "Flour is being made",
    );

    setTrait(authority, grinder, WorkshopTrait, { state: "ready" });
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    expect(findMarkedWaypoint(yard.farm.world)?.entity).toBe(grinder);
}, 120_000);

it("marks no bare tree while none bears the fruit, and the plate says it grows back", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    openRoad(yard);
    const authority = requireAuthority(yard.farm.world);
    const pears = [...yard.farm.world.query(OrchardTrait)].filter(
        (tree) => tree.get(OrchardTrait)?.item === FarmItem.Pear,
    );
    for (const tree of pears)
        setTrait(authority, tree, OrchardTrait, { fruit: 0 });
    await track(yard, FarmItem.Pear);

    expect(readWaypoint(yard)).toMatchObject({
        entity: findNearestTo(yard, pears),
        isWaiting: true,
    });
    expect(findMarkedWaypoint(yard.farm.world)).toBeUndefined();
    expect(readTrackWaitWords(yard.farm.world)?.title).toBe("Pears grow back");
}, 60_000);

it("marks no oak growing back while no stump or oak gives wood, and the plate says it grows back", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const authority = requireAuthority(yard.farm.world);
    for (const stump of yard.farm.world.query(DebrisTrait))
        if (stump.get(DebrisTrait)?.kind === DebrisKind.Stump)
            setTrait(authority, stump, DebrisTrait, { cleared: true });
    const oaks = [...yard.farm.world.query(GatherableTrait)].filter(
        (oak) => oak.get(GatherableTrait)?.item === FarmItem.Wood,
    );
    expect(oaks.length).toBeGreaterThan(0);
    for (const oak of oaks) GatherableMachine.send(authority, oak, "deplete");
    await track(yard, FarmItem.Wood);

    expect(readWaypoint(yard)).toMatchObject({
        entity: findNearestTo(yard, oaks),
        need: FarmItem.Wood,
        isWaiting: true,
    });
    expect(findMarkedWaypoint(yard.farm.world)).toBeUndefined();
    expect(readTrackWaitWords(yard.farm.world)?.title).toBe("Wood grows back");
}, 60_000);

it("leads the pastry order to the larder with the first input it lacks, marks no crate while Elsie can bake, and the crate once it holds the pastry", async ({
    scene,
}) => {
    const yard = await openWorkingBakery(scene);
    openRoad(yard);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    //  The cart has run, so the merchant offers the order.
    setTrait(authority, world, CartTrait, { delivered: 1 });
    setTrait(authority, world, GuideTrait, { step: GuideStep.FillOrder });
    const crate = findJobCrate(yard, VillagerJob.Bakery);
    const settleBakery = async () => {
        stepSeconds(yard.farm, 0.1);
        await act(async () => undefined);
    };
    stockCrate(yard, VillagerJob.Bakery, {});

    //  An empty larder: the pudding's first input, bread, which the
    //  farm bakes, down the road.
    stockLarder(yard, {});
    await settleBakery();
    expect(readWaypoint(yard)?.need).toBe(FarmItem.Bread);
    expect(readWaypoint(yard)?.entity.get(RoadTrait)?.to).toBe(FarmMap.Farm);

    //  Bread alone: milk is what it lacks, fetched from the barn first,
    //  as a tracked good is.
    stockLarder(yard, { [FarmItem.Bread]: 6 });
    const barn = findBarn(yard);
    setTrait(authority, barn, BarnTrait, { fed: false, eggs: 0, milk: 2 });
    await settleBakery();
    expect(readWaypoint(yard)).toMatchObject({
        entity: barn,
        need: FarmItem.Milk,
    });
    expect(readWaypoint(yard)?.isWaiting).toBeFalsy();

    //  A fed barn before dawn: no marker, and the plate says the milk's
    //  wait.
    setTrait(authority, barn, BarnTrait, { fed: true, milk: 0 });
    await settleBakery();
    expect(readWaypoint(yard)).toMatchObject({
        entity: barn,
        isWaiting: true,
    });
    expect(findMarkedWaypoint(world)).toBeUndefined();
    expect(readGoalWaitWords(world)).toBe("Milk at dawn");

    //  Milk in the bag: back to the larder with it.
    give(yard, { [FarmItem.Milk]: 1 });
    await settleBakery();
    expect(readWaypoint(yard)).toMatchObject({
        entity: findLarder(yard),
        need: FarmItem.Milk,
    });

    //  Every input: she bakes, whatever her oven holds now.
    stockLarder(yard, puddingLarder);
    await settleBakery();
    expect(readWaypoint(yard)).toMatchObject({
        entity: crate,
        isWaiting: true,
    });
    expect(findMarkedWaypoint(world)).toBeUndefined();
    expect(readGoalWaitWords(world)).toBe("Elsie bakes bread puddings");

    stockCrate(yard, VillagerJob.Bakery, { [harbourOrder.item]: 6 });
    await settleBakery();
    expect(findMarkedWaypoint(world)?.entity).toBe(crate);
    expect(readGoalWaitWords(world)).toBeNull();
}, 120_000);

it("holds the order's wheat for the barn's feed across the road: the farm's wheat, then the road back once the bag holds it", async ({
    scene,
}) => {
    const village = await openPuddingVillage(scene);
    stepSeconds(village.farm, 0.1);
    await act(async () => undefined);
    expect(readWaypoint(village)?.entity.get(RoadTrait)?.to).toBe(FarmMap.Farm);

    //  On the farm the wheat leads on, rather than the road back.
    const farmside = await travel(scene, village, villageRoadPosition);
    expect(readWaypoint(farmside)?.need).toBe(FarmItem.Wheat);
    expect(readWaypoint(farmside)?.entity.has(PlotTrait)).toBe(true);

    give(farmside, { [FarmItem.Wheat]: barnRules.feedWheat });
    stepSeconds(farmside.farm, 0.1);
    await act(async () => undefined);
    expect(readWaypoint(farmside)?.entity.get(RoadTrait)?.to).toBe(
        FarmMap.Village,
    );
}, 120_000);

it("leads an egg the bag holds to the larder while the milk waits on wheat growing for the barn's feed, from either map", async ({
    scene,
}) => {
    const village = await openPuddingVillage(scene);
    growEveryPlot(village, FarmCrop.Wheat);
    give(village, { [FarmItem.Egg]: 1 });
    stepSeconds(village.farm, 0.1);
    await act(async () => undefined);
    expect(readWaypoint(village)).toMatchObject({
        entity: findLarder(village),
        need: FarmItem.Egg,
    });

    const farmside = await travel(scene, village, villageRoadPosition);
    growEveryPlot(farmside, FarmCrop.Wheat);
    stepSeconds(farmside.farm, 0.1);
    await act(async () => undefined);
    const lead = readWaypoint(farmside);
    expect(lead?.entity.get(RoadTrait)?.to).toBe(FarmMap.Village);
    expect(lead?.need).toBe(FarmItem.Egg);
}, 120_000);

for (const lack of [FarmItem.Milk, FarmItem.Egg])
    it(`leads the order's ${lack} the bag holds back to the larder from either map, never to the barn's feed`, async ({
        scene,
    }) => {
        //  Bread first, then milk, so the larder lacks `lack` alone.
        const village = await openPuddingVillage(scene, {
            [FarmItem.Bread]: 6,
            ...(lack === FarmItem.Egg && { [FarmItem.Milk]: 6 }),
        });
        const farmside = await travel(scene, village, villageRoadPosition);
        give(farmside, { [lack]: 2 });
        stepSeconds(farmside.farm, 0.1);
        await act(async () => undefined);
        expect(readWaypoint(farmside)?.entity.get(RoadTrait)?.to).toBe(
            FarmMap.Village,
        );

        const back = await travel(scene, farmside, farmRoadPosition);
        expect(readWaypoint(back)).toMatchObject({
            entity: findLarder(back),
            need: lack,
        });
    }, 120_000);

it("waits by the farm's wheat growing for a tracked milk's unfed barn, and the plate names the wheat", async ({
    scene,
}) => {
    const village = await openVillage(scene);
    openRoad(village);
    setTrait(
        requireAuthority(village.farm.world),
        findBarn(village),
        BarnTrait,
        { fed: false, eggs: 0, milk: 0 },
    );
    const yard = await travel(scene, village, villageRoadPosition);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const now = readGameSeconds(world);
    //  Every plot watered and growing wheat, so none takes work now.
    for (const plot of world.query(PlotTrait)) {
        setTrait(authority, plot, PlotTrait, {
            state: "growing",
            planted: harvestCount,
            crop: FarmCrop.Wheat,
            waitStartAtSeconds: now,
            waitHeldAtSeconds: null,
        });
        addOrSetTrait(authority, plot, WateredTrait, {
            state: "growing",
            atSeconds: now,
        });
    }
    await track(yard, FarmItem.Milk, 1);

    const lead = readWaypoint(yard);
    expect(lead).toMatchObject({ need: FarmItem.Wheat, isWaiting: true });
    expect(lead?.entity.has(PlotTrait)).toBe(true);
    expect(readTrackWaitWords(world)?.title).toBe("Wheat grows");
}, 120_000);

/** Sets every plot of `yard`'s map to `crop` growing, watered, so none
 *  takes work now. */
function growEveryPlot({ farm }: Farmyard, crop: FarmCrop) {
    const authority = requireAuthority(farm.world);
    const now = readGameSeconds(farm.world);
    for (const plot of farm.world.query(PlotTrait)) {
        setTrait(authority, plot, PlotTrait, {
            state: "growing",
            planted: harvestCount,
            crop,
            waitStartAtSeconds: now,
            waitHeldAtSeconds: null,
        });
        addOrSetTrait(authority, plot, WateredTrait, {
            state: "growing",
            atSeconds: now,
        });
    }
}

/** Stands a hand's order on `yard`'s plot, as Hazel's at the home plot,
 *  so the plot is hers and not the player's. */
const tendPlot = ({ farm, plot }: Farmyard) =>
    farm.world.spawn(OrderTrait({ kind: "track-test-tending", station: plot }));

/** A working bakery's village on the order, its crates empty and its
 *  larder holding `larder`, only bread by default, whose barn stands
 *  unfed. The baker moves in to that larder, so she holds no pudding's
 *  goods to bake while the player is away. */
async function openPuddingVillage(
    scene: Parameters<typeof openVillage>[0],
    larder: Partial<Record<FarmItem, number>> = { [FarmItem.Bread]: 6 },
) {
    const village = await openWorkingBakery(scene, larder);
    const authority = requireAuthority(village.farm.world);
    await commitWrites(village.farm, () => {
        openRoad(village);
        setTrait(authority, village.farm.world, CartTrait, { delivered: 1 });
        setTrait(authority, village.farm.world, GuideTrait, {
            step: GuideStep.FillOrder,
        });
        stockCrate(village, VillagerJob.Bakery, {});
        stockCrate(village, VillagerJob.Fields, {});
        setTimeOfDay(authority, 12);
        setTrait(authority, findBarn(village), BarnTrait, {
            fed: false,
            eggs: 0,
            milk: 0,
        });
    });
    return village;
}

it("leads a tracked pudding to the wheat its milk's barn waits on: growing here, worked on the farm, then the milk back to the larder", async ({
    scene,
}) => {
    //  The farm's mill and bakery built, as by the order, so the pudding
    //  waits on no workshop.
    const first = await openPuddingVillage(scene);
    const builtFarm = await travel(scene, first, villageRoadPosition);
    buildWorkshops(builtFarm);
    const village = await travel(scene, builtFarm, farmRoadPosition);
    growEveryPlot(village, FarmCrop.Wheat);
    await track(village, harbourOrder.item, 1);
    expect(readWaypoint(village)).toMatchObject({
        need: FarmItem.Wheat,
        isWaiting: true,
    });
    expect(readWaypoint(village)?.entity.has(PlotTrait)).toBe(true);
    expect(readTrackWaitWords(village.farm.world)?.title).toBe("Wheat grows");

    const farmside = await travel(scene, village, villageRoadPosition);
    expect(readWaypoint(farmside)?.need).toBe(FarmItem.Wheat);
    expect(readWaypoint(farmside)?.entity.has(PlotTrait)).toBe(true);

    give(farmside, { [FarmItem.Milk]: 1 });
    stepSeconds(farmside.farm, 0.1);
    await act(async () => undefined);
    expect(readWaypoint(farmside)?.entity.get(RoadTrait)?.to).toBe(
        FarmMap.Village,
    );
    const back = await travel(scene, farmside, farmRoadPosition);
    expect(readWaypoint(back)).toMatchObject({
        entity: findLarder(back),
        need: FarmItem.Milk,
    });
}, 120_000);

it("waits where the player stands for a tracked milk's wheat while a hand works the farm's plot and the village sows corn", async ({
    scene,
}) => {
    const village = await openPuddingVillage(scene);
    growEveryPlot(village, FarmCrop.Corn);
    const farmside = await travel(scene, village, villageRoadPosition);
    await track(farmside, FarmItem.Milk, 1);
    //  A hand's order holds the home plot while the extra one stays
    //  locked, so none is the player's.
    tendPlot(farmside);

    const lead = readWaypoint(farmside);
    expect(lead?.entity.has(RoadTrait)).toBe(false);
    expect(lead).toMatchObject({
        entity: farmside.character,
        need: FarmItem.Wheat,
        isWaiting: true,
    });
}, 120_000);

it("waits where the player stands, saying no wheat is to be had, while a hand works the farm's plot and the village's Auto stakes sow corn", async ({
    scene,
}) => {
    const village = await openPuddingVillage(scene);
    const authority = requireAuthority(village.farm.world);
    for (const plot of village.farm.world.query(PlotTrait)) {
        setTrait(authority, plot, PlotTrait, { state: "stubble" });
        setTrait(authority, plot, PlotCropChoiceTrait, {
            choice: CropChoice.Auto,
        });
    }
    expect(readPlotCrop(village.farm.world, village.plot)).toBe(FarmCrop.Corn);
    const farmside = await travel(scene, village, villageRoadPosition);
    await track(farmside, FarmItem.Milk, 1);
    tendPlot(farmside);

    expect(readWaypoint(farmside)).toMatchObject({
        entity: farmside.character,
        need: FarmItem.Wheat,
        isWaiting: true,
    });
    expect(readTrackWaitWords(farmside.farm.world)?.title).toBe(
        "No wheat to get now",
    );
}, 120_000);

for (const { when, good, isOvenFirst } of [
    {
        when: "a batch of the pudding leads back to the oven",
        good: breadPudding.name,
        isOvenFirst: true,
    },
    {
        when: "a batch of another pastry leaves the barn's wheat",
        good: cornMuffin.name,
        isOvenFirst: false,
    },
])
    it(`follows a tracked pudding from the farm by the village oven's kept batch: ${when}`, async ({
        scene,
    }) => {
        const first = await openPuddingVillage(scene);
        const builtFarm = await travel(scene, first, villageRoadPosition);
        buildWorkshops(builtFarm);
        const village = await travel(scene, builtFarm, farmRoadPosition);
        setTrait(
            requireAuthority(village.farm.world),
            findWorkshop(village, villageBakery.name),
            WorkshopTrait,
            { state: "ready", units: villageBakery.most, good },
        );
        const farmside = await travel(scene, village, villageRoadPosition);
        await track(farmside, harbourOrder.item, 1);

        const lead = readWaypoint(farmside);
        if (isOvenFirst)
            expect(lead?.entity.get(RoadTrait)?.to).toBe(FarmMap.Village);
        else expect(lead?.need).toBe(FarmItem.Wheat);
    }, 120_000);

it("leads an unfed barn's wheat to no plot whose sign sows another crop", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    openRoad(yard);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    //  Each plot cut to stubble, which any crop's tilling clears.
    for (const plot of world.query(PlotTrait)) {
        setTrait(authority, plot, PlotTrait, { state: "stubble" });
        setTrait(authority, plot, PlotCropChoiceTrait, {
            choice: CropChoice.Corn,
        });
    }
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    const lead = findBarnWaypoint(world, yard.character);
    expect(lead?.need).toBe(FarmItem.Wheat);
    expect(lead?.entity.has(PlotTrait)).toBe(false);

    setTrait(authority, yard.plot, PlotCropChoiceTrait, {
        choice: CropChoice.Wheat,
    });
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    expect(findBarnWaypoint(world, yard.character)?.entity).toBe(yard.plot);
}, 60_000);

it("leads the order's milk from an unfed barn to the wheat its feed takes, the farmhand's crate first, then to the trough, and from the fed barn to a bed at bedtime", async ({
    scene,
}) => {
    const yard = await openWorkingBakery(scene);
    openRoad(yard);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, CartTrait, { delivered: 1 });
    setTrait(authority, world, GuideTrait, { step: GuideStep.FillOrder });
    stockCrate(yard, VillagerJob.Bakery, {});
    stockLarder(yard, { [FarmItem.Bread]: 6 });
    const settle = async () => {
        stepSeconds(yard.farm, 0.1);
        await act(async () => undefined);
    };
    setTimeOfDay(authority, 12);
    const barn = findBarn(yard);
    setTrait(authority, barn, BarnTrait, { fed: false, eggs: 0, milk: 0 });

    //  The bag short of the feed: the wheat, from the farmhand's crate,
    //  which a press takes whole.
    const fields = findJobCrate(yard, VillagerJob.Fields);
    stockCrate(yard, VillagerJob.Fields, {
        [FarmItem.Wheat]: 60,
        [FarmItem.Corn]: 120,
    });
    await settle();
    expect(readWaypoint(yard)).toMatchObject({
        entity: fields,
        need: FarmItem.Wheat,
    });
    expect(findMarkedWaypoint(world)?.entity).toBe(fields);

    //  An empty crate: the village's plots are the farmhand's, so the
    //  road to the farm's wheat.
    stockCrate(yard, VillagerJob.Fields, {});
    await settle();
    expect(readWaypoint(yard)?.need).toBe(FarmItem.Wheat);
    expect(readWaypoint(yard)?.entity.get(RoadTrait)?.to).toBe(FarmMap.Farm);

    //  The feed in the bag: the trough.
    give(yard, { [FarmItem.Wheat]: barnRules.feedWheat });
    await settle();
    expect(readWaypoint(yard)).toMatchObject({
        entity: barn,
        need: FarmItem.Milk,
    });

    //  Fed by day: the barn waited by, as no door offers a sleep yet.
    setTrait(authority, barn, BarnTrait, { fed: true });
    await settle();
    expect(readWaypoint(yard)).toMatchObject({
        entity: barn,
        isWaiting: true,
    });

    //  At bedtime with the inn's price: its door, whose sleep brings the
    //  dawn.
    give(yard, {}, innNightPrice);
    setTimeOfDay(authority, barnRules.duskHour + 2);
    await settle();
    expect(readWaypoint(yard)).toMatchObject({
        entity: findDoor(yard),
        need: FarmItem.Milk,
    });
    expect(findMarkedWaypoint(world)?.entity).toBe(findDoor(yard));
}, 120_000);
