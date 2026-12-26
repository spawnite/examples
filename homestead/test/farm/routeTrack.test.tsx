// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { mill, villageBakery } from "../../src/farm/workshops";
import { farm } from "../../src/farm/farm.plugin";
import {
    findGuideWaypoint,
    findMarkedWaypoint,
    findSpanLead,
    GuideStep,
    GuideTrait,
    isStepHoldingMarker,
    isTrackedStepDone,
    readLedStep,
    TrackedGoodTrait,
    TrackedStepTrait,
    trackedStepDoneSeconds,
} from "../../src/farm/guide";
import { HouseRepairTrait, VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob, VillagerJobTrait } from "../../src/farm/jobs";
import { findPipSpan, readWorldChapter } from "../../src/farm/goalPlate";
import { readGoalWaitWords } from "../../src/farm/track";
import { FarmMap, RoadTrait } from "../../src/farm/maps";
import { woodlotPosition } from "../../src/farm/woodlot";
import {
    findWorkshop,
    it,
    openFarm,
    openMap,
    openRoad,
    openVillage,
    repairHouse,
    shakeWith,
    standWorkshopBuilt,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import { holdBuildCosts } from "./guideYard";
import { setTrait } from "../writes";

/** Lets the step's systems and the page's reads catch up. */
async function settle({ farm }: Farmyard) {
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

/** Stands the chain at `step`, as a farm that reached it leaves it. */
async function standGuideAt(yard: Farmyard, step: GuideStep) {
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, GuideTrait, {
        step,
    });
    await settle(yard);
}

/** Presses the Route step that ends at `step`, as its button does. */
async function pressStep(yard: Farmyard, step: GuideStep) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: farm.commands.trackStep,
        payload: { step },
    });
    await settle(yard);
}

/** Pins `item`, as a bag row does. */
async function trackGood(yard: Farmyard, item: FarmItem) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: farm.commands.trackGood,
        payload: { item, until: 0 },
    });
    await settle(yard);
}

const readTarget = ({ farm }: Farmyard) =>
    findGuideWaypoint(farm.world)?.entity;
const readPressed = ({ farm }: Farmyard) =>
    farm.world.get(TrackedStepTrait)?.end ?? null;
const readLed = ({ farm }: Farmyard) => readLedStep(farm.world);

/** The village house `house`'s entity. */
const findHouse = ({ farm }: Farmyard, house: VillageHouse) =>
    farm.world
        .query(HouseRepairTrait)
        .find((entity) => entity.get(HouseRepairTrait)?.house === house);

it("leads a pressed step to the first of its steps not done, and back to the chain's goal at a second press", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    holdBuildCosts(yard);
    await standGuideAt(yard, GuideStep.RepairFarmhand);
    expect(readTarget(yard)).toBe(findHouse(yard, VillageHouse.Farmhand));

    //  Alder's house stands boarded, so his hire leads to its repair.
    await pressStep(yard, GuideStep.HireWoodcutter);
    expect(readPressed(yard)).toBe(GuideStep.HireWoodcutter);
    expect(readLed(yard)).toBe(GuideStep.RepairWoodcutter);
    expect(readTarget(yard)).toBe(findHouse(yard, VillageHouse.Woodcutter));

    await pressStep(yard, GuideStep.HireWoodcutter);
    expect(readPressed(yard)).toBeNull();
    expect(readLed(yard)).toBe(GuideStep.RepairFarmhand);
    expect(readTarget(yard)).toBe(findHouse(yard, VillageHouse.Farmhand));
}, 60_000);

