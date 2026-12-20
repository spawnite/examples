import { act } from "react";
import { expect } from "vitest";
import {
    findCharacter,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import {
    BuildStageTrait,
    RequestBoardTrait,
    requestBoards,
} from "../../src/kits/diorama-village";
import { craftStreetRules, findCraftStreet } from "../../src/farm/craftStreet";
import { findForge } from "../../src/farm/forge";
import {
    findGuideTarget,
    GuideStep,
    GuideTrait,
    readShownGuideStep,
} from "../../src/farm/guide";
import { FarmItem, itemPrices } from "../../src/farm/items";
import { readAreaCoins } from "../../src/farm/areaCoins";
import { FarmMap } from "../../src/farm/maps";
import {
    findMarkingMoment,
    GuideMoment,
    guideMoments,
    MomentsTrait,
} from "../../src/farm/moments";
import { readStallWorth, specialRequestBonus } from "../../src/farm/orders";
import { StallTrait } from "../../src/farm/plot";
import {
    canPinRequest,
    farmRequests,
    farmRequestsByName,
    harbourRequests,
    HarbourGiver,
    isHarbourRequest,
    requestWaitSeconds,
} from "../../src/farm/requests";
import { type SavedLand } from "../../src/farm/save";
import { bakery, mill, villageBakery } from "../../src/farm/workshops";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { Harbour } from "../../src/scenes/Harbour";
import {
    farmRoadPosition,
    findBoard,
    findLandOwner,
    findNearest,
    give,
    it,
    loadFarmWorld,
    onRoad,
    openMap,
    openRoad,
    openSavedFarm,
    passBoardWait,
    press,
    readBoard,
    readCoins,
    readRecord,
    standAt,
    standWorkshopBuilt,
    travel,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import { meetWorkings } from "./mineYard";

//  The harbour's market square trades from the first visit: its stall
//  buys at the farm's steady prices, and its board pins special requests
//  that pay a bonus over them.

/** The harbour, reached as a player reaches it: the farm's mill and
 *  bakery built, the village opened and its bakery built, then the road
 *  east walked. */
async function openHarbourSquare(scene: Scene) {
    const farm = await openSavedFarm(scene, null);
    for (const recipe of [mill, bakery]) standWorkshopBuilt(farm, recipe.name);
    openRoad(farm);
    const village = await travel(scene, farm, farmRoadPosition);
    standWorkshopBuilt(village, villageBakery.name);
    const harbour = await walkRoad(
        scene,
        village,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    return { ...harbour, plot: farm.plot, session: farm.session };
}

/** The special requests the harbour's board pins now. */
const readPinned = (yard: Farmyard) =>
    readBoard(yard).slots.map(({ request }) => {
        const pinned = farmRequestsByName.get(request ?? "");
        if (!pinned) throw new Error(`the board pins ${request}`);
        return pinned;
    });

/** Sends the player's fill of `slot`, as the board's panel does. */
function fill(yard: Farmyard, slot: number) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: requestBoards.commands.fillRequest,
        payload: { board: findBoard(yard), slot },
    });
    stepSeconds(yard.farm, 0.05);
}

//  Each request's pay worked out by hand from the stall's prices, bread
//  20, apple pie 14, bread pudding 48, corn muffin 34 and carrot cake 20,
//  and half again, so a change to the sum fails here.
const expectedCoins = {
    "market-puddings": 144,
    "market-muffins": 204,
    "inn-loaves": 180,
    "inn-pies": 84,
    "inn-cakes": 90,
    "crew-bread": 240,
    "crew-muffins": 306,
};

it("pays every special request the stall's price for its goods and half again, and no reputation", () => {
    //  The kit and the save find a request by its name in the one list.
    const names = farmRequests.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(
        Object.fromEntries(
            harbourRequests.map(({ name, coins }) => [name, coins]),
        ),
    ).toEqual(expectedCoins);
    for (const { name, giver, reputation } of harbourRequests) {
        expect(Object.values<string>(HarbourGiver), name).toContain(giver);
        expect(reputation, name).toBe(0);
    }
    expect(specialRequestBonus).toBe(0.5);
    expect(() => readStallWorth({ [FarmItem.Flour]: 1 })).toThrow(/itemPrices/);
});

