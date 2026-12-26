import { expect } from "vitest";
import {
    findTimeOfDay,
    NpcTrait,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    WalletTrait,
    writeCommand,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import type { Position } from "@spawnite/engine";
import { FarmItem } from "../../src/farm/items";
import {
    FarmMap,
    FarmMapTrait,
    readArrival,
    requireRoad,
} from "../../src/farm/maps";
import { PlotTrait, WateredTrait } from "../../src/farm/plot";
import { newFarm } from "../../src/farm/newFarm";
import { type SavedLand } from "../../src/farm/save";
import { RequestGiver } from "../../src/farm/requests";
import { jobHours } from "../../src/farm/days";
import { plotSidePosition } from "../../src/scenes/Farm";
import { villagePlotPosition } from "../../src/scenes/Village";
import {
    farmRoadPosition,
    findLandOwner,
    give,
    it,
    openResumedFarm,
    openRoad,
    openSavedFarm,
    readPosition,
    readRecord,
    sow,
    standAt,
    travel,
    villageRoadPosition,
} from "./farmyard";
import { openLoadedFarm, sowVillagePlot } from "./mapsYard";
import { commitWrites } from "../runInAct";

//  The farm's maps: a road at each map's edge leads to the next, each map
//  keeps its own land, and a map left behind runs on by the time away
//  when the player comes back to it.

/** Writes `position` as the place the player's save keeps for the
 *  character, wherever `record` files it. */
function setSavedPosition(record: unknown, [x, y, z]: Position) {
    const walk = (value: unknown): boolean => {
        if (typeof value !== "object" || value === null) return false;
        const position = (value as Record<string, unknown>).position;
        if (
            typeof position === "object" &&
            position !== null &&
            "x" in position &&
            "z" in position
        ) {
            Object.assign(position, { x, y, z });
            return true;
        }
        return Object.values(value).some(walk);
    };
    if (!walk(record)) throw new Error("the record keeps no position");
}

it("walks off the farm by its road onto the village, and back, arriving at each road's end", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    setTimeOfDay(requireAuthority(first.farm.world), 10);

    const village = await travel(scene, first, farmRoadPosition);

    //  A headless mount names no scene, so the position the player's save
    //  kept on the farm is not dropped as a page drops it; the scene's
    //  spawn is read instead.
    expect(village.map).toBe(FarmMap.Village);
    expect(readArrival(village.farm.world, FarmMap.Village)).toEqual(
        requireRoad(FarmMap.Village, FarmMap.Farm).end,
    );
    //  One day clock for the whole game.
    expect(findTimeOfDay(village.farm.world)).toBeCloseTo(10, 0);

    //  No wait: a turn on the spot back onto the road it arrived by.
    const back = await travel(scene, village, villageRoadPosition);

    expect(back.map).toBe(FarmMap.Farm);
    expect(readArrival(back.farm.world, FarmMap.Farm)).toEqual(
        requireRoad(FarmMap.Farm, FarmMap.Village).end,
    );
}, 60_000);

it("keeps the road to the village shut on a new farm, and takes the player once it opens", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;

    await standAt(yard, farmRoadPosition);
    stepSeconds(yard.farm, 1);
    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Farm,
        requested: null,
        opened: [],
    });
    expect(findLandOwner(readRecord(yard.session))?.state).toMatchObject({
        opened: [],
    });

    await standAt(yard, plotSidePosition);
    openRoad(yard);
    await standAt(yard, farmRoadPosition);

    expect(world.get(FarmMapTrait)?.map).toBe(FarmMap.Village);
}, 60_000);