it("leads a hire to the villager once their house stands whole, and ends the lead once they hold the job", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    holdBuildCosts(yard);
    await standGuideAt(yard, GuideStep.RepairFarmhand);
    await writePatchOpen(yard, woodlotPosition);
    const alder =
        (await repairHouse(yard, VillageHouse.Woodcutter)) ??
        expect.unreachable("Alder did not move in");

    await pressStep(yard, GuideStep.HireWoodcutter);
    expect(readLed(yard)).toBe(GuideStep.HireWoodcutter);
    expect(readTarget(yard)).toBe(alder);

    await shakeWith(yard, alder, [20, 1.5, -10]);
    await settle(yard);
    expect(alder.get(VillagerJobTrait)?.job).toBe(VillagerJob.Woodlot);
    //  The plate marks it done first, and the marker waits, held from a
    //  lesson too.
    expect(isTrackedStepDone(yard.farm.world)).toBe(true);
    expect(isStepHoldingMarker(yard.farm.world)).toBe(true);
    expect(findMarkedWaypoint(yard.farm.world)).toBeUndefined();
    expect(readLed(yard)).toBe(GuideStep.RepairFarmhand);

    stepSeconds(yard.farm, trackedStepDoneSeconds);
    await settle(yard);
    expect(readPressed(yard)).toBeNull();
    expect(isStepHoldingMarker(yard.farm.world)).toBe(false);
    expect(readTarget(yard)).toBe(findHouse(yard, VillageHouse.Farmhand));
}, 120_000);

it("leads a step on another map down the road to it", async ({ scene }) => {
    const yard = await openFarm(scene);
    holdBuildCosts(yard);
    openRoad(yard);
    await standGuideAt(yard, GuideStep.RepairFarmhand);

    await pressStep(yard, GuideStep.HireWoodcutter);
    expect(readLed(yard)).toBe(GuideStep.RepairWoodcutter);
    expect(readTarget(yard)?.get(RoadTrait)?.to).toBe(FarmMap.Village);
}, 60_000);

it("leads a farm step past a reveal the chain has not reached to the chain's own goal", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    expect(readLed(yard)).toBe(GuideStep.Sow);

    //  The mill's site shows no ghost and takes no press before the
    //  chain reaches it.
    await pressStep(yard, GuideStep.BuildMill);
    expect(readPressed(yard)).toBe(GuideStep.BuildMill);
    expect(readLed(yard)).toBe(GuideStep.Sow);
    expect(readTarget(yard)).toBe(yard.plot);
}, 60_000);

it("guides one ask at a time: a pressed step clears a tracked good, and a tracked good the pressed step", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await standGuideAt(yard, GuideStep.RepairFarmhand);

    await trackGood(yard, FarmItem.Apple);
    await pressStep(yard, GuideStep.HireWoodcutter);
    expect(yard.farm.world.get(TrackedGoodTrait)?.item).toBeNull();
    expect(readPressed(yard)).toBe(GuideStep.HireWoodcutter);

    await trackGood(yard, FarmItem.Apple);
    expect(yard.farm.world.get(TrackedGoodTrait)?.item).toBe(FarmItem.Apple);
    expect(readPressed(yard)).toBeNull();
}, 60_000);

it("refuses a step that ends no Route step, and one already done", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await standGuideAt(yard, GuideStep.RepairWoodcutter);

    await pressStep(yard, GuideStep.RepairWoodcutter);
    expect(readPressed(yard)).toBeNull();

    //  Rowan's hire stands behind the chain.
    await pressStep(yard, GuideStep.HireFarmhand);
    expect(readPressed(yard)).toBeNull();
}, 60_000);

/** `end`'s span, which every Route step's end has. */
const requireSpan = (end: GuideStep) =>
    findPipSpan(end) ?? expect.unreachable(`no pip ends at ${end}`);

