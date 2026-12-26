// @vitest-environment node
import { act } from "react";
import { expect, it as plainIt } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    readGoodInputs,
    RequestBoardTrait,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import {
    BestOrderTrait,
    isBetterOrder,
    OrderKind,
    pickBestOrder,
    readOrderCandidates,
    type OrderCandidate,
} from "../../src/farm/bestOrder";
import {
    readOrderParts,
    readShownOrder,
} from "../../src/farm/guide/hud/GoalCard";
import { readFetchedLook } from "../../src/farm/GuideMoments";
import {
    findGuideTarget,
    findGuideWaypoint,
    findPastrySource,
    GuideStep,
    guideSteps,
    GuideTrait,
    readGuideStep,
    readShownGuideStep,
} from "../../src/farm/guide";
import { JobCrateTrait, JobTrait, VillagerJob } from "../../src/farm/jobs";
import { GreeterTrait, greetingSeconds } from "../../src/farm/greeters";
import { readWorldChapter } from "../../src/farm/goalPlate";
import { HillHouse } from "../../src/farm/hill";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, RoadTrait } from "../../src/farm/maps";
import {
    findMarkingMoment,
    GuideMoment,
    guideMoments,
    MomentsTrait,
} from "../../src/farm/moments";
import { FarmCrop } from "../../src/farm/crops";
import { PlotTrait, StallTrait, WateredTrait } from "../../src/farm/plot";
import {
    findShipOrder,
    QuayHandLoadTrait,
    readShipWants,
} from "../../src/farm/quay";
import { bakery, mill, villageBakery } from "../../src/farm/workshops";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import {
    findBoard,
    findJobCrate,
    findWorkshop,
    give,
    it,
    onRoad,
    press,
    openFarm,
    openMap,
    openSavedHarbour,
    openVillage,
    readRecord,
    standAt,
    standWorkshopBuilt,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import { findBaker, openWorkingBakery } from "./bakeryYard";
import {
    findBerth,
    openBuiltQuay,
    openHillJob,
    openRunningTown,
    readShip,
    requireQuay,
    setClock,
    stockStore,
} from "./harbourYard";
import { keepHarbourAsking, keepVillageBakery } from "./minerYard";
import { addTrait, removeTrait, setTrait } from "../writes";

//  The harbour's chapter, from the harbourmaster's walk to a ship the
//  quay hand loads on his own, and the best-paying order past it.

type Yard = Pick<Farmyard, "farm" | "character" | "player">;

/** Steps the world a beat, so the guide answers what changed. */
async function settle({ farm }: Pick<Farmyard, "farm">) {
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

/** Stands the guide at `step`, every lesson but `open` done. */
async function standGuideAt(
    yard: Pick<Farmyard, "farm">,
    step: GuideStep,
    open: readonly GuideMoment[] = [],
) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, GuideTrait, { step });
    setTrait(authority, world, MomentsTrait, {
        due: [],
        done: guideMoments.filter((moment) => !open.includes(moment)),
        crop: null,
    });
    await settle(yard);
}

/** A best-order candidate for the chooser, counted unless it says not. */
const candidate = (
    name: string,
    fields: Partial<OrderCandidate> = {},
): OrderCandidate => ({
    kind: OrderKind.Request,
    name,
    map: FarmMap.Farm,
    coins: 40,
    asked: { [FarmItem.Wheat]: 8 },
    given: {},
    filledShare: 0,
    isOpen: true,
    isMakeable: true,
    ...fields,
});

plainIt(
    "leads the harbour's chapter through the page's steps in order, from the harbourmaster's walk to the best-paying order",
    () => {
        const from = guideSteps.indexOf(GuideStep.TravelHarbour);
        expect(guideSteps.slice(from + 1, from + 22)).toEqual([
            "meet-harbour",
            "build-quay",
            "load-ship",
            "open-hill",
            "repair-stallkeeper",
            "hire-stallkeeper",
            "repair-quay-hand",
            "hire-quay-hand",
            "repair-carter",
            "build-craft-street",
            "ship-on-its-own",
            "travel-mine",
            //  The mine's chapter, past the walk up its road.
            "mine-copper",
            "mine-workings",
            "forge-tool",
            "cross-drift",
            "hire-miner",
            "cut-vein",
            "best-order",
            "done",
        ]);
    },
);