it("waits for a character loaded onto a road to walk off it and on again", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    //  A load past a shut gate stands back on its map's side, so the save
    //  holds the road open.
    await commitWrites(first.farm, () => openRoad(first));
    const record = readRecord(first.session);
    setSavedPosition(record, farmRoadPosition);
    const loaded = await openLoadedFarm(scene, record);
    expect(readPosition(loaded.character).z).toBeCloseTo(
        farmRoadPosition[2],
        1,
    );
    stepSeconds(loaded.farm, 1);
    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Farm,
        opened: [FarmMap.Village],
    });

    await standAt(loaded, plotSidePosition);
    await standAt(loaded, farmRoadPosition);

    expect(loaded.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Village);
}, 90_000);

it("takes no villager's walk onto a road for the player's", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    openRoad(yard);
    await standAt(yard, plotSidePosition);
    const marigold = yard.farm.world
        .query(NpcTrait)
        .find((npc) => npc.get(NpcTrait)?.name === RequestGiver.Marigold);
    if (!marigold) throw new Error("no Marigold on the farm");
    //  Marigold walks from the stall onto the farm's road at the end of
    //  work, through its trigger, while the player stands at the plot.
    setTimeOfDay(requireAuthority(yard.farm.world), jobHours.end - 0.01);
    let isOnRoad = false;
    for (let second = 0; second < 40 && !isOnRoad; second += 1) {
        stepSeconds(yard.farm, 1);
        const at = readPosition(marigold);
        isOnRoad =
            Math.hypot(at.x - farmRoadPosition[0], at.z - farmRoadPosition[2]) <
            1;
    }
    stepSeconds(yard.farm, 1);

    expect(isOnRoad).toBe(true);
    expect(yard.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Farm);
}, 60_000);

it("opens the village by its address on its own kept land, and its road leads to the farm", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const village = await travel(scene, first, farmRoadPosition);
    await sowVillagePlot(village);
    const home = await travel(scene, village, villageRoadPosition);
    //  Both maps' scenes share one frame, which the devtools tree of two
    //  headless worlds overflows on, so the first goes first.
    await home.farm.unmount();

    const opened = await openLoadedFarm(
        scene,
        readRecord(first.session),
        FarmMap.Village,
    );

    const { world } = opened.farm;
    expect(world.get(FarmMapTrait)?.map).toBe(FarmMap.Village);
    expect(opened.plot.get(PlotTrait)?.state).not.toBe("tilled");
    //  The record keeps the character on the village's road, which waits
    //  for a walk off it.
    await standAt(
        opened,
        requireRoad(FarmMap.Village, FarmMap.Farm).end.position,
    );
    await standAt(opened, villageRoadPosition);
    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Farm,
        requested: FarmMap.Farm,
    });
}, 90_000);

it("restores none of the farm's land onto the village opened by its address", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const record = readRecord(first.session);
    const land = findLandOwner(record)?.state as SavedLand | undefined;
    const [x, , z] = villagePlotPosition;
    const kept = land?.maps[FarmMap.Farm]?.plots[0];
    if (!land || !kept) throw new Error("the record keeps no farm plot");
    //  A farm plot at the village plot's place, ripe and watered.
    land.maps[FarmMap.Farm]?.plots.push({
        ...kept,
        at: `${x.toFixed(2)},${z.toFixed(2)}`,
        state: "ripe",
        watered: "ripe",
        wateredSecondsAgo: 1,
    });

    const opened = await openLoadedFarm(scene, record, FarmMap.Village);

    expect(opened.plot.get(PlotTrait)?.state).toBe("tilled");
    expect(opened.plot.has(WateredTrait)).toBe(false);
}, 90_000);

it("starts a new farm asked for on the village on the glade", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const village = await travel(scene, first, farmRoadPosition);
    await sowVillagePlot(village);

    writeCommand(requireAuthority(village.farm.world), village.player, {
        command: newFarm.commands.start,
        payload: {},
    });
    stepSeconds(village.farm, 0.05);

    expect(village.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Farm,
        requested: FarmMap.Glade,
    });
    //  A save read before the glade mounts files no village plot under
    //  the farm.
    const land = findLandOwner(readRecord(first.session))?.state as
        SavedLand | undefined;
    expect(land?.maps[FarmMap.Farm]?.plots).toEqual([]);
    expect(land?.map).toBe(FarmMap.Farm);
}, 60_000);

