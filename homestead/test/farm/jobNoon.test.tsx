// @vitest-environment node
import { expect } from "vitest";
import { pauseDayClock, setTimeOfDay } from "@spawnite/engine";
import {
    GaveUpEvent,
    requireAuthority,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import { farmPlaces, jobHours } from "../../src/farm/days";
import { readVillagerDay } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { JobHeldTrait } from "../../src/farm/jobs";
import { mill } from "../../src/farm/workshops";
import { findWorkshop, it, standAtPost } from "./farmyard";
import { readLoaves } from "./farmJobYard";
import { openHiredFarm } from "./cartYard";
import { requireHand } from "./jobYard";

it("walks from her noon place to the crate and on to the mill, and gives up neither walk", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const hand = requireHand(yard);
    const authority = requireAuthority(yard.farm.world);
    pauseDayClock(authority);
    setTimeOfDay(authority, jobHours.noon + 0.2);
    stepSeconds(yard.farm, 0.1);
    expect(readVillagerDay(hand)?.place).toBe(farmPlaces.hazelMarket.name);
    standAtPost(yard.farm, hand);
    //  Back at work, she carries loaves for the crate and a batch's wheat
    //  for the mill, so her next walks take both.
    setTimeOfDay(authority, jobHours.afterNoon + 0.2);
    addItem(authority, hand, { item: FarmItem.Bread, count: 3 });
    addItem(authority, hand, { item: FarmItem.Wheat, count: mill.most });
    const theMill = findWorkshop(yard, mill.name);
    //  Held events last two steps, so each step's give-ups are kept.
    const gaveUp: unknown[] = [];
    stepUntil(
        yard.farm,
        () => {
            gaveUp.push(
                ...readHeldEvents(yard.farm.world, GaveUpEvent, {
                    entity: hand,
                }),
            );
            return theMill.has(JobHeldTrait);
        },
        { maxSeconds: 90 },
    );

    expect(readLoaves(yard)).toBe(3);
    expect(gaveUp).toEqual([]);
}, 240_000);
