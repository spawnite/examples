// @vitest-environment node
import { describe, expect } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { FarmCrop } from "../../src/farm/crops";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import {
    JobHeldTrait,
    VillagerJob,
    type JobLanding,
} from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { PlotTrait } from "../../src/farm/plot";
import { farmLand } from "../../src/farm/save";
import { Village } from "../../src/scenes/Village";
import {
    farmRoadPosition,
    findLandOwner,
    harvestCount,
    it,
    openSavedFarm,
    readRecord,
    travel,
} from "./farmyard";
import { readLoaves } from "./farmJobYard";
import {
    hazelsBatch,
    leaveHiredFarm,
    openHiredFarm,
    passTo,
    readHoursSeconds,
    sendTrip,
} from "./cartYard";
import {
    comeHome,
    firstTrip,
    homeBy,
    readCardLoaves,
    secondTrip,
} from "./cartAwayYard";

describe("the arrival after the cart's trips", () => {
    it("comes to the same across a save and a load on the village between the trips", async ({
        scene,
    }) => {
        const walked = await leaveHiredFarm(scene);
        const taken =
            sendTrip(walked, firstTrip) + sendTrip(walked, secondTrip);
        passTo(walked, homeBy);
        const back = await comeHome(scene, walked);
        const held = readLoaves(back);
        await back.farm.unmount();

        const village = await leaveHiredFarm(scene);
        const first = sendTrip(village, firstTrip);
        const record = readRecord(village.session);
        await village.farm.unmount();
        const loaded = await openSavedFarm(scene, record, Village);
        const second = sendTrip(loaded, secondTrip);
        passTo(loaded, homeBy);
        const home = await comeHome(scene, loaded);

        expect(first + second).toBe(taken);
        expect(readLoaves(home)).toBe(held);
        expect(readCardLoaves(home)).toBe(held + taken);
    }, 180_000);
});

it("refuses a saved run whose batch's parts are not its own", async ({
    scene,
}) => {
    const village = await leaveHiredFarm(scene);
    const record = readRecord(village.session);
    await village.farm.unmount();
    const land = z.parse(farmLand.schema, findLandOwner(record)?.state);
    const farm = land.maps[FarmMap.Farm];
    const job = farm?.jobs[VillagerJob.Farm];
    const run = job?.run;
    if (!farm || !job || !run) throw new Error("the farm keeps no run");
    const rate = {
        labourSeconds: 1,
        readySeconds: 60,
        longestStepSeconds: 0,
        batchGoods: { [FarmItem.Bread]: hazelsBatch },
    };
    const isKept = (landings: JobLanding[] | undefined, landedUnits = 0) =>
        z.safeParse(farmLand.schema, {
            ...land,
            maps: {
                ...land.maps,
                [FarmMap.Farm]: {
                    ...farm,
                    jobs: {
                        ...farm.jobs,
                        [VillagerJob.Farm]: {
                            ...job,
                            run: {
                                ...run,
                                batch: {
                                    rate: { ...rate, landings },
                                    claimed: {},
                                },
                                landedUnits,
                            },
                        },
                    },
                },
            },
        }).success;
    const halves = [
        { units: 4, earlierSeconds: 30 },
        { units: 3, earlierSeconds: 0 },
    ];

    expect(isKept(halves, 4)).toBe(true);
    expect(isKept(halves, 1)).toBe(false);
    expect(isKept(undefined)).toBe(true);
    expect(isKept([])).toBe(false);
    expect(isKept(halves, hazelsBatch)).toBe(false);
    expect(isKept([{ units: 24, earlierSeconds: 0 }])).toBe(false);
    expect(isKept([...halves].reverse())).toBe(false);
    expect(
        isKept([{ units: hazelsBatch, earlierSeconds: rate.readySeconds + 1 }]),
    ).toBe(false);
}, 60_000);

it("loads a saved run with or without the last landing that worked its stations", async ({
    scene,
}) => {
    const village = await leaveHiredFarm(scene);
    const record = readRecord(village.session);
    await village.farm.unmount();
    const land = z.parse(farmLand.schema, findLandOwner(record)?.state);
    const farm = land.maps[FarmMap.Farm];
    const job = farm?.jobs[VillagerJob.Farm];
    const run = job?.run;
    if (!farm || !job || !run) throw new Error("the farm keeps no run");
    //  A run kept at the leaving keeps none yet, as a save from before
    //  the field does, and loads.
    expect(run.worked).toBeUndefined();
    const worked = { atSeconds: 90, units: 7 };
    const kept = z.parse(farmLand.schema, {
        ...land,
        maps: {
            ...land.maps,
            [FarmMap.Farm]: {
                ...farm,
                jobs: {
                    ...farm.jobs,
                    [VillagerJob.Farm]: { ...job, run: { ...run, worked } },
                },
            },
        },
    });
    expect(
        kept.maps[FarmMap.Farm]?.jobs[VillagerJob.Farm]?.run?.worked,
    ).toEqual(worked);
}, 180_000);

it.for([
    { saved: "names no units its stations gave", isCut: false },
    { saved: "names the units its plots gave", isCut: true },
] as const)(
    "cuts a sown plot of Hazel's: $isCut, where a run resumes a saved batch that $saved",
    { timeout: 180_000 },
    async ({ saved, isCut }, { scene }) => {
        const farm = await openHiredFarm(scene);
        const { world } = farm.farm;
        const authority = requireAuthority(world);
        setTrait(authority, farm.plot, PlotTrait, {
            state: "seeded",
            planted: harvestCount,
            crop: FarmCrop.Wheat,
            waitStartAtSeconds: readGameSeconds(world),
            waitHeldAtSeconds: null,
        });
        addOrSetTrait(authority, farm.plot, JobHeldTrait, {
            job: VillagerJob.Farm,
        });
        const village = await travel(scene, farm, farmRoadPosition);
        const record = readRecord(farm.session);
        await village.farm.unmount();
        const owner = findLandOwner(record) ?? expect.unreachable("no land");
        const land = z.parse(farmLand.schema, owner.state);
        const run = land.maps[FarmMap.Farm]?.jobs[VillagerJob.Farm]?.run;
        if (!run) throw new Error("the farm keeps no run");
        //  A bake from her bag kept in a save from before a kept batch
        //  named its station units has none.
        run.batch = {
            rate: {
                labourSeconds: 1,
                readySeconds: 60,
                longestStepSeconds: 0,
                batchGoods: { [FarmItem.Bread]: hazelsBatch },
                ...(saved === "names the units its plots gave" && {
                    stationUnits: hazelsBatch,
                }),
            },
            claimed: {},
        };
        owner.state = land;

        const loaded = await openSavedFarm(scene, record, Village);
        //  Home after the bake lands and before her next round can.
        passTo(loaded, jobHours.start + 85 / readHoursSeconds(loaded, 1));
        const home = await comeHome(scene, loaded);

        expect(readLoaves(home)).toBeGreaterThanOrEqual(hazelsBatch);
        expect(home.plot.get(PlotTrait)?.state === "stubble").toBe(isCut);
    },
);
