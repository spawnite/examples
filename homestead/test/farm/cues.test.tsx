// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { BuildStageTrait } from "../../src/kits/diorama-village";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { craftStreetRules, findCraftStreet } from "../../src/farm/craftStreet";
import { BakeryCustomersTrait } from "../../src/farm/customers";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { findGuideWaypoint, GuideStep, GuideTrait } from "../../src/farm/guide";
import { HomeTrait, findHome } from "../../src/farm/home";
import { FarmItem } from "../../src/farm/items";
import { FarmCrop } from "../../src/farm/crops";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { PlotTrait, WateredTrait } from "../../src/farm/plot";
import { mill } from "../../src/farm/workshops";
import { Farm } from "../../src/scenes/Farm";
import {
    GuideMoment,
    guideMoments,
    isMomentDone,
    MomentsTrait,
    readMarkingMoment,
    readMomentCrop,
    readPlateMoment,
} from "../../src/farm/moments";
import { VillagerJob } from "../../src/farm/jobs";
import { Upgrade, UpgradesTrait } from "../../src/farm/upgrades";
import { FarmCalendarTrait, FarmWeather } from "../../src/farm/weather";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { Village } from "../../src/scenes/Village";
import {
    chooseCrop,
    findSavedLand,
    give,
    it,
    openSavedFarm,
    openSavedHarbour,
    readRecord,
    sow,
    standAt,
    standWorkshopBuilt,
    type Farmyard,
} from "./farmyard";
import { holdBuildGoods } from "./guideYard";
import { openBuiltQuay, stockStore } from "./harbourYard";
import { timedWaits } from "./waitYard";
import { setTrait } from "../writes";

//  The screen cues and the lessons past the farm, each due at its
//  trigger and done at load on a save that holds its lasting fact, as
//  the objective page's lessons table sets them.

type Yard = Pick<Farmyard, "farm" | "player">;

/** A chain goal that waits on the clock: the bakery baking the step's
 *  bread. */
const bakingWait =
    timedWaits.find(({ name }) => name.startsWith("the bakery")) ??
    expect.unreachable("no baking wait");

/** Steps a beat, so the lessons answer what changed. */
async function settle({ farm }: Pick<Farmyard, "farm">) {
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

/** Counts every lesson but `moments` done, so they alone can show. */
function only({ farm }: Pick<Farmyard, "farm">, moments: GuideMoment[]) {
    setTrait(requireAuthority(farm.world), farm.world, MomentsTrait, {
        due: [],
        done: guideMoments.filter((other) => !moments.includes(other)),
        crop: null,
    });
}

/** Stands the guide's chain at `step`. */
async function atStep(yard: Pick<Farmyard, "farm">, step: GuideStep) {
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, GuideTrait, { step });
    await settle(yard);
}

const readPlate = ({ farm }: Pick<Farmyard, "farm">) =>
    readPlateMoment(farm.world);
const isDue = ({ farm }: Pick<Farmyard, "farm">, moment: GuideMoment) =>
    !!farm.world.get(MomentsTrait)?.due.includes(moment);
const isDone = ({ farm }: Pick<Farmyard, "farm">, moment: GuideMoment) =>
    isMomentDone(farm.world, moment);

/** Closes `moment`'s cue, as its close button sends it. */
async function close(yard: Yard, moment: GuideMoment) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: farmPlugin.commands.endCue,
        payload: { moment },
    });
    await settle(yard);
}

/** `yard`'s save with `lessons` taken out of its lesson lists, as a save
 *  from before the lessons holds it. */
function withoutLesson(
    yard: { session: Parameters<typeof readRecord>[0] },
    ...lessons: GuideMoment[]
) {
    const record = readRecord(yard.session);
    const moments = findSavedLand(record)?.moments as
        { due: string[]; done: string[] } | undefined;
    if (!moments) return expect.unreachable("no lessons in the save");
    const isKept = (id: string) => !lessons.some((lesson) => lesson === id);
    moments.due = moments.due.filter(isKept);
    moments.done = moments.done.filter(isKept);
    return record;
}

