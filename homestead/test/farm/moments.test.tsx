// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    addOrSetTrait,
    addTrait,
    findTimeOfDay,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { removeItem } from "@spawnite/engine/inventory";
import {
    GatherableTrait,
    RequestBoardTrait,
    sleepBeats,
    SleepPhase,
    SleepTrait,
    TreeGrowth,
} from "../../src/kits/diorama-village";
import { barnRules, BarnTrait } from "../../src/farm/barn";
import { FarmCrop } from "../../src/farm/crops";
import {
    findGuideTarget,
    findGuideWaypoint,
    GuideStep,
    GuideTrait,
} from "../../src/farm/guide";
import { coinsNeed } from "../../src/farm/guide/buildCosts";
import { jobRules } from "../../src/farm/farmJob";
import { FarmItem } from "../../src/farm/items";
import {
    findMarkingMoment,
    GuideMoment,
    guideMoments,
    isMomentDone,
    MomentsTrait,
    isNeighbourGhostShown,
    readMarkingMoment,
    readMomentCrop,
    readMomentPrice,
    readSpeakingMoment,
} from "../../src/farm/moments";
import {
    patchPrices,
    PatchSignTrait,
    PatchTrait,
    CropSignTrait,
    PlotTrait,
    WateredTrait,
} from "../../src/farm/plot";
import {
    farmhouseDoorStand,
    innNightPrice,
    readDoorStand,
    reportSeconds,
    wakeHour,
    SleepDoorTrait,
} from "../../src/farm/sleep";
import { FarmCalendarTrait, FarmWeather } from "../../src/farm/weather";
import { SeedBinTrait } from "../../src/farm/woodlot";
import {
    treeSeedPrice,
    woodlotPosition,
    woodlotTree,
} from "../../src/farm/woodlot";
import { JobTrait } from "../../src/farm/jobs";
import { bakery, mill } from "../../src/farm/workshops";
import { barnSidePosition } from "../../src/farm/BarnTrough";
import { boardSidePosition, millSidePosition } from "../../src/scenes/Farm";
import {
    build,
    findBoard,
    findSavedLand,
    give,
    growWhole,
    it,
    leaveEarlier,
    farmRoadPosition,
    meadowPosition,
    openPatchAt,
    openRoad,
    openSavedFarm,
    writePatchOpen,
    press,
    readPosition,
    readSwingStand,
    findDoor,
    loadFarmWorld,
    openFarm,
    readRecord,
    sow,
    standAt,
    travel,
    villageRoadPosition,
    type Farmyard,
    repairHouse,
    shakeWith,
    standWorkshopBuilt,
    swingSeconds,
    chooseCrop,
} from "./farmyard";
import { awayPosition, findLarder, stockLarder } from "./bakeryYard";
import { holdBuildGoods } from "./guideYard";
import { villageBakery } from "../../src/farm/workshops";
import { Village } from "../../src/scenes/Village";
import { FarmMap, RoadTrait } from "../../src/farm/maps";
import {
    houseRules,
    HouseRepairTrait,
    VillageHouse,
} from "../../src/farm/houses";
import { villagePlaces } from "../../src/maps/villagePlaces";
import {
    GreeterTrait,
    greetingLeadSeconds,
    greetingSeconds,
    greeters,
} from "../../src/farm/greeters";

type Yard = Awaited<ReturnType<typeof openSavedFarm>>;

const readMoment = ({ farm }: Farmyard) => readMarkingMoment(farm.world);
const readTarget = ({ farm }: Farmyard) =>
    findMarkingMoment(farm.world)?.target;
const isDone = ({ farm }: Farmyard, moment: GuideMoment) =>
    isMomentDone(farm.world, moment);

/** Steps the farm a beat, so the moments answer what changed. */
async function settle({ farm }: Farmyard) {
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

/** Stands the guide's chain at `step`. */
async function atStep(yard: Farmyard, step: GuideStep) {
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, GuideTrait, { step });
    await settle(yard);
}

/** Counts every moment but `moments` done, so they alone can show. */
function only({ farm }: Farmyard, moments: readonly GuideMoment[]) {
    setTrait(requireAuthority(farm.world), farm.world, MomentsTrait, {
        due: [],
        done: guideMoments.filter((other) => !moments.includes(other)),
        crop: null,
    });
}

/** A fresh farm with only `moments` left to show. */
async function openFor(
    scene: Parameters<typeof openSavedFarm>[0],
    ...moments: GuideMoment[]
) {
    const yard = await openSavedFarm(scene, null);
    only(yard, moments);
    return yard;
}

/** `openFor` on the village, opened there rather than walked to. */
async function openVillageFor(
    scene: Parameters<typeof openSavedFarm>[0],
    ...moments: GuideMoment[]
) {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, moments);
    return yard;
}

/** Pins `requests` in the board's slots, in order, null for an empty
 *  one. */
async function pinSlots(yard: Farmyard, requests: (string | null)[]) {
    setTrait(
        requireAuthority(yard.farm.world),
        findBoard(yard),
        RequestBoardTrait,
        {
            slots: requests.map((request) => ({
                request,
                waitStartAtSeconds: null,
            })),
        },
    );
    await settle(yard);
}

const readCrop = ({ farm }: Farmyard) => readMomentCrop(farm.world);
const readSpeaker = ({ farm }: Farmyard) => readSpeakingMoment(farm.world);

/** Sows the home plot with `crop`, tilling it again first. */
async function sowWith(yard: Farmyard, crop: FarmCrop) {
    const authority = requireAuthority(yard.farm.world);
    setTrait(authority, yard.plot, PlotTrait, {
        state: "tilled",
        waitStartAtSeconds: null,
    });
    chooseCrop(yard, yard.plot, crop);
    await sow(yard);
    await settle(yard);
}

