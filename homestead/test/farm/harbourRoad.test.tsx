import { act } from "react";
import { expect } from "vitest";
import {
    addTrait,
    readGameSeconds,
    removeTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    type Entity,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    addPlayer,
    pressInteract,
    readHeldEvents,
    type Scene,
} from "@spawnite/engine/testing";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { BarnTrait } from "../../src/farm/barn";
import { readFarmHours } from "../../src/farm/farmHours";
import { readLarderRules } from "../../src/farm/larder";
import { CartTrait, readLarderBreadRoom } from "../../src/farm/cart";
import {
    findGuideTarget,
    findGuideWaypoint,
    findRoad,
    GuideStep,
    readShownGuideStep,
    GuideTrait,
    isCelebrating,
    readGuideStep,
} from "../../src/farm/guide";
import {
    findMarkingMoment,
    GuideMoment,
    guideMoments,
    MomentsTrait,
} from "../../src/farm/moments";
import { readOrderCountWords } from "../../src/farm/HarbourMerchant";
import {
    harbourOrder,
    harbourOrderCoins,
    HarbourOrderRefusedEvent,
    HarbourOrderTrait,
    isHarbourOrderOffered,
} from "../../src/farm/harbourRoad";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import {
    findJobCrate,
    JobHeldTrait,
    JobTrait,
    VillagerJob,
} from "../../src/farm/jobs";
import { FarmMap, FarmMapTrait, RoadTrait } from "../../src/farm/maps";
import { readKeptMap, writeKeptMap } from "../../src/farm/keptLand";
import { workshopPlaces } from "../../src/farm/requests";
import type { SavedLand } from "../../src/farm/save";
import { bakery, cornMuffin, villageBakery } from "../../src/farm/workshops";
import { Harbour } from "../../src/scenes/Harbour";
import { Mine } from "../../src/scenes/Mine";
import { Village } from "../../src/scenes/Village";
import {
    findBaker,
    findLarder,
    openWorkingBakery,
    stockCrate,
    stockLarder,
} from "./bakeryYard";
import { keepHazelWorking } from "./cartYard";
import { buildWorkshops } from "./farmJobYard";
import {
    findLandOwner,
    findWorkshop,
    give,
    it,
    loadFarmWorld,
    onRoad,
    openMap,
    openSavedFarm,
    readCoins,
    readPosition,
    readRecord,
    repairHouse,
    standAt,
    travel,
    villageRoadPosition,
    type Farmyard,
} from "./farmyard";

//  The village's road to the harbour opens on three steps the gate's card
//  shows: Elsie at the bakery's job, Tobin's cart run once on its own,
//  and the harbour merchant's large order filled from the bag.

const villageToHarbour = onRoad(FarmMap.Village, FarmMap.Harbour);

/** The merchant's press point, while the order is offered. */
const findOrderPoint = ({ farm }: Pick<Farmyard, "farm">) =>
    farm.world.query(HarbourOrderTrait)[0] as Entity | undefined;

/** Writes the cart's record as one unload into the larder leaves it. */
function runCartOnce({ farm }: Pick<Farmyard, "farm">, delivered = 12) {
    setTrait(requireAuthority(farm.world), farm.world, CartTrait, {
        isHired: true,
        delivered,
        seenDelivered: delivered,
    });
}

/** Steps the village and draws what the step changed. */
async function settle({ farm }: Pick<Farmyard, "farm">) {
    stepSeconds(farm, 0.2);
    await act(async () => undefined);
}

/** Stands the farmer at the merchant's press point and presses it, the
 *  press's events still held. */
async function pressOrder(yard: Farmyard) {
    const point = findOrderPoint(yard);
    if (!point) throw new Error("no order is offered at the gate");
    const at = readPosition(point);
    await standAt(yard, [at.x, at.y + 0.5, at.z]);
    pressInteract(yard.farm.world, yard.character, point);
    //  The step that takes the press holds its events until the next.
    stepSeconds(yard.farm, 1 / 60);
}

const isHarbourOpen = ({ farm }: Pick<Farmyard, "farm">) =>
    !!farm.world.get(FarmMapTrait)?.opened.includes(FarmMap.Harbour);

