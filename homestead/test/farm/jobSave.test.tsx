// @vitest-environment node
import { expect } from "vitest";
import {
    addTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import {
    JobCrateTrait,
    JobHeldTrait,
    JobTrait,
    VillagerJob,
} from "../../src/farm/jobs";
import { PlotTrait } from "../../src/farm/plot";
import { FarmMap } from "../../src/farm/maps";
import { mill } from "../../src/farm/workshops";
import { type SavedLand } from "../../src/farm/save";
import {
    findLandOwner,
    findWorkshop,
    harvestCount,
    it,
    openSavedFarm,
    readRecord,
} from "./farmyard";
import { findCrate, findHand, readLoaves } from "./farmJobYard";
import { openHiredFarm } from "./cartYard";
import { requireHand } from "./jobYard";

it("keeps the job, what she carries, her batch and the crate through a reload", async ({
    scene,
}) => {
    const first = await openHiredFarm(scene);
    const hand = requireHand(first);
    const authority = requireAuthority(first.farm.world);
    setTrait(authority, findCrate(first), JobCrateTrait, {
        goods: { [FarmItem.Bread]: 7 },
    });
    addItem(authority, hand, { item: FarmItem.Flour, count: 1 });
    const theMill = findWorkshop(first, mill.name);
    setTrait(authority, theMill, WorkshopTrait, {
        state: "ready",
        units: 2,
    });
    addTrait(authority, theMill, JobHeldTrait, { job: VillagerJob.Farm });
    setTrait(authority, first.plot, PlotTrait, {
        state: "growing",
        planted: harvestCount,
    });
    addTrait(authority, first.plot, JobHeldTrait, { job: VillagerJob.Farm });
    stepSeconds(first.farm, 0.1);

    const record = readRecord(first.session);
    const owner = findLandOwner(record);
    if (!owner) throw new Error("the record keeps no land");
    expect(
        (owner.state as SavedLand).maps[FarmMap.Farm]?.jobs[VillagerJob.Farm],
    ).toEqual({
        working: true,
        carried: { [FarmItem.Flour]: 1 },
        held: [expect.any(String), expect.any(String)],
        crate: { [FarmItem.Bread]: 7 },
    });
    const next = await openSavedFarm(scene, record);
    stepSeconds(next.farm, 0.5);

    const back = findHand(next);
    expect(back?.has(JobTrait)).toBe(true);
    expect(back && countItem(back, FarmItem.Flour)).toBe(1);
    expect(readLoaves(next)).toBe(7);
    expect(findWorkshop(next, mill.name).has(JobHeldTrait)).toBe(true);
    expect(next.plot.has(JobHeldTrait)).toBe(true);
}, 120_000);