/** The farm `yard` saved, loaded again. */
const reload = (scene: Parameters<typeof openSavedFarm>[0], yard: Yard) =>
    openSavedFarm(scene, readRecord(yard.session));

it("marks the road and then a village plot's stake from Rowan's hire, until carrots are sown", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.AnotherCrop);
    holdBuildGoods(yard);
    openRoad(yard);
    //  Rowan sows the village's plots to their stakes, so the lesson
    //  waits for his hire.
    await atStep(yard, GuideStep.HireFarmhand);
    expect(yard.farm.world.get(MomentsTrait)?.due).not.toContain(
        GuideMoment.AnotherCrop,
    );
    expect(readMoment(yard)).toBeNull();

    await atStep(yard, GuideStep.Done);
    expect(readMoment(yard)).toBe(GuideMoment.AnotherCrop);
    expect(readTarget(yard)?.get(RoadTrait)?.to).toBe(FarmMap.Village);
    expect(readCrop(yard)).toBe(FarmCrop.Carrot);

    //  On the village the chain waits on a house's saving, so the lesson
    //  takes the marker.
    const village = await travel(scene, yard, farmRoadPosition);
    await atStep(village, GuideStep.Done);
    expect(readMoment(village)).toBe(GuideMoment.AnotherCrop);
    expect(readTarget(village)?.has(CropSignTrait)).toBe(true);
    await sowWith(village, FarmCrop.Carrot);
    expect(readMoment(village)).toBeNull();
    expect(isDone(village, GuideMoment.AnotherCrop)).toBe(true);

    //  The carrots gone, only the save can say the moment was done.
    setTrait(requireAuthority(village.farm.world), village.plot, PlotTrait, {
        state: "tilled",
        waitStartAtSeconds: null,
    });
    const record = readRecord(yard.session);
    //  Both maps' scenes share one frame, which the devtools tree of two
    //  headless worlds overflows on, so the first goes first.
    await village.farm.unmount();
    const next = await openSavedFarm(scene, record, Village);
    await atStep(next, GuideStep.Done);

    expect(isDone(next, GuideMoment.AnotherCrop)).toBe(true);
    expect(readMoment(next)).toBeNull();
}, 90_000);

it("keeps the corn an older save's lesson asked for through a reload, and ends at any crop but wheat sown", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.AnotherCrop);
    holdBuildGoods(yard);
    openRoad(yard);
    await atStep(yard, GuideStep.Done);
    expect(readMoment(yard)).toBe(GuideMoment.AnotherCrop);
    //  The farm's board once asked for corn, and the lesson took it up.
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, MomentsTrait, {
        crop: FarmCrop.Corn,
    });

    const next = await reload(scene, yard);
    await atStep(next, GuideStep.Done);
    expect(readMoment(next)).toBe(GuideMoment.AnotherCrop);
    expect(readCrop(next)).toBe(FarmCrop.Corn);

    //  Carrots are not the crop it asked for, and end it all the same:
    //  the stake's picker is what it teaches.
    const village = await travel(scene, next, farmRoadPosition);
    expect(isDone(village, GuideMoment.AnotherCrop)).toBe(false);
    await sowWith(village, FarmCrop.Carrot);
    expect(isDone(village, GuideMoment.AnotherCrop)).toBe(true);
}, 90_000);

it("asks for carrots at a village plot's stake", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null, Village);
    holdBuildGoods(yard);
    only(yard, [GuideMoment.AnotherCrop]);
    openRoad(yard);
    await atStep(yard, GuideStep.HireFarmhand);
    expect(yard.farm.world.get(MomentsTrait)?.due).not.toContain(
        GuideMoment.AnotherCrop,
    );
    expect(readMoment(yard)).toBeNull();

    await atStep(yard, GuideStep.Done);

    expect(readMoment(yard)).toBe(GuideMoment.AnotherCrop);
    expect(readCrop(yard)).toBe(FarmCrop.Carrot);
    expect(readTarget(yard)?.has(CropSignTrait)).toBe(true);
}, 60_000);

it("keeps a build's marker while the player can fetch its goods or earn its coins now, and gives it to a lesson once every crop grows", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.NewPlot);
    await build(yard, mill, millSidePosition);
    await atStep(yard, GuideStep.BuildBakery);
    expect(findGuideWaypoint(yard.farm.world)?.need).toBe(FarmItem.Wood);
    expect(readMoment(yard)).toBeNull();

    //  Short of coins, with the home plot tilled for a sowing.
    give(yard, bakery.cost.items);
    await settle(yard);
    expect(findGuideWaypoint(yard.farm.world)?.need).toBe(coinsNeed);
    expect(readMoment(yard)).toBeNull();

    //  Sown and watered for its stage: nothing to do until it ripens.
    const authority = requireAuthority(yard.farm.world);
    setTrait(authority, yard.plot, PlotTrait, {
        state: "seeded",
        waitStartAtSeconds: readGameSeconds(yard.farm.world),
    });
    addOrSetTrait(authority, yard.plot, WateredTrait, {
        state: "seeded",
        atSeconds: readGameSeconds(yard.farm.world),
    });
    await settle(yard);
    expect(findGuideWaypoint(yard.farm.world)?.isResting).toBe(true);
    expect(readMoment(yard)).toBe(GuideMoment.NewPlot);
}, 60_000);