it("leads a step to what it waits on beyond its own steps: the order to Elsie's house then her hire, Isla's hire to the main mouth, and a step on a shut map to the chain's goal", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    holdBuildCosts(yard);
    await standGuideAt(yard, GuideStep.RepairWoodcutter);

    //  The merchant offers the order once Elsie bakes and the cart ran,
    //  and Elsie's hire waits on her house.
    standWorkshopBuilt(yard, villageBakery.name);
    await pressStep(yard, GuideStep.FillOrder);
    expect(readLed(yard)).toBe(GuideStep.RepairBaker);
    expect(readTarget(yard)).toBe(findHouse(yard, VillageHouse.Baker));
    const elsie =
        (await repairHouse(yard, VillageHouse.Baker)) ??
        expect.unreachable("Elsie did not move in");
    await settle(yard);
    expect(readLed(yard)).toBe(GuideStep.HireBaker);
    expect(readTarget(yard)).toBe(elsie);

    //  The craft street stands on the harbour, whose road is shut.
    await pressStep(yard, GuideStep.BuildCraftStreet);
    expect(readLed(yard)).toBe(GuideStep.RepairWoodcutter);
    expect(readTarget(yard)).toBe(findHouse(yard, VillageHouse.Woodcutter));

    //  Isla works behind the main mouth, and her job waits on the
    //  drift's door.
    openMap(yard, FarmMap.Harbour);
    openMap(yard, FarmMap.Mine);
    expect(
        findSpanLead(yard.farm.world, requireSpan(GuideStep.HireMiner)),
    ).toBe(GuideStep.MineWorkings);
}, 60_000);

it("leads an unbuilt workshop's step to its build after Hazel moved in early, its pip empty until it stands", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    //  Hazel moved in with neither workshop built: the chain stands at her
    //  hire.
    await standGuideAt(yard, GuideStep.Hire);

    await pressStep(yard, GuideStep.BuildMill);
    expect(readPressed(yard)).toBe(GuideStep.BuildMill);
    expect(readLed(yard)).toBe(GuideStep.BuildMill);
    //  The bakery's step opens at the first flour, which the mill makes.
    await pressStep(yard, GuideStep.BuildBakery);
    expect(readLed(yard)).toBe(GuideStep.BuildMill);
    //  Her move-in passed the grind, so with the mill standing the
    //  press leads to the bakery's build.
    standWorkshopBuilt(yard, mill.name);
    await settle(yard);
    expect(readLed(yard)).toBe(GuideStep.BuildBakery);

    const pips = readWorldChapter(yard.farm.world)?.pips ?? [];
    expect(pips.slice(1, 3)).toEqual([true, false]);
}, 60_000);

it("lets the latest press hold the guide when a good and a step are pressed in one step, either way", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await standGuideAt(yard, GuideStep.RepairFarmhand);
    const authority = requireAuthority(yard.farm.world);
    const writeStep = () =>
        writeCommand(authority, yard.player, {
            command: farm.commands.trackStep,
            payload: { step: GuideStep.HireWoodcutter },
        });
    const writeGood = () =>
        writeCommand(authority, yard.player, {
            command: farm.commands.trackGood,
            payload: { item: FarmItem.Apple, until: 0 },
        });

    writeStep();
    writeGood();
    await settle(yard);
    expect(yard.farm.world.get(TrackedGoodTrait)?.item).toBe(FarmItem.Apple);
    expect(readPressed(yard)).toBeNull();

    writeGood();
    writeStep();
    await settle(yard);
    expect(yard.farm.world.get(TrackedGoodTrait)?.item).toBeNull();
    expect(readPressed(yard)).toBe(GuideStep.HireWoodcutter);
}, 60_000);

it("marks no mill grinding a pressed step's own batch", async ({ scene }) => {
    const yard = await openFarm(scene);
    await standGuideAt(yard, GuideStep.Grind);
    standWorkshopBuilt(yard, mill.name);
    const grinder = findWorkshop(yard, mill.name);
    setTrait(requireAuthority(yard.farm.world), grinder, WorkshopTrait, {
        state: "working",
        units: 1,
        waitStartAtSeconds: readGameSeconds(yard.farm.world),
        waitHeldAtSeconds: null,
    });
    //  The first flour counts toward the bakery's step.
    await pressStep(yard, GuideStep.BuildBakery);

    expect(readLed(yard)).toBe(GuideStep.Grind);
    expect(findGuideWaypoint(yard.farm.world)).toMatchObject({
        entity: grinder,
        isWaiting: true,
    });
    expect(findMarkedWaypoint(yard.farm.world)).toBeUndefined();
    expect(readGoalWaitWords(yard.farm.world)).toBe("Under way");
}, 60_000);
