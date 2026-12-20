// @vitest-environment node
import { expect } from "vitest";
import {
    findTimeOfDay,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { jobHours } from "../../src/farm/days";
import { FarmMap } from "../../src/farm/maps";
import { CartTrait } from "../../src/farm/cart";
import { SavedLandTrait } from "../../src/farm/save";
import {
    closedRules,
    farmDaySeconds,
    WelcomeBackTrait,
} from "../../src/farm/closedTime";
import { FarmCalendarTrait, weatherRules } from "../../src/farm/weather";
import { readLand } from "./landYard";
import { DayTallyTrait } from "../../src/farm/tally";
import { Village } from "../../src/scenes/Village";
import {
    closeSaveFor,
    farmRoadPosition,
    it,
    openSavedFarm,
    readPlot,
    readRecord,
    ripeSeconds,
    sow,
    travel,
} from "./farmyard";
import { fieldsPace } from "./fieldsYard";

const hourSeconds = 60 * 60;

it("moves the clock and the calendar on by the cap alone through a longer closed time, for the map the load opens on and each map left behind", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const village = await travel(scene, first, farmRoadPosition);
    //  Past the first rain day, whose wake would stop the move sooner.
    const day = weatherRules.firstRainDay + 3;
    setTrait(
        requireAuthority(village.farm.world),
        village.farm.world,
        FarmCalendarTrait,
        { day },
    );
    setTimeOfDay(requireAuthority(village.farm.world), 9);
    stepSeconds(village.farm, 0.1);
    const record = readRecord(first.session);
    const farmAway = readLand(record).maps[FarmMap.Farm]?.awaySeconds ?? 0;
    await village.farm.unmount();
    closeSaveFor(record, 30 * hourSeconds);

    const next = await openSavedFarm(scene, record, Village);
    const { world } = next.farm;

    expect(world.get(WelcomeBackTrait)).toMatchObject({
        movedSeconds: closedRules.mostSeconds,
        isCapped: true,
        //  No villager holds a job, so nothing was earned to show.
        isShown: false,
    });
    expect(world.get(WelcomeBackTrait)?.closedSeconds).toBeGreaterThan(
        30 * hourSeconds - 1,
    );
    //  Three days on, at the hour the save kept.
    expect(world.get(FarmCalendarTrait)?.day).toBe(day + 3);
    expect(findTimeOfDay(world)).toBeCloseTo(9, 0);
    //  The farm stood behind the cap's seconds longer.
    const farm = world.get(SavedLandTrait)?.maps[FarmMap.Farm];
    expect(
        readGameSeconds(world) - (farm?.leftAtSeconds ?? 0),
    ).toBeGreaterThanOrEqual(farmAway + closedRules.mostSeconds);
    await next.farm.unmount();
}, 120_000);

it("runs nothing and shows no card on a load whose save the clock reads as later than now", async ({
    scene,
}) => {
    const opened = await fieldsPace.open(scene);
    setTimeOfDay(requireAuthority(opened.farm.world), jobHours.start);
    const held = fieldsPace.count(opened);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, -hourSeconds);

    const back = await openSavedFarm(scene, record, Village);
    stepSeconds(back.farm, 0.5);

    expect(fieldsPace.count(back)).toBe(held);
    expect(back.farm.world.get(WelcomeBackTrait)).toMatchObject({
        isShown: false,
        movedSeconds: 0,
    });
    await back.farm.unmount();
}, 120_000);

//  The load moves the clock on, so the player's own crop grows through
//  the closed time as a slept night grows it.
it("grows the player's own crop through the hours the game stood closed", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await sow(yard);
    expect(readPlot(yard).state).not.toBe("ripe");
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    closeSaveFor(record, ripeSeconds + 60);

    const back = await openSavedFarm(scene, record);
    stepSeconds(back.farm, 0.5);

    expect(readPlot(back).state).toBe("ripe");
    await back.farm.unmount();
}, 120_000);

it("lands a farm closed before its first rain day on that day's wake, and draws its rain", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    setTimeOfDay(requireAuthority(yard.farm.world), 9);
    stepSeconds(yard.farm, 0.1);
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    closeSaveFor(record, hourSeconds);

    const back = await openSavedFarm(scene, record);
    stepSeconds(back.farm, 0.5);
    const calendar = back.farm.world.get(FarmCalendarTrait);

    expect(calendar?.day).toBe(weatherRules.firstRainDay);
    expect(calendar?.spell?.weather).toBe("rain");
    expect(findTimeOfDay(back.farm.world)).toBeCloseTo(6.5, 1);
    await back.farm.unmount();
}, 120_000);

//  An unload the closed time ran before the day the
//  load turned to wrote into that day's tally.
it("keeps a cart's unload through closed time out of the tally of the day the load turned to", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, FarmCalendarTrait, { day: 5 });
    setTimeOfDay(requireAuthority(world), 9.5);
    setTrait(requireAuthority(world), world, CartTrait, {
        load: 6,
        wageDue: 1,
        loadedAtHours: 5 * 24 + 9,
    });
    stepSeconds(yard.farm, 0.1);
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    closeSaveFor(record, farmDaySeconds);

    const back = await openSavedFarm(scene, record, Village);
    stepSeconds(back.farm, 1);

    expect(back.farm.world.get(CartTrait)?.delivered).toBeGreaterThan(0);
    expect(back.farm.world.get(DayTallyTrait)?.carted).toEqual({});
    await back.farm.unmount();
}, 120_000);