it("shows the book's cue on the plate after the first sale once the chain's goal waits, then the bag's once the book's is closed and the bag holds a good", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    only(yard, [GuideMoment.Book, GuideMoment.Bag]);
    await atStep(yard, GuideStep.Sell);
    expect(readPlate(yard)).toBeNull();

    //  Wood stands to chop, so the chain keeps the plate.
    await atStep(yard, GuideStep.Gather);
    expect(isDue(yard, GuideMoment.Book)).toBe(true);
    expect(readPlate(yard)).toBeNull();

    //  The chain's end marks nothing.
    await atStep(yard, GuideStep.Done);
    expect(readPlate(yard)).toBe(GuideMoment.Book);
    expect(readMarkingMoment(yard.farm.world)).toBeNull();
    expect(isDue(yard, GuideMoment.Bag)).toBe(false);

    await close(yard, GuideMoment.Book);
    expect(isDone(yard, GuideMoment.Book)).toBe(true);
    //  An empty bag has no button to point at, so its cue waits.
    expect(readPlate(yard)).toBeNull();

    //  Stone alone is not the wood row 3b waits for.
    give(yard, { [FarmItem.Stone]: 1 });
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Bag);
    expect(isDone(yard, GuideMoment.Bag)).toBe(false);
    give(yard, { [FarmItem.Wood]: 1 });
    await settle(yard);
    expect(isDone(yard, GuideMoment.Bag)).toBe(true);
    expect(readPlate(yard)).toBeNull();
}, 60_000);

it("shows the book's cue while the mill's build waits on coins and every crop grows", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    only(yard, [GuideMoment.Book]);
    await atStep(yard, GuideStep.BuildMill);
    give(yard, mill.cost.items);
    await settle(yard);
    expect(isDue(yard, GuideMoment.Book)).toBe(true);
    expect(readPlate(yard)).toBeNull();

    //  Sown and watered for its stage: nothing earns the mill's coins
    //  until it ripens.
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, yard.plot, PlotTrait, {
        state: "seeded",
        waitStartAtSeconds: readGameSeconds(world),
    });
    addOrSetTrait(authority, yard.plot, WateredTrait, {
        state: "seeded",
        atSeconds: readGameSeconds(world),
    });
    await settle(yard);
    expect(findGuideWaypoint(world)?.isResting).toBe(true);
    expect(readPlate(yard)).toBe(GuideMoment.Book);
}, 60_000);

it("keeps the book's cue past the mill's step while the mill stands unbuilt", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    only(yard, [GuideMoment.Book]);
    //  Hazel's move-in closes the steps before it, the mill's among them.
    await atStep(yard, GuideStep.Hire);
    expect(isDue(yard, GuideMoment.Book)).toBe(true);
    expect(isDone(yard, GuideMoment.Book)).toBe(false);

    standWorkshopBuilt(yard, mill.name);
    await settle(yard);
    expect(isDone(yard, GuideMoment.Book)).toBe(true);
}, 60_000);

it("counts the book's and the bag's cues done at load on a save whose mill stands, its wood spent on the build", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    only(yard, []);
    standWorkshopBuilt(yard, mill.name);
    await atStep(yard, GuideStep.Grind);
    const record = withoutLesson(
        { session: yard.session },
        GuideMoment.Book,
        GuideMoment.Bag,
    );
    await yard.farm.unmount();
    const next = await openSavedFarm(scene, record);
    expect(isDone(next, GuideMoment.Book)).toBe(true);
    expect(isDone(next, GuideMoment.Bag)).toBe(true);
    expect(isDue(next, GuideMoment.Book)).toBe(false);
    expect(readPlate(next)).toBeNull();
}, 60_000);

it("refuses to close a lesson that is no cue", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null);
    only(yard, [GuideMoment.Sleep]);
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, MomentsTrait, {
        due: [GuideMoment.Sleep],
    });
    await close(yard, GuideMoment.Sleep);
    expect(isDone(yard, GuideMoment.Sleep)).toBe(false);
}, 60_000);

it("shows the customers' cue as the first customer sets out for the bakery, until a visit settles, and counts it done at load on a save with one settled", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.Customers]);
    const { world } = yard.farm;
    const visit = { day: 0, stopIndex: 1 };
    setTrait(requireAuthority(world), world, BakeryCustomersTrait, {
        setOut: { [VillagerJob.Fields]: visit },
    });
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Customers);

    setTrait(requireAuthority(world), world, BakeryCustomersTrait, {
        lastVisits: { [VillagerJob.Fields]: visit },
    });
    await settle(yard);
    expect(isDone(yard, GuideMoment.Customers)).toBe(true);

    const record = withoutLesson(yard, GuideMoment.Customers);
    await yard.farm.unmount();
    const next = await openSavedFarm(scene, record, Village);
    expect(isDone(next, GuideMoment.Customers)).toBe(true);
    expect(isDue(next, GuideMoment.Customers)).toBe(false);
}, 60_000);