it("offers the order only once Elsie holds her job and the cart has run, each alone offering none", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    expect(findOrderPoint(yard)).toBeUndefined();

    runCartOnce(yard);
    await settle(yard);
    expect(isHarbourOrderOffered(yard.farm.world)).toBe(false);
    expect(findOrderPoint(yard)).toBeUndefined();
    await yard.farm.unmount();

    const bakery = await openWorkingBakery(scene);
    await settle(bakery);
    expect(isHarbourOrderOffered(bakery.farm.world)).toBe(false);
    expect(findOrderPoint(bakery)).toBeUndefined();

    runCartOnce(bakery);
    await settle(bakery);
    expect(isHarbourOrderOffered(bakery.farm.world)).toBe(true);
    expect(findOrderPoint(bakery)).toBeDefined();
    expect(isHarbourOpen(bakery)).toBe(false);

    //  The order is the road's last step. While Elsie's crate waits on
    //  her bake, the house's due lesson takes the marker, and the order
    //  takes it back over Merrow once the bag holds the order.
    const { world } = bakery.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, GuideTrait, { step: GuideStep.FillOrder });
    setTrait(authority, world, MomentsTrait, {
        due: [GuideMoment.Home],
        done: [],
        crop: null,
    });
    await settle(bakery);
    expect(readGuideStep(world)).toBe(GuideStep.FillOrder);
    expect(findGuideTarget(world)).toBe(
        findJobCrate(world, VillagerJob.Bakery),
    );
    expect(findGuideWaypoint(world)?.isWaiting).toBe(true);
    expect(findMarkingMoment(world)?.moment).toBe(GuideMoment.Home);
    give(bakery, { [FarmItem.BreadPudding]: harbourOrder.count });
    await settle(bakery);
    expect(findMarkingMoment(world)).toBeNull();
    expect(findGuideTarget(world)).toBe(findOrderPoint(bakery));
}, 120_000);

it("leads the order's step back to Elsie while her job has ended, and on to Merrow once she takes it again", async ({
    scene,
}) => {
    const yard = await openWorkingBakery(scene);
    runCartOnce(yard);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, GuideTrait, { step: GuideStep.FillOrder });
    give(yard, { [FarmItem.BreadPudding]: harbourOrder.count });
    await settle(yard);
    expect(findGuideTarget(world)).toBe(findOrderPoint(yard));

    const baker = findBaker(yard);
    if (!baker) throw new Error("no baker");
    removeTrait(authority, baker, JobTrait);
    await settle(yard);
    expect(findOrderPoint(yard)).toBeUndefined();
    expect(readGuideStep(world)).toBe(GuideStep.FillOrder);
    //  The marker, the card and a waiting lesson all read Elsie's step.
    expect(readShownGuideStep(world)).toBe(GuideStep.HireBaker);
    expect(findGuideTarget(world)).toBe(baker);
    //  Still waiting on the cart: no delivery, so the step stays.
    runCartOnce(yard, 0);
    setTrait(authority, world, GuideTrait, { step: GuideStep.CartRun });
    setTrait(authority, world, MomentsTrait, {
        due: [GuideMoment.Home],
        done: [],
        crop: null,
    });
    await settle(yard);
    expect(readGuideStep(world)).toBe(GuideStep.CartRun);
    expect(readShownGuideStep(world)).toBe(GuideStep.HireBaker);
    expect(findMarkingMoment(world)).toBeNull();
    expect(findGuideTarget(world)).toBe(baker);
    runCartOnce(yard);
    setTrait(authority, world, GuideTrait, { step: GuideStep.FillOrder });

    addTrait(authority, baker, JobTrait);
    await settle(yard);
    expect(findOrderPoint(yard)).toBeDefined();
    expect(findGuideTarget(world)).toBe(findOrderPoint(yard));
}, 120_000);

it("lets a due lesson take the marker while the first cart's run waits on its hour, Tobin and Elsie at work", async ({
    scene,
}) => {
    const yard = await openWorkingBakery(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, CartTrait, {
        isHired: true,
        nextTripAtHours: readFarmHours(world) + 1,
    });
    setTrait(authority, world, GuideTrait, { step: GuideStep.CartRun });
    setTrait(authority, world, MomentsTrait, {
        due: [GuideMoment.Home],
        done: guideMoments.filter((moment) => moment !== GuideMoment.Home),
        crop: null,
    });
    await settle(yard);
    expect(readGuideStep(world)).toBe(GuideStep.CartRun);
    expect(findGuideWaypoint(world)?.isResting).toBe(true);
    expect(findMarkingMoment(world)?.moment).toBe(GuideMoment.Home);
}, 120_000);

