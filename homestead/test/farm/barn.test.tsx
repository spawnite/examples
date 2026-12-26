// @vitest-environment node
import { expect } from "vitest";
import {
    findTimeOfDay,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { act } from "react";
import { BarnCollectedEvent, BarnTrait, barnRules } from "../../src/farm/barn";
import { readHeldEvents } from "@spawnite/engine/testing";
import { farmBagSlots } from "../../src/farm/FarmScene";
import { FarmItem, itemPrices } from "../../src/farm/items";
import {
    SleepDoorTrait,
    farmhouseDoorStand,
    reportSeconds,
    wakeHour,
} from "../../src/farm/sleep";
import { HenTrait, sleepBeats } from "../../src/kits/diorama-village";
import { PressRefusedEvent, StallTrait, tradeRules } from "../../src/farm/plot";
import { barnYard } from "../../src/farm/BarnTrough";
import { counterSidePosition } from "../../src/scenes/Farm";
import { barnSidePosition, Village } from "../../src/scenes/Village";
import {
    findNearest,
    give,
    it,
    openFarm,
    openVillage,
    farmRoadPosition,
    travel,
    villageRoadPosition,
    openSavedFarm,
    press,
    readCoins,
    readPosition,
    readRecord,
    standAt,
    type Farmyard,
} from "./farmyard";
import { removeItem } from "../writes";

/** The barn's trough, where a press feeds the animals and gathers what
 *  they gave. */
function findBarn({ farm }: Farmyard): Entity {
    const [barn] = farm.world.query(BarnTrait);
    if (!barn) throw new Error("no barn on the farm");
    return barn;
}

const readBarn = (yard: Farmyard) =>
    findBarn(yard).get(BarnTrait) ??
    expect.unreachable("the barn has no barn trait");

/** Stands at the trough and presses it once. */
async function pressBarn(yard: Farmyard) {
    await standAt(yard, barnSidePosition);
    press(yard, findBarn(yard));
    await act(async () => undefined);
}

/** Puts the world's day at `hour`, as the sleep's jump does. */
function jumpTo({ farm }: Farmyard, hour: number) {
    setTimeOfDay(requireAuthority(farm.world), hour);
    stepSeconds(farm, 0.1);
}

/** Runs the clock on from just before dawn to just past it. */
function runPastDawn(yard: Farmyard) {
    jumpTo(yard, barnRules.dawnHour - 0.02);
    const before = findTimeOfDay(yard.farm.world) ?? Infinity;
    expect(before).toBeLessThan(barnRules.dawnHour);
    stepUntil(
        yard.farm,
        () =>
            (findTimeOfDay(yard.farm.world) ?? 0) >= barnRules.dawnHour + 0.01,
        { maxSeconds: 120 },
    );
}

it("feeds the barn the wheat a press brings to the trough", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    give(yard, { [FarmItem.Wheat]: barnRules.feedWheat + 2 });

    await pressBarn(yard);

    expect(readBarn(yard).fed).toBe(true);
    expect(countItem(yard.character, FarmItem.Wheat)).toBe(2);
});

it("feeds nothing with less wheat than the feed takes, and turns the press away", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    give(yard, { [FarmItem.Wheat]: barnRules.feedWheat - 1 });

    await pressBarn(yard);

    expect(readBarn(yard).fed).toBe(false);
    expect(countItem(yard.character, FarmItem.Wheat)).toBe(
        barnRules.feedWheat - 1,
    );
    expect(readHeldEvents(yard.farm.world, PressRefusedEvent)).toContainEqual(
        expect.objectContaining({ by: yard.character, coins: 0 }),
    );
});

it("gives two eggs and two pails of milk at dawn after a feeding, which a press gathers", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    give(yard, { [FarmItem.Wheat]: barnRules.feedWheat });
    jumpTo(yard, 20);
    await pressBarn(yard);

    runPastDawn(yard);

    expect(readBarn(yard)).toMatchObject({
        fed: false,
        eggs: barnRules.eggs,
        milk: barnRules.milk,
    });
    await pressBarn(yard);
    expect(countItem(yard.character, FarmItem.Egg)).toBe(2);
    expect(countItem(yard.character, FarmItem.Milk)).toBe(2);
    expect(readBarn(yard)).toMatchObject({ eggs: 0, milk: 0 });
});

it("gathers the milk first, and leaves waiting what a full bag cannot take", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    give(yard, { [FarmItem.Wheat]: barnRules.feedWheat });
    jumpTo(yard, 21);
    await pressBarn(yard);
    jumpTo(yard, barnRules.dawnHour);
    //  Every slot full of carrots but one, which holds the milk alone.
    give(yard, { [FarmItem.Carrot]: 999 * (farmBagSlots - 1) });

    await pressBarn(yard);

    expect(countItem(yard.character, FarmItem.Milk)).toBe(barnRules.milk);
    expect(countItem(yard.character, FarmItem.Egg)).toBe(0);
    expect(readBarn(yard)).toMatchObject({ eggs: barnRules.eggs, milk: 0 });

    //  Room for one egg, then for the other.
    removeItem(requireAuthority(yard.farm.world), yard.character, {
        item: FarmItem.Carrot,
        count: 999,
    });
    give(yard, { [FarmItem.Egg]: 998 });
    await pressBarn(yard);
    expect(countItem(yard.character, FarmItem.Egg)).toBe(999);
    expect(readBarn(yard).eggs).toBe(barnRules.eggs - 1);
    //  The event says which eggs stay lying, for the view's flights.
    expect(readHeldEvents(yard.farm.world, BarnCollectedEvent)).toContainEqual(
        expect.objectContaining({
            eggs: 1,
            milk: 0,
            lying: barnRules.eggs - 1,
        }),
    );
    removeItem(requireAuthority(yard.farm.world), yard.character, {
        item: FarmItem.Carrot,
        count: 999,
    });
    await pressBarn(yard);
    expect(countItem(yard.character, FarmItem.Egg)).toBe(1000);
    expect(readBarn(yard).eggs).toBe(0);
});