it("marks the meadow patch once the mill stands, until it opens", async ({
    scene,
}) => {
    //  At the chain's end, which marks nothing, the lesson alone leads.
    const yard = await openFor(scene, GuideMoment.NewPlot);
    await atStep(yard, GuideStep.Done);
    expect(readMoment(yard)).toBeNull();

    await build(yard, mill, millSidePosition);
    await atStep(yard, GuideStep.Done);
    //  Short of the meadow's price, the marker leads to the coins first:
    //  the home plot, tilled for a sowing.
    expect(readMoment(yard)).toBe(GuideMoment.NewPlot);
    expect(findMarkingMoment(yard.farm.world)).toEqual({
        moment: GuideMoment.NewPlot,
        target: yard.plot,
        need: coinsNeed,
    });

    give(yard, {}, patchPrices.meadow);
    await settle(yard);
    //  The sign, where the press that buys it is.
    const patch = readTarget(yard)?.get(PatchSignTrait)?.patch;
    expect(readMoment(yard)).toBe(GuideMoment.NewPlot);
    expect(patch?.get(PatchTrait)?.open).toBe(false);
    expect(readPosition(patch ?? expect.unreachable()).x).toBe(
        meadowPosition[0],
    );

    await openPatchAt(yard, meadowPosition);
    await settle(yard);
    expect(readMoment(yard)).toBeNull();

    if (patch) {
        const size = patch.get(PatchTrait) ?? expect.unreachable();
        setTrait(requireAuthority(yard.farm.world), patch, PatchTrait, {
            ...size,
            open: false,
        });
    }
    const next = await reload(scene, yard);
    await atStep(next, GuideStep.BuildBakery);

    expect(isDone(next, GuideMoment.NewPlot)).toBe(true);
    expect(readMoment(next)).toBeNull();
}, 60_000);

it("rests the meadow's marker over a growing crop while a short wallet has nothing to earn now", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.NewPlot);
    await build(yard, mill, millSidePosition);
    await atStep(yard, GuideStep.BuildBakery);
    give(yard, bakery.cost.items);
    const authority = requireAuthority(yard.farm.world);
    //  Sown and watered for its stage: nothing to do until it ripens.
    setTrait(authority, yard.plot, PlotTrait, {
        state: "seeded",
        waitStartAtSeconds: readGameSeconds(yard.farm.world),
    });
    addOrSetTrait(authority, yard.plot, WateredTrait, {
        state: "seeded",
        atSeconds: readGameSeconds(yard.farm.world),
    });
    await settle(yard);

    expect(findMarkingMoment(yard.farm.world)).toEqual({
        moment: GuideMoment.NewPlot,
        target: yard.plot,
        need: coinsNeed,
        isResting: true,
    });
}, 60_000);

it("marks the road to the farm's seed bin once the woodlot opens, a spot once a seed is held, nothing while it grows, then the grown tree until it is felled", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.Woodlot]);
    await repairHouse(yard, VillageHouse.Farmhand);
    await atStep(yard, GuideStep.Done);
    expect(readMoment(yard)).toBeNull();

    await openPatchAt(yard, woodlotPosition);
    await settle(yard);
    //  Short of a seed's price, the marker leads to the coins first: a
    //  village plot to till.
    expect(readMoment(yard)).toBe(GuideMoment.Woodlot);
    expect(readTarget(yard)?.has(PlotTrait)).toBe(true);
    expect(findMarkingMoment(yard.farm.world)?.need).toBe(coinsNeed);

    give(yard, {}, treeSeedPrice);
    await settle(yard);
    expect(readTarget(yard)?.get(RoadTrait)?.to).toBe(FarmMap.Farm);

    give(yard, { [FarmItem.TreeSeed]: 1 });
    await settle(yard);
    const spot = readTarget(yard) ?? expect.unreachable("no spot marked");
    expect(spot.get(GatherableTrait)?.isPlanted).toBe(true);

    await standAt(yard, readSwingStand(spot));
    press(yard, spot);
    await settle(yard);
    //  The lesson waits while the tree grows, and leads to it grown.
    expect(readMoment(yard)).toBeNull();
    expect(isDone(yard, GuideMoment.Woodlot)).toBe(false);
    growWhole(yard, spot);
    await settle(yard);
    expect(readTarget(yard)).toBe(spot);

    for (let swing = 0; swing < woodlotTree.hits; swing += 1) {
        stepSeconds(yard.farm, swingSeconds);
        press(yard, spot);
    }
    await settle(yard);
    expect(isDone(yard, GuideMoment.Woodlot)).toBe(true);

    setTrait(requireAuthority(yard.farm.world), spot, GatherableTrait, {
        state: "empty",
        waitStartAtSeconds: null,
    });
    const next = await openSavedFarm(scene, readRecord(yard.session), Village);
    await settle(next);

    expect(isDone(next, GuideMoment.Woodlot)).toBe(true);
    expect(readMoment(next)).toBeNull();
}, 60_000);

it("marks the wheat for the barn's feed and then its trough from the first afternoon on the village, a bed through the fed night, and the trough again until the morning's gather", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    await atHour(yard, 10);
    only(yard, [GuideMoment.Barn]);
    await atStep(yard, GuideStep.Done);
    openRoad(yard);
    await settle(yard);
    expect(readMoment(yard)).toBeNull();

    await atHour(yard, barnRules.duskHour - 2);
    //  Due once, it stays through the next morning. A bag short of the
    //  feed is led to the wheat, since the trough takes no press yet.
    await atHour(yard, 10);
    expect(readMoment(yard)).toBe(GuideMoment.Barn);
    expect(readTarget(yard)?.has(BarnTrait)).toBe(false);
    expect(findMarkingMoment(yard.farm.world)?.need).toBe(FarmItem.Wheat);

    give(yard, { [FarmItem.Wheat]: barnRules.feedWheat });
    await settle(yard);
    const barn = readTarget(yard);
    expect(barn?.has(BarnTrait)).toBe(true);
    await standAt(yard, barnSidePosition);
    press(yard, barn ?? expect.unreachable());
    await settle(yard);
    //  Fed, nothing waits to gather until the dawn, and by day no bed
    //  brings it.
    expect(readMoment(yard)).toBeNull();
    expect(isDone(yard, GuideMoment.Barn)).toBe(false);

    //  At bedtime, a bed the wallet covers brings the dawn.
    give(yard, {}, innNightPrice);
    await atHour(yard, barnRules.duskHour + 2);
    expect(readMoment(yard)).toBe(GuideMoment.Barn);
    expect(readTarget(yard)?.has(SleepDoorTrait)).toBe(true);

    const authority = requireAuthority(yard.farm.world);
    if (barn)
        setTrait(authority, barn, BarnTrait, {
            fed: false,
            eggs: barnRules.eggs,
            milk: barnRules.milk,
        });
    await settle(yard);
    expect(readTarget(yard)).toBe(barn);
    stepSeconds(yard.farm, swingSeconds);
    press(yard, barn ?? expect.unreachable());
    await settle(yard);
    expect(isDone(yard, GuideMoment.Barn)).toBe(true);

    removeItem(authority, yard.character, {
        item: FarmItem.Egg,
        count: barnRules.eggs,
    });
    removeItem(authority, yard.character, {
        item: FarmItem.Milk,
        count: barnRules.milk,
    });
    const next = await openSavedFarm(scene, readRecord(yard.session), Village);
    await settle(next);

    expect(isDone(next, GuideMoment.Barn)).toBe(true);
    expect(readMoment(next)).toBeNull();
}, 60_000);

