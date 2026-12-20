// @vitest-environment node
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    setTrait,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { OrderTrait } from "@spawnite/engine/orders";
import { readHeldEvents } from "@spawnite/engine/testing";
import { WorkshopMachine, WorkshopTrait } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { jobRules } from "../../src/farm/farmJob";
import {
    GoodsStackedEvent,
    JobBlock,
    JobCrateTrait,
    JobHeldTrait,
    JobTrait,
    readWage,
    VillagerJob,
} from "../../src/farm/jobs";
import { DayTallyTrait } from "../../src/farm/tally";
import { bakery, mill } from "../../src/farm/workshops";
import { crateSidePosition } from "../../src/scenes/Farm";
import {
    findWorkshop,
    it,
    openFarm,
    press,
    readPlot,
    standAt,
} from "./farmyard";
import { findCrate, readLoaves, setOven, standHandAt } from "./farmJobYard";
import { openAfternoonJob, requireHand } from "./jobYard";

it("stacks a full bake in the crate and keeps it out of the player’s bag and takings", async ({
    scene,
}) => {
    const yard = await openAfternoonJob(scene);
    const hand = requireHand(yard);
    setOven(yard, { state: "ready" });
    standHandAt(yard, bakery.name);

    stepUntil(yard.farm, () => readLoaves(yard) > 0, { maxSeconds: 20 });

    expect(readLoaves(yard)).toBe(bakery.most - readWage(bakery.most));
    expect(
        readHeldEvents(yard.farm.world, GoodsStackedEvent).length,
    ).toBeGreaterThan(0);
    //  The player's bag and the day's takings hold none of it.
    expect(countItem(yard.character, FarmItem.Bread)).toBe(0);
    expect(yard.farm.world.get(DayTallyTrait)?.taken).toEqual({});
    expect(hand.has(JobTrait)).toBe(true);
}, 120_000);

it("keeps no wage of a one-loaf batch, and stacks its loaf", async ({
    scene,
}) => {
    const yard = await openAfternoonJob(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const hand = requireHand(yard);
    const oven = findWorkshop(yard, bakery.name);
    standHandAt(yard, bakery.name);
    expect(oven.has(WorkshopMachine.is.idle)).toBe(true);
    addItem(authority, hand, {
        item: FarmItem.Flour,
        count: bakery.input.count,
    });

    stepUntil(yard.farm, () => oven.has(WorkshopMachine.is.working), {
        maxSeconds: 10,
    });
    expect(oven.get(WorkshopTrait)?.units).toBe(1);
    expect(oven.get(JobHeldTrait)?.job).toBe(VillagerJob.Farm);

    setTrait(authority, oven, WorkshopTrait, {
        waitStartAtSeconds: readGameSeconds(world) - bakery.seconds,
    });
    stepUntil(yard.farm, () => readLoaves(yard) > 0, { maxSeconds: 20 });

    expect(readLoaves(yard)).toBe(1);
}, 120_000);

it("waits with the bread while the crate is full, and stacks it once the player takes the loaves", async ({
    scene,
}) => {
    const yard = await openAfternoonJob(scene);
    const hand = requireHand(yard);
    const authority = requireAuthority(yard.farm.world);
    setTrait(authority, findCrate(yard), JobCrateTrait, {
        goods: { [FarmItem.Bread]: jobRules.crateLoaves },
    });
    addItem(authority, hand, { item: FarmItem.Bread, count: 3 });
    stepSeconds(yard.farm, 3);

    expect(hand.get(JobTrait)?.blocked).toBe(JobBlock.CrateFull);
    expect(hand.has(OrderTrait)).toBe(false);
    expect(readLoaves(yard)).toBe(jobRules.crateLoaves);

    await standAt(yard, crateSidePosition);
    press(yard, findCrate(yard));
    stepSeconds(yard.farm, 0.1);
    expect(countItem(yard.character, FarmItem.Bread)).toBe(
        jobRules.crateLoaves,
    );
    expect(readLoaves(yard)).toBe(0);

    stepUntil(yard.farm, () => readLoaves(yard) > 0, { maxSeconds: 60 });
    expect(readLoaves(yard)).toBe(3);
    expect(hand.get(JobTrait)?.blocked).toBe(null);
}, 120_000);

it("leaves the player's batch in the mill and carries her wheat past it", async ({
    scene,
}) => {
    const yard = await openAfternoonJob(scene);
    const hand = requireHand(yard);
    const authority = requireAuthority(yard.farm.world);
    const theMill = findWorkshop(yard, mill.name);
    setTrait(authority, theMill, WorkshopTrait, { state: "ready", units: 3 });
    addItem(authority, hand, { item: FarmItem.Wheat, count: 24 });
    stepUntil(
        yard.farm,
        () => hand.get(JobTrait)?.blocked === JobBlock.MillBusy,
        {
            maxSeconds: 3,
        },
    );

    expect(hand.get(JobTrait)?.blocked).toBe(JobBlock.MillBusy);
    expect(WorkshopMachine.read(theMill).value).toBe("ready");
    expect(WorkshopMachine.read(theMill).context.units).toBe(3);
    expect(theMill.has(JobHeldTrait)).toBe(false);
    expect(countItem(hand, FarmItem.Wheat)).toBeGreaterThanOrEqual(24);
}, 120_000);

it("stops the whole job while the crate is full, though her sack is empty", async ({
    scene,
}) => {
    const yard = await openAfternoonJob(scene);
    const hand = requireHand(yard);
    setTrait(
        requireAuthority(yard.farm.world),
        findCrate(yard),
        JobCrateTrait,
        {
            goods: { [FarmItem.Bread]: jobRules.crateLoaves },
        },
    );
    stepSeconds(yard.farm, 3);

    expect(hand.get(JobTrait)?.blocked).toBe(JobBlock.CrateFull);
    expect(hand.has(OrderTrait)).toBe(false);
    expect(readPlot(yard).state).toBe("tilled");
}, 60_000);

it("counts the loaves the player takes from the crate in the day's takings", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    setTrait(
        requireAuthority(yard.farm.world),
        findCrate(yard),
        JobCrateTrait,
        {
            goods: { [FarmItem.Bread]: 7 },
        },
    );
    await standAt(yard, crateSidePosition);

    press(yard, findCrate(yard));
    stepSeconds(yard.farm, 0.1);

    expect(countItem(yard.character, FarmItem.Bread)).toBe(7);
    expect(yard.farm.world.get(DayTallyTrait)?.taken).toEqual({
        [FarmItem.Bread]: 7,
    });
}, 60_000);
