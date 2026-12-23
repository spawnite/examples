// @vitest-environment node
import { expect } from "vitest";
import { setTimeOfDay } from "@spawnite/engine";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    setTrait,
    DayClockTrait,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { FarmCrop } from "../../src/farm/crops";
import { FarmItem } from "../../src/farm/items";
import { PlotTrait } from "../../src/farm/plot";
import { jobHours } from "../../src/farm/days";
import { JobHeldTrait, readWage, VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { bakery } from "../../src/farm/workshops";
import { openHiredFarm } from "./cartYard";
import { countBaked, findHand, readLoaves } from "./farmJobYard";
import { harvestCount, it, spendAwayFrom } from "./farmyard";

//  Live play has her first bake in the crate at 129 s and her second at
//  209 s, measured from the same start.
it.for([
    { seconds: 120, loaves: 0 },
    { seconds: 240, loaves: 2 * (bakery.most - readWage(bakery.most)) },
])(
    "makes $loaves loaves through $seconds s away",
    { timeout: 60_000 },
    async ({ seconds, loaves }, { scene }) => {
        const farm = await openHiredFarm(scene);
        const { world } = farm.farm;
        const day = world.queryFirst(DayClockTrait)?.get(DayClockTrait);
        if (!day) throw new Error("no day clock on the farm");
        setTimeOfDay(
            requireAuthority(world),
            jobHours.start + (seconds * 24) / day.dayLengthSeconds,
        );
        const back = await spendAwayFrom(scene, farm, {
            map: FarmMap.Farm,
            seconds,
        });

        expect(countBaked(back)).toBe(loaves);
    },
);

it("leaves a sown plot of Hazel's growing through a time away whose run only unloads the bread she carried", async ({
    scene,
}) => {
    const farm = await openHiredFarm(scene);
    const { world } = farm.farm;
    const authority = requireAuthority(world);
    const hand = findHand(farm);
    if (!hand) throw new Error("no farmhand");
    addItem(authority, hand, { item: FarmItem.Bread, count: 2 });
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

    const back = await spendAwayFrom(scene, farm, {
        map: FarmMap.Farm,
        seconds: 60,
    });

    expect(readLoaves(back)).toBeGreaterThanOrEqual(2);
    expect(back.plot.get(PlotTrait)?.state).not.toBe("stubble");
    expect(back.plot.get(JobHeldTrait)?.job).toBe(VillagerJob.Farm);
}, 60_000);

it("bakes the wheat of hers nearly ripe at the leaving after a time away too short for a round from empty soil", async ({
    scene,
}) => {
    const farm = await openHiredFarm(scene);
    const { world } = farm.farm;
    const authority = requireAuthority(world);
    //  A second left of the wheat's last stage.
    setTrait(authority, farm.plot, PlotTrait, {
        state: "growing",
        planted: harvestCount,
        crop: FarmCrop.Wheat,
        waitStartAtSeconds: readGameSeconds(world) - 3,
        waitHeldAtSeconds: null,
    });
    addOrSetTrait(authority, farm.plot, JobHeldTrait, {
        job: VillagerJob.Farm,
    });
    const day = world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock on the farm");
    //  A round from empty soil lands its first loaves past this, by the
    //  grind and the bake after the wheat's whole growth.
    const seconds = 160;
    setTimeOfDay(
        authority,
        jobHours.start + (seconds * 24) / day.dayLengthSeconds,
    );

    const back = await spendAwayFrom(scene, farm, {
        map: FarmMap.Farm,
        seconds,
    });

    expect(countBaked(back)).toBeGreaterThan(0);
    expect(back.plot.get(PlotTrait)?.state).toBe("stubble");
}, 60_000);
