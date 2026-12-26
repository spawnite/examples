// @vitest-environment node
import { expect } from "vitest";
import {
    setTimeOfDay,
    requireAuthority,
    stepSeconds,
    setActive,
    readTickRate,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { pressInteract } from "@spawnite/engine/testing";
import {
    DebrisKind,
    DebrisTrait,
    GatherableMachine,
    GatherableTrait,
    readStageCost,
} from "../../src/kits/diorama-village";
import { findMarkingMoment } from "../../src/farm/moments";
import {
    findGuideWaypoint,
    findPictureWaypoint,
    GuideStep,
    houseSteps,
    isGreeting,
    isLeadingFromGreeting,
    readHouseStageAnywhere,
    readStepPrice,
    readGuideStep,
    readFoot,
    isWoodlotOpen,
} from "../../src/farm/guide";
import { coinsNeed } from "../../src/farm/guide/buildCosts";
import { FarmMap, FarmMapTrait, RoadTrait, roads } from "../../src/farm/maps";
import {
    JobCrateTrait,
    VillagerJob,
    VillagerJobTrait,
} from "../../src/farm/jobs";
import { FarmItem } from "../../src/farm/items";
import {
    houseRules,
    HouseRepairTrait,
    placeHouseDoorStep,
    VillageHouse,
} from "../../src/farm/houses";
import {
    PatchSignTrait,
    patchPrices,
    PlotTrait,
    StallTrait,
} from "../../src/farm/plot";
import { woodlotPosition } from "../../src/farm/woodlot";
import {
    farmRoadPosition,
    findJobCrate,
    give,
    it,
    villageRoadPosition,
    openFarm,
    openRoad,
    openSavedFarm,
    openVillage,
    repairHouse,
    travel,
    writePatchOpen,
    standAt,
    readCoins,
    readSwingStand,
    swingSeconds,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import {
    readStep,
    readTarget,
    settle,
    standGuideAt,
    requireTarget,
} from "./guideYard";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { readPlaceKey } from "../../src/farm/villagePatches";
import { createEmptySavedMap, readFreshRecord, readLand } from "./landYard";
import { Village } from "../../src/scenes/Village";
import { runInAct } from "../runInAct";
import { setTrait } from "../writes";

it("sends a house's short repair past the farm's stall with goods to sell, at the stage the village left it", async ({
    scene,
}) => {
    const house = houseSteps[GuideStep.RepairFarmhand];
    const rules = houseRules[house];
    const [x, y, z] = rules.position;
    const record = readFreshRecord();
    const land = readLand(record);
    land.map = FarmMap.Village;
    //  One stage already paid on the save that opens at the house.
    land.maps[FarmMap.Village] = {
        ...createEmptySavedMap(),
        houses: [{ at: readPlaceKey(x, z), stage: 1 }],
    };
    const village = await openSavedFarm(scene, record, Village);
    openRoad(village);
    await standGuideAt(village, GuideStep.RepairFarmhand);
    await standAt(village, [x, y + 0.5, z + rules.depth / 2 + 1]);
    await settle(village);
    expect(readHouseStageAnywhere(village.farm.world, house)).toBe(1);
    const next = readStageCost(rules, 1).coins;
    expect(readStepPrice(village.farm.world, GuideStep.RepairFarmhand)).toBe(
        next,
    );

    //  The wood and stone held, goods to sell and no coins: down the
    //  road, then to the stall.
    give(village, { ...rules.cost.items, [FarmItem.Wheat]: 4 });
    await settle(village);
    expect(readTarget(village)?.get(RoadTrait)?.to).toBe(FarmMap.Farm);
    const yard = await travel(scene, village, villageRoadPosition);
    await standGuideAt(yard, GuideStep.RepairFarmhand);
    expect(readHouseStageAnywhere(yard.farm.world, house)).toBe(1);
    expect(readStepPrice(yard.farm.world, GuideStep.RepairFarmhand)).toBe(next);
    expect(readTarget(yard)?.has(StallTrait)).toBe(true);

    give(yard, {}, next);
    await settle(yard);
    expect(readTarget(yard)?.get(RoadTrait)?.to).toBe(FarmMap.Village);

    //  Back on the village with the next stage's coins and goods still
    //  to sell: the house, not the road back to the farm's stall.
    const again = await travel(scene, yard, farmRoadPosition);
    await standGuideAt(again, GuideStep.RepairFarmhand);
    await settle(again);
    expect(readTarget(again)?.get(HouseRepairTrait)?.house).toBe(house);
}, 120_000);

it("leads a house's repair short of its coins to the coins, and to the house once they are held", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await standGuideAt(yard, GuideStep.RepairFarmhand);
    const rules = houseRules[houseSteps[GuideStep.RepairFarmhand]];
    give(yard, rules.cost.items);
    await settle(yard);

    const waypoint = findGuideWaypoint(yard.farm.world);
    expect(waypoint?.need).toBe(coinsNeed);
    expect(waypoint?.entity.has(PlotTrait)).toBe(true);

    give(yard, {}, rules.cost.coins);
    await settle(yard);
    expect(requireTarget(yard).get(HouseRepairTrait)?.house).toBe(
        houseSteps[GuideStep.RepairFarmhand],
    );
}, 60_000);

it("leads a house's repair short of wood to the village's stand, down the road to the farm while it grows back, and to the farm's stone there", async ({
    scene,
}) => {
    const rules = houseRules[houseSteps[GuideStep.RepairFarmhand]];
    const village = await openVillage(scene);
    await standGuideAt(village, GuideStep.RepairFarmhand);
    //  The coins held and no wood: the village's own stand gives it.
    give(village, { [FarmItem.Stone]: 9 }, rules.cost.coins);
    await settle(village);
    expect(findGuideWaypoint(village.farm.world)?.need).toBe(FarmItem.Wood);
    expect(readTarget(village)?.get(GatherableTrait)).toMatchObject({
        item: FarmItem.Wood,
        isPlanted: false,
    });

    //  Every oak of it felled and growing back: down the road.
    spendStand(village, FarmItem.Wood);
    await settle(village);
    expect(findGuideWaypoint(village.farm.world)?.need).toBe(FarmItem.Wood);
    expect(readTarget(village)?.get(RoadTrait)?.to).toBe(FarmMap.Farm);

    give(village, { [FarmItem.Wood]: 9 });
    await settle(village);
    expect(readTarget(village)?.get(HouseRepairTrait)?.house).toBe(
        houseSteps[GuideStep.RepairFarmhand],
    );

    const yard = await openFarm(scene);
    await standGuideAt(yard, GuideStep.RepairFarmhand);
    give(yard, { [FarmItem.Wood]: 9 }, rules.cost.coins);
    await settle(yard);
    const waypoint = findGuideWaypoint(yard.farm.world);
    expect(waypoint?.need).toBe(FarmItem.Stone);
    expect(waypoint?.entity.has(RoadTrait)).toBe(false);
}, 120_000);

it("leads a house's repair short of wood to the woodcutter's crate holding wood while the village's stand grows back, rather than down the road", async ({
    scene,
}) => {
    const rules = houseRules[houseSteps[GuideStep.RepairFarmhand]];
    const village = await openVillage(scene);
    await standGuideAt(village, GuideStep.RepairFarmhand);
    give(village, { [FarmItem.Stone]: 9 }, rules.cost.coins);
    spendStand(village, FarmItem.Wood);
    const crate = findJobCrate(village, VillagerJob.Woodlot);
    setTrait(requireAuthority(village.farm.world), crate, JobCrateTrait, {
        goods: { [FarmItem.Wood]: 26 },
    });
    await settle(village);
    const waypoint = findGuideWaypoint(village.farm.world);
    expect(waypoint?.entity).toBe(crate);
    expect(waypoint?.need).toBe(FarmItem.Wood);
}, 120_000);

/** Spends every source of wood on the farm: its stumps cleared and its
 *  oaks felled to grow back. */
function spendFarmWood(yard: Pick<Farmyard, "farm">) {
    const authority = requireAuthority(yard.farm.world);
    for (const stump of yard.farm.world.query(DebrisTrait))
        if (stump.get(DebrisTrait)?.kind === DebrisKind.Stump)
            setTrait(authority, stump, DebrisTrait, { cleared: true });
    spendStand(yard, FarmItem.Wood);
}

it("leads a village repair short of wood back up the road from a spent farm while the woodcutter's crate holds wood, and waits by an oak once it holds none", async ({
    scene,
}) => {
    const rules = houseRules[houseSteps[GuideStep.RepairFarmhand]];
    const village = await openVillage(scene);
    await standGuideAt(village, GuideStep.RepairFarmhand);
    openRoad(village);
    give(village, { [FarmItem.Stone]: 9 }, rules.cost.coins);
    spendStand(village, FarmItem.Wood);
    const crate = findJobCrate(village, VillagerJob.Woodlot);
    setTrait(requireAuthority(village.farm.world), crate, JobCrateTrait, {
        goods: { [FarmItem.Wood]: 26 },
    });
    const farmside = await travel(scene, village, villageRoadPosition);
    spendFarmWood(farmside);
    await settle(farmside);
    const lead = findGuideWaypoint(farmside.farm.world);
    expect(lead?.entity.get(RoadTrait)?.to).toBe(FarmMap.Village);
    expect(lead?.need).toBe(FarmItem.Wood);

    const back = await travel(scene, farmside, farmRoadPosition);
    spendStand(back, FarmItem.Wood);
    await settle(back);
    expect(findGuideWaypoint(back.farm.world)?.entity).toBe(
        findJobCrate(back, VillagerJob.Woodlot),
    );

    setTrait(
        requireAuthority(back.farm.world),
        findJobCrate(back, VillagerJob.Woodlot),
        JobCrateTrait,
        { goods: {} },
    );
    const emptied = await travel(scene, back, villageRoadPosition);
    spendFarmWood(emptied);
    await settle(emptied);
    expect(findGuideWaypoint(emptied.farm.world)).toMatchObject({
        need: FarmItem.Wood,
        isWaiting: true,
    });
}, 180_000);

it("waits by a farm boulder growing back while every stone there is spent, rather than sending the repair back down the road", async ({
    scene,
}) => {
    const rules = houseRules[houseSteps[GuideStep.RepairFarmhand]];
    const yard = await openFarm(scene);
    await standGuideAt(yard, GuideStep.RepairFarmhand);
    give(yard, { [FarmItem.Wood]: 9 }, rules.cost.coins);
    const authority = requireAuthority(yard.farm.world);
    for (const rock of yard.farm.world.query(DebrisTrait))
        if (rock.get(DebrisTrait)?.kind === DebrisKind.Rock)
            setTrait(authority, rock, DebrisTrait, { cleared: true });
    const boulders = [...yard.farm.world.query(GatherableTrait)].filter(
        (boulder) => boulder.get(GatherableTrait)?.item === FarmItem.Stone,
    );
    expect(boulders.length).toBeGreaterThan(0);
    for (const boulder of boulders)
        runInAct(() => GatherableMachine.send(authority, boulder, "deplete"));
    await settle(yard);

    const waypoint = findGuideWaypoint(yard.farm.world);
    expect(waypoint).toMatchObject({ need: FarmItem.Stone, isWaiting: true });
    expect(boulders).toContain(waypoint?.entity);
}, 60_000);

/** The one marker's target now: a lesson's where one holds it, else the
 *  chain's goal. */
const readMarker = ({ farm }: Pick<Farmyard, "farm">) =>
    findMarkingMoment(farm.world)?.target ??
    findGuideWaypoint(farm.world)?.entity;

type Followed = Omit<Farmyard, "plot">;

/** Follows the marker alone, as a player does: down each road it marks,
 *  and a stand and a press at anything else, until `isDone`. */
async function followMarker(
    scene: Parameters<typeof walkRoad>[0],
    start: Followed,
    isDone: (yard: Followed) => boolean,
) {
    let yard = start;
    for (let press = 0; press < 200 && !isDone(yard); press += 1) {
        const target = readMarker(yard);
        if (!target) throw new Error("the marker marks nothing");
        const to = target.get(RoadTrait)?.to;
        if (to) {
            const from = yard.farm.world.get(FarmMapTrait)?.map;
            const road = roads.find(
                (each) => each.from === from && each.to === to,
            );
            if (!road) throw new Error(`no road from the ${from} to the ${to}`);
            const carried = [FarmItem.Wood, FarmItem.Stone].map(
                (item) => [item, countItem(yard.character, item)] as const,
            );
            yard = await walkRoad(scene, yard, road.position);
            //  The game's save carries the bag to the next map's character,
            //  which the yard's remount has none of.
            give(yard, Object.fromEntries(carried));
            continue;
        }
        const town = target.get(HouseRepairTrait)?.house;
        const house = Object.values(VillageHouse).find((each) => each === town);
        const at = readFoot(target);
        if (!at) throw new Error("the marker's target stands nowhere");
        await standAt(
            yard,
            target.has(GatherableTrait)
                ? readSwingStand(target)
                : house
                  ? placeHouseDoorStep(houseRules[house])
                  : [at[0] + 0.6, at[1] + 0.5, at[2]],
        );
        pressInteract(yard.farm.world, yard.character, target);
        stepSeconds(yard.farm, swingSeconds);
        await settle(yard);
    }
    if (!isDone(yard))
        throw new Error("200 presses and the marker never got there");
    return yard;
}

/** Fells every oak, or splits every boulder, of `yard`'s map that gives
 *  `item`, so each grows back. */
function spendStand(yard: Pick<Farmyard, "farm">, item: FarmItem) {
    const authority = requireAuthority(yard.farm.world);
    for (const source of yard.farm.world.query(GatherableTrait))
        if (source.get(GatherableTrait)?.item === item)
            runInAct(() =>
                GatherableMachine.send(authority, source, "deplete"),
            );
}

it("follows the marker alone from no wood to Rowan's first stage, past the woodlot, with coins enough for both", async ({
    scene,
}) => {
    const house = houseSteps[GuideStep.RepairFarmhand];
    const stageCoins = readStageCost(houseRules[house], 0).coins;
    const village = await openVillage(scene);
    await standGuideAt(village, GuideStep.RepairFarmhand);
    //  The woodlot's price would take the coins the first repair needs,
    //  so its lesson waits for Rowan's house, and the repair's wood leads,
    //  down the road to the farm.
    give(village, { [FarmItem.Stone]: 1 }, stageCoins + patchPrices.woodlot);
    await settle(village);
    expect(findMarkingMoment(village.farm.world)).toBeNull();
    expect(readMarker(village)?.get(GatherableTrait)?.item).toBe(FarmItem.Wood);

    const end = await followMarker(
        scene,
        village,
        ({ farm }) => readHouseStageAnywhere(farm.world, house) >= 1,
    );
    expect(isWoodlotOpen(end.farm.world)).toBe(false);
    expect(readCoins(end)).toBe(patchPrices.woodlot);
}, 240_000);

it("counts the elder's walk done once any village house stands whole, with no line said", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await standGuideAt(yard, GuideStep.MeetElder);
    await repairHouse(yard, VillageHouse.Woodcutter);
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.RepairFarmhand);
    expect(isGreeting(yard.farm.world)).toBe(false);
    expect(isLeadingFromGreeting(yard.farm.world)).toBe(false);
}, 60_000);