plainIt(
    "picks the order that pays the most coins, and on a tie the one closer to filled, then the one on the map the player stands on",
    () => {
        const rich = candidate("rich", { coins: 90 });
        const near = candidate("near", { coins: 60, filledShare: 0.5 });
        const far = candidate("far", { coins: 60, filledShare: 0.2 });
        const harbour = candidate("harbour", {
            coins: 60,
            filledShare: 0.5,
            map: FarmMap.Harbour,
        });
        expect(pickBestOrder([near, rich, far], FarmMap.Farm)).toBe(rich);
        expect(pickBestOrder([far, near], FarmMap.Farm)).toBe(near);
        expect(pickBestOrder([harbour, near], FarmMap.Farm)).toBe(near);
        expect(pickBestOrder([near, harbour], FarmMap.Harbour)).toBe(harbour);
        expect(isBetterOrder(near, harbour, FarmMap.Village)).toBe(false);
    },
);

plainIt(
    "passes over a shut shop's order and one asking a good the land cannot make, and picks none when nothing counts",
    () => {
        const shut = candidate("shut", { coins: 200, isOpen: false });
        const locked = candidate("locked", { coins: 150, isMakeable: false });
        const open = candidate("open", { coins: 10 });
        expect(pickBestOrder([shut, locked, open], FarmMap.Farm)).toBe(open);
        expect(pickBestOrder([shut, locked], FarmMap.Farm)).toBeUndefined();
    },
);

it("walks a player new to the harbour to Merrow on the road in, and on to the quay once his line is heard", async ({
    scene,
}) => {
    const yard = await openSavedHarbour(scene, null);
    await standGuideAt(yard, GuideStep.MeetHarbour);
    const merrow = yard.farm.world
        .query(GreeterTrait)
        .find((entity) => entity.get(GreeterTrait)?.map === FarmMap.Harbour);
    expect(merrow).toBeDefined();
    expect(findGuideTarget(yard.farm.world)).toBe(merrow);
    const at = merrow?.get(TransformTrait)?.position;
    if (!at) throw new Error("Merrow stands nowhere");
    await standAt(yard, [at.x + 1, at.y + 0.5, at.z]);
    stepSeconds(yard.farm, greetingSeconds + 0.5);
    await settle(yard);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.BuildQuay);
}, 60_000);

it("counts the first ship loaded at load for a harbour veteran whose save holds the ship's lesson done", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene);
    await standGuideAt(yard, GuideStep.BuildQuay, [GuideMoment.Ship]);
    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.LoadShip);
    //  The record a veteran's save holds: the lesson done, the guide
    //  still at the first ship.
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, MomentsTrait, {
        due: [],
        done: [...guideMoments],
        crop: null,
    });
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const veteran = await openSavedHarbour(scene, record);
    await settle(veteran);
    expect(readGuideStep(veteran.farm.world)).toBe(GuideStep.OpenHill);
}, 60_000);

it("ends the harbourmaster's walk as the quay opens, so the ship's lesson marks the berth and the first crate loaded ends the first ship", async ({
    scene,
}) => {
    //  The bread day's ship, docked as the quay opens.
    const yard = await openBuiltQuay(scene, { day: 3 });
    const { world } = yard.farm;
    await standGuideAt(yard, GuideStep.MeetHarbour, [GuideMoment.Ship]);
    expect(readGuideStep(world)).toBe(GuideStep.LoadShip);
    give(yard, { [FarmItem.Bread]: 1 });
    await standAt(yard, harbourPlaces.berthSide);
    press(yard, findBerth(yard));
    stepSeconds(yard.farm, 1);
    await settle(yard);
    expect(world.get(MomentsTrait)?.done).toContain(GuideMoment.Ship);
    expect(readGuideStep(world)).toBe(GuideStep.OpenHill);
}, 60_000);

