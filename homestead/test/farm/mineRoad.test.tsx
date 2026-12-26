// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    requireAuthority,
    stepSeconds,
    WalletTrait,
} from "@spawnite/engine/core";
import {
    BuildStageTrait,
    RequestBoardTrait,
} from "../../src/kits/diorama-village";
import { readDogLine } from "../../src/farm/dogLines";
import { readGoalWords } from "../../src/farm/goalPlate";
import { formatHour } from "../../src/farm/HarbourQuay";
import { FarmItem, isFarmItem } from "../../src/farm/items";
import { findLarder, LarderKind, LarderTrait } from "../../src/farm/larder";
import { findMarkingMoment, GuideMoment } from "../../src/farm/moments";
import { MomentsTrait } from "../../src/farm/momentState";
import { MineMilestoneTrait } from "../../src/farm/mine";
import { mouthRules } from "../../src/farm/mineDoors";
import { MineDoor } from "../../src/farm/mineRooms";
import { findQuay, readShipWants } from "../../src/farm/quay";
import { harbourRequests } from "../../src/farm/requests";
import { RoadTrait } from "../../src/farm/maps";
import { craftStreetRules, findCraftStreet } from "../../src/farm/craftStreet";
import {
    findGuideTarget,
    findGuideWaypoint,
    GuideStep,
    GuideTrait,
    readGuideStep,
    readShipDockHour,
    readShownGuideStep,
} from "../../src/farm/guide";
import { JobTrait } from "../../src/farm/jobs";
import {
    FarmMap,
    FarmMapTrait,
    isMapOpen,
    RoadGateTrait,
} from "../../src/farm/maps";
import {
    isShipLoadedByHand,
    isSmithAsking,
    isTownRunning,
} from "../../src/farm/mineRoad";
import { QuayHandLoadTrait } from "../../src/farm/quay";
import { readRoute, RouteState } from "../../src/farm/route";
import {
    give,
    it,
    onRoad,
    openMap,
    openSavedHarbour,
    readRecord,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import { openRunningTown, setClock } from "./harbourYard";
import { addTrait, removeTrait, setTrait } from "../writes";

//  The harbour's road to the mine opens on three steps the gate's card
//  shows: Posy and Corin at work with Isla moved in, the smith asking for
//  ore once the craft street stands, and a ship Corin loaded on his own.

/** Steps the world a beat, so the rule and the guide answer. */
async function settle({ farm }: Pick<Farmyard, "farm">) {
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

/** Writes whether Corin has loaded a ship on his own. */
function setShipLoadedByHand(
    { farm }: Pick<Farmyard, "farm">,
    isShipLoaded: boolean,
) {
    setTrait(requireAuthority(farm.world), farm.world, QuayHandLoadTrait, {
        isShipLoadedByHand: isShipLoaded,
    });
}

/** Raises the craft street's site to `stage`. */
function setStreetStage({ farm }: Pick<Farmyard, "farm">, stage: number) {
    const street =
        findCraftStreet(farm.world) ?? expect.unreachable("no craft street");
    setTrait(requireAuthority(farm.world), street, BuildStageTrait, { stage });
}

/** The gate across the road to the mine, while it stands shut. */
const findMineGate = ({ farm }: Pick<Farmyard, "farm">) =>
    farm.world
        .query(RoadGateTrait)
        .find((gate) => gate.get(RoadGateTrait)?.to === FarmMap.Mine);

it("keeps the road to the mine shut on any one or two of its steps and opens it with its cheer on the three together", async ({
    scene,
}) => {
    const yard = await openRunningTown(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    //  Isla holds no job, and her moving in is what the town asks of her.
    expect(isTownRunning(world)).toBe(true);
    expect(isSmithAsking(world)).toBe(true);
    expect(isShipLoadedByHand(world)).toBe(false);

    //  Each pair, the third step unmet: each step is needed.
    setShipLoadedByHand(yard, true);
    removeTrait(authority, yard.posy, JobTrait);
    await settle(yard);
    expect(isMapOpen(world, FarmMap.Mine)).toBe(false);
    addTrait(authority, yard.posy, JobTrait);
    setStreetStage(yard, 0);
    await settle(yard);
    expect(isMapOpen(world, FarmMap.Mine)).toBe(false);
    setStreetStage(yard, craftStreetRules.buildStages);
    setShipLoadedByHand(yard, false);
    await settle(yard);
    expect(isMapOpen(world, FarmMap.Mine)).toBe(false);
    //  Each step alone.
    setStreetStage(yard, 0);
    await settle(yard);
    expect(isMapOpen(world, FarmMap.Mine)).toBe(false);
    removeTrait(authority, yard.posy, JobTrait);
    setShipLoadedByHand(yard, true);
    await settle(yard);
    expect(isMapOpen(world, FarmMap.Mine)).toBe(false);
    setShipLoadedByHand(yard, false);
    setStreetStage(yard, craftStreetRules.buildStages);
    await settle(yard);
    expect(isMapOpen(world, FarmMap.Mine)).toBe(false);
    expect(findMineGate(yard)).toBeDefined();
    //  The harbour's own road shut, the shut mine lists no steps.
    expect(
        readRoute(world).find(({ map }) => map === FarmMap.Mine)?.steps,
    ).toEqual([]);

    addTrait(authority, yard.posy, JobTrait);
    setShipLoadedByHand(yard, true);
    await settle(yard);
    expect(isMapOpen(world, FarmMap.Mine)).toBe(true);
    expect(world.get(GuideTrait)?.cheerTo).toBe(FarmMap.Mine);
    expect(findMineGate(yard)).toBeUndefined();
    //  The book on the harbour lists the mine's chapter: its six pips,
    //  each to do, none coming, Isla's hire built.
    const readMineSteps = () =>
        readRoute(world).find(({ map }) => map === FarmMap.Mine)?.steps ?? [];
    expect(readMineSteps()).toHaveLength(6);
    //  Open, though the farm's chapter on this yard is not done: no lock.
    expect(
        readRoute(world).find(({ map }) => map === FarmMap.Mine)?.state,
    ).toBe(RouteState.Now);
    //  The harbour opened by its address, its road from the village shut,
    //  stays locked whatever the mine past it.
    expect(isMapOpen(world, FarmMap.Harbour)).toBe(false);
    expect(
        readRoute(world).find(({ map }) => map === FarmMap.Harbour)?.state,
    ).toBe(RouteState.Ahead);
    expect(readMineSteps().map(({ isComing }) => isComing === true)).toEqual([
        false,
        false,
        false,
        false,
        false,
        false,
    ]);
}, 180_000);

it("lists the mine road's steps under the shut mine only once the harbour's road is open", async ({
    scene,
}) => {
    const yard = await openRunningTown(scene);
    const { world } = yard.farm;
    const readMineSteps = () =>
        readRoute(world)
            .find(({ map }) => map === FarmMap.Mine)
            ?.steps.map(({ name, isDone }) => ({ name, isDone }));
    expect(isMapOpen(world, FarmMap.Harbour)).toBe(false);
    expect(readMineSteps()).toEqual([]);

    const opened = world.get(FarmMapTrait)?.opened ?? [];
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        opened: [...opened, FarmMap.Village, FarmMap.Harbour],
    });
    await settle(yard);
    expect(isMapOpen(world, FarmMap.Mine)).toBe(false);
    expect(readMineSteps()?.map(({ isDone }) => isDone)).toEqual([
        true,
        true,
        false,
    ]);
    expect(readMineSteps()?.[2]?.name).toBe("Let Corin load a ship");

    //  The harbour's chapter marks the step the plate names; the shut card
    //  that lists it too does not.
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.ShipOnItsOwn,
    });
    await settle(yard);
    const readCurrent = (map: FarmMap) =>
        readRoute(world)
            .find((stop) => stop.map === map)
            ?.steps.filter(({ isCurrent }) => isCurrent)
            .map(({ name }) => name);
    expect(readCurrent(FarmMap.Harbour)).toEqual(["Let Corin load a ship"]);
    expect(readCurrent(FarmMap.Mine)).toEqual([]);
}, 180_000);

