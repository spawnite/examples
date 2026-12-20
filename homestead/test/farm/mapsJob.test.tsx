import { act } from "react";
import { expect } from "vitest";
import {
    findCharacter,
    findTimeOfDay,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { FarmItem } from "../../src/farm/items";
import { FarmMap } from "../../src/farm/maps";
import { PlotTrait } from "../../src/farm/plot";
import { SavedLandTrait, type SavedLand } from "../../src/farm/save";
import { closedRules } from "../../src/farm/closedTime";
import { FarmCalendarTrait, weatherRules } from "../../src/farm/weather";
import { bakery } from "../../src/farm/workshops";
import { jobRules } from "../../src/farm/farmJob";
import { jobHours } from "../../src/farm/days";
import { wakeHour } from "../../src/farm/sleep";
import { JobTrait, VillagerJob, VillagerJobTrait } from "../../src/farm/jobs";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { Village, villagePlotPosition } from "../../src/scenes/Village";
import {
    closeSaveFor,
    farmRoadPosition,
    findAt,
    findLandOwner,
    findWorkshop,
    it,
    leaveEarlier,
    loadFarmWorld,
    openSavedFarm,
    readRecord,
    standAt,
    travel,
    villageRoadPosition,
} from "./farmyard";
import {
    standingSpot,
    startJob,
    readCrateLoaves,
    readHoursSeconds,
} from "./mapsYard";

//  Hazel's job on the farm runs on by the time away, closed or open, while
//  the player stands on the village.

/** The job the farm's part of `record` keeps. */
function readFarmJob(record: unknown) {
    const owner = findLandOwner(record);
    if (!owner) throw new Error("the record keeps no land");
    return (owner.state as SavedLand).maps[FarmMap.Farm]?.jobs[
        VillagerJob.Farm
    ];
}

it("runs Hazel's job on by the time away when the player comes back, within the crate's room, and the card counts her loaves", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await startJob(first);
    const village = await travel(scene, first, farmRoadPosition);
    //  A day and a half, so the crate's room bounds her batches, not
    //  her hours: her walks to work run along the farm's paths.
    leaveEarlier(village, FarmMap.Farm, 1800);

    const back = await travel(scene, village, villageRoadPosition);
    stepSeconds(back.farm, 0.5);

    const [hand] = back.farm.world.query(VillagerJobTrait);
    expect(hand?.has(JobTrait)).toBe(true);
    expect(readCrateLoaves(back)).toBe(jobRules.crateLoaves);
    expect(
        back.farm.world.get(ArrivalReportTrait)?.run.stacked[
            VillagerJob.Farm
        ]?.[FarmItem.Bread],
    ).toBe(jobRules.crateLoaves);
}, 120_000);

//  The time away ends at the arrival's hour and began that many seconds
//  before it, so hours away before her day starts hold no work.
const awayHours = 4;
const arrivalHour = jobHours.start - 0.5;

it("bakes nothing through time away that fell outside Hazel's hours", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await startJob(first);
    const village = await travel(scene, first, farmRoadPosition);
    setTimeOfDay(requireAuthority(village.farm.world), arrivalHour);
    leaveEarlier(village, FarmMap.Farm, readHoursSeconds(village, awayHours));

    const back = await travel(scene, village, villageRoadPosition);
    stepSeconds(back.farm, 0.5);

    expect(readCrateLoaves(back)).toBe(0);
    expect(
        back.farm.world.get(ArrivalReportTrait)?.run.stacked[VillagerJob.Farm],
    ).toBeUndefined();
}, 120_000);