/** The first ship at a quay just opened on `day`, the bread day's by
 *  default, its lesson waiting, with the farm and the village open behind
 *  the harbour. */
async function openFirstShip(
    scene: Parameters<typeof openBuiltQuay>[0],
    day = 3,
) {
    const yard = await openBuiltQuay(scene, { day });
    openMap(yard, FarmMap.Village);
    openMap(yard, FarmMap.Farm);
    await standGuideAt(yard, GuideStep.MeetHarbour, [GuideMoment.Ship]);
    stepUntil(
        yard.farm,
        () => !!readShipWants(yard.farm.world, requireQuay(yard)),
        {
            maxSeconds: 30,
        },
    );
    await settle(yard);
    return yard;
}

it("leads the first ship's lesson down the road to its goods while the bag holds none, its marker the road's, and to the berth once it does", async ({
    scene,
}) => {
    const yard = await openFirstShip(scene);
    const { world } = yard.farm;
    expect(readGuideStep(world)).toBe(GuideStep.LoadShip);
    const lead = findMarkingMoment(world);
    expect(lead?.moment).toBe(GuideMoment.Ship);
    expect(lead?.target.get(RoadTrait)?.to).toBe(FarmMap.Village);
    //  The bag holds no wheat, the bread's first lack.
    expect(lead?.need).toBe(FarmItem.Wheat);
    expect(world.get(MomentsTrait)?.isShipMarked).toBe(false);
    //  The ship's own look stands over the berth alone.
    expect(
        lead && readFetchedLook(lead.moment, lead.target, lead.need)?.label,
    ).toBe("Road");

    give(yard, { [FarmItem.Bread]: 1 });
    await settle(yard);
    const berth = findMarkingMoment(world);
    expect(berth?.target).toBe(findBerth(yard));
    expect(
        berth && readFetchedLook(berth.moment, berth.target, berth.need),
    ).toBeNull();
}, 60_000);

it("leads the first ship's goods on from the village rather than back up the road while the bag holds none", async ({
    scene,
}) => {
    const yard = await openFirstShip(scene);
    const village = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    await settle(village);
    const { world } = village.farm;
    expect(readGuideStep(world)).toBe(GuideStep.LoadShip);
    expect(findGuideWaypoint(world)?.entity.get(RoadTrait)?.to).toBe(
        FarmMap.Farm,
    );
    expect(findGuideWaypoint(world)?.need).toBe(FarmItem.Wheat);

    give(village, { [FarmItem.Bread]: 1 });
    await settle(village);
    expect(findGuideWaypoint(world)?.entity.get(RoadTrait)?.to).toBe(
        FarmMap.Harbour,
    );
}, 60_000);

/** The first ship's yard walked on from the harbour to the farm. */
async function walkFirstShipToFarm(
    scene: Parameters<typeof openBuiltQuay>[0],
    day?: number,
) {
    const yard = await openFirstShip(scene, day);
    const village = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    const farm = await walkRoad(
        scene,
        village,
        onRoad(FarmMap.Village, FarmMap.Farm),
    );
    await settle(farm);
    return farm;
}

it("leads the first ship's bread to the mill while the bag holds wheat and no flour", async ({
    scene,
}) => {
    const farm = await walkFirstShipToFarm(scene);
    const { world } = farm.farm;
    expect(readGuideStep(world)).toBe(GuideStep.LoadShip);
    standWorkshopBuilt(farm, mill.name);
    give(farm, { [FarmItem.Wheat]: 6 });
    await settle(farm);
    expect(findGuideWaypoint(world)?.need).toBe(FarmItem.Flour);
    expect(findGuideWaypoint(world)?.entity).toBe(
        findWorkshop(farm, mill.name),
    );
}, 60_000);

it("leads a first ship's pastry to the flour it takes on the farm rather than back to the village's oven", async ({
    scene,
}) => {
    //  The inn day's ship asks for apple pies first.
    const farm = await walkFirstShipToFarm(scene, 5);
    const { world } = farm.farm;
    expect(readGuideStep(world)).toBe(GuideStep.LoadShip);
    standWorkshopBuilt(farm, mill.name);
    give(farm, { [FarmItem.Wheat]: 6 });
    await settle(farm);
    expect(findGuideWaypoint(world)?.need).toBe(FarmItem.Flour);
    expect(findGuideWaypoint(world)?.entity).toBe(
        findWorkshop(farm, mill.name),
    );
}, 60_000);