it("shows the first of the mine road's steps not met now at the harbour's last step, then leads up the road once it opens", async ({
    scene,
}) => {
    const yard = await openRunningTown(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, GuideTrait, { step: GuideStep.ShipOnItsOwn });
    removeTrait(authority, yard.posy, JobTrait);
    await settle(yard);
    expect(readShownGuideStep(world)).toBe(GuideStep.HireStallkeeper);
    expect(findGuideTarget(world)).toBe(yard.posy);
    addTrait(authority, yard.posy, JobTrait);
    setStreetStage(yard, 0);
    await settle(yard);
    expect(readShownGuideStep(world)).toBe(GuideStep.BuildCraftStreet);
    setStreetStage(yard, craftStreetRules.buildStages);
    await settle(yard);
    expect(readShownGuideStep(world)).toBe(GuideStep.ShipOnItsOwn);

    setShipLoadedByHand(yard, true);
    await settle(yard);
    await settle(yard);
    expect(readGuideStep(world)).toBe(GuideStep.TravelMine);
    const mine = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Mine),
    );
    await settle(mine);
    //  On the mine, the walk is done and its chapter begins.
    expect(readGuideStep(mine.farm.world)).toBe(GuideStep.MineCopper);
}, 240_000);

it("keeps the opened road through a save, whatever the town does after", async ({
    scene,
}) => {
    const yard = await openRunningTown(scene);
    setShipLoadedByHand(yard, true);
    await settle(yard);
    expect(isMapOpen(yard.farm.world, FarmMap.Mine)).toBe(true);
    removeTrait(requireAuthority(yard.farm.world), yard.corin, JobTrait);
    await settle(yard);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const reloaded = await openSavedHarbour(scene, record);
    await settle(reloaded);
    expect(isMapOpen(reloaded.farm.world, FarmMap.Mine)).toBe(true);
    expect(findMineGate(reloaded)).toBeUndefined();
}, 180_000);

