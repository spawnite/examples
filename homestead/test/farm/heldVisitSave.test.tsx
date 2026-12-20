// @vitest-environment jsdom
import { expect } from "vitest";
import {
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { jobHours } from "../../src/farm/days";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem, itemPrices } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { readKeptMap } from "../../src/farm/keptLand";
import { settleKeptMaps } from "../../src/farm/keptRun";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { SavedLandTrait } from "../../src/farm/save";
import { bakeryPace, stockCrate } from "./bakeryYard";
import {
    closeSaveFor,
    farmRoadPosition,
    it,
    leaveEarlier,
    loadFarmWorld,
    mapScenes,
    openRoad,
    readCoins,
    readRecord,
    readResumedMap,
    repairHouse,
    standAt,
    travel,
    villageRoadPosition,
} from "./farmyard";
import {
    leaveEmptyBakery,
    missOneVisit,
    playFromMount,
    settleEverySeconds,
    skipToNoonVisit,
} from "./heldVisitYard";
import { readLand } from "./landYard";

it("pays a bakery visit once that a settle paid before a save on the road back and the load after", async ({
    scene,
}) => {
    const price = itemPrices[FarmItem.CornMuffin] ?? 0;
    const opened = await bakeryPace.open(scene);
    if (!(await repairHouse(opened, VillageHouse.Farmhand)))
        throw new Error("no one moved into the farmhand's house");
    //  A second muffin stands for a visit paid twice to take.
    stockCrate(opened, VillagerJob.Bakery, { [FarmItem.CornMuffin]: 2 });
    //  Rowan calls at noon.
    setTimeOfDay(requireAuthority(opened.farm.world), 11.5);
    const farm = await travel(scene, opened, villageRoadPosition);
    const { world } = farm.farm;
    const coins = readCoins(farm);
    skipToNoonVisit(farm);
    for (let seconds = 0; seconds < 60; seconds += settleEverySeconds) {
        stepSeconds(farm.farm, settleEverySeconds);
        runAuthoritativeSystemForTest(
            {
                world,
                step: (steps = 1) =>
                    stepSeconds(farm.farm, steps / readTickRate(world)),
            },
            settleKeptMaps,
        );
        if (readCoins(farm) > coins) break;
    }
    expect(readCoins(farm)).toBe(coins + price);

    //  The road names the village, whose scene has yet to mount.
    openRoad(farm);
    await standAt(farm, farmRoadPosition);
    expect(world.get(FarmMapTrait)?.requested).toBe(FarmMap.Village);
    const record = readRecord(opened.session);
    await farm.farm.unmount();
    expect(readLand(record).map).toBe(FarmMap.Farm);
    closeSaveFor(record, 90);

    const loaded = loadFarmWorld(record);
    const player = addPlayer(loaded.world, { name: "Ada" });
    loaded.session.attachPlayer(player, requireAuthority(loaded.world));
    const savedCoins = readCoins({ player });
    const back = await scene(
        mapScenes[readResumedMap(loaded.world, player)],
        loaded.world,
    );
    expect(loaded.world.get(SavedLandTrait)?.isLoadSettling).toBe(true);
    while (loaded.world.get(SavedLandTrait)?.isLoadSettling)
        stepSeconds(back, 1 / readTickRate(loaded.world));

    expect(savedCoins).toBe(coins + price);
    expect(readCoins({ player })).toBe(coins + price);
    expect(
        readKeptMap(loaded.world, FarmMap.Village)?.jobs[VillagerJob.Bakery]
            ?.crate,
    ).toMatchObject({ [FarmItem.CornMuffin]: 1 });
    await back.unmount();
}, 180_000);

//  heldVisitSave.extended plays the same seconds with no save between and
//  expects the two alike.
it("keeps a settled visit's miss in a save at the village's mount, so the load sells it no pastry baked since", async ({
    scene,
}) => {
    const played = await missOneVisit(scene, true);
    expect(played.coins).toBe(0);
    expect(played.crate[FarmItem.CornMuffin]).toBe(1);
}, 180_000);

it("keeps the village's time away in a save at its mount, so the load runs the bakes of it once", async ({
    scene,
}) => {
    const play = async (isSaved: boolean) => {
        //  Left at the shift's end, so the time away before it falls in
        //  Elsie's hours.
        const { opened, farm } = await leaveEmptyBakery(scene, jobHours.end);
        leaveEarlier(farm, FarmMap.Village, 300);
        return playFromMount(scene, { opened, farm, seconds: 1, isSaved });
    };
    const played = await play(false);
    expect(played.crate[FarmItem.BreadPudding]).toBeGreaterThan(0);

    expect(await play(true)).toEqual(played);
}, 240_000);