//  A load moves the clock on from the hour the save kept by the closed
//  time, up to the cap. The farm stood behind that much longer, which its
//  job works at the player's next walk onto it.
it("runs Hazel's job through the hours the game stood closed once the player walks back onto the farm, and the card counts her loaves", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await startJob(first);
    const village = await travel(scene, first, farmRoadPosition);
    setTimeOfDay(requireAuthority(village.farm.world), arrivalHour);
    //  Past the first rain day, whose wake would stop the move sooner.
    setTrait(
        requireAuthority(village.farm.world),
        village.farm.world,
        FarmCalendarTrait,
        { day: weatherRules.firstRainDay + 1 },
    );
    leaveEarlier(village, FarmMap.Farm, readHoursSeconds(village, awayHours));
    const record = readRecord(first.session);
    closeSaveFor(record, 12 * 60 * 60);
    await village.farm.unmount();

    const { world, session } = loadFarmWorld(record);
    const there = await scene(Village, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(there, 0.5);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    const plot = findAt(there, PlotTrait, villagePlotPosition);
    if (!character || !plot) throw new Error("no village");
    //  The cap's three days on lands before the wake, so it runs on to it.
    expect(findTimeOfDay(world)).toBeCloseTo(wakeHour, 1);
    const left = world.get(SavedLandTrait)?.maps[FarmMap.Farm]?.leftAtSeconds;
    expect(readGameSeconds(world) - (left ?? 0)).toBeGreaterThanOrEqual(
        closedRules.mostSeconds,
    );
    const home = await travel(
        scene,
        { farm: there, character, player, plot },
        villageRoadPosition,
    );
    stepSeconds(home.farm, 0.5);

    const loaves = readCrateLoaves(home) ?? 0;
    expect(loaves).toBeGreaterThan(0);
    expect(loaves).toBeLessThanOrEqual(jobRules.crateLoaves);
    expect(
        world.get(ArrivalReportTrait)?.run.stacked[VillagerJob.Farm]?.[
            FarmItem.Bread
        ],
    ).toBeGreaterThan(0);
}, 120_000);

//  A version 28 farm's closed seconds
//  join its time away, so the walk back pays them once, as the same time
//  away would.
it("keeps Hazel's job in the farm's part through a load that returns the player to the village, and runs it on there", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await startJob(first);
    const village = await travel(scene, first, farmRoadPosition);
    await standAt(village, standingSpot);
    //  Past her walk to her post, which her first batch waits on.
    stepSeconds(village.farm, 10);
    const record = readRecord(first.session);
    const kept = readFarmJob(record);
    expect(kept?.working).toBe(true);
    //  Both maps' scenes share one frame, which the devtools tree of two
    //  headless worlds overflows on, so the first goes first.
    await village.farm.unmount();

    const { world, session } = loadFarmWorld(record);
    const there = await scene(Village, world);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    stepSeconds(there, 1);
    await act(async () => undefined);

    const farm = world.get(SavedLandTrait)?.maps[FarmMap.Farm];
    const job = farm?.jobs[VillagerJob.Farm];
    //  The load settled the farm a moment on: her batch is under way over
    //  the record, with nothing landed, and the rest stands as it was.
    expect(farm?.settledSeconds).toBeGreaterThan(0);
    expect(kept?.run?.batch).toBeNull();
    expect(job).toEqual({
        ...kept,
        run: {
            ...kept?.run,
            batch: job?.run?.batch,
            credited: { [FarmItem.Bread]: 0 },
        },
    });
    expect(Object.keys(job?.run?.batch?.rate.batchGoods ?? {})).toEqual([
        FarmItem.Bread,
    ]);
    expect(readFarmJob(readRecord(session))).toEqual(job);
}, 120_000);

it("runs Hazel's job on from a billion seconds away behind the player's batch at once, stacking nothing", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await startJob(first);
    setTrait(
        requireAuthority(first.farm.world),
        findWorkshop(first, bakery.name),
        WorkshopTrait,
        { state: "ready", units: 2 },
    );
    const village = await travel(scene, first, farmRoadPosition);
    leaveEarlier(village, FarmMap.Farm, 1_000_000_000);
    const started = performance.now();

    const back = await travel(scene, village, villageRoadPosition);
    stepSeconds(back.farm, 0.5);

    //  A loop a second at a time would run a billion turns.
    expect(performance.now() - started).toBeLessThan(20_000);
    expect(readCrateLoaves(back)).toBe(0);
    const [hand] = back.farm.world.query(VillagerJobTrait);
    expect(hand?.has(JobTrait)).toBe(true);
}, 120_000);