it("leaves the woodlot's lesson until Rowan's house stands repaired, then teaches it at the next house short of wood", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.Woodlot]);
    openRoad(yard);
    give(yard, {}, patchPrices.woodlot * 3);
    const isDue = () =>
        !!yard.farm.world.get(MomentsTrait)?.due.includes(GuideMoment.Woodlot);
    await atStep(yard, GuideStep.RepairFarmhand);
    //  Before Rowan's house stands, the woodlot's lesson waits, and the
    //  stage's wood leads.
    expect(isDue()).toBe(false);
    expect(readMoment(yard)).toBeNull();
    expect(findGuideWaypoint(yard.farm.world)?.need).toBe(FarmItem.Wood);

    await repairHouse(yard, VillageHouse.Farmhand);
    await atStep(yard, GuideStep.RepairWoodcutter);
    expect(isDue()).toBe(true);

    await openPatchAt(yard, woodlotPosition);
    await settle(yard);
    //  Open with nothing grown, the stand's wood leads again.
    expect(readMoment(yard)).toBeNull();
    expect(findGuideWaypoint(yard.farm.world)?.need).toBe(FarmItem.Wood);
}, 60_000);

it("keeps a saved woodlot lesson already under way off the marker until Rowan's house stands repaired", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.Woodlot]);
    //  Due in a save made before its wait, as a restored lesson is.
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, MomentsTrait, {
        due: [GuideMoment.Woodlot],
    });
    openRoad(yard);
    give(yard, {}, patchPrices.woodlot * 3);
    //  At the chain's end, which marks nothing.
    await atStep(yard, GuideStep.Done);
    expect(readMoment(yard)).toBeNull();

    await repairHouse(yard, VillageHouse.Farmhand);
    await settle(yard);
    expect(readMoment(yard)).toBe(GuideMoment.Woodlot);

    await openPatchAt(yard, woodlotPosition);
    await settle(yard);
    //  Past the chain, nothing keeps the marker, so the open lot with
    //  nothing grown leads on to a tree seed, sold at the farm's bin.
    expect(readMoment(yard)).toBe(GuideMoment.Woodlot);
    expect(findMarkingMoment(yard.farm.world)?.target.get(RoadTrait)?.to).toBe(
        FarmMap.Farm,
    );
}, 60_000);

it("marks the village's cheapest locked plot once its farmhand shakes on the fields' job, until one opens", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.VillagePlot]);
    openRoad(yard);
    //  Past the chain, whose house sites would keep the marker from the
    //  stony patch's price.
    await atStep(yard, GuideStep.Done);
    expect(readMoment(yard)).toBeNull();

    const rowan =
        (await repairHouse(yard, VillageHouse.Farmhand)) ??
        expect.unreachable("no farmhand moved in");
    give(yard, {}, patchPrices.stony);
    await settle(yard);
    //  Moved in, he works nothing until the handshake.
    expect(readMoment(yard)).toBeNull();

    addTrait(requireAuthority(yard.farm.world), rowan, JobTrait);
    await settle(yard);
    expect(readMoment(yard)).toBe(GuideMoment.VillagePlot);
    const sign = readTarget(yard) ?? expect.unreachable("no sign marked");
    expect(sign.get(PatchSignTrait)?.patch?.get(PatchTrait)?.price).toBe(
        patchPrices.stony,
    );

    await openPatchAt(yard, villagePlaces.stony);
    await settle(yard);
    expect(readMoment(yard)).toBeNull();
    expect(isDone(yard, GuideMoment.VillagePlot)).toBe(true);
}, 60_000);

it("leads a village plot's or a shut woodlot's lesson from the farm down the road to the village, not to the farm's own patch or seed bin", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);
    only(village, [GuideMoment.VillagePlot, GuideMoment.Woodlot]);
    openRoad(village);
    await atStep(village, GuideStep.RepairFarmhand);
    const rowan =
        (await repairHouse(village, VillageHouse.Farmhand)) ??
        expect.unreachable("no farmhand moved in");
    addTrait(requireAuthority(village.farm.world), rowan, JobTrait);
    await settle(village);
    expect(village.farm.world.get(MomentsTrait)?.due).toEqual(
        expect.arrayContaining([GuideMoment.VillagePlot, GuideMoment.Woodlot]),
    );

    const farm = await travel(scene, village, villageRoadPosition);
    await atStep(farm, GuideStep.Done);
    expect(readMoment(farm)).toBe(GuideMoment.VillagePlot);
    expect(readTarget(farm)?.get(RoadTrait)?.to).toBe(FarmMap.Village);

    //  The card counts the coins toward the price the arrow leads for.
    expect(readMomentPrice(farm.farm.world, GuideMoment.VillagePlot)).toBe(
        patchPrices.stony,
    );

    only(farm, [GuideMoment.Woodlot]);
    setTrait(requireAuthority(farm.farm.world), farm.farm.world, MomentsTrait, {
        due: [GuideMoment.Woodlot],
    });
    await settle(farm);
    expect(readMoment(farm)).toBe(GuideMoment.Woodlot);
    expect(readTarget(farm)?.get(RoadTrait)?.to).toBe(FarmMap.Village);
    expect(readMomentPrice(farm.farm.world, GuideMoment.Woodlot)).toBe(
        patchPrices.woodlot,
    );
}, 90_000);