it("says the arrival's lesson on the first card of work done away, leaving the step row to the customers' cue and the house's marker, and ends it as the card goes", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.Arrival, GuideMoment.Customers, GuideMoment.Home]);
    holdBuildGoods(yard);
    await atStep(yard, GuideStep.Done);
    setTimeOfDay(requireAuthority(yard.farm.world), 19);
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Home);

    const { world } = yard.farm;
    const report = world.get(ArrivalReportTrait);
    const writeCard = (ripened: Partial<Record<FarmItem, number>>) =>
        setTrait(requireAuthority(world), world, ArrivalReportTrait, {
            map: FarmMap.Village,
            run: report?.run && { ...report.run, ripened },
        });
    //  A card with nothing run teaches nothing.
    writeCard({});
    await settle(yard);
    expect(isDue(yard, GuideMoment.Arrival)).toBe(false);

    //  The card and the first customer's walk at once: the card says its
    //  own lesson, and the walk takes the row from the house's lesson,
    //  whose marker stays.
    writeCard({ [FarmItem.Carrot]: 4 });
    const visit = { day: 0, stopIndex: 1 };
    setTrait(requireAuthority(world), world, BakeryCustomersTrait, {
        setOut: { [VillagerJob.Fields]: visit },
    });
    await settle(yard);
    expect(isDue(yard, GuideMoment.Arrival)).toBe(true);
    expect(readPlate(yard)).toBe(GuideMoment.Customers);
    expect(readMarkingMoment(world)).toBe(GuideMoment.Home);

    //  The card goes first: its lesson ends, and the walk keeps the row.
    setTrait(requireAuthority(world), world, ArrivalReportTrait, {
        map: null,
    });
    await settle(yard);
    expect(isDone(yard, GuideMoment.Arrival)).toBe(true);
    expect(readPlate(yard)).toBe(GuideMoment.Customers);

    setTrait(requireAuthority(world), world, BakeryCustomersTrait, {
        lastVisits: { [VillagerJob.Fields]: visit },
    });
    await settle(yard);
    expect(isDone(yard, GuideMoment.Customers)).toBe(true);
    expect(readPlate(yard)).toBe(GuideMoment.Home);
}, 60_000);

it("passes the snow's cue unseen while the chain's goal can be done, then shows it at the next snowfall while the bakery bakes, until it is closed", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    only(yard, [GuideMoment.Snow]);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const snowFrom = (fromHour: number) =>
        setTrait(authority, world, FarmCalendarTrait, {
            spell: {
                weather: FarmWeather.Snow,
                fromHour,
                toHour: fromHour + 4,
            },
        });
    //  Wood stands to chop, so the chain keeps the plate.
    await atStep(yard, GuideStep.Gather);
    snowFrom(7);
    setTimeOfDay(authority, 8);
    await settle(yard);
    expect(isDue(yard, GuideMoment.Snow)).toBe(true);
    expect(readPlate(yard)).toBeNull();
    //  The snow stops unseen, so it names no morning with none.
    setTimeOfDay(authority, 13);
    await settle(yard);
    expect(isDue(yard, GuideMoment.Snow)).toBe(false);
    expect(isDone(yard, GuideMoment.Snow)).toBe(false);

    await bakingWait.wait(yard);
    snowFrom(14);
    setTimeOfDay(authority, 15);
    await settle(yard);
    expect(findGuideWaypoint(world)?.isWaiting).toBe(true);
    expect(readPlate(yard)).toBe(GuideMoment.Snow);

    await close(yard, GuideMoment.Snow);
    expect(isDone(yard, GuideMoment.Snow)).toBe(true);
    expect(readPlate(yard)).toBeNull();
}, 60_000);

it("shows the store's cue once the quay stands, until the store holds a good, and counts it done at load on a save with a stocked store", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene);
    only(yard, [GuideMoment.Store]);
    await settle(yard);
    expect(isDue(yard, GuideMoment.Store)).toBe(true);

    stockStore(yard, { [FarmItem.Wheat]: 2 });
    await settle(yard);
    expect(isDone(yard, GuideMoment.Store)).toBe(true);

    const record = withoutLesson(yard, GuideMoment.Store);
    await yard.farm.unmount();
    const next = await openSavedHarbour(scene, record);
    expect(isDone(next, GuideMoment.Store)).toBe(true);
}, 60_000);