it("leads the first cart's run to the larder while its bread shelf is full, so no lesson takes the marker", async ({
    scene,
}) => {
    const yard = await openWorkingBakery(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, CartTrait, {
        isHired: true,
        nextTripAtHours: readFarmHours(world) + 1,
    });
    setTrait(authority, world, GuideTrait, { step: GuideStep.CartRun });
    setTrait(authority, world, MomentsTrait, {
        due: [GuideMoment.Home],
        done: guideMoments.filter((moment) => moment !== GuideMoment.Home),
        crop: null,
    });
    stockLarder(yard, { [FarmItem.Bread]: readLarderRules(world).goodRoom });
    await settle(yard);
    expect(readLarderBreadRoom(world)).toBe(0);
    expect(readGuideStep(world)).toBe(GuideStep.CartRun);
    const lead = findGuideWaypoint(world);
    expect(lead?.entity).toBe(findLarder(yard));
    expect(lead?.isResting).toBeFalsy();
    expect(findMarkingMoment(world)).toBeNull();
}, 120_000);

it("leads the order to the larder while the bag holds an egg it lacks, though the fed barn's milk waits on the dawn", async ({
    scene,
}) => {
    const yard = await openWorkingBakery(scene);
    runCartOnce(yard);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, GuideTrait, { step: GuideStep.FillOrder });
    setTrait(authority, world, MomentsTrait, {
        due: [GuideMoment.Home],
        done: guideMoments.filter((moment) => moment !== GuideMoment.Home),
        crop: null,
    });
    stockLarder(yard, { [FarmItem.Bread]: 6 });
    stockCrate(yard, VillagerJob.Bakery, {});
    const [barn] = world.query(BarnTrait);
    if (!barn) throw new Error("no barn on the village");
    setTrait(authority, barn, BarnTrait, { fed: true, eggs: 0, milk: 0 });
    give(yard, { [FarmItem.Egg]: 1 });
    await settle(yard);
    expect(readGuideStep(world)).toBe(GuideStep.FillOrder);
    const lead = findGuideWaypoint(world);
    expect(lead?.entity).toBe(findLarder(yard));
    expect(lead?.need).toBe(FarmItem.Egg);
    expect(lead?.isWaiting).toBeFalsy();
    expect(findMarkingMoment(world)).toBeNull();
}, 120_000);

/** What `setPlayersBatch` takes: the batch's state, and the good it
 *  makes, empty for its recipe's own. */
interface PlayersBatch {
    state: "working" | "ready";
    good?: string;
}

/** Lays a batch of the player's own, which no villager's job holds, in
 *  `oven`. */
function setPlayersBatch(
    { farm }: Pick<Farmyard, "farm">,
    oven: Entity,
    { state, good = "" }: PlayersBatch,
) {
    const authority = requireAuthority(farm.world);
    setTrait(authority, oven, WorkshopTrait, {
        state,
        units: 2,
        good,
        waitStartAtSeconds:
            state === "working" ? readGameSeconds(farm.world) : null,
        waitHeldAtSeconds: null,
    });
    removeTrait(authority, oven, JobHeldTrait);
}

/** The order's step with the larder stocked for puddings, Elsie's crate
 *  empty, and a batch of the player's in her oven. */
async function openOrderBehindBatch(scene: Scene, batch: PlayersBatch) {
    const yard = await openWorkingBakery(scene);
    runCartOnce(yard);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.FillOrder,
    });
    stockCrate(yard, VillagerJob.Bakery, {});
    setPlayersBatch(yard, findWorkshop(yard, villageBakery.name), batch);
    await settle(yard);
    return yard;
}

it("leads the order to the oven while a ready batch of the player's keeps Elsie from baking", async ({
    scene,
}) => {
    const yard = await openOrderBehindBatch(scene, {
        state: "ready",
        good: cornMuffin.name,
    });
    const { world } = yard.farm;
    expect(readGuideStep(world)).toBe(GuideStep.FillOrder);
    const lead = findGuideWaypoint(world);
    expect(lead?.entity).toBe(findWorkshop(yard, villageBakery.name));
    expect(lead?.isWaiting).toBeFalsy();
}, 120_000);

it("keeps the order waiting on Elsie's crate while the player's batch still bakes", async ({
    scene,
}) => {
    const yard = await openOrderBehindBatch(scene, {
        state: "working",
        good: cornMuffin.name,
    });
    const lead = findGuideWaypoint(yard.farm.world);
    expect(lead?.entity).toBe(
        findJobCrate(yard.farm.world, VillagerJob.Bakery),
    );
    expect(lead?.isWaiting).toBe(true);
}, 120_000);