it("keeps the coins and the bag one across the maps", async ({ scene }) => {
    const first = await openSavedFarm(scene, null);
    give(first, { [FarmItem.Wheat]: 3 }, 25);

    const village = await travel(scene, first, farmRoadPosition);

    expect(countItem(village.character, FarmItem.Wheat)).toBe(3);
    expect(village.player.get(WalletTrait)?.coins).toBe(25);
}, 60_000);

it("keeps each map's land through a save and a load", async ({ scene }) => {
    const first = await openSavedFarm(scene, null);
    await sow(first);
    const village = await travel(scene, first, farmRoadPosition);
    await sowVillagePlot(village);
    expect(village.plot.get(PlotTrait)?.state).toBe("seeded");
    const record = readRecord(first.session);
    //  Both maps' scenes share one frame, which the devtools tree of two
    //  headless worlds overflows on, so the first goes first.
    await village.farm.unmount();

    const loaded = await openLoadedFarm(scene, record, FarmMap.Village);

    expect(loaded.plot.get(PlotTrait)?.state).toBe("seeded");
    //  The record keeps the character on the farm's road's spot, which a
    //  headless mount keeps on the village too; a step off arms its road.
    await standAt(
        loaded,
        requireRoad(FarmMap.Village, FarmMap.Farm).end.position,
    );
    const home = await travel(scene, loaded, villageRoadPosition);
    expect(home.plot.get(PlotTrait)?.state).not.toBe("tilled");
}, 90_000);

it("mounts the farm a page or a tool asks for by name over a save read on the village", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await sow(first);
    const village = await travel(scene, first, farmRoadPosition);
    const record = readRecord(first.session);
    //  Both maps' scenes share one frame, which the devtools tree of two
    //  headless worlds overflows on, so the first goes first.
    await village.farm.unmount();

    const loaded = await openLoadedFarm(scene, record);

    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Farm,
        requested: null,
    });
    expect(loaded.plot.get(PlotTrait)?.state).not.toBe("tilled");
}, 90_000);

it("keeps the map a road leaves in a save read before the next map mounts", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    openRoad(first);

    await standAt(first, farmRoadPosition);

    expect(first.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Village);
    const land = findLandOwner(readRecord(first.session))?.state;
    expect(land).toMatchObject({ map: FarmMap.Farm });
}, 60_000);

it("reads none of the old farm's land in a save before a new farm mounts", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await sow(first);

    writeCommand(requireAuthority(first.farm.world), first.player, {
        command: newFarm.commands.start,
        payload: {},
    });
    stepSeconds(first.farm, 0.05);

    const land = findLandOwner(readRecord(first.session))?.state as
        SavedLand | undefined;
    expect(land?.maps[FarmMap.Farm]?.plots).toEqual([]);
}, 60_000);

it("loads a save read on the farm on the farm, the character where it stood", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const village = await travel(scene, first, farmRoadPosition);
    const home = await travel(scene, village, villageRoadPosition);
    await standAt(home, plotSidePosition);
    const stood = readPosition(home.character);
    const record = readRecord(first.session);
    expect(findLandOwner(record)?.state).toMatchObject({ map: FarmMap.Farm });
    //  One scene stands at a time: a second world's farm beside this
    //  one's second mount overflows the devtools tree.
    await home.farm.unmount();

    const loaded = await openResumedFarm(scene, record);

    expect(loaded.map).toBe(FarmMap.Farm);
    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Farm,
        requested: null,
    });
    expect(readPosition(loaded.character).x).toBeCloseTo(stood.x, 1);
    expect(readPosition(loaded.character).z).toBeCloseTo(stood.z, 1);
}, 90_000);