it("shows the shops' cue once the craft street stands, then the smith's at the forge, each until closed, and counts the shops' done at load on a save with an upgrade bought", async ({
    scene,
}) => {
    const yard = await openSavedHarbour(scene, null);
    only(yard, [GuideMoment.Shops, GuideMoment.Smith]);
    await atStep(yard, GuideStep.Done);
    const street = findCraftStreet(yard.farm.world);
    if (!street) return expect.unreachable("no craft street");
    setTrait(requireAuthority(yard.farm.world), street, BuildStageTrait, {
        stage: craftStreetRules.buildStages,
    });
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Shops);
    expect(isDue(yard, GuideMoment.Smith)).toBe(false);

    const [x, , z] = harbourPlaces.forge;
    await standAt(yard, [x, 1.5, z + 2]);
    await settle(yard);
    expect(isDue(yard, GuideMoment.Smith)).toBe(true);
    //  The smith's waits behind the shops' on the plate, so no close
    //  reaches it yet.
    expect(readPlate(yard)).toBe(GuideMoment.Shops);
    await close(yard, GuideMoment.Smith);
    expect(isDone(yard, GuideMoment.Smith)).toBe(false);

    await close(yard, GuideMoment.Shops);
    expect(readPlate(yard)).toBe(GuideMoment.Smith);
    await close(yard, GuideMoment.Smith);
    expect(isDone(yard, GuideMoment.Smith)).toBe(true);

    setTrait(
        requireAuthority(yard.farm.world),
        yard.farm.world,
        UpgradesTrait,
        {
            steps: { [Upgrade.Crates]: 1 },
        },
    );
    await settle(yard);
    const record = withoutLesson(yard, GuideMoment.Shops);
    await yard.farm.unmount();
    const next = await openSavedHarbour(scene, record);
    expect(isDone(next, GuideMoment.Shops)).toBe(true);
}, 60_000);

it("ends the house's cue once the house is bought, or once it is closed", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.Home]);
    //  The chain's end marks nothing, so the house's cue takes the plate.
    holdBuildGoods(yard);
    await atStep(yard, GuideStep.Done);
    setTimeOfDay(requireAuthority(yard.farm.world), 19);
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Home);
    await close(yard, GuideMoment.Home);
    expect(isDone(yard, GuideMoment.Home)).toBe(true);

    only(yard, [GuideMoment.Home]);
    const home = findHome(yard.farm.world);
    if (!home) return expect.unreachable("no house on the village");
    setTrait(requireAuthority(yard.farm.world), home, HomeTrait, {
        isBought: true,
    });
    await settle(yard);
    expect(isDone(yard, GuideMoment.Home)).toBe(true);
}, 60_000);

it("falls the crop lesson due at Rowan's hire, ends it at any crop but wheat sown, and counts it done from stubble, live and in the kept village", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    only(yard, [GuideMoment.AnotherCrop]);
    await atStep(yard, GuideStep.HireFarmhand);
    expect(isDue(yard, GuideMoment.AnotherCrop)).toBe(false);
    await atStep(yard, GuideStep.RepairWoodcutter);
    expect(isDue(yard, GuideMoment.AnotherCrop)).toBe(true);
    //  No request names a crop, so it suggests carrots.
    expect(readMomentCrop(yard.farm.world)).toBe(FarmCrop.Carrot);

    //  Corn is not the crop it suggested, and ends it all the same.
    setTrait(requireAuthority(yard.farm.world), yard.plot, PlotTrait, {
        state: "tilled",
        waitStartAtSeconds: null,
    });
    chooseCrop(yard, yard.plot, FarmCrop.Corn);
    await sow(yard);
    await settle(yard);
    expect(isDone(yard, GuideMoment.AnotherCrop)).toBe(true);

    //  Cut, the corn sold, its stubble still says which crop it was.
    setTrait(requireAuthority(yard.farm.world), yard.plot, PlotTrait, {
        state: "stubble",
        waitStartAtSeconds: null,
    });
    only(yard, [GuideMoment.AnotherCrop]);
    await settle(yard);
    expect(isDone(yard, GuideMoment.AnotherCrop)).toBe(true);

    //  On the farm, with no carrot or corn in the bag, only the village's
    //  kept stubble says the lesson was done.
    const record = withoutLesson(yard, GuideMoment.AnotherCrop);
    await yard.farm.unmount();
    const next = await openSavedFarm(scene, record, Farm);
    expect(next.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Farm);
    expect(isDone(next, GuideMoment.AnotherCrop)).toBe(true);
}, 90_000);
