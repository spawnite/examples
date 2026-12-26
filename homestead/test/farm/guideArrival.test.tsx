// @vitest-environment node
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    stepSeconds,
} from "@spawnite/engine/core";
import {
    findGuideWaypoint,
    findMarkedTarget,
    GuideStep,
    GuideTrait,
    houseSteps,
    isGreeting,
} from "../../src/farm/guide";
import { coinsNeed } from "../../src/farm/guide/buildCosts";
import { FarmMap, RoadTrait } from "../../src/farm/maps";
import { GreeterTrait, greetingSeconds } from "../../src/farm/greeters";
import { FarmItem } from "../../src/farm/items";
import {
    houseRules,
    HouseRepairTrait,
    VillageHouse,
} from "../../src/farm/houses";
import { Village, villagePlotSidePosition } from "../../src/scenes/Village";
import {
    give,
    it,
    farmRoadPosition,
    openFarm,
    openRoad,
    openSavedFarm,
    travel,
    readRecord,
    standAt,
    type Farmyard,
} from "./farmyard";
import {
    readStep,
    readTarget,
    settle,
    standGuideAt,
    requireTarget,
    handOver,
    standAtElder,
    hearGreeting,
} from "./guideYard";
import { setTrait } from "../writes";

/** Moves the greeting to its final quarter-second and lets it finish. */
async function finishCurrentGreeting(yard: Farmyard) {
    const { world } = yard.farm;
    expect(isGreeting(world)).toBe(true);
    setTrait(requireAuthority(world), world, GuideTrait, {
        greetingStartsAtSeconds:
            readGameSeconds(world) - greetingSeconds + 0.25,
    });
    stepSeconds(yard.farm, 0.3);
    await settle(yard);
}

it("leads the village's first walk to the elder at the well, says their line once as the player reaches them, then leads to the first house", async ({
    scene,
}) => {
    const farmYard = await openFarm(scene);
    await handOver(farmYard);
    await settle(farmYard);
    expect(readStep(farmYard)).toBe(GuideStep.Travel);

    const yard = await travel(scene, farmYard, farmRoadPosition);
    await settle(yard);
    const { world } = yard.farm;
    expect(readStep(yard)).toBe(GuideStep.MeetElder);
    const elder = requireTarget(yard);
    expect(elder.get(GreeterTrait)?.map).toBe(FarmMap.Village);
    expect(findMarkedTarget(world)).toBe(elder);
    expect(isGreeting(world)).toBe(false);

    //  The line starts as the player reaches the elder, and the marker
    //  stands aside for it, the elder still the goal.
    await standAtElder(yard);
    await settle(yard);
    expect(isGreeting(world)).toBe(true);
    expect(findMarkedTarget(world)).toBeUndefined();
    expect(readStep(yard)).toBe(GuideStep.MeetElder);

    await hearGreeting(yard);
    expect(readStep(yard)).toBe(GuideStep.RepairFarmhand);
    expect(isGreeting(world)).toBe(false);
    expect(requireTarget(yard).get(HouseRepairTrait)?.house).toBe(
        houseSteps[GuideStep.RepairFarmhand],
    );

    //  Back at the elder later, the line is not said again.
    await standAt(yard, villagePlotSidePosition);
    await standAtElder(yard);
    await settle(yard);
    expect(isGreeting(world)).toBe(false);
    expect(world.get(GuideTrait)?.greetingStartsAtSeconds).toBeNull();
}, 120_000);

it("leads to the house the elder asked for even short of its price with goods to sell, and to the coins once the player reaches it", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    openRoad(yard);
    //  The repair's wood and stone held, so its coins are what it lacks.
    give(yard, {
        [FarmItem.Wheat]: 4,
        [FarmItem.Wood]: 6,
        [FarmItem.Stone]: 3,
    });
    await standGuideAt(yard, GuideStep.MeetElder);
    await standAtElder(yard);
    await settle(yard);
    await finishCurrentGreeting(yard);

    const house = requireTarget(yard);
    expect(house.get(HouseRepairTrait)?.house).toBe(VillageHouse.Farmhand);
    expect(findGuideWaypoint(yard.farm.world)?.need).toBeUndefined();

    const [x, y, z] = houseRules[VillageHouse.Farmhand].position;
    const depth = houseRules[VillageHouse.Farmhand].depth;
    await standAt(yard, [x, y + 0.5, z + depth / 2 + 1]);
    await settle(yard);
    //  Reached, the guide leads to the coins: the farm's stall, down the
    //  road, for the wheat.
    expect(findGuideWaypoint(yard.farm.world)?.need).toBe(coinsNeed);
    expect(readTarget(yard)?.get(RoadTrait)?.to).toBe(FarmMap.Farm);
}, 60_000);

it("says the elder's line from the start after a reload during it, and never after one past it", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    openRoad(yard);
    await standGuideAt(yard, GuideStep.MeetElder);
    await standAtElder(yard);
    await settle(yard);
    expect(isGreeting(yard.farm.world)).toBe(true);
    const during = readRecord(yard.session);
    await finishCurrentGreeting(yard);
    const past = readRecord(yard.session);
    await yard.farm.unmount();

    //  The save keeps the step alone, so the line starts over in full.
    const again = await openSavedFarm(scene, during, Village);
    await standAtElder(again);
    await settle(again);
    expect(isGreeting(again.farm.world)).toBe(true);
    expect(readStep(again)).toBe(GuideStep.MeetElder);
    await hearGreeting(again);
    expect(readStep(again)).toBe(GuideStep.RepairFarmhand);
    await again.farm.unmount();

    const after = await openSavedFarm(scene, past, Village);
    expect(readStep(after)).toBe(GuideStep.RepairFarmhand);
    await standAtElder(after);
    await settle(after);
    expect(isGreeting(after.farm.world)).toBe(false);
}, 120_000);

it("points a goal on the village at the farm's road to it, and a goal on the farm at the village's road home", async ({
    scene,
}) => {
    const farmYard = await openFarm(scene);
    openRoad(farmYard);
    await standGuideAt(farmYard, GuideStep.MeetElder);
    expect(readTarget(farmYard)?.get(RoadTrait)?.to).toBe(FarmMap.Village);

    const yard = await travel(scene, farmYard, farmRoadPosition);
    await standGuideAt(yard, GuideStep.MeetElder);
    expect(readTarget(yard)?.has(GreeterTrait)).toBe(true);
}, 90_000);