it("leads up the road once it opens ahead of the guide, as Corin's load in the time away can open it before the ship's lesson ends", async ({
    scene,
}) => {
    const yard = await openRunningTown(scene);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.LoadShip,
    });
    setShipLoadedByHand(yard, true);
    for (let tick = 0; tick < 20; tick += 1) await settle(yard);
    expect(isMapOpen(world, FarmMap.Mine)).toBe(true);
    expect(readGuideStep(world)).toBe(GuideStep.TravelMine);
}, 180_000);

/** The town at the harbour's last step, the day's ship at the quay and
 *  neither the store nor the bag holding a good it takes. */
async function openShipWaiting(scene: Parameters<typeof openRunningTown>[0]) {
    const yard = await openRunningTown(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, GuideTrait, { step: GuideStep.ShipOnItsOwn });
    //  The first ship, loaded by hand, ended its lesson.
    setTrait(authority, world, MomentsTrait, {
        done: [...(world.get(MomentsTrait)?.done ?? []), GuideMoment.Ship],
    });
    await settle(yard);
    const wants =
        readShipWants(world, findQuay(world)) ??
        expect.unreachable("no ship at the quay");
    const [item] = Object.keys(wants).filter(isFarmItem);
    if (!item) throw new Error("the ship takes nothing");
    const store =
        findLarder(world, LarderKind.Store) ?? expect.unreachable("no store");
    return { yard, item, store };
}

