// @vitest-environment node
import { expect } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    stepSeconds,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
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
    holdToWait,
    it,
    press,
    openPaceWait,
    readPaceAway,
    readPaceClosed,
    standAtDoorAt,
    type Farmyard,
} from "./farmyard";
import { countBaked } from "./farmJobYard";
import { openHiredFarm, readHoursSeconds } from "./cartYard";
import { keepPlayerWheat, requireHand } from "./jobYard";
import { setTrait } from "../writes";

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

/** Waits on the farm until her crate and bag hold the oven's loaf and her
 *  bag's bake, which is all she has to bake, `hours` at most. */
function waitForLoaves(yard: Farmyard, hours: number) {
    holdToWait({
        farm: yard.farm,
        count: () => countBaked(yard),
        rows: [
            {
                name: "her loaf and her bag's bake, waited",
                atLeast: loaves,
                bySeconds: readHoursSeconds(yard, hours),
            },
        ],
    });
    expect(countBaked(yard)).toBe(loaves);
}

it("collects her loaf in the oven through a night from 18:00, then bakes her bag's flour, as waiting does", async ({
    scene,
}) => {
    const stayed = await openHiredFarm(scene);
    await standAtDoorAt(stayed, 18);
    setLoafInOven(stayed);
    waitForLoaves(stayed, jobHours.end + 0.5 - 18);
    await stayed.farm.unmount();

    const slept = await openHiredFarm(scene);
    await standAtDoorAt(slept, 18);
    setLoafInOven(slept);
    press(slept, findDoor(slept));
    stepSeconds(slept.farm, 1);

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

it("collects her loaf in the oven through a walk home two hours later or two hours the game stood closed, then bakes her bag's flour, as waiting does", async ({
    scene,
}) => {
    const open = async (opened: Scene) => {
        const yard = await openHiredFarm(opened);
        setLoafInOven(yard);
        return yard;
    };
    const pace = {
        map: FarmMap.Farm,
        open,
        count: countBaked,
        seconds: farmDaySeconds / 12,
    };
    expect(await readPaceAway(scene, pace), "walked home").toBe(loaves);
    const { closed, back } = await readPaceClosed(scene, pace);
    await back.farm.unmount();
    expect(closed, "closed").toBe(loaves);

    const stayed = await openPaceWait(scene, open);
    waitForLoaves(stayed, 2);
}, 240_000);