/** What `keepPlayersFarmBatch` takes: the state of the player's batch in
 *  Hazel's bakery, and the loaves she carries to stack. */
interface KeptFarmBatch {
    state: PlayersBatch["state"];
    carried?: number;
}

/** Lays a batch of the player's own in the farm bakery of the farm's
 *  kept land, Hazel at work there carrying `carried` loaves and her crate
 *  empty. */
function keepPlayersFarmBatch(
    yard: Pick<Farmyard, "farm">,
    { state, carried = 0 }: KeptFarmBatch,
) {
    keepHazelWorking(yard);
    const { world } = yard.farm;
    const part = readKeptMap(world, FarmMap.Farm);
    const hazel = part?.jobs[VillagerJob.Farm];
    const at = workshopPlaces[bakery.name]?.at;
    if (!part || !hazel || !at)
        throw new Error("no kept farm, Hazel or bakery's place");
    writeKeptMap(requireAuthority(world), world, {
        map: FarmMap.Farm,
        part: {
            ...part,
            workshops: [
                { at, state, units: 2, stage: 0, waitedSeconds: 0, good: "" },
            ],
            jobs: {
                ...part.jobs,
                [VillagerJob.Farm]: {
                    ...hazel,
                    carried: carried > 0 ? { [FarmItem.Bread]: carried } : {},
                },
            },
        },
    });
}

/** The first cart's run waiting on its hour on the village, Tobin and
 *  Elsie at work, the farm kept with a batch of the player's in Hazel's
 *  bakery. */
async function openCartRunBehindBatch(scene: Scene, batch: KeptFarmBatch) {
    const yard = await openWorkingBakery(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, CartTrait, {
        isHired: true,
        nextTripAtHours: readFarmHours(world) + 1,
    });
    setTrait(authority, world, GuideTrait, { step: GuideStep.CartRun });
    keepPlayersFarmBatch(yard, batch);
    await settle(yard);
    return yard;
}

it("leads the first cart's run down the road to the farm while a ready batch of the player's keeps Hazel from baking its load", async ({
    scene,
}) => {
    const yard = await openCartRunBehindBatch(scene, { state: "ready" });
    const { world } = yard.farm;
    expect(readGuideStep(world)).toBe(GuideStep.CartRun);
    const lead = findGuideWaypoint(world);
    expect(lead?.entity).toBe(findRoad(world, FarmMap.Farm));
    expect(lead?.isResting).toBeFalsy();
}, 120_000);

it("keeps the first cart's run resting at Tobin's post while the player's batch in Hazel's bakery still bakes", async ({
    scene,
}) => {
    const yard = await openCartRunBehindBatch(scene, { state: "working" });
    expect(findGuideWaypoint(yard.farm.world)?.isResting).toBe(true);
}, 120_000);

it("keeps the first cart's run resting at Tobin's post while Hazel carries bread to stack past the player's ready batch", async ({
    scene,
}) => {
    const yard = await openCartRunBehindBatch(scene, {
        state: "ready",
        carried: 2,
    });
    expect(findGuideWaypoint(yard.farm.world)?.isResting).toBe(true);
}, 120_000);

it("leads the first cart's run on the farm to the bakery holding the player's ready batch, not back up the road", async ({
    scene,
}) => {
    const village = await openCartRunBehindBatch(scene, { state: "working" });
    const yard = await travel(scene, village, villageRoadPosition);
    buildWorkshops(yard);
    const oven = findWorkshop(yard, bakery.name);
    await settle(yard);
    expect(findGuideWaypoint(yard.farm.world)?.entity.get(RoadTrait)?.to).toBe(
        FarmMap.Village,
    );

    setPlayersBatch(yard, oven, { state: "ready" });
    await settle(yard);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.CartRun);
    expect(findGuideWaypoint(yard.farm.world)?.entity).toBe(oven);
}, 120_000);

