// @vitest-environment node
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { WorkshopMachine, WorkshopTrait } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { JobHeldTrait, JobTrait, VillagerJob } from "../../src/farm/jobs";
import { breadPudding, villageBakery } from "../../src/farm/workshops";
import { Village } from "../../src/scenes/Village";
import {
    findBaker,
    openWorkingBakery,
    puddingLarder,
    readBakerCrate,
    readLarder,
    stepUntilBaking,
    stepUntilStacked,
} from "./bakeryYard";
import { findWorkshop, it, openSavedFarm, readRecord } from "./farmyard";

//  Version 12 keeps the village bakery's larder beside the baker's job,
//  her crate and her batch in the oven, which the jobs' record and the
//  workshops' already hold.

it("keeps the larder, the baker's job, her crate and her batch in the oven through a reload", async ({
    scene,
}) => {
    const first = await openWorkingBakery(scene);
    const { oven } = stepUntilBaking(first);
    expect(oven.has(WorkshopMachine.is.working)).toBe(true);
    //  The bake runs on to a second short of its end before the save, so
    //  the load must keep what it waited for her to stack it at once.
    setTrait(requireAuthority(first.farm.world), oven, WorkshopTrait, {
        waitStartAtSeconds:
            readGameSeconds(first.farm.world) - breadPudding.seconds + 1,
    });
    const larder = { ...readLarder(first) };
    expect(larder).not.toEqual(puddingLarder);
    const record = readRecord(first.session);
    await first.farm.unmount();

    const next = await openSavedFarm(scene, record, Village);

    //  She loads at her post by the oven, so she may gather the next
    //  batch from the larder in the load's first steps.
    const baker = findBaker(next) ?? expect.unreachable("no baker");
    const kept = readLarder(next);
    expect(
        Object.fromEntries(
            Object.keys(larder).map((item) => [
                item,
                (kept[item as FarmItem] ?? 0) +
                    countItem(baker, item as FarmItem),
            ]),
        ),
    ).toEqual(larder);
    expect(baker.has(JobTrait)).toBe(true);
    const reloaded = findWorkshop(next, villageBakery.name);
    expect(reloaded.has(WorkshopMachine.is.working)).toBe(true);
    expect(reloaded.get(JobHeldTrait)?.job).toBe(VillagerJob.Bakery);
    const waited =
        readGameSeconds(next.farm.world) -
        (reloaded.get(WorkshopTrait)?.waitStartAtSeconds ?? Infinity);
    expect(waited).toBeGreaterThanOrEqual(breadPudding.seconds - 1);
    expect(waited).toBeLessThan(breadPudding.seconds);
    stepUntilStacked(next, FarmItem.BreadPudding);
    expect(readBakerCrate(next)[FarmItem.BreadPudding]).toBe(5);
    stepSeconds(next.farm, 0.1);
}, 120_000);
