// @vitest-environment node
import { expect } from "vitest";
import {
    findTimeOfDay,
    measureLength,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    type World,
} from "@spawnite/engine/core";
import { readOrder } from "@spawnite/engine/orders";
import { readVillagerDay } from "../../src/kits/diorama-village";
import { jobPlaces } from "../../src/farm/days";
import { readStandingLand } from "../../src/farm/jobLand";
import { VillagerJob } from "../../src/farm/jobs";
import { readLeavingCursor } from "../../src/farm/keptRun";
import { bakery } from "../../src/farm/workshops";
import { openHiredFarm, readHoursSeconds } from "./cartYard";
import { openFirstBake } from "./cartAwayYard";
import { BakeSource, findHand, setOven } from "./farmJobYard";
import { findWorkshop, it, type Farmyard } from "./farmyard";

/** The hour the cases open the farm at, before Hazel's lunch ends. */
const lunchHour = 12.5;

/** Steps `yard` from `lunchHour` to 13:00, Hazel at her lunch by then. */
function passToLunch(yard: Farmyard) {
    stepSeconds(yard.farm, readHoursSeconds(yard, 13 - lunchHour));
}

/** The soonest second from now Hazel's work can start, idle at her
 *  lunch: once her shift opens and she has walked to her post. */
function readPostSeconds(yard: Farmyard, world: World) {
    const hand = findHand(yard);
    const villager = readStandingLand(world).readVillager(VillagerJob.Farm);
    const post = jobPlaces[VillagerJob.Farm]?.at;
    const hour = findTimeOfDay(world);
    if (!hand || !villager?.at || !post || hour === undefined)
        throw new Error("no hand, post or clock on the farm");
    const day = readVillagerDay(hand);
    expect(day?.place).toBe("hazelMarket");
    expect(readOrder(hand)).toBeFalsy();
    return (
        readHoursSeconds(yard, (day?.nextStopAtHour ?? 0) - hour) +
        measureLength(post[0] - villager.at[0], post[2] - villager.at[2]) /
            villager.speed
    );
}

it("starts Hazel's first bake, as the player leaves her idle at her lunch, no sooner than she reaches her post", async ({
    scene,
}) => {
    const yard = await openFirstBake(scene, {
        source: BakeSource.Mill,
        hour: lunchHour,
    });
    passToLunch(yard);
    const { world } = yard.farm;

    const leaving = readLeavingCursor(world, VillagerJob.Farm);

    expect(leaving?.labourFromSeconds).toBeGreaterThanOrEqual(
        readPostSeconds(yard, world),
    );
}, 120_000);

it("starts a round from empty stations, as the player leaves her idle at her lunch, no sooner than she reaches her post", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const { world } = yard.farm;
    setTimeOfDay(requireAuthority(world), lunchHour);
    passToLunch(yard);

    const leaving = readLeavingCursor(world, VillagerJob.Farm);

    expect(leaving?.labourFromSeconds).toBeGreaterThanOrEqual(
        readPostSeconds(yard, world),
    );
}, 120_000);

it("runs on the oven order Hazel holds as her lunch starts, from where she stands, as the player leaves", async ({
    scene,
}) => {
    const yard = await openHiredFarm(scene);
    const { world } = yard.farm;
    const hand = findHand(yard);
    if (!hand) throw new Error("no hand on the farm");
    const authority = requireAuthority(world);
    const oven = findWorkshop(yard, bakery.name);
    setTimeOfDay(authority, 11.8);
    setOven(yard, { state: "ready" });
    stepUntil(yard.farm, () => readOrder(hand)?.station === oven, {
        maxSeconds: 20,
    });
    const lunch = readVillagerDay(hand)?.nextStopAtHour ?? 0;
    setTimeOfDay(authority, lunch + 0.01);
    stepSeconds(yard.farm, 0.05);
    expect(readVillagerDay(hand)?.place).toBe("hazelMarket");
    expect(readOrder(hand)?.station).toBe(oven);
    const hour = findTimeOfDay(world) ?? 0;
    const shiftSeconds = readHoursSeconds(
        yard,
        (readVillagerDay(hand)?.nextStopAtHour ?? 0) - hour,
    );

    const leaving = readLeavingCursor(world, VillagerJob.Farm);

    expect(leaving?.labourFromSeconds).toBeLessThan(shiftSeconds);
}, 120_000);
