// @vitest-environment node
import { expect } from "vitest";
import { stepSeconds } from "@spawnite/engine/core";
import { JobHeldTrait, VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { type SavedLand } from "../../src/farm/save";
import { bakeryLandVersion } from "../../src/farm/saves/migrations";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { bakery } from "../../src/farm/workshops";
import {
    findLandOwner,
    findWorkshop,
    it,
    openSavedFarm,
    readRecord,
} from "./farmyard";
import { buildWorkshops, setOven } from "./farmJobYard";

it("loads a bakery built by the stall, before it moved beside the farmhouse, built at its new place with the farm job's batch in its oven", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    buildWorkshops(first);
    setOven(first, { state: "ready" });
    stepSeconds(first.farm, 0.2);
    const record = readRecord(first.session);
    await first.farm.unmount();
    const owner = findLandOwner(record) ?? expect.unreachable("no land");
    const land = owner.state as SavedLand;
    const farm = land.maps[FarmMap.Farm] ?? expect.unreachable("no farm");
    const built = farm.workshops.find(({ at }) => at === "1.70,-6.45");
    if (!built) throw new Error("the farm's record holds no bakery");
    built.at = "1.70,-2.00";
    const job = farm.jobs[VillagerJob.Farm] ?? expect.unreachable("no job");
    expect(job.held).toEqual(["1.70,-6.45"]);
    job.held = ["1.70,-2.00"];
    owner.version = bakeryLandVersion - 1;

    const next = await openSavedFarm(scene, record);

    const oven = findWorkshop(next, bakery.name);
    expect(oven.get(WorkshopTrait)?.state).toBe("ready");
    expect(oven.get(JobHeldTrait)?.job).toBe(VillagerJob.Farm);
});
