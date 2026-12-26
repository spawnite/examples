// @vitest-environment node
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    stepSeconds,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { jobHours } from "../../src/farm/days";
import { WorkshopMachine, WorkshopTrait } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { JobHeldTrait, readWage, VillagerJob } from "../../src/farm/jobs";
import { PlotTrait } from "../../src/farm/plot";
import { bedtimeHour } from "../../src/farm/sleep";
import { NightReportTrait } from "../../src/farm/tally";
import { bakery, mill } from "../../src/farm/workshops";
import { spawnPosition } from "../../src/scenes/Farm";
import {
    findDoor,
    findWorkshop,
    it,
    press,
    standAt,
    standAtDoorAt,
} from "./farmyard";
import { BakeSource, readLoaves, setFirstBake, sleepFor } from "./farmJobYard";
import { hazelsBatch, openHiredFarm, readHoursSeconds } from "./cartYard";
import { keepPlayerWheat, requireHand } from "./jobYard";
import { addTrait, removeTrait, setTrait } from "../writes";

it("bakes nothing through a night outside her hours, and the night's report counts none", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    await standAtDoorAt(yard, jobHours.end + 1);
    stepSeconds(yard.farm, 0.1);
    const before = readLoaves(yard);

    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 1);

    const stacked =
        yard.farm.world.get(NightReportTrait)?.night.stacked[
            VillagerJob.Farm
        ]?.[FarmItem.Bread] ?? 0;
    expect(stacked).toBe(0);
    expect(readLoaves(yard)).toBe(before);
}, 120_000);

it("bakes nothing overnight while the player's batch holds the bakery, but stacks the bread she carries", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const hand = requireHand(yard);
    const authority = requireAuthority(yard.farm.world);
    setTrait(authority, findWorkshop(yard, bakery.name), WorkshopTrait, {
        state: "ready",
        units: 2,
    });
    addItem(authority, hand, { item: FarmItem.Bread, count: 2 });
    addItem(authority, hand, { item: FarmItem.Flour, count: 8 });
    await standAtDoorAt(yard, 20);
    stepSeconds(yard.farm, 0.1);

    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 1);

    expect(
        yard.farm.world.get(NightReportTrait)?.night.stacked[
            VillagerJob.Farm
        ]?.[FarmItem.Bread],
    ).toBe(2);
    expect(readLoaves(yard)).toBe(2);
    expect(countItem(hand, FarmItem.Flour)).toBe(8);
    expect(countItem(hand, FarmItem.Bread)).toBe(0);
    //  Her plots' rounds stop once she holds a mill batch of wheat, as by
    //  day, so the night fills no sack.
    expect(countItem(hand, FarmItem.Wheat)).toBeLessThan(48);
}, 120_000);

it.for([jobHours.end + 0.5, 23])(
    "stacks her batch ready in the oven at the wake of a night slept from %s, once",
    { timeout: 180_000 },
    async (hour, { scene }) => {
        const yard = await openHiredFarm(scene);
        keepPlayerWheat(yard);
        const authority = requireAuthority(yard.farm.world);
        const theBakery = findWorkshop(yard, bakery.name);
        await standAtDoorAt(yard, hour);
        //  Her full batch is five seconds from coming out as the night falls.
        setTrait(authority, theBakery, WorkshopTrait, {
            state: "working",
            units: bakery.most,
            waitStartAtSeconds:
                readGameSeconds(yard.farm.world) - (bakery.seconds - 5),
            waitHeldAtSeconds: null,
        });
        addTrait(authority, theBakery, JobHeldTrait, { job: VillagerJob.Farm });
        stepSeconds(yard.farm, 0.1);

        press(yard, findDoor(yard));
        stepSeconds(yard.farm, 1);

        const loaves = bakery.most - readWage(bakery.most);
        expect(
            yard.farm.world.get(NightReportTrait)?.night.stacked[
                VillagerJob.Farm
            ]?.[FarmItem.Bread],
        ).toBe(loaves);
        expect(readLoaves(yard)).toBe(loaves);
        expect(theBakery.has(JobHeldTrait)).toBe(false);
        expect(WorkshopMachine.read(theBakery).value).toBe("idle");
        //  Her morning starts with the oven empty, so it stacks it no more.
        await standAt(yard, spawnPosition);
        stepSeconds(yard.farm, 60);
        expect(readLoaves(yard)).toBe(loaves);
    },
);

