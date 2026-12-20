// @vitest-environment node
import { expect } from "vitest";
import {
    findTimeOfDay,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import { VillagerJob } from "../../src/farm/jobs";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { SavedLandTrait } from "../../src/farm/save";
import { readKeptMap } from "../../src/farm/keptLand";
import { settleKeptMaps } from "../../src/farm/keptRun";
import { farmDaySeconds, WelcomeBackTrait } from "../../src/farm/closedTime";
import { readLand } from "./landYard";
import { bakeryPace } from "./bakeryYard";
import {
    closeSaveFor,
    farmRoadPosition,
    it,
    leaveEarlier,
    openRoad,
    openSavedFarm,
    readRecord,
    standAt,
    travel,
    villageRoadPosition,
} from "./farmyard";
import { fieldsPace } from "./fieldsYard";

it("pays a load onto the farm for the village's work through the time it stood unsettled, on the card", async ({
    scene,
}) => {
    const opened = await fieldsPace.open(scene);
    const farm = await travel(scene, opened, villageRoadPosition);
    const record = readRecord(opened.session);
    await farm.farm.unmount();
    closeSaveFor(record, farmDaySeconds);

    const back = await openSavedFarm(scene, record);
    stepSeconds(back.farm, 0.5);
    const { world } = back.farm;
    const village = readKeptMap(world, FarmMap.Village);
    const stacked = village?.report.stacked[VillagerJob.Fields];

    //  The card counts every settle of the load, the cart's among them:
    //  what each kept map's report gained.
    const gained = Object.values(FarmMap).reduce(
        (sum, map) =>
            sum +
            (readKeptMap(world, map)?.report.coins ?? 0) -
            (readLand(record).maps[map]?.report.coins ?? 0),
        0,
    );

    expect(world.get(SavedLandTrait)?.isLoadSettling).toBe(false);
    expect(village?.settledSeconds).toBeGreaterThan(0);
    expect(stacked).toBeDefined();
    expect(world.get(WelcomeBackTrait)?.coins).toBe(gained);
    expect(world.get(WelcomeBackTrait)).toMatchObject({
        isShown: true,
        run: { stacked: { [VillagerJob.Fields]: stacked } },
    });
    await back.farm.unmount();
}, 180_000);

it("keeps what a map's settles ran in a save on the road to it, so a load runs none of that time again", async ({
    scene,
}) => {
    const opened = await bakeryPace.open(scene);
    const farm = await travel(scene, opened, villageRoadPosition);
    const { world } = farm.farm;
    const elapsed = 30;
    const hour = findTimeOfDay(world) ?? expect.unreachable("no farm clock");
    leaveEarlier(farm, FarmMap.Village, elapsed);
    setTimeOfDay(
        requireAuthority(world),
        hour + (elapsed * 24) / farmDaySeconds,
    );
    runAuthoritativeSystemForTest(
        {
            world,
            step: (steps = 1) =>
                stepSeconds(farm.farm, steps / readTickRate(world)),
        },
        settleKeptMaps,
    );
    const settled = readKeptMap(world, FarmMap.Village);
    expect(settled?.settledSeconds).toBeGreaterThanOrEqual(elapsed);

    //  The road names the village, whose scene has yet to mount.
    openRoad(farm);
    await standAt(farm, farmRoadPosition);
    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Village,
        requested: FarmMap.Village,
    });
    const record = readRecord(opened.session);
    await farm.farm.unmount();

    const land = readLand(record);
    expect(land.map).toBe(FarmMap.Farm);
    expect(land.maps[FarmMap.Village]).toMatchObject({
        settledSeconds: settled?.settledSeconds,
        report: settled?.report,
        pinned: settled?.pinned,
    });
    expect(land.maps[FarmMap.Village]?.awaySeconds).toBeGreaterThanOrEqual(
        settled?.settledSeconds ?? Infinity,
    );
    const back = await openSavedFarm(scene, record);
    expect(
        readKeptMap(back.farm.world, FarmMap.Village)?.settledSeconds,
    ).toBeGreaterThanOrEqual(settled?.settledSeconds ?? Infinity);
    await back.farm.unmount();
}, 180_000);
