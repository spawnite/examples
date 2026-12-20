import { expect } from "vitest";
import { stepSeconds } from "@spawnite/engine/core";
import { SleepPhase, SleepTrait } from "../../src/kits/diorama-village";
import { jobRules } from "../../src/farm/farmJob";
import { FarmMap } from "../../src/farm/maps";
import { it, readRecord, travel, villageRoadPosition } from "./farmyard";
import {
    leftBeforeBedtime,
    openLoadedFarm,
    readCrateLoaves,
    readFarmStartHour,
    sleepAtTheInn,
} from "./mapsYard";

//  A night slept on the village counts its skipped seconds toward the
//  farm's time away, so the hour the farm's run begins, read back from the
//  arrival, is the hour the player left: her last hours of work give
//  bread and the night after them gives none.
it("runs Hazel's job through a night slept at the inn from the hour the player left the farm", async ({
    scene,
}) => {
    const village = await sleepAtTheInn(scene);

    const back = await travel(scene, village, villageRoadPosition);
    stepSeconds(back.farm, 0.5);

    const loaves = readCrateLoaves(back) ?? 0;
    expect(loaves).toBeGreaterThan(0);
    expect(loaves).toBeLessThan(jobRules.crateLoaves);
}, 120_000);

//  The kit holds the day clock from the sleep's fall through its report,
//  while game seconds count on: the farm's time away keeps only the
//  seconds the clock ran, so the start hour is the hour the player left,
//  however long the report stood. The 4 s it stands are five game
//  minutes, 0.08 of an hour, past this check's 0.05.
it("starts Hazel's run after a night at the inn at the hour the player left, though the report stands its seconds", async ({
    scene,
}) => {
    const stood = await sleepAtTheInn(scene);

    expect(readFarmStartHour(stood)).toBeCloseTo(leftBeforeBedtime, 1);
}, 120_000);

it("keeps the hour the player left and the farm's bread through a save made while the inn's report stands", async ({
    scene,
}) => {
    const village = await sleepAtTheInn(scene, { isStoppedInReport: true });
    expect(village.farm.world.get(SleepTrait)?.phase).toBe(SleepPhase.Report);
    const record = readRecord(village.session);
    await village.farm.unmount();

    const loaded = await openLoadedFarm(scene, record, FarmMap.Village);
    expect(readFarmStartHour(loaded)).toBeCloseTo(leftBeforeBedtime, 1);

    const back = await travel(scene, loaded, villageRoadPosition);
    stepSeconds(back.farm, 0.5);
    const loaves = readCrateLoaves(back) ?? 0;
    expect(loaves).toBeGreaterThan(0);
    expect(loaves).toBeLessThan(jobRules.crateLoaves);
}, 120_000);