it("waits on a villager to hire with no marker once they have gone indoors, and marks the woodlot's sign while Alder's job has no woodlot", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const rowan =
        (await repairHouse(yard, VillageHouse.Farmhand)) ??
        expect.unreachable("Rowan did not move in");
    await standGuideAt(yard, GuideStep.HireFarmhand);
    expect(readTarget(yard)).toBe(rowan);
    const { farm } = yard;
    const { world } = farm;
    //  The doorway takes Rowan out of play once he is inside.
    const { refusal } = runAuthoritativeSystemForTest(
        {
            world,
            step: (steps = 1) => stepSeconds(farm, steps / readTickRate(world)),
        },
        (step) => setActive(step, rowan, false),
    );
    expect(refusal).toBeNull();
    await settle(yard);
    expect(findGuideWaypoint(world)).toMatchObject({
        entity: rowan,
        isWaiting: true,
    });
    expect(findPictureWaypoint(world)).toBeUndefined();

    setTimeOfDay(requireAuthority(yard.farm.world), 12);
    await repairHouse(yard, VillageHouse.Woodcutter);
    await standGuideAt(yard, GuideStep.HireWoodcutter);
    //  An empty wallet is led to the coins first.
    expect(findGuideWaypoint(yard.farm.world)?.need).toBe(coinsNeed);
    give(yard, {}, 1_000);
    await settle(yard);
    expect(readTarget(yard)?.has(PatchSignTrait)).toBe(true);
    //  Bought, it leads to Alder himself.
    await writePatchOpen(yard, woodlotPosition);
    await settle(yard);
    expect(readTarget(yard)?.get(VillagerJobTrait)?.job).toBe(
        VillagerJob.Woodlot,
    );
}, 120_000);

it("sends Alder's hire from the farm to the stall while the shut woodlot's price is short, and down the road once it is held", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await standGuideAt(yard, GuideStep.HireWoodcutter);
    give(yard, { [FarmItem.Wheat]: 5 });
    await settle(yard);
    expect(readTarget(yard)?.has(StallTrait)).toBe(true);
    expect(findGuideWaypoint(yard.farm.world)?.need).toBe(coinsNeed);

    give(yard, {}, patchPrices.woodlot);
    await settle(yard);
    //  Alder's house comes first, and the farm gives its wood and stone.
    expect(findGuideWaypoint(yard.farm.world)?.need).toBe(FarmItem.Wood);
    give(yard, { [FarmItem.Wood]: 9, [FarmItem.Stone]: 9 });
    await settle(yard);
    expect(readTarget(yard)?.get(RoadTrait)?.to).toBe(FarmMap.Village);
}, 60_000);

it("keeps the guide at the farmhand's house while a later house is repaired first", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await standGuideAt(yard, GuideStep.RepairFarmhand);
    await repairHouse(yard, houseSteps[GuideStep.RepairCartDriver]);
    await settle(yard);

    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.RepairFarmhand);
}, 60_000);