it("sells a pastry at the harbour's stall for the farm's price", async ({
    scene,
}) => {
    const harbour = await openHarbourSquare(scene);
    give(harbour, { [FarmItem.CornMuffin]: 3 });
    const before = readCoins(harbour);

    await standAt(harbour, harbourPlaces.counterSide);
    press(harbour, findNearest(harbour, StallTrait));

    const coins = 3 * (itemPrices[FarmItem.CornMuffin] ?? 0);
    expect(readCoins(harbour) - before).toBe(coins);
    expect(countItem(harbour.character, FarmItem.CornMuffin)).toBe(0);
    //  The world map's coin chip counts the sale toward the harbour.
    expect(readAreaCoins(harbour.farm.world, FarmMap.Harbour)).toBe(coins);
}, 120_000);

it("pins three special requests on the harbour's board, and none of them on the farm's", async ({
    scene,
}) => {
    const harbour = await openHarbourSquare(scene);

    const pinned = readPinned(harbour);

    expect(pinned).toHaveLength(3);
    for (const request of pinned)
        expect(isHarbourRequest(request), request.name).toBe(true);

    const farm = await travel(
        scene,
        await travel(scene, harbour, onRoad(FarmMap.Harbour, FarmMap.Village)),
        onRoad(FarmMap.Village, FarmMap.Farm),
    );
    for (const request of harbourRequests)
        expect(canPinRequest(farm.farm.world, request), request.name).toBe(
            false,
        );
    for (const { request } of readBoard(farm).slots)
        expect(farmRequestsByName.get(request ?? "")?.giver).not.toBeOneOf(
            Object.values(HarbourGiver),
        );
}, 180_000);

it("fills a special request for the stall's price and its bonus, earning no reputation", async ({
    scene,
}) => {
    const harbour = await openHarbourSquare(scene);
    const [request] = readPinned(harbour);
    if (!request) throw new Error("the board pins nothing");
    give(harbour, request.items);
    const before = readCoins(harbour);

    await standAt(harbour, harbourPlaces.boardSide);
    fill(harbour, 0);

    expect(readCoins(harbour) - before).toBe(
        expectedCoins[request.name as keyof typeof expectedCoins],
    );
    for (const item of Object.keys(request.items))
        expect(countItem(harbour.character, item), item).toBe(0);
    expect(readBoard(harbour).reputation).toBe(0);
    expect(readBoard(harbour).slots[0]?.request).toBeNull();
}, 120_000);

it("pins nothing on a harbour opened by its address on a new farm, where nobody makes its goods", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(null);
    const farm = await scene(Harbour, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(farm, 0.5);
    await act(async () => undefined);

    const [board] = world.query(RequestBoardTrait);
    expect(
        board?.get(RequestBoardTrait)?.slots.map(({ request }) => request),
    ).toEqual([null, null, null]);
    for (const request of harbourRequests)
        expect(canPinRequest(world, request), request.name).toBe(false);
}, 60_000);