it("leads an open woodlot's lesson from the farm down the road to a grown tree, waits while one grows, and leads to the seed bin while the lot stands empty", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    only(first, [GuideMoment.Woodlot]);
    await repairHouse(first, VillageHouse.Farmhand);
    openRoad(first);
    await writePatchOpen(first, woodlotPosition);
    await atStep(first, GuideStep.Done);
    /** Stands the village's first woodlot spot in `state`. */
    const standSpot = (yard: Farmyard, state: "whole" | "sprout" | "empty") => {
        const spot =
            yard.farm.world
                .query(GatherableTrait)
                .find((entity) => entity.get(GatherableTrait)?.isPlanted) ??
            expect.unreachable("no woodlot spot");
        setTrait(requireAuthority(yard.farm.world), spot, GatherableTrait, {
            state,
            waitStartAtSeconds:
                state === "sprout" ? readGameSeconds(yard.farm.world) : null,
        });
    };

    standSpot(first, "whole");
    const grown = await travel(scene, first, villageRoadPosition);
    await atStep(grown, GuideStep.Done);
    expect(readMoment(grown)).toBe(GuideMoment.Woodlot);
    expect(readTarget(grown)?.get(RoadTrait)?.to).toBe(FarmMap.Village);

    const second = await travel(scene, grown, farmRoadPosition);
    standSpot(second, "sprout");
    const growing = await travel(scene, second, villageRoadPosition);
    await atStep(growing, GuideStep.Done);
    expect(readMoment(growing)).toBeNull();

    const third = await travel(scene, growing, farmRoadPosition);
    standSpot(third, "empty");
    const empty = await travel(scene, third, villageRoadPosition);
    give(empty, {}, treeSeedPrice);
    await atStep(empty, GuideStep.Done);
    expect(readTarget(empty)?.has(SeedBinTrait)).toBe(true);
}, 120_000);

it("leads the woodlot's lesson from the farm down the road once a tree left growing on the village has grown", async ({
    scene,
}) => {
    const village = await openSavedFarm(scene, null, Village);
    only(village, [GuideMoment.Woodlot]);
    await repairHouse(village, VillageHouse.Farmhand);
    openRoad(village);
    await writePatchOpen(village, woodlotPosition);
    const { world } = village.farm;
    const spot =
        world
            .query(GatherableTrait)
            .find((entity) => entity.get(GatherableTrait)?.isPlanted) ??
        expect.unreachable("no woodlot spot");
    setTrait(requireAuthority(world), spot, GatherableTrait, {
        state: "young",
        waitStartAtSeconds: readGameSeconds(world),
    });
    const farm = await travel(scene, village, villageRoadPosition);
    await atStep(farm, GuideStep.Done);
    expect(readMoment(farm)).toBeNull();

    leaveEarlier(
        farm,
        FarmMap.Village,
        woodlotTree.plant.growSeconds[TreeGrowth.Young],
    );
    await settle(farm);
    expect(readMoment(farm)).toBe(GuideMoment.Woodlot);
    expect(readTarget(farm)?.get(RoadTrait)?.to).toBe(FarmMap.Village);
}, 90_000);

it("shows the house's arrow for its first seconds after an evening greeting, then leads to the inn", async ({
    scene,
}) => {
    const village = await openVillageFor(scene, GuideMoment.Inn);
    give(village, {}, innNightPrice);
    await atHour(village, 21);
    await atStep(village, GuideStep.MeetElder);
    const [x, y, z] = greeters[FarmMap.Village].position;
    await standAt(village, [x, y + 0.5, z - 1.2]);
    stepSeconds(village.farm, greetingSeconds + 0.2);
    await settle(village);
    expect(findGuideTarget(village.farm.world)?.has(HouseRepairTrait)).toBe(
        true,
    );
    expect(readMoment(village)).toBeNull();

    stepSeconds(village.farm, greetingLeadSeconds);
    await settle(village);
    expect(readMoment(village)).toBe(GuideMoment.Inn);
}, 90_000);

it("keeps the marker on the house the elder asked for, and past the player's first reach while the bag holds its goods", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    holdBuildGoods(yard);
    only(yard, [GuideMoment.Barn]);
    openRoad(yard);
    await atHour(yard, barnRules.duskHour - 2);
    await atStep(yard, GuideStep.MeetElder);
    const [x, y, z] = greeters[FarmMap.Village].position;
    await standAt(yard, [x, y + 0.5, z + 1.2]);
    stepSeconds(yard.farm, greetingSeconds + 0.2);
    await settle(yard);
    expect(findGuideTarget(yard.farm.world)?.has(HouseRepairTrait)).toBe(true);
    expect(readMoment(yard)).toBeNull();

    const house = houseRules[VillageHouse.Farmhand];
    const [houseX, houseY, houseZ] = house.position;
    await standAt(yard, [houseX, houseY + 0.5, houseZ + house.depth / 2 + 1]);
    await settle(yard);
    expect(readMoment(yard)).toBeNull();
}, 60_000);

it("teaches the barn on the village's first afternoon and the inn over it at bedtime", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.Barn, GuideMoment.Inn]);
    holdBuildGoods(yard);
    openRoad(yard);
    await atStep(yard, GuideStep.Done);
    await atHour(yard, barnRules.duskHour - 2);
    expect(readMoment(yard)).toBe(GuideMoment.Barn);

    await atHour(yard, 21);
    expect(readMoment(yard)).toBe(GuideMoment.Inn);
}, 60_000);

