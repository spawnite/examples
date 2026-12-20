// @vitest-environment node
import { expect } from "vitest";
import { pauseDayClock, setTimeOfDay } from "@spawnite/engine";
import {
    requireAuthority,
    setTrait,
    stepSeconds,
    stepUntil,
    teleport,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { OrderEndedEvent, OrderTrait } from "@spawnite/engine/orders";
import { readHeldEvents } from "@spawnite/engine/testing";
import { farmPlaces, jobHours } from "../../src/farm/days";
import { readVillagerDay } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { jobRules } from "../../src/farm/farmJob";
import { JobCrateTrait } from "../../src/farm/jobs";
import { it, standAtPost } from "./farmyard";
import { findCrate } from "./farmJobYard";
import { openHiredFarm } from "./cartYard";
import { requireHand } from "./jobYard";

it("walks to the crate once after her shift, and keeps the bread for her next shift when the walk fails", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const hand = requireHand(yard);
    const authority = requireAuthority(yard.farm.world);
    setTimeOfDay(authority, jobHours.end - 0.5);
    pauseDayClock(authority);
    stepUntil(yard.farm, () => hand.get(OrderTrait)?.station === yard.plot, {
        maxSeconds: 5,
    });
    setTimeOfDay(authority, jobHours.end + 0.3);
    addItem(authority, hand, { item: FarmItem.Bread, count: 3 });
    //  The crate stands where no walk reaches, so her walk to it fails.
    teleport(authority, findCrate(yard), {
        position: { x: 500, y: 1, z: 500 },
        keepVelocity: false,
    });
    //  Each crate order that ended, read every tick, as the engine holds
    //  an event two steps.
    const crateEnds = new Set<object>();
    for (let tick = 0; tick < 30 * 60; tick += 1) {
        stepSeconds(yard.farm, 1 / 60);
        for (const ended of readHeldEvents(yard.farm.world, OrderEndedEvent, {
            entity: hand,
        }))
            if (ended.station === findCrate(yard)) crateEnds.add(ended);
    }

    expect(crateEnds.size).toBe(1);
    expect(countItem(hand, FarmItem.Bread)).toBe(3);
}, 120_000);

it("keeps the bread for her next shift when the crate is full as her shift ends, though it empties while she keeps the market", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const hand = requireHand(yard);
    const authority = requireAuthority(yard.farm.world);
    pauseDayClock(authority);
    setTrait(authority, findCrate(yard), JobCrateTrait, {
        goods: { [FarmItem.Bread]: jobRules.crateLoaves },
    });
    setTimeOfDay(authority, jobHours.noon + 0.2);
    addItem(authority, hand, { item: FarmItem.Bread, count: 3 });
    stepSeconds(yard.farm, 0.1);
    expect(readVillagerDay(hand)?.place).toBe(farmPlaces.hazelMarket.name);
    standAtPost(yard.farm, hand);

    setTrait(authority, findCrate(yard), JobCrateTrait, { goods: {} });
    stepSeconds(yard.farm, 10);

    expect(hand.has(OrderTrait)).toBe(false);
    expect(countItem(hand, FarmItem.Bread)).toBe(3);
}, 120_000);