it("keeps every sack of the flour she carries through a night, in the oven as hers for the morning, while her own batch holds it as her shift ends", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const hand = requireHand(yard);
    keepPlayerWheat(yard);
    const authority = requireAuthority(yard.farm.world);
    const theBakery = findWorkshop(yard, bakery.name);
    //  Forty seconds of her shift left, her one-loaf batch fifteen from
    //  coming out and a bake's flour in her sack.
    await standAtDoorAt(yard, jobHours.end - 0.8);
    setTrait(authority, theBakery, WorkshopTrait, {
        state: "working",
        units: 1,
        waitStartAtSeconds:
            readGameSeconds(yard.farm.world) - (bakery.seconds - 15),
        waitHeldAtSeconds: null,
    });
    addTrait(authority, theBakery, JobHeldTrait, { job: VillagerJob.Farm });
    const flour = bakery.most * bakery.input.count;
    addItem(authority, hand, { item: FarmItem.Flour, count: flour });
    stepSeconds(yard.farm, 0.1);

    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 1);

    expect(
        yard.farm.world.get(NightReportTrait)?.night.stacked[
            VillagerJob.Farm
        ]?.[FarmItem.Bread] ?? 0,
    ).toBeLessThanOrEqual(1);
    expect(theBakery.get(JobHeldTrait)?.job).toBe(VillagerJob.Farm);
    expect(WorkshopMachine.read(theBakery).value).toBe("working");
    const ovenFlour =
        (theBakery.get(WorkshopTrait)?.units ?? 0) * bakery.input.count;
    expect({ hand: countItem(hand, FarmItem.Flour), oven: ovenFlour }).toEqual({
        hand: 0,
        oven: flour,
    });
}, 180_000);

for (const { mill: millSetting, wheat } of [
    { mill: "the player's grind ready", wheat: 0 },
    { mill: "idle", wheat: 0 },
    { mill: "idle", wheat: 2 * mill.most },
])
    it(`bakes the flour she carries in the last minute of her shift with the mill ${millSetting} and ${wheat} wheat in her sack, no later than a mill order lets her`, async ({
        scene,
    }) => {
        const yard = await openHiredFarm(scene);
        const hand = requireHand(yard);
        keepPlayerWheat(yard);
        const authority = requireAuthority(yard.farm.world);
        //  Fifty seconds of her shift left and a bake's flour in her sack. A
        //  mill with no order for her, the player's grind or no wheat to
        //  load, adds no trip to the bake's wait; her wheat for an idle mill
        //  does, past her shift.
        await standAtDoorAt(yard, jobHours.end - 1);
        if (millSetting !== "idle")
            setTrait(authority, findWorkshop(yard, mill.name), WorkshopTrait, {
                state: "ready",
                units: 3,
            });
        addItem(authority, hand, {
            item: FarmItem.Flour,
            count: bakery.most * bakery.input.count,
        });
        if (wheat > 0)
            addItem(authority, hand, { item: FarmItem.Wheat, count: wheat });
        stepSeconds(yard.farm, 0.1);

        press(yard, findDoor(yard));
        stepSeconds(yard.farm, 1);

        expect(
            yard.farm.world.get(NightReportTrait)?.night.stacked[
                VillagerJob.Farm
            ]?.[FarmItem.Bread] ?? 0,
        ).toBe(wheat > 0 ? 0 : bakery.most - readWage(bakery.most));
    }, 180_000);

//  A night counts her work whole, a grind and an order after it, then a
//  bake and an order after that, so each start lands its bake at one second
//  of her shift. Each row is a few seconds to one side of it.
it.for([
    { source: BakeSource.Bag, leftSeconds: 48, loaves: hazelsBatch },
    { source: BakeSource.Mill, leftSeconds: 80, loaves: hazelsBatch },
    { source: BakeSource.Wheat, leftSeconds: 125, loaves: 0 },
    { source: BakeSource.Wheat, leftSeconds: 135, loaves: hazelsBatch },
    { source: BakeSource.Plot, leftSeconds: 150, loaves: 0 },
])(
    "stacks $loaves loaves through a night begun $leftSeconds s before her shift ends, her next bake's goods from her $source",
    { timeout: 120_000 },
    async ({ source, leftSeconds, loaves }, { scene }) => {
        const yard = await openHiredFarm(scene);
        const authority = requireAuthority(yard.farm.world);
        if (source !== BakeSource.Plot) {
            setTrait(authority, yard.plot, PlotTrait, {
                state: "stubble",
                planted: 0,
            });
            removeTrait(authority, yard.plot, JobHeldTrait);
        }
        //  Wheat for a whole bake, where `setFirstBake` gives a loaf's.
        if (source === BakeSource.Wheat)
            addItem(authority, requireHand(yard), {
                item: FarmItem.Wheat,
                count: bakery.most * bakery.input.count * mill.input.count,
            });
        else setFirstBake(yard, source);
        await standAtDoorAt(
            yard,
            jobHours.end - leftSeconds / readHoursSeconds(yard, 1),
        );
        stepSeconds(yard.farm, 0.1);

        press(yard, findDoor(yard));
        stepSeconds(yard.farm, 1);

        expect(
            yard.farm.world.get(NightReportTrait)?.night.stacked[
                VillagerJob.Farm
            ]?.[FarmItem.Bread] ?? 0,
        ).toBe(loaves);
    },
);