it("loads a save whose lessons still name the orchard's and the pie's, and drops both", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const record = readRecord(yard.session);
    const land = findSavedLand(record);
    if (!land) throw new Error("the record keeps no land");
    Object.assign(land, {
        moments: {
            due: ["orchard", "larder"],
            done: ["pie", "sleep"],
            crop: null,
        },
        replay: ["pie", "orchard", "book"],
    });

    const next = await openSavedFarm(scene, record);

    expect(isDone(next, GuideMoment.Sleep)).toBe(true);
    const { due, done, replay } = next.farm.world.get(MomentsTrait) ?? {};
    expect(due).toContain(GuideMoment.Larder);
    expect(replay).toContain(GuideMoment.Book);
    for (const retired of ["orchard", "pie"])
        expect([due, done, replay].flat()).not.toContain(retired);
}, 60_000);

it("leaves the village bakery's site to the chain's own step, then marks the larder once Elsie takes her job, until it is first filled", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.VillageBakery, GuideMoment.Larder]);
    await atStep(yard, GuideStep.Done);
    openRoad(yard);
    give(yard, {}, 1_000);
    await settle(yard);
    expect(readMoment(yard)).toBeNull();

    const baker = await repairHouse(yard, VillageHouse.Baker);
    if (!baker) throw new Error("the baker did not move in");
    await settle(yard);
    expect(readMoment(yard)).toBeNull();
    expect(yard.farm.world.get(MomentsTrait)?.due).not.toContain(
        GuideMoment.VillageBakery,
    );

    standWorkshopBuilt(yard, villageBakery.name);
    await settle(yard);
    expect(readMoment(yard)).toBeNull();

    await shakeWith(yard, baker, awayPosition);
    await settle(yard);
    expect(readMoment(yard)).toBe(GuideMoment.Larder);
    expect(readTarget(yard)).toBe(findLarder(yard));

    stockLarder(yard, { [FarmItem.Flour]: 2 });
    await settle(yard);
    expect(readMoment(yard)).toBeNull();
    expect(isDone(yard, GuideMoment.Larder)).toBe(true);
}, 60_000);

/** Puts the farm's day at `hour`, settled. */
async function atHour(yard: Farmyard, hour: number) {
    setTimeOfDay(requireAuthority(yard.farm.world), hour);
    await settle(yard);
}

it("marks the farmhouse door on the first evening, until a night is slept, and never on the next", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.Sleep);
    await atStep(yard, GuideStep.Done);
    await atHour(yard, 12);
    expect(readMoment(yard)).toBeNull();

    await atHour(yard, 21);
    const door = readTarget(yard);
    expect(readMoment(yard)).toBe(GuideMoment.Sleep);
    expect(door?.has(SleepDoorTrait)).toBe(true);

    await standAt(yard, farmhouseDoorStand);
    press(yard, door ?? expect.unreachable());
    stepSeconds(
        yard.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
    await settle(yard);
    expect(isDone(yard, GuideMoment.Sleep)).toBe(true);

    await atHour(yard, 21);
    expect(readMoment(yard)).toBeNull();
    const next = await reload(scene, yard);
    await atStep(next, GuideStep.Done);
    await atHour(next, 21);

    expect(readMoment(next)).toBeNull();
}, 60_000);

it("marks the farmhouse door over the chain's goal on the farm's first evening alone, and leaves later evenings to the chain", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.Sleep);
    await atStep(yard, GuideStep.Sow);
    await atHour(yard, 12);
    expect(readMoment(yard)).toBeNull();

    await atHour(yard, 21);
    expect(readMoment(yard)).toBe(GuideMoment.Sleep);
    expect(readTarget(yard)?.has(SleepDoorTrait)).toBe(true);

    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, FarmCalendarTrait, { day: 1 });
    await settle(yard);
    expect(readMoment(yard)).toBeNull();
    expect(isDone(yard, GuideMoment.Sleep)).toBe(false);
}, 60_000);

it("marks the inn's door on the village from bedtime, until a night is slept there", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.Inn);
    await atStep(yard, GuideStep.Done);
    await atHour(yard, 21);
    expect(readMoment(yard)).toBeNull();
    const village = await travel(scene, yard, farmRoadPosition);
    give(village, {}, innNightPrice);
    await atHour(village, 12);
    expect(readMoment(village)).toBeNull();

    await atHour(village, 21);
    const door = readTarget(village);
    expect(readMoment(village)).toBe(GuideMoment.Inn);
    expect(door?.get(SleepDoorTrait)?.price).toBe(innNightPrice);

    const { x, y, z } = readPosition(door ?? expect.unreachable());
    await standAt(village, readDoorStand([x, y, z]));
    press(village, door ?? expect.unreachable());
    stepSeconds(
        village.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
    await settle(village);
    expect(isDone(village, GuideMoment.Inn)).toBe(true);
    await atHour(village, 21);
    expect(readMoment(village)).toBeNull();
}, 120_000);