it("leads to the next ship's goods from the village once it berths, and back to the harbour with one of them", async ({
    scene,
}) => {
    const yard = await openFirstShip(scene);
    const village = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    const { world } = village.farm;
    //  The loaves ship sails at night, and the next morning's bakers'
    //  run berths while the player is still on the village.
    setClock(village, 4, 9);
    await settle(village);
    expect(readGuideStep(world)).toBe(GuideStep.LoadShip);
    expect(findGuideWaypoint(world)?.entity.get(RoadTrait)?.to).toBe(
        FarmMap.Farm,
    );
    //  Only the bakers' run asks for corn muffins.
    give(village, { [FarmItem.CornMuffin]: 1 });
    await settle(village);
    expect(findGuideWaypoint(world)?.entity.get(RoadTrait)?.to).toBe(
        FarmMap.Harbour,
    );
}, 60_000);

it("waits on the farm's growing wheat for the first ship rather than sending the player to the village's", async ({
    scene,
}) => {
    const farm = await walkFirstShipToFarm(scene);
    const { world } = farm.farm;
    const authority = requireAuthority(world);
    const now = readGameSeconds(world);
    for (const plot of world.query(PlotTrait)) {
        setTrait(authority, plot, PlotTrait, {
            state: "growing",
            crop: FarmCrop.Wheat,
            waitStartAtSeconds: now,
        });
        addOrSetTrait(authority, plot, WateredTrait, {
            state: "growing",
            atSeconds: now,
        });
    }
    await settle(farm);
    const lead = findGuideWaypoint(world);
    expect(lead?.entity.has(PlotTrait)).toBe(true);
    expect(lead?.isWaiting).toBe(true);
}, 60_000);

it("keeps Corin's first load of a docked ship as a lasting fact, and the chapter at its last step while the mine road's other steps wait", async ({
    scene,
}) => {
    const yard = await openHillJob(scene, HillHouse.QuayHand);
    const { world } = yard.farm;
    await standGuideAt(yard, GuideStep.ShipOnItsOwn);
    expect(world.get(QuayHandLoadTrait)?.isShipLoadedByHand).toBe(false);
    const ship = readShip(yard) ?? expect.unreachable("no ship at the quay");
    stockStore(yard, findShipOrder(ship.order)?.items ?? {});
    stepUntil(
        yard.farm,
        () => !!world.get(QuayHandLoadTrait)?.isShipLoadedByHand,
        { maxSeconds: 300 },
    );
    await settle(yard);
    //  Posy is not at work, so the road to the mine stays shut.
    expect(readGuideStep(world)).toBe(GuideStep.ShipOnItsOwn);
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    const reloaded = await openSavedHarbour(scene, record);
    expect(reloaded.farm.world.get(QuayHandLoadTrait)?.isShipLoadedByHand).toBe(
        true,
    );
}, 360_000);

it("shows Corin's hire again while his job stands vacant before his own first load, and the last step once he holds it", async ({
    scene,
}) => {
    const yard = await openRunningTown(scene);
    const { world } = yard.farm;
    await standGuideAt(yard, GuideStep.ShipOnItsOwn);
    expect(readShownGuideStep(world)).toBe(GuideStep.ShipOnItsOwn);
    removeTrait(requireAuthority(world), yard.corin, JobTrait);
    await settle(yard);
    expect(readShownGuideStep(world)).toBe(GuideStep.HireQuayHand);
    //  The pips read the chain's own step, so the craft street's stays
    //  filled while the goal leads back to Corin, and the hill houses'
    //  empties with his hire: four of six.
    expect(readWorldChapter(world)?.pips.filter(Boolean)).toHaveLength(4);
    expect(findGuideTarget(world)).toBe(yard.corin);
    addTrait(requireAuthority(world), yard.corin, JobTrait);
    await settle(yard);
    expect(readShownGuideStep(world)).toBe(GuideStep.ShipOnItsOwn);
}, 120_000);

