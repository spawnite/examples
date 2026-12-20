// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { WorkshopMachine, WorkshopTrait } from "../../src/kits/diorama-village";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import { JobHeldTrait, readWage, VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { NightReportTrait } from "../../src/farm/tally";
import { bakery } from "../../src/farm/workshops";
import {
    findDoor,
    findWorkshop,
    compareWaitedAndClosed,
    it,
    press,
    spendAwayFrom,
    standAtDoorAt,
    type Farmyard,
} from "./farmyard";
import { countBaked } from "./farmJobYard";
import { openHiredFarm, readHoursSeconds } from "./cartYard";
import { keepPlayerWheat, requireHand } from "./jobYard";

/** The flour in her bag: two loaves short of a full bake. */
const bagFlour = 16;

/** Her loaf in the oven, then a bake of her bag's flour, her wage kept. */
const loaves =
    1 + bagFlour / bakery.input.count - readWage(bagFlour / bakery.input.count);

/** Hazel's one loaf ready in her oven, the issue's case: a bake's flour
 *  in her bag, her crate empty and no plot of hers to work. */
function setLoafInOven(yard: Farmyard) {
    const authority = requireAuthority(yard.farm.world);
    keepPlayerWheat(yard);
    const oven = findWorkshop(yard, bakery.name);
    setTrait(authority, oven, WorkshopTrait, {
        state: "ready",
        units: 1,
        waitStartAtSeconds: null,
        waitHeldAtSeconds: null,
    });
    addOrSetTrait(authority, oven, JobHeldTrait, { job: VillagerJob.Farm });
    addItem(authority, requireHand(yard), {
        item: FarmItem.Flour,
        count: bagFlour,
    });
    stepSeconds(yard.farm, 0.05);
}

it("collects her loaf in the oven through a night from 18:00, then bakes her bag's flour, as waiting does", async ({
    scene,
}) => {
    const stayed = await openHiredFarm(scene);
    await standAtDoorAt(stayed, 18);
    setLoafInOven(stayed);
    stepSeconds(stayed.farm, readHoursSeconds(stayed, jobHours.end + 0.5 - 18));
    const waited = countBaked(stayed);
    await stayed.farm.unmount();

    const slept = await openHiredFarm(scene);
    await standAtDoorAt(slept, 18);
    setLoafInOven(slept);
    press(slept, findDoor(slept));
    stepSeconds(slept.farm, 1);

    expect(waited).toBe(loaves);
    expect(
        slept.farm.world.get(NightReportTrait)?.night.stacked[
            VillagerJob.Farm
        ]?.[FarmItem.Bread],
    ).toBe(loaves);
    expect(countBaked(slept)).toBe(loaves);
}, 240_000);

it("collects her batch five seconds from done through a night from 20:00, the night's card counting it once, as stacked", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    keepPlayerWheat(yard);
    await standAtDoorAt(yard, 20);
    const oven = findWorkshop(yard, bakery.name);
    const authority = requireAuthority(yard.farm.world);
    setTrait(authority, oven, WorkshopTrait, {
        state: "working",
        units: bakery.most,
        waitStartAtSeconds:
            readGameSeconds(yard.farm.world) - (bakery.seconds - 5),
        waitHeldAtSeconds: null,
    });
    addOrSetTrait(authority, oven, JobHeldTrait, { job: VillagerJob.Farm });
    stepSeconds(yard.farm, 0.1);

    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 1);

    const night = yard.farm.world.get(NightReportTrait)?.night;
    expect(night?.made).toEqual({});
    expect(night?.stacked[VillagerJob.Farm]?.[FarmItem.Bread]).toBe(
        bakery.most - readWage(bakery.most),
    );
    expect(countBaked(yard)).toBe(bakery.most - readWage(bakery.most));
    expect(WorkshopMachine.read(oven).value).toBe("idle");
    expect(oven.has(JobHeldTrait)).toBe(false);
}, 180_000);

it("collects her loaf in the oven through a walk home two hours later, then bakes her bag's flour, as waiting does", async ({
    scene,
}) => {
    const stayed = await openHiredFarm(scene);
    setLoafInOven(stayed);
    const seconds = readHoursSeconds(stayed, 2);
    stepSeconds(stayed.farm, seconds);
    const waited = countBaked(stayed);
    await stayed.farm.unmount();

    const left = await openHiredFarm(scene);
    setLoafInOven(left);
    setTimeOfDay(requireAuthority(left.farm.world), jobHours.start + 2);
    const back = await spendAwayFrom(scene, left, {
        map: FarmMap.Farm,
        seconds,
    });

    expect(waited).toBe(loaves);
    expect(countBaked(back)).toBe(loaves);
}, 240_000);

it("collects her loaf in the oven through two hours the game stood closed, then bakes her bag's flour, as waiting does", async ({
    scene,
}) => {
    const { waited, closed, back } = await compareWaitedAndClosed(scene, {
        map: FarmMap.Farm,
        open: async (opened) => {
            const yard = await openHiredFarm(opened);
            setLoafInOven(yard);
            return yard;
        },
        count: countBaked,
        seconds: farmDaySeconds / 12,
    });
    await back.farm.unmount();

    expect(waited).toBe(loaves);
    expect(closed).toBe(loaves);
}, 240_000);
