// @vitest-environment node
import {
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { expect } from "vitest";
import {
    AreaCoinsTrait,
    areaCoinDays,
    creditAreaCoins,
    readAreaCoins,
} from "../../src/farm/areaCoins";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { payShipLoad } from "../../src/farm/quay";
import { runInStep } from "./jobLandYard";
import { FarmCalendarTrait } from "../../src/farm/weather";
import {
    findDoor,
    findNearest,
    findSavedLand,
    it,
    loadFarmWorld,
    openFarm,
    openSavedFarm,
    press,
    pressFromPath,
    readRecord,
    ripen,
    standAt,
    standAtDoorAt,
} from "./farmyard";
import { StallTrait } from "../../src/farm/plot";
import { counterSidePosition } from "../../src/scenes/Farm";
import { sleepBeats } from "../../src/kits/diorama-village";

//  The coins each area made on each farm day, which the world map's coin
//  chip reads: a farm day turns at dawn, as the night's report counts
//  it, and the record keeps the last seven days.

it("counts each area's coins on the farm day they came, from the next dawn on a new day, and keeps the last seven days", async ({
    scene,
}) => {
    const { farm } = await openSavedFarm(scene, null);
    const { world } = farm;
    const authority = requireAuthority(world);
    const setDay = (day: number, hour: number) => {
        setTrait(authority, world, FarmCalendarTrait, { day, isNight: false });
        setTimeOfDay(authority, hour);
    };

    setDay(3, 10);
    creditAreaCoins(authority, world, FarmMap.Harbour, 40);
    creditAreaCoins(authority, world, FarmMap.Harbour, 2);
    creditAreaCoins(authority, world, FarmMap.Farm, 5);
    expect(readAreaCoins(world, FarmMap.Harbour)).toBe(42);
    expect(readAreaCoins(world, FarmMap.Farm)).toBe(5);
    expect(readAreaCoins(world, FarmMap.Mine)).toBe(0);

    //  Past midnight and before dawn the day is still the one before.
    setTrait(authority, world, FarmCalendarTrait, { day: 3, isNight: true });
    setTimeOfDay(authority, 2);
    creditAreaCoins(authority, world, FarmMap.Harbour, 1);
    expect(readAreaCoins(world, FarmMap.Harbour)).toBe(43);

    //  A night slept through ends on the new day, where its coins count.
    setDay(4, 7);
    expect(readAreaCoins(world, FarmMap.Harbour)).toBe(0);
    creditAreaCoins(authority, world, FarmMap.Harbour, 9);
    expect(readAreaCoins(world, FarmMap.Harbour)).toBe(9);

    for (let day = 5; day < 5 + areaCoinDays + 2; day++) {
        setDay(day, 10);
        creditAreaCoins(authority, world, FarmMap.Village, day);
    }
    const days = world.get(AreaCoinsTrait)?.days ?? [];
    expect(days).toHaveLength(areaCoinDays);
    expect(days.at(-1)?.coins).toEqual({ [FarmMap.Village]: 13 });
    await farm.unmount();
}, 60_000);

it("keeps the day's area coins through a save and a load on the same day, and loads an old save with none", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const authority = requireAuthority(first.farm.world);
    creditAreaCoins(authority, first.farm.world, FarmMap.Village, 12);
    const record = readRecord(first.session);
    await first.farm.unmount();

    const again = loadFarmWorld(record);
    expect(readAreaCoins(again.world, FarmMap.Village)).toBe(12);
    again.world.destroy();

    const old = structuredClone(record);
    const land = findSavedLand(old);
    if (!land) throw new Error("the record keeps no land");
    delete land.areaCoins;
    const loaded = loadFarmWorld(old);
    expect(loaded.world.get(AreaCoinsTrait)?.days ?? []).toEqual([]);
    expect(readAreaCoins(loaded.world, FarmMap.Village)).toBe(0);
    loaded.world.destroy();
}, 60_000);

it("counts a ship's load at the quay toward the harbour while the player stands on the farm", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    expect(world.get(FarmMapTrait)?.map).toBe(FarmMap.Farm);
    const paid = runInStep(yard, (step) =>
        payShipLoad(
            step,
            {
                order: "bakers-run",
                dockedAtHours: 0,
                sailsAtHours: 48,
                loaded: {},
                sailedAtHours: null,
            },
            {
                items: { [FarmItem.Bread]: 1 },
                keepEvery: 0,
                payee: yard.player,
                nowHours: 1,
            },
        ),
    );

    expect(paid?.coins).toBeGreaterThan(0);
    expect(readAreaCoins(world, FarmMap.Harbour)).toBe(paid?.coins);
    expect(readAreaCoins(world, FarmMap.Farm)).toBe(0);
    await yard.farm.unmount();
}, 60_000);

it("starts the farm's coins today again once the player sleeps through to the morning", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    await ripen(yard);
    await pressFromPath(yard, yard.plot);
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
    expect(readAreaCoins(world, FarmMap.Farm)).toBeGreaterThan(0);

    await standAtDoorAt(yard, 21);
    press(yard, findDoor(yard));
    stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);

    expect(readAreaCoins(world, FarmMap.Farm)).toBe(0);
    await yard.farm.unmount();
}, 60_000);