it("drops the ship's order from the orders that count once the ship sails", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: 2, hour: 9 });
    const readShipCandidate = () =>
        readOrderCandidates(yard.farm.world, yard.character).find(
            ({ kind }) => kind === OrderKind.Ship,
        );
    stepUntil(yard.farm, () => !!readShipCandidate()?.isOpen, {
        maxSeconds: 30,
    });
    expect(readShipCandidate()?.isOpen).toBe(true);
    setClock(yard, 2, 20);
    await settle(yard);
    expect(readShipCandidate()?.isOpen ?? false).toBe(false);
}, 60_000);

/** The farm with its mill and bakery standing, the guide past the last
 *  chapter, and the board's slots holding `requests`. */
async function openOrderFarm(
    scene: Parameters<typeof openFarm>[0],
    requests: readonly (string | null)[],
) {
    const yard = await openFarm(scene);
    standWorkshopBuilt(yard, mill.name);
    standWorkshopBuilt(yard, bakery.name);
    pinRequests(yard, requests);
    await standGuideAt(yard, GuideStep.BestOrder);
    return yard;
}

/** Holds `requests` on the farm board's slots. */
function pinRequests(yard: Farmyard, requests: readonly (string | null)[]) {
    const { world } = yard.farm;
    setTrait(requireAuthority(world), findBoard(yard), RequestBoardTrait, {
        slots: requests.map((request) => ({
            request,
            waitStartAtSeconds: request ? null : readGameSeconds(world),
        })),
    });
}

/** The order the plate holds now. */
const readHeld = ({ farm }: Yard) => farm.world.get(BestOrderTrait)?.held;

/** The words of the order the plate shows now. */
const readPlateTitle = ({ farm }: Yard) =>
    readOrderParts(readShownOrder(farm.world))?.words.title;

it("shows the best-paying request the land can make, passing one for a good it cannot", async ({
    scene,
}) => {
    //  Carrots grow on the village alone, which this farm has not opened.
    const yard = await openOrderFarm(scene, [
        "inn-cakes",
        "porridge-wheat",
        "wheat-bundle",
    ]);
    expect(readHeld(yard)).toEqual({
        kind: OrderKind.Request,
        name: "wheat-bundle",
    });
}, 60_000);

it("leads down the road to the map that makes what the best order lacks, where nothing on this map makes it", async ({
    scene,
}) => {
    //  Carrots grow, and cakes bake, on the village alone.
    const yard = await openOrderFarm(scene, [null, null, null]);
    openMap(yard, FarmMap.Village);
    keepVillageBakery(yard);
    keepHarbourAsking(yard, "inn-cakes");
    await settle(yard);
    expect(readHeld(yard)?.name).toBe("inn-cakes");
    expect(findGuideTarget(yard.farm.world)?.get(RoadTrait)?.to).toBe(
        FarmMap.Village,
    );
    //  The plate on the farm names the harbour, so its cakes do not read as
    //  the farm's to bake.
    expect(readPlateTitle(yard)).toBe("Fill Odell's harbour request");
}, 60_000);