it("keeps the walk to the elder over the inn at bedtime, then marks the inn at bedtime alone, keeps the lesson through a reload, and ends it at a night there", async ({
    scene,
}) => {
    const village = await openVillageFor(scene, GuideMoment.Inn);
    await atStep(village, GuideStep.MeetElder);
    give(village, {}, innNightPrice);
    await atHour(village, 21);
    expect(findGuideTarget(village.farm.world)?.has(GreeterTrait)).toBe(true);
    expect(readMoment(village)).toBeNull();

    await atStep(village, GuideStep.RepairFarmhand);
    await atHour(village, 12);
    expect(findGuideTarget(village.farm.world)).toBeDefined();
    expect(readMoment(village)).toBeNull();

    await atHour(village, 21);
    expect(readMoment(village)).toBe(GuideMoment.Inn);
    expect(readTarget(village)?.get(SleepDoorTrait)?.price).toBe(innNightPrice);
    //  By day the lesson waits and the chain's goal has the marker back.
    await atHour(village, 12);
    expect(readMoment(village)).toBeNull();
    const { world, session } = loadFarmWorld(readRecord(village.session));
    await village.farm.unmount();
    const next = await openFarm(scene, Village, { world });
    //  Restored by day, when nothing would raise it again.
    expect(next.farm.world.get(MomentsTrait)?.due).toContain(GuideMoment.Inn);
    //  The wallet keeps in the engine's saves, which this load leaves out.
    give(next, {}, innNightPrice);
    await atStep(next, GuideStep.RepairFarmhand);
    await atHour(next, 21);
    const door = readTarget(next);
    expect(readMoment(next)).toBe(GuideMoment.Inn);

    const { x, y, z } = readPosition(door ?? expect.unreachable());
    await standAt(next, readDoorStand([x, y, z]));
    press(next, door ?? expect.unreachable());
    stepSeconds(
        next.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            reportSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
    await settle(next);
    expect(isDone(next, GuideMoment.Inn)).toBe(true);
    expect(readMoment(next)).toBeNull();
    const again = loadFarmWorld(readRecord(session)).world;
    await next.farm.unmount();
    const last = await openFarm(scene, Village, { world: again });
    expect(isDone(last, GuideMoment.Inn)).toBe(true);
}, 120_000);

it("leads a player who walks home from the inn's lesson to the farmhouse door, and ends it at a night there", async ({
    scene,
}) => {
    const village = await openVillageFor(scene, GuideMoment.Inn);
    await atStep(village, GuideStep.Done);
    give(village, {}, innNightPrice);
    await atHour(village, 21);
    expect(readMoment(village)).toBe(GuideMoment.Inn);
    expect(readTarget(village)?.get(SleepDoorTrait)?.price).toBe(innNightPrice);

    const home = await travel(scene, village, villageRoadPosition);
    await settle(home);
    const door = readTarget(home);
    expect(readMoment(home)).toBe(GuideMoment.Inn);
    expect(door?.get(SleepDoorTrait)?.price).toBe(0);
    await standAt(home, farmhouseDoorStand);
    press(home, door ?? expect.unreachable());
    stepSeconds(
        home.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            reportSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
    await settle(home);

    expect(isDone(home, GuideMoment.Inn)).toBe(true);
}, 120_000);

it("leads a short wallet from the inn to the coins first", async ({
    scene,
}) => {
    const village = await openVillageFor(scene, GuideMoment.Inn);
    await atStep(village, GuideStep.Done);
    //  Wheat sells at the farm's stall, so the coins lie down the road.
    give(village, { [FarmItem.Wheat]: 5 });

    await atHour(village, 21);

    expect(readMoment(village)).toBe(GuideMoment.Inn);
    const marked = findMarkingMoment(village.farm.world);
    expect(marked?.need).toBe(coinsNeed);
    expect(marked?.target.get(RoadTrait)?.to).toBe(FarmMap.Farm);
}, 120_000);

it("keeps the inn's lesson for the next village evening after a farmhouse night, where a short wallet saw only the coins", async ({
    scene,
}) => {
    const village = await openVillageFor(scene, GuideMoment.Inn);
    await atStep(village, GuideStep.Done);
    //  Wheat sells at the farm's stall, so the coins lie down the road.
    give(village, { [FarmItem.Wheat]: 5 });
    await atHour(village, 21);
    expect(readTarget(village)?.get(RoadTrait)?.to).toBe(FarmMap.Farm);

    const home = await travel(scene, village, villageRoadPosition);
    await settle(home);
    await standAt(home, farmhouseDoorStand);
    press(home, readTarget(home) ?? expect.unreachable());
    stepSeconds(
        home.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            reportSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
    await settle(home);

    expect(findTimeOfDay(home.farm.world)).toBeLessThan(wakeHour + 0.5);
    expect(isDone(home, GuideMoment.Inn)).toBe(false);
    //  The next village evening, with the price in hand, it marks the inn.
    const back = await travel(scene, home, farmRoadPosition);
    give(back, {}, innNightPrice);
    await atHour(back, 21);
    expect(readMoment(back)).toBe(GuideMoment.Inn);
    expect(readTarget(back)?.get(SleepDoorTrait)?.price).toBe(innNightPrice);
}, 120_000);

it("keeps the farmhouse lesson off the inn, and open after a night there", async ({
    scene,
}) => {
    const village = await openVillageFor(scene, GuideMoment.Sleep);
    await atStep(village, GuideStep.Done);
    give(village, {}, innNightPrice);

    await atHour(village, 21);
    expect(readMoment(village)).toBeNull();
    const { x, y, z } = readPosition(findDoor(village));
    await standAt(village, readDoorStand([x, y, z]));
    press(village, findDoor(village));
    stepSeconds(
        village.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            reportSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
    await settle(village);

    expect(isDone(village, GuideMoment.Sleep)).toBe(false);
}, 120_000);

/** Today's rain from 9 to 13, or a clear day, with the hour at 10. */
async function rainToday(yard: Farmyard, isRaining: boolean) {
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, FarmCalendarTrait, {
        spell: isRaining
            ? { weather: FarmWeather.Rain, fromHour: 9, toHour: 13 }
            : null,
    });
    await atHour(yard, 10);
}

it("says the keeper's line on the first rain over the crop lesson's and the chain's, with no marker of its own, until the rain stops", async ({
    scene,
}) => {
    const yard = await openFor(
        scene,
        GuideMoment.Rain,
        GuideMoment.AnotherCrop,
    );
    holdBuildGoods(yard);
    openRoad(yard);
    await rainToday(yard, false);
    await atStep(yard, GuideStep.Done);
    expect(readSpeaker(yard)).toBe(GuideMoment.AnotherCrop);

    await rainToday(yard, true);
    expect(readSpeaker(yard)).toBe(GuideMoment.Rain);
    expect(readMoment(yard)).toBe(GuideMoment.AnotherCrop);
    //  The chain's stall line stands at the sale; the rain's speaks over it.
    await atStep(yard, GuideStep.Sell);
    expect(readSpeaker(yard)).toBe(GuideMoment.Rain);
    expect(isDone(yard, GuideMoment.Rain)).toBe(false);

    await rainToday(yard, false);
    expect(isDone(yard, GuideMoment.Rain)).toBe(true);
    expect(readSpeaker(yard)).toBeNull();
    await rainToday(yard, true);
    expect(readSpeaker(yard)).toBeNull();

    const next = await reload(scene, yard);
    await rainToday(next, true);

    expect(readSpeaker(next)).not.toBe(GuideMoment.Rain);
}, 60_000);

it("holds the board's line while every slot waits for its next request, and says it once one pins", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.Neighbour);
    await atStep(yard, GuideStep.Gather);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), findBoard(yard), RequestBoardTrait, {
        slots: [null, null, null].map(() => ({
            request: null,
            waitStartAtSeconds: readGameSeconds(world),
        })),
    });
    await settle(yard);
    expect(readSpeaker(yard)).toBeNull();

    await pinSlots(yard, ["porridge-wheat", null, null]);
    expect(readSpeaker(yard)).toBe(GuideMoment.Neighbour);
}, 60_000);

