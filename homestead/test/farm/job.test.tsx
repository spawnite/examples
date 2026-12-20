// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    InteractTrait,
    OneShotClipTrait,
    stepSeconds,
    type Entity,
} from "@spawnite/engine/core";
import { OrderTrait } from "@spawnite/engine/orders";
import { readHeldEvents } from "@spawnite/engine/testing";
import {
    FieldAct,
    measureFieldAct,
    ResidenceTrait,
    ResidentMovedInEvent,
} from "../../src/kits/diorama-village";
import { jobRules } from "../../src/farm/farmJob";
import { JobTrait, VillagerJobTrait } from "../../src/farm/jobs";
import { GuideTrait } from "../../src/farm/guide";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { cottageYard, handWanderRadius } from "../../src/farm/Cottage";
import { bakery, mill } from "../../src/farm/workshops";
import {
    type Farmyard,
    it,
    openFarm,
    press,
    standBeside,
    standWorkshopBuilt,
} from "./farmyard";
import {
    bringHand,
    buildWorkshops,
    findHand,
    openJobFarm,
    setReputation,
    shakeWith,
} from "./farmJobYard";

/** The farm's cottage. */
function findCottage({ farm }: Farmyard): Entity {
    const [cottage] = farm.world.query(ResidenceTrait);
    if (!cottage) throw new Error("no cottage on the farm");
    return cottage;
}

const isOccupied = (yard: Farmyard) =>
    findCottage(yard).get(ResidenceTrait)?.occupied ?? false;

it("treads the ground bare round the cottage's door, past where the hand wanders and a farmer stands beside her", () => {
    const { radius, falloff } = cottageYard;
    //  A body's half width, so a foot at the wander's edge stands bare.
    const body = 0.3;
    expect(radius * (1 - falloff)).toBeGreaterThanOrEqual(
        handWanderRadius + body,
    );
    //  The farmer a step beside her, as "At the cottage" stands one.
    expect(radius).toBeGreaterThanOrEqual(handWanderRadius + 0.9 + body);
});

it("keeps the cottage empty and no hand below the mark", async ({ scene }) => {
    const yard = await openFarm(scene);

    await setReputation(yard, jobRules.reputationMark - 1);
    stepSeconds(yard.farm, 1);
    await act(async () => undefined);

    expect(isOccupied(yard)).toBe(false);
    expect(findHand(yard)).toBeUndefined();
}, 60_000);

it("moves the hand in once at the mark, and not again on a later rise", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    await setReputation(yard, jobRules.reputationMark);

    expect(isOccupied(yard)).toBe(true);
    expect(readHeldEvents(yard.farm.world, ResidentMovedInEvent)).toHaveLength(
        1,
    );
    stepSeconds(yard.farm, 0.5);
    await act(async () => undefined);
    expect(findHand(yard)).toBeDefined();

    await setReputation(yard, jobRules.reputationMark + 5);
    stepSeconds(yard.farm, 0.1);

    expect(readHeldEvents(yard.farm.world, ResidentMovedInEvent)).toHaveLength(
        1,
    );
    expect(yard.farm.world.query(VillagerJobTrait)).toHaveLength(1);
}, 60_000);

it("gives no job while the mill or the bakery stands unbuilt", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const hand = await bringHand(yard);

    await shakeWith(yard, hand);
    stepSeconds(yard.farm, 1);

    expect(hand.has(JobTrait)).toBe(false);
    expect(hand.has(OrderTrait)).toBe(false);
    expect(hand.get(OneShotClipTrait)?.name).not.toBe(FieldAct.HandOver);
}, 60_000);

it("gives the job with a handshake and sends her out once it ends", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const hand = await openJobFarm(yard);
    await standBeside(yard, hand);

    press(yard, hand);

    expect(hand.has(JobTrait)).toBe(true);
    expect(yard.character.get(OneShotClipTrait)?.name).toBe(FieldAct.HandOver);
    expect(hand.get(OneShotClipTrait)?.name).toBe(FieldAct.HandOver);
    //  A press during the shake starts no second one.
    press(yard, hand);
    expect(hand.has(JobTrait)).toBe(true);
    stepSeconds(yard.farm, measureFieldAct(FieldAct.HandOver).seconds - 0.15);
    expect(hand.has(OrderTrait)).toBe(false);
    stepSeconds(yard.farm, 0.3);
    //  The home plot starts tilled, so she sets off to sow it.
    expect(hand.get(OrderTrait)?.station).toBe(yard.plot);
}, 60_000);

it("keeps her on the job after the hire, with no press of her own to end it", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const hand = await openJobFarm(yard);
    await shakeWith(yard, hand);
    expect(hand.has(JobTrait)).toBe(true);
    expect(hand.has(InteractTrait)).toBe(false);

    //  Presses spaced as a double tap, an answer and a lapsed ask once were.
    for (const wait of [0.1, 0.5, 5]) {
        await standBeside(yard, hand);
        press(yard, hand);
        stepSeconds(yard.farm, wait);
        expect(hand.has(JobTrait)).toBe(true);
        expect(hand.has(InteractTrait)).toBe(false);
    }
    stepSeconds(yard.farm, 1);
    expect(hand.get(OrderTrait)?.station).toBeDefined();
}, 60_000);

it("opens the road to the village at the handshake that gives the job", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    const hand = await bringHand(yard);
    await shakeWith(yard, hand);
    stepSeconds(yard.farm, 1);
    expect(world.get(FarmMapTrait)?.opened).toEqual([]);

    buildWorkshops(yard);
    stepSeconds(yard.farm, 0.5);
    expect(world.get(FarmMapTrait)?.opened).toEqual([]);

    await shakeWith(yard, hand);
    expect(hand.has(JobTrait)).toBe(true);
    expect(world.get(FarmMapTrait)?.opened).toEqual([FarmMap.Village]);
    expect(world.get(GuideTrait)?.cheerStartsAtSeconds).toBeTypeOf("number");
}, 60_000);

for (const built of [mill, bakery])
    it(`gives no job with only the ${built.name} built`, async ({ scene }) => {
        const yard = await openFarm(scene);
        standWorkshopBuilt(yard, built.name);
        const hand = await bringHand(yard);

        await shakeWith(yard, hand);

        expect(hand.has(JobTrait)).toBe(false);
    }, 60_000);