it("finds a pastry in Elsie's crate while it holds one, and else at the oven that bakes it", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const { world } = yard.farm;
    standWorkshopBuilt(yard, villageBakery.name);
    const oven = findWorkshop(yard, villageBakery.name);
    const crate = findJobCrate(yard, VillagerJob.Bakery);
    //  An empty crate, Elsie's job ended or not yet given: the oven.
    expect(findPastrySource(world, yard.character, FarmItem.CornMuffin)).toBe(
        oven,
    );
    //  The village has no farm oven, so its apple pies bake here too.
    expect(findPastrySource(world, yard.character, FarmItem.ApplePie)).toBe(
        oven,
    );
    setTrait(requireAuthority(world), crate, JobCrateTrait, {
        goods: { [FarmItem.CornMuffin]: 2 },
    });
    expect(findPastrySource(world, yard.character, FarmItem.CornMuffin)).toBe(
        crate,
    );
    expect(findPastrySource(world, yard.character, FarmItem.CarrotCake)).toBe(
        oven,
    );
    await yard.farm.unmount();

    //  Elsie at work bakes into her crate, so it is the source though
    //  empty, as the harbour road's order waits on it.
    const working = await openWorkingBakery(scene);
    const workingCrate = findJobCrate(working, VillagerJob.Bakery);
    setTrait(
        requireAuthority(working.farm.world),
        workingCrate,
        JobCrateTrait,
        { goods: {} },
    );
    const bakeryWorld = working.farm.world;
    const { character } = working;
    expect(findPastrySource(bakeryWorld, character, FarmItem.CarrotCake)).toBe(
        workingCrate,
    );
    //  Though Elsie is at work, a bag that holds a batch of muffins bakes
    //  it at the idle oven.
    const workingOven = findWorkshop(working, villageBakery.name);
    const ovenAuthority = requireAuthority(bakeryWorld);
    setTrait(ovenAuthority, workingOven, WorkshopTrait, {
        state: "idle",
        good: "",
        units: 0,
    });
    const muffin =
        villageBakery.alsoMakes.find(
            ({ output }) => output.item === FarmItem.CornMuffin,
        ) ?? expect.unreachable("the village bakery bakes no muffins");
    give(
        working,
        Object.fromEntries(
            readGoodInputs(muffin).map(({ item, count }) => [item, count]),
        ),
    );
    expect(findPastrySource(bakeryWorld, character, FarmItem.CornMuffin)).toBe(
        workingOven,
    );
    //  A pudding's inputs beside them: a press bakes the pudding first, so
    //  the oven gives no muffins and Elsie's crate is the source again.
    give(working, {
        [FarmItem.Bread]: 1,
        [FarmItem.Milk]: 1,
        [FarmItem.Egg]: 1,
    });
    expect(findPastrySource(bakeryWorld, character, FarmItem.CornMuffin)).toBe(
        workingCrate,
    );
    //  A batch of muffins baked by hand and ready: the oven, to collect.
    setTrait(ovenAuthority, workingOven, WorkshopTrait, {
        state: "ready",
        good: muffin.name,
        units: 2,
    });
    expect(findPastrySource(bakeryWorld, character, FarmItem.CornMuffin)).toBe(
        workingOven,
    );
}, 60_000);

it("keeps Elsie's village pip once the harbour's road is open, and drops it while the road is shut and her job vacant", async ({
    scene,
}) => {
    const yard = await openWorkingBakery(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    await standGuideAt(yard, GuideStep.TravelHarbour);
    removeTrait(
        authority,
        findBaker(yard) ?? expect.unreachable("no Elsie on the village"),
        JobTrait,
    );
    await settle(yard);
    const readFilled = () => readWorldChapter(world)?.pips.filter(Boolean);
    expect(readFilled()).toHaveLength(5);
    openMap(yard, FarmMap.Harbour);
    await settle(yard);
    expect(readFilled()).toHaveLength(6);
}, 60_000);

it("keeps the order it showed at dusk through the night, and moves to a better one in the morning", async ({
    scene,
}) => {
    const yard = await openOrderFarm(scene, ["porridge-wheat", null, null]);
    const authority = requireAuthority(yard.farm.world);
    setTimeOfDay(authority, 12);
    await settle(yard);
    expect(readHeld(yard)?.name).toBe("porridge-wheat");

    setTimeOfDay(authority, 22);
    await settle(yard);
    pinRequests(yard, ["porridge-wheat", "grain-for-the-mill", null]);
    await settle(yard);
    expect(readHeld(yard)?.name).toBe("porridge-wheat");

    setTimeOfDay(authority, 9);
    await settle(yard);
    expect(readHeld(yard)?.name).toBe("grain-for-the-mill");
}, 60_000);

it("reads Visit the market with the stall's marker when no order counts", async ({
    scene,
}) => {
    const yard = await openOrderFarm(scene, [null, null, null]);
    expect(readHeld(yard)).toBeNull();
    expect(findGuideTarget(yard.farm.world)?.has(StallTrait)).toBe(true);
}, 60_000);
