// @vitest-environment node
import { expect } from "vitest";
import { pauseDayClock, setTimeOfDay } from "@spawnite/engine";
import {
    hasTrait,
    InactiveTrait,
    requireAuthority,
    stepSeconds,
    stepUntil,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { OrderTrait } from "@spawnite/engine/orders";
import { farmPlaces, jobHours } from "../../src/farm/days";
import { readVillagerDay } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { JobTrait } from "../../src/farm/jobs";
import { it } from "./farmyard";
import { findCrate, readLoaves } from "./farmJobYard";
import { openHiredFarm } from "./cartYard";
import { requireHand } from "./jobYard";

it("stacks the bread she carries at her shift's end, then goes home and takes no work until the next", async ({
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
    //  The step she holds as her shift ends runs to its end.
    const underWay = hand.get(OrderTrait)?.station;
    const stations = new Set<Entity>();
    stepUntil(
        yard.farm,
        () => {
            const station = hand.get(OrderTrait)?.station;
            if (station && station !== underWay) stations.add(station);
            return hasTrait(hand, InactiveTrait);
        },
        { maxSeconds: 90 },
    );
    //  Past it, her one order took the bread to the crate.
    expect([...stations]).toEqual([findCrate(yard)]);
    expect(countItem(hand, FarmItem.Bread)).toBe(0);
    expect(readLoaves(yard)).toBe(3);
    stepSeconds(yard.farm, 10);
    expect(hand.has(OrderTrait)).toBe(false);
    expect(hand.has(JobTrait)).toBe(true);

    setTimeOfDay(authority, jobHours.start + 0.3);
    stepUntil(yard.farm, () => hand.has(OrderTrait), { maxSeconds: 90 });
    expect(readVillagerDay(hand)?.place).toBe(farmPlaces.fields.name);
}, 240_000);