it("keeps the harbour board's requests in the harbour's part through a save and a load", async ({
    scene,
}) => {
    const harbour = await openHarbourSquare(scene);
    const [first] = readPinned(harbour);
    if (!first) throw new Error("the board pins nothing");
    give(harbour, first.items);
    await standAt(harbour, harbourPlaces.boardSide);
    fill(harbour, 0);
    //  Three seconds short of its end, so the load's own seconds and the
    //  wait's last ones show the wait was kept rather than started again.
    passBoardWait(harbour, 3);
    const kept = readBoard(harbour).slots.map(({ request }) => request);
    const record = readRecord(harbour.session);
    await harbour.farm.unmount();

    const land = findLandOwner(record)?.state as SavedLand;
    const [saved] = land.maps[FarmMap.Harbour]?.boards ?? [];
    expect(saved?.slots.map(({ request }) => request)).toEqual(kept);
    expect(saved?.slots[0]?.waitedSeconds).toBeGreaterThanOrEqual(
        requestWaitSeconds - 3,
    );

    const { world, session } = loadFarmWorld(record);
    const there = await scene(Harbour, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(there, 0.1);
    await act(async () => undefined);
    const [board] = world.query(RequestBoardTrait);
    expect(
        board?.get(RequestBoardTrait)?.slots.map(({ request }) => request),
    ).toEqual(kept);
    expect(findCharacter(world, player)).toBeDefined();
    stepSeconds(there, 1.5);
    expect(board?.get(RequestBoardTrait)?.slots[0]?.request).toBeNull();
    stepSeconds(there, 2);
    const repinned = board?.get(RequestBoardTrait)?.slots[0]?.request;
    expect(
        isHarbourRequest(
            farmRequestsByName.get(repinned ?? "") ?? { giver: "" },
        ),
    ).toBe(true);
}, 120_000);

it("marks the harbour's board at the first special request, until one is filled", async ({
    scene,
}) => {
    const harbour = await openHarbourSquare(scene);
    const { world } = harbour.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, GuideTrait, { step: GuideStep.Done });
    setTrait(authority, world, MomentsTrait, {
        due: [],
        done: guideMoments.filter(
            (moment) => moment !== GuideMoment.SpecialRequest,
        ),
        crop: null,
    });
    stepSeconds(harbour.farm, 0.1);

    const marking = findMarkingMoment(world);
    expect(marking?.moment).toBe(GuideMoment.SpecialRequest);
    expect(marking?.target).toBe(findBoard(harbour));

    const [request] = readPinned(harbour);
    if (!request) throw new Error("the board pins nothing");
    give(harbour, request.items);
    await standAt(harbour, harbourPlaces.boardSide);
    fill(harbour, 0);
    stepSeconds(harbour.farm, 0.1);

    expect(world.get(MomentsTrait)?.done).toContain(GuideMoment.SpecialRequest);
    expect(findMarkingMoment(world)).toBeNull();
}, 120_000);

it("marks the anvil at the mine's forge step over a pinned special request", async ({
    scene,
}) => {
    const harbour = await openHarbourSquare(scene);
    const { world } = harbour.farm;
    const authority = requireAuthority(world);
    const street =
        findCraftStreet(world) ?? expect.unreachable("no craft street");
    setTrait(authority, street, BuildStageTrait, {
        stage: craftStreetRules.buildStages,
    });
    setTrait(authority, world, GuideTrait, { step: GuideStep.ForgeTool });
    meetWorkings(world);
    setTrait(authority, world, MomentsTrait, {
        due: [GuideMoment.SpecialRequest],
        done: guideMoments.filter(
            (moment) => moment !== GuideMoment.SpecialRequest,
        ),
        crop: null,
    });
    openMap(harbour, FarmMap.Mine);
    give(harbour, { [FarmItem.CopperOre]: 8 }, 150);
    stepSeconds(harbour.farm, 0.1);

    //  The chain's errand to the anvil holds the marker over the lesson.
    expect(readShownGuideStep(world)).toBe(GuideStep.ForgeTool);
    expect(findGuideTarget(world)).toBe(findForge(world));
    expect(findMarkingMoment(world)).toBeNull();
}, 120_000);

it("marks the harbour's board over the house's lead, which points off the harbour, by day and from bedtime", async ({
    scene,
}) => {
    const harbour = await openHarbourSquare(scene);
    const { world } = harbour.farm;
    const authority = requireAuthority(world);
    //  At the chain's end, which marks nothing, the lessons alone share
    //  the marker.
    setTrait(authority, world, GuideTrait, { step: GuideStep.Done });
    setTrait(authority, world, MomentsTrait, {
        due: [GuideMoment.Home],
        done: guideMoments.filter(
            (moment) =>
                moment !== GuideMoment.SpecialRequest &&
                moment !== GuideMoment.Home,
        ),
        crop: null,
    });
    stepSeconds(harbour.farm, 0.1);

    expect(world.get(MomentsTrait)?.due).toContain(GuideMoment.Home);
    //  By day, and from bedtime on, since the harbour has no bed.
    for (const hour of [12, 17.9, 18.1, 22]) {
        setTimeOfDay(authority, hour);
        stepSeconds(harbour.farm, 0.1);
        const marking = findMarkingMoment(world);
        expect(marking?.moment, `at ${hour}`).toBe(GuideMoment.SpecialRequest);
        expect(marking?.target, `at ${hour}`).toBe(findBoard(harbour));
    }
}, 120_000);