it("has the board name its goal at its reveal until the player stands at it, and shows Hazel's ghost until she moves in", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.Neighbour);
    expect(readSpeaker(yard)).toBeNull();
    expect(isNeighbourGhostShown(yard.farm.world)).toBe(false);

    await atStep(yard, GuideStep.Gather);
    expect(readSpeaker(yard)).toBe(GuideMoment.Neighbour);
    expect(isNeighbourGhostShown(yard.farm.world)).toBe(true);

    await standAt(yard, boardSidePosition);
    await settle(yard);
    expect(isDone(yard, GuideMoment.Neighbour)).toBe(true);
    expect(readSpeaker(yard)).toBeNull();

    const next = await reload(scene, yard);
    await atStep(next, GuideStep.Gather);
    expect(readSpeaker(next)).toBeNull();

    setTrait(
        requireAuthority(next.farm.world),
        findBoard(next),
        RequestBoardTrait,
        { reputation: jobRules.reputationMark - 1 },
    );
    await settle(next);
    expect(isNeighbourGhostShown(next.farm.world)).toBe(true);
    setTrait(
        requireAuthority(next.farm.world),
        findBoard(next),
        RequestBoardTrait,
        { reputation: jobRules.reputationMark },
    );
    stepSeconds(next.farm, 0.5);
    await settle(next);
    expect(isNeighbourGhostShown(next.farm.world)).toBe(false);
}, 60_000);

it("fires no moment and points none while the night report stands, and goes on once it is dismissed", async ({
    scene,
}) => {
    const yard = await openFor(
        scene,
        GuideMoment.Rain,
        GuideMoment.AnotherCrop,
    );
    holdBuildGoods(yard);
    openRoad(yard);
    await rainToday(yard, false);
    await atStep(yard, GuideStep.Done);
    expect(readMoment(yard)).toBe(GuideMoment.AnotherCrop);

    const authority = requireAuthority(yard.farm.world);
    setTrait(authority, yard.farm.world, SleepTrait, {
        phase: SleepPhase.Report,
        reportSeconds: 3600,
    });
    await settle(yard);
    expect(readMoment(yard)).toBeNull();
    expect(readSpeaker(yard)).toBeNull();
    //  A dawn's rain under the report waits for it to go.
    await rainToday(yard, true);
    expect(yard.farm.world.get(MomentsTrait)?.due).not.toContain(
        GuideMoment.Rain,
    );
    expect(readSpeaker(yard)).toBeNull();

    setTrait(authority, yard.farm.world, SleepTrait, {
        phase: SleepPhase.Awake,
    });
    await settle(yard);

    expect(readSpeaker(yard)).toBe(GuideMoment.Rain);
    expect(readMoment(yard)).toBe(GuideMoment.AnotherCrop);
}, 60_000);

it("keeps the first rain's line through a reload during that rain", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.Rain);
    await rainToday(yard, true);
    expect(readSpeaker(yard)).toBe(GuideMoment.Rain);

    const next = await reload(scene, yard);
    await settle(next);

    expect(isDone(next, GuideMoment.Rain)).toBe(false);
    expect(readSpeaker(next)).toBe(GuideMoment.Rain);
}, 60_000);

it("keeps the board's line through the first rain, and closes it only once the player comes to the board after it speaks", async ({
    scene,
}) => {
    const yard = await openFor(scene, GuideMoment.Neighbour, GuideMoment.Rain);
    await rainToday(yard, true);
    await atStep(yard, GuideStep.Gather);
    expect(readSpeaker(yard)).toBe(GuideMoment.Rain);

    //  At the board while the rain's line speaks over it.
    await standAt(yard, boardSidePosition);
    await settle(yard);
    expect(isDone(yard, GuideMoment.Neighbour)).toBe(false);

    //  The rain stops with the player still at the board: the line speaks
    //  now and stays.
    await rainToday(yard, false);
    expect(readSpeaker(yard)).toBe(GuideMoment.Neighbour);
    await settle(yard);
    expect(isDone(yard, GuideMoment.Neighbour)).toBe(false);

    await standAt(yard, meadowPosition);
    await settle(yard);
    expect(readSpeaker(yard)).toBe(GuideMoment.Neighbour);
    await standAt(yard, boardSidePosition);
    await settle(yard);

    expect(isDone(yard, GuideMoment.Neighbour)).toBe(true);
    expect(readSpeaker(yard)).toBeNull();
}, 60_000);