it("gives the morning's eggs and milk after a night slept at the farmhouse, as the player walks back", async ({
    scene,
}) => {
    const first = await openVillage(scene);
    give(first, { [FarmItem.Wheat]: barnRules.feedWheat });
    jumpTo(first, 21);
    await pressBarn(first);

    const home = await travel(scene, first, villageRoadPosition);
    await standAt(home, farmhouseDoorStand);
    const [door] = home.farm.world.query(SleepDoorTrait);
    press(home, door ?? expect.unreachable("no farmhouse door on the farm"));
    stepSeconds(
        home.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            reportSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
    expect(findTimeOfDay(home.farm.world)).toBeGreaterThanOrEqual(wakeHour);

    const yard = await travel(scene, home, farmRoadPosition);

    expect(readBarn(yard)).toMatchObject({
        eggs: barnRules.eggs,
        milk: barnRules.milk,
    });
}, 60_000);

it("gives nothing at dawn to a barn nobody fed", async ({ scene }) => {
    const yard = await openVillage(scene);
    jumpTo(yard, 20);

    runPastDawn(yard);

    expect(readBarn(yard)).toMatchObject({ fed: false, eggs: 0, milk: 0 });
});

it("keeps a fed barn and the morning's eggs and milk over a reload", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    give(first, { [FarmItem.Wheat]: barnRules.feedWheat });
    await pressBarn(first);
    expect(readBarn(first).fed).toBe(true);

    const fed = await openSavedFarm(scene, readRecord(first.session), Village);
    expect(readBarn(fed)).toMatchObject({ fed: true, eggs: 0, milk: 0 });

    //  A load opens at the scene's hour, so the night comes first.
    jumpTo(fed, 21);
    jumpTo(fed, barnRules.dawnHour);
    const morning = await openSavedFarm(
        scene,
        readRecord(fed.session),
        Village,
    );
    expect(readBarn(morning)).toMatchObject({
        fed: false,
        eggs: barnRules.eggs,
        milk: barnRules.milk,
    });
}, 60_000);

it("sells eggs and milk at the stall at their own prices", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.Egg]: 2, [FarmItem.Milk]: 1 });
    await standAt(yard, counterSidePosition);

    press(yard, findNearest(yard, StallTrait));
    //  The keeper's hand back for the milk, before the eggs' sale.
    stepSeconds(yard.farm, tradeRules.coinSeconds + 0.2);
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));

    expect(itemPrices[FarmItem.Egg]).toBeGreaterThan(0);
    expect(itemPrices[FarmItem.Milk]).toBeGreaterThan(0);
    expect(readCoins(yard)).toBe(
        2 * (itemPrices[FarmItem.Egg] ?? 0) + (itemPrices[FarmItem.Milk] ?? 0),
    );
    expect(countItem(yard.character, FarmItem.Egg)).toBe(0);
    expect(countItem(yard.character, FarmItem.Milk)).toBe(0);
});

it("keeps the yard's hens and cow a metre inside its front fence, so its rail cuts none of them", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    //  homestead.json's barn yard is 3.5 m deep, its front fence half that
    //  before its middle.
    const fenceFront = barnYard.center[1] + 3.5 / 2;
    const yardFront = barnYard.center[1] + barnYard.max[1];
    const animals = yard.farm.world.query(HenTrait);
    expect(animals).toHaveLength(3);
    const readFrontmost = () =>
        Math.max(...animals.map((animal) => readPosition(animal).z));

    //  Each animal wanders from the yard's front edge, the walk's worst
    //  start, rather than from wherever its last walk left it.
    const starts = animals.map((animal) => {
        const { x, y } = readPosition(animal);
        teleport(requireAuthority(yard.farm.world), animal, {
            position: { x, y, z: yardFront },
            keepVelocity: false,
        });
        return { animal, start: readPosition(animal).clone() };
    });
    let wandering = readFrontmost();
    //  A walk waits 0.6 to 2 s, then goes 0.4 to 1.4 m at about 0.8 m/s.
    for (let second = 0; second < 4; second += 0.5) {
        stepSeconds(yard.farm, 0.5);
        wandering = Math.max(wandering, readFrontmost());
    }
    for (const { animal, start } of starts)
        expect(readPosition(animal).distanceTo(start)).toBeGreaterThan(0.3);
    //  The farmer steps in behind each animal, so it flees towards the
    //  fence.
    let fleeing = -Infinity;
    for (const animal of animals) {
        const { x, y, z } = readPosition(animal);
        teleport(requireAuthority(yard.farm.world), yard.character, {
            position: { x, y: y + 0.5, z: z - 0.6 },
            keepVelocity: false,
        });
        //  A flight runs 0.5 to 0.8 s.
        for (let second = 0; second < 1; second += 0.25) {
            stepSeconds(yard.farm, 0.25);
            fleeing = Math.max(fleeing, readFrontmost());
        }
    }

    expect(fenceFront - wandering).toBeGreaterThanOrEqual(1);
    //  A flight at a run carries a little past the yard's edge.
    expect(fenceFront - fleeing).toBeGreaterThanOrEqual(0.8);
}, 30_000);