it("refuses a press short of the order with what it lacks, then fills it, pays, and opens the road with its cheer", async ({
    scene,
}) => {
    const yard = await openWorkingBakery(scene);
    runCartOnce(yard);
    await settle(yard);
    const coins = readCoins(yard);

    give(yard, { [FarmItem.BreadPudding]: 6 });
    await pressOrder(yard);
    expect(
        readHeldEvents(yard.farm.world, HarbourOrderRefusedEvent),
    ).toContainEqual({ by: yard.character, short: 4 });
    await settle(yard);
    expect(isHarbourOpen(yard)).toBe(false);
    expect(countItem(yard.character, FarmItem.BreadPudding)).toBe(6);
    expect(readCoins(yard)).toBe(coins);

    give(yard, { [FarmItem.BreadPudding]: 5 });
    await pressOrder(yard);
    await settle(yard);
    expect(isHarbourOpen(yard)).toBe(true);
    expect(countItem(yard.character, FarmItem.BreadPudding)).toBe(1);
    expect(readCoins(yard)).toBe(coins + harbourOrderCoins);
    expect(yard.farm.world.get(GuideTrait)).toMatchObject({
        cheerTo: FarmMap.Harbour,
    });
    expect(
        yard.farm.world.get(GuideTrait)?.cheerStartsAtSeconds,
    ).not.toBeNull();
    stepSeconds(yard.farm, 3);
    await act(async () => undefined);
    expect(isCelebrating(yard.farm.world)).toBe(true);
    expect(findOrderPoint(yard)).toBeUndefined();
}, 120_000);

it("counts the bag against the order at its prompt, and says how many more as a press is refused", () => {
    expect(readOrderCountWords(6, null)).toBe("6/10");
    expect(readOrderCountWords(6, 4)).toBe("4 more");
    expect(readOrderCountWords(10, null)).toBe("10/10");
});

it("pays the stall's price for the order and half again", () => {
    expect(harbourOrder).toEqual({ item: FarmItem.BreadPudding, count: 10 });
    expect(harbourOrderCoins).toBe(720);
});

it("keeps the opened road through a save", async ({ scene }) => {
    const yard = await openWorkingBakery(scene);
    //  A guide stood done only past the fourth house, Rowan and Alder at
    //  work.
    for (const house of [
        VillageHouse.Farmhand,
        VillageHouse.Woodcutter,
        VillageHouse.CartDriver,
    ]) {
        const villager = await repairHouse(yard, house);
        if (villager && house !== VillageHouse.CartDriver)
            addTrait(requireAuthority(yard.farm.world), villager, JobTrait);
    }
    runCartOnce(yard);
    give(yard, { [FarmItem.BreadPudding]: harbourOrder.count });
    await settle(yard);
    await pressOrder(yard);
    await settle(yard);
    const after = readRecord(yard.session);
    await yard.farm.unmount();

    //  The opened road stays open from the save, with no second cheer.
    const reopened = await openSavedFarm(scene, after, Village);
    expect(isHarbourOpen(reopened)).toBe(true);
    expect(reopened.farm.world.get(GuideTrait)?.cheerStartsAtSeconds).toBe(
        null,
    );
}, 180_000);

it("keeps a harbour opened by the play tools open, its guide past the order", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, {
        opened: [FarmMap.Village, FarmMap.Harbour],
    });
    setTrait(authority, world, GuideTrait, { step: GuideStep.HireBaker });
    await settle(yard);
    stepSeconds(yard.farm, 1);

    expect(isHarbourOpen(yard)).toBe(true);
    expect(readGuideStep(world)).toBe(GuideStep.TravelHarbour);
    expect(findOrderPoint(yard)).toBeUndefined();
}, 60_000);

it("ends the walk to the harbour only once its scene stands, so a save on the road keeps the walk", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    const { world } = yard.farm;
    openMap(yard, FarmMap.Village);
    openMap(yard, FarmMap.Harbour);
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.TravelHarbour,
    });
    await standAt(yard, villageToHarbour);
    stepSeconds(yard.farm, 0.2);
    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Harbour,
        requested: FarmMap.Harbour,
    });
    const saved = findLandOwner(readRecord(yard.session))?.state as SavedLand;
    expect(saved.map).toBe(FarmMap.Village);
    expect(saved.guide).toBe(GuideStep.TravelHarbour);

    await yard.farm.unmount();
    const harbour = await scene(Harbour, world);
    stepSeconds(harbour, 0.5);
    expect(world.get(FarmMapTrait)?.requested).toBeNull();
    //  Arrived, the harbour's chapter starts at the harbourmaster's walk.
    expect(readGuideStep(world)).toBe(GuideStep.MeetHarbour);
    const there = findLandOwner(readRecord(yard.session))?.state as SavedLand;
    expect(there.map).toBe(FarmMap.Harbour);
    expect(there.guide).toBe(GuideStep.MeetHarbour);
}, 90_000);

it("keeps a new farm's guide at its held lane on a mine opened by its address", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const farm = await scene(Mine, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(farm, 1);
    expect(world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);
    expect(readGuideStep(world)).toBe(GuideStep.ClearLane);
}, 120_000);