it("leads to the berthed ship's goods for Corin's own load while neither the store nor the bag holds one, to the store once the bag does, and the dog falls quiet once the store does", async ({
    scene,
}) => {
    const { yard, item, store } = await openShipWaiting(scene);
    const { world } = yard.farm;
    const lead = findGuideWaypoint(world);
    expect(lead?.entity).not.toBe(store);
    expect(lead?.need).toBeDefined();
    expect(readDogLine(world)).toBe("comeAlong");

    give(yard, { [item]: 1 });
    await settle(yard);
    expect(findGuideTarget(world)).toBe(store);
    expect(readDogLine(world)).toBe("comeAlong");

    //  Stocked past what Corin loads at once, the berthed ship waits on
    //  him, not on a ship to come.
    setTrait(requireAuthority(world), store, LarderTrait, {
        goods: { [item]: 99 },
    });
    await settle(yard);
    expect(findGuideWaypoint(world)?.isResting).toBe(true);
    expect(readDogLine(world)).toBeNull();
}, 180_000);

it("keeps the marker from a special request while the berthed ship waits on the store, and yields it once the ship has sailed", async ({
    scene,
}) => {
    const { yard } = await openShipWaiting(scene);
    const { world } = yard.farm;
    const board =
        world.query(RequestBoardTrait)[0] ?? expect.unreachable("no board");
    setTrait(requireAuthority(world), board, RequestBoardTrait, {
        slots: [
            {
                request: harbourRequests[0]?.name ?? null,
                waitStartAtSeconds: null,
            },
        ],
    });
    await settle(yard);
    expect(findMarkingMoment(world)).toBeNull();

    //  Past the ship's hour no ship waits on the store.
    setClock(yard, 1, 23);
    await settle(yard);
    expect(findMarkingMoment(world)?.moment).toBe(GuideMoment.SpecialRequest);
}, 180_000);

it("names the hour the next ship docks on Corin's plate while none stands berthed, and none while one does", async ({
    scene,
}) => {
    const { yard } = await openShipWaiting(scene);
    const { world } = yard.farm;
    const readTitle = () => {
        const hour = readShipDockHour(world, GuideStep.ShipOnItsOwn);
        return readGoalWords(GuideStep.ShipOnItsOwn, FarmItem.Wheat, {
            shipDocksAt: hour === undefined ? undefined : formatHour(hour),
        }).title;
    };
    expect(readTitle()).toBe("Let Corin load a ship");

    //  Past the ship's hour the next docks in the morning.
    setClock(yard, 1, 23);
    await settle(yard);
    expect(readTitle()).toBe("Let Corin load a ship at 7:00");
    expect(readDogLine(world)).toBe("wait");
}, 180_000);

it("leads on to the berthed ship's goods off the harbour while the store holds none, rather than back down the road", async ({
    scene,
}) => {
    const { yard } = await openShipWaiting(scene);
    const village = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    await settle(village);
    const lead = findGuideWaypoint(village.farm.world);
    expect(lead?.need).toBeDefined();
    expect(lead?.entity.get(RoadTrait)?.to).not.toBe(FarmMap.Harbour);
}, 240_000);

it("keeps a boarded mouth's marker from a special request while the bag lacks its goods, and gives it to the lesson only while the mouth waits on coins", async ({
    scene,
}) => {
    const { yard } = await openShipWaiting(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    openMap(yard, FarmMap.Mine);
    setTrait(authority, world, MineMilestoneTrait, { isMouthSeamMined: true });
    setTrait(authority, world, GuideTrait, { step: GuideStep.MineWorkings });
    const board =
        world.query(RequestBoardTrait)[0] ?? expect.unreachable("no board");
    setTrait(authority, board, RequestBoardTrait, {
        slots: [
            {
                request: harbourRequests[0]?.name ?? null,
                waitStartAtSeconds: null,
            },
        ],
    });
    const cost = (mouthRules[MineDoor.Main] ?? expect.unreachable("no mouth"))
        .cost;
    give(yard, {}, cost.coins);
    await settle(yard);
    expect(readGuideStep(world)).toBe(GuideStep.MineWorkings);
    expect(findGuideWaypoint(world)?.need).toBe("wood");
    expect(findMarkingMoment(world)).toBeNull();

    setTrait(authority, yard.player, WalletTrait, { coins: 0 });
    give(yard, cost.items);
    await settle(yard);
    expect(findMarkingMoment(world)?.moment).toBe(GuideMoment.SpecialRequest);
}, 180_000);