it("bakes her grind ready at the mill through a night from 18:00, in the hours left of her shift", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const hand = requireHand(yard);
    keepPlayerWheat(yard);
    const authority = requireAuthority(yard.farm.world);
    const theMill = findWorkshop(yard, mill.name);
    await standAtDoorAt(yard, 18);
    setTrait(authority, theMill, WorkshopTrait, {
        state: "ready",
        units: mill.most,
    });
    addTrait(authority, theMill, JobHeldTrait, { job: VillagerJob.Farm });
    stepSeconds(yard.farm, 0.1);

    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 1);

    expect(
        yard.farm.world.get(NightReportTrait)?.night.stacked[
            VillagerJob.Farm
        ]?.[FarmItem.Bread] ?? 0,
    ).toBe(bakery.most - readWage(bakery.most));
    expect(theMill.has(JobHeldTrait)).toBe(false);
    expect(countItem(hand, FarmItem.Flour)).toBe(
        mill.most * mill.output.count - bakery.most * bakery.input.count,
    );
}, 180_000);

it("bakes the grind she has working at the mill as a night from 18:00 begins, once it is done", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const hand = requireHand(yard);
    keepPlayerWheat(yard);
    const authority = requireAuthority(yard.farm.world);
    const theMill = findWorkshop(yard, mill.name);
    await standAtDoorAt(yard, 18);
    //  Newly loaded, so the grind ends inside the night.
    setTrait(authority, theMill, WorkshopTrait, {
        state: "working",
        units: mill.most,
        waitStartAtSeconds: readGameSeconds(yard.farm.world),
        waitHeldAtSeconds: null,
    });
    addTrait(authority, theMill, JobHeldTrait, { job: VillagerJob.Farm });
    stepSeconds(yard.farm, 0.1);
    expect(WorkshopMachine.read(theMill).value).toBe("working");

    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 1);

    expect(
        yard.farm.world.get(NightReportTrait)?.night.stacked[
            VillagerJob.Farm
        ]?.[FarmItem.Bread] ?? 0,
    ).toBe(bakery.most - readWage(bakery.most));
    expect(theMill.has(JobHeldTrait)).toBe(false);
    expect(countItem(hand, FarmItem.Flour)).toBe(
        mill.most * mill.output.count - bakery.most * bakery.input.count,
    );
}, 180_000);

it("bakes two rounds from empty stations through a night from 18:00, the second ready past her shift, and stacks both by the wake", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    await standAtDoorAt(yard, bedtimeHour);
    stepSeconds(yard.farm, 0.1);

    press(yard, findDoor(yard));
    stepSeconds(yard.farm, 1);

    expect(
        yard.farm.world.get(NightReportTrait)?.night.stacked[
            VillagerJob.Farm
        ]?.[FarmItem.Bread],
    ).toBe(2 * hazelsBatch);
    expect(readLoaves(yard)).toBe(2 * hazelsBatch);
}, 120_000);

it("keeps the wheat and flour she carries in her sack through a night, for the morning", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const hand = requireHand(yard);
    keepPlayerWheat(yard);
    const authority = requireAuthority(yard.farm.world);
    addItem(authority, hand, { item: FarmItem.Wheat, count: 2 * mill.most });
    addItem(authority, hand, { item: FarmItem.Flour, count: 3 });

    expect((await sleepFor(yard, 500)).stacked).toBe(0);

    expect(readLoaves(yard)).toBe(0);
    expect(countItem(hand, FarmItem.Wheat)).toBe(2 * mill.most);
    expect(countItem(hand, FarmItem.Flour)).toBe(3);
}, 120_000);
