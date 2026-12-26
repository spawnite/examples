import type { Position } from "@spawnite/engine";
import { act } from "react";
import { expect } from "vitest";
import {
    InteractTrait,
    readGameSeconds,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import {
    BuildStageTrait,
    CropStage,
    readStageCost,
} from "../../src/kits/diorama-village";
import {
    craftStreetRules,
    findCraftStreet,
    isCraftStreetBuilt,
} from "../../src/farm/craftStreet";
import { farm } from "../../src/farm/farm.plugin";
import { FarmItem } from "../../src/farm/items";
import {
    findLarder,
    LarderTrait,
    larderRules,
    readLarderRules,
} from "../../src/farm/larder";
import { villagePlaces } from "../../src/maps/villagePlaces";
import { readCartRoom } from "../../src/farm/cart";
import { FarmMap } from "../../src/farm/maps";
import { PlotTrait, WateredTrait, wateringRules } from "../../src/farm/plot";
import { advancePlot } from "../../src/farm/plotTimer";
import { createEmptyNightRun } from "../../src/farm/tally";
import { FarmCrop, farmCrops } from "../../src/farm/crops";
import {
    buyUpgrade,
    findShop,
    PurchaseRefusal,
    ShopTrait,
} from "../../src/farm/shops";
import {
    isSprinkled,
    readCrateRules,
    readUpgradeStep,
    Shop,
    Upgrade,
    upgradeRules,
    UpgradesTrait,
} from "../../src/farm/upgrades";
import { isSprinklingHour, SprinklerTiming } from "../../src/farm/sprinklers";
import {
    craftLots,
    harbourPlaces,
    readLotPoint,
} from "../../src/maps/harbourPlaces";
import {
    give,
    it,
    openFarm,
    onRoad,
    openSavedHarbour,
    press,
    pressFromPath,
    readCoins,
    readRecord,
    sow,
    standAt,
    swingSeconds,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import { setTrait } from "../writes";

//  The harbour's craft street: a site the player pays to finish in
//  stages, then three shops whose upgrades each raise one rule its system
//  reads, in their keepers' hours, and the forge.

type Yard = Pick<Farmyard, "farm" | "character" | "player">;

const requireStreet = ({ farm }: Pick<Farmyard, "farm">) =>
    findCraftStreet(farm.world) ?? expect.unreachable("no craft street");

/** Stands the clock at `hour`. */
function setHour({ farm }: Pick<Farmyard, "farm">, hour: number) {
    setTimeOfDay(requireAuthority(farm.world), hour);
    stepSeconds(farm, 0.1);
}

/** The harbour with its street built outright, as its last stage leaves
 *  it, at ten in the morning. */
async function openBuiltStreet(scene: Parameters<typeof openSavedHarbour>[0]) {
    const yard = await openSavedHarbour(scene, null);
    setTrait(
        requireAuthority(yard.farm.world),
        requireStreet(yard),
        BuildStageTrait,
        { stage: craftStreetRules.buildStages },
    );
    setHour(yard, 10);
    await act(async () => undefined);
    return yard;
}

/** Where the player stands at `shop`'s counter, on the lane. */
const atCounter = (shop: Shop): Position => {
    const [x, , z] = readLotPoint(craftLots[shop], 1.8);
    return [x, 1.5, z];
};

/** Writes the player's purchase of `upgrade`, as the shop's panel sends
 *  it, from a card that showed `bought` steps already bought. */
function writeBuy(yard: Yard, upgrade: Upgrade, bought: number) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: farm.commands.buyUpgrade,
        payload: { upgrade, bought },
    });
}

/** Sends the player's purchase of `upgrade` from a card showing the
 *  steps bought now, and lets it land. */
function sendBuy(yard: Yard, upgrade: Upgrade) {
    writeBuy(yard, upgrade, readUpgradeStep(yard.farm.world, upgrade));
    stepSeconds(yard.farm, swingSeconds);
}

/** The refusal a purchase of `upgrade` by the character meets now, read
 *  straight from the rule, or null where it buys. */
const tryBuy = (yard: Yard, upgrade: Upgrade) =>
    runAuthoritativeSystemForTest(
        {
            world: yard.farm.world,
            step: (steps = 1) =>
                stepSeconds(yard.farm, steps / readTickRate(yard.farm.world)),
        },
        (step) =>
            buyUpgrade(step, {
                buyer: yard.character,
                upgrade,
                bought: readUpgradeStep(yard.farm.world, upgrade),
            }),
    );

it("prices each upgrade's steps above the last, and gives each a step past its first rule", () => {
    for (const upgrade of Object.values(Upgrade)) {
        const { steps } = upgradeRules[upgrade];
        expect(steps.length, upgrade).toBeGreaterThan(0);
        for (let index = 1; index < steps.length; index++)
            expect(steps[index].coins, upgrade).toBeGreaterThan(
                steps[index - 1].coins,
            );
    }
    const [first, second] = upgradeRules[Upgrade.Larder].steps;
    expect(first.effect.room).toBeGreaterThan(larderRules.room);
    expect(second.effect.room).toBeGreaterThan(first.effect.room);
});

it("raises the street's site a stage at each press that pays one, refuses a short one, and at the last opens its shops and lights the forge", async ({
    scene,
}) => {
    const yard = await openSavedHarbour(scene, null);
    setHour(yard, 10);
    const street = requireStreet(yard);
    expect(isCraftStreetBuilt(yard.farm.world)).toBe(false);
    expect(yard.farm.world.query(ShopTrait)).toHaveLength(0);

    const first = readStageCost(craftStreetRules, 0);
    give(yard, first.items, first.coins - 1);
    await standAt(yard, harbourPlaces.craftGateSide);
    expect(street.get(InteractTrait)?.prompt).toMatch(/^Build the street · /);
    press(yard, street);
    expect(street.get(BuildStageTrait)?.stage).toBe(0);

    give(yard, {}, 1);
    for (let stage = 0; stage < craftStreetRules.buildStages; stage++) {
        if (stage > 0) {
            const share = readStageCost(craftStreetRules, stage);
            give(yard, share.items, share.coins);
        }
        stepSeconds(yard.farm, swingSeconds);
        await standAt(yard, harbourPlaces.craftGateSide);
        press(yard, street);
        expect(street.get(BuildStageTrait)?.stage).toBe(stage + 1);
    }
    await act(async () => undefined);
    expect(isCraftStreetBuilt(yard.farm.world)).toBe(true);
    expect(readCoins(yard)).toBe(0);
    expect(countItem(yard.character, FarmItem.Wood)).toBe(0);
    expect(
        yard.farm.world
            .query(ShopTrait)
            .map((shop) => shop.get(ShopTrait)?.shop ?? "")
            .sort((first, second) => first.localeCompare(second)),
    ).toEqual(Object.values(Shop).sort());
    //  A press at the gate's place once built takes nothing.
    give(yard, first.items, first.coins);
    stepSeconds(yard.farm, swingSeconds);
    press(yard, street);
    expect(readCoins(yard)).toBe(first.coins);
}, 120_000);

it("sells the larder's steps in order at the cooper's counter for their coins, each raising the larder's room, until bought out", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const [first, second] = upgradeRules[Upgrade.Larder].steps;
    give(yard, second.items ?? {}, first.coins + second.coins + 5);
    await standAt(yard, atCounter(Shop.Cooper));

    sendBuy(yard, Upgrade.Larder);
    expect(readUpgradeStep(yard.farm.world, Upgrade.Larder)).toBe(1);
    expect(readCoins(yard)).toBe(second.coins + 5);
    expect(readLarderRules(yard.farm.world)).toMatchObject(first.effect);

    sendBuy(yard, Upgrade.Larder);
    expect(readUpgradeStep(yard.farm.world, Upgrade.Larder)).toBe(2);
    expect(readCoins(yard)).toBe(5);
    expect(countItem(yard.character, FarmItem.IronOre)).toBe(0);
    expect(countItem(yard.character, FarmItem.Coal)).toBe(0);
    expect(readLarderRules(yard.farm.world)).toMatchObject(second.effect);

    expect(tryBuy(yard, Upgrade.Larder)).toBe(PurchaseRefusal.BoughtOut);
    expect(readCoins(yard)).toBe(5);
}, 60_000);

it("sells the cart's steps in order at the cartwright's counter for their coins, each raising the loaves a trip, until bought out", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const { world } = yard.farm;
    const [first, second] = upgradeRules[Upgrade.Cart].steps;
    expect([first.coins, second.coins]).toEqual([600, 1200]);
    give(yard, {}, first.coins + second.coins + 5);
    expect(readCartRoom(world)).toBe(12);

    await standAt(yard, atCounter(Shop.Cartwright));
    sendBuy(yard, Upgrade.Cart);
    expect(readUpgradeStep(world, Upgrade.Cart)).toBe(1);
    expect(readCoins(yard)).toBe(second.coins + 5);
    expect(readCartRoom(world)).toBe(18);

    sendBuy(yard, Upgrade.Cart);
    expect(readUpgradeStep(world, Upgrade.Cart)).toBe(2);
    expect(readCoins(yard)).toBe(5);
    expect(readCartRoom(world)).toBe(24);

    expect(tryBuy(yard, Upgrade.Cart)).toBe(PurchaseRefusal.BoughtOut);
    expect(readCoins(yard)).toBe(5);
}, 60_000);

it("refuses the larder's second step short of iron ore, leaving the coins and every good in the bag, and buys it once the iron is there", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const [first, second] = upgradeRules[Upgrade.Larder].steps;
    const iron = second.items?.[FarmItem.IronOre] ?? 0;
    const coal = second.items?.[FarmItem.Coal] ?? 0;
    expect(iron).toBe(4);
    give(
        yard,
        { [FarmItem.IronOre]: iron - 1, [FarmItem.Coal]: coal },
        first.coins + second.coins,
    );
    await standAt(yard, atCounter(Shop.Cooper));
    sendBuy(yard, Upgrade.Larder);

    expect(tryBuy(yard, Upgrade.Larder)).toBe(PurchaseRefusal.ShortGoods);
    expect(readUpgradeStep(yard.farm.world, Upgrade.Larder)).toBe(1);
    expect(readCoins(yard)).toBe(second.coins);
    expect(countItem(yard.character, FarmItem.IronOre)).toBe(iron - 1);
    expect(countItem(yard.character, FarmItem.Coal)).toBe(coal);

    give(yard, { [FarmItem.IronOre]: 1 }, 0);
    sendBuy(yard, Upgrade.Larder);
    expect(readUpgradeStep(yard.farm.world, Upgrade.Larder)).toBe(2);
    expect(readCoins(yard)).toBe(0);
}, 90_000);

it("buys once for two presses of one card before the first lands, and never a dearer step the card had not shown", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const [first, second] = upgradeRules[Upgrade.Larder].steps;
    give(yard, second.items ?? {}, first.coins + second.coins);
    await standAt(yard, atCounter(Shop.Cooper));

    writeBuy(yard, Upgrade.Larder, 0);
    writeBuy(yard, Upgrade.Larder, 0);
    stepSeconds(yard.farm, swingSeconds);
    expect(readUpgradeStep(yard.farm.world, Upgrade.Larder)).toBe(1);
    expect(readCoins(yard)).toBe(second.coins);

    //  The card now shows the second step, and a press of it buys.
    writeBuy(yard, Upgrade.Larder, 1);
    stepSeconds(yard.farm, swingSeconds);
    expect(readUpgradeStep(yard.farm.world, Upgrade.Larder)).toBe(2);
    expect(readCoins(yard)).toBe(0);
}, 60_000);

it("refuses a purchase before the street stands, out of the keepers' hours, away from the counter, or short of its coins, spending nothing", async ({
    scene,
}) => {
    const shut = await openSavedHarbour(scene, null);
    setHour(shut, 10);
    give(shut, {}, 5000);
    await standAt(shut, atCounter(Shop.Cooper));
    expect(tryBuy(shut, Upgrade.Larder)).toBe(PurchaseRefusal.StreetShut);
    await shut.farm.unmount();

    const yard = await openBuiltStreet(scene);
    const price = upgradeRules[Upgrade.Crates].steps[0].coins;
    give(yard, {}, price - 1);
    await standAt(yard, atCounter(Shop.Cooper));
    expect(tryBuy(yard, Upgrade.Crates)).toBe(PurchaseRefusal.ShortCoins);
    expect(readCoins(yard)).toBe(price - 1);

    give(yard, {}, 1);
    for (const hour of [6, 12.5, 21.5]) {
        setHour(yard, hour);
        expect(tryBuy(yard, Upgrade.Crates), String(hour)).toBe(
            PurchaseRefusal.ShopShut,
        );
    }
    setHour(yard, 13.5);
    //  The tinker sells the sprinklers, at the lane's far end.
    expect(tryBuy(yard, Upgrade.Sprinklers)).toBe(PurchaseRefusal.TooFar);
    await standAt(yard, harbourPlaces.craftGateSide);
    expect(tryBuy(yard, Upgrade.Crates)).toBe(PurchaseRefusal.TooFar);
    expect(readCoins(yard)).toBe(price);
    expect(readUpgradeStep(yard.farm.world, Upgrade.Crates)).toBe(0);

    await standAt(yard, atCounter(Shop.Cooper));
    stepSeconds(yard.farm, swingSeconds);
    expect(tryBuy(yard, Upgrade.Crates)).toBeNull();
    expect(readCoins(yard)).toBe(0);
    expect(findShop(yard.farm.world, Shop.Tinker)).toBeDefined();
}, 120_000);

it("raises every job crate's room by the cooper's crates bought at his counter, and sprinkles the farm and then the village by the tinker's", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const { world } = yard.farm;
    const crates = upgradeRules[Upgrade.Crates].steps;
    const sprinklers = upgradeRules[Upgrade.Sprinklers].steps;
    const goods: Partial<Record<FarmItem, number>> = {};
    for (const { items } of [...crates, ...sprinklers])
        for (const [item, count] of Object.entries(items ?? {}) as [
            FarmItem,
            number,
        ][])
            goods[item] = (goods[item] ?? 0) + count;
    give(
        yard,
        goods,
        [...crates, ...sprinklers].reduce((sum, { coins }) => sum + coins, 0),
    );
    expect(readCrateRules(world, 24)).toBe(24);

    await standAt(yard, atCounter(Shop.Cooper));
    for (const [index, { effect }] of crates.entries()) {
        sendBuy(yard, Upgrade.Crates);
        expect(readUpgradeStep(world, Upgrade.Crates)).toBe(index + 1);
        expect(readCrateRules(world, 24)).toBe(Math.round(24 * effect));
        expect(readCrateRules(world, 30)).toBe(Math.round(30 * effect));
    }

    await standAt(yard, atCounter(Shop.Tinker));
    sendBuy(yard, Upgrade.Sprinklers);
    expect(isSprinkled(world, FarmMap.Farm)).toBe(true);
    expect(isSprinkled(world, FarmMap.Village)).toBe(false);
    sendBuy(yard, Upgrade.Sprinklers);
    expect(isSprinkled(world, FarmMap.Village)).toBe(true);
    expect(readCoins(yard)).toBe(0);
}, 60_000);

it("waters a sprinkled farm's plot as each stage begins, so a can's pour never counts on the same stage, and leaves the village's dry", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, UpgradesTrait, {
        steps: { [Upgrade.Sprinklers]: 1 },
    });
    expect(isSprinkled(world, FarmMap.Farm)).toBe(true);
    expect(isSprinkled(world, FarmMap.Village)).toBe(false);

    await sow(yard);
    stepSeconds(yard.farm, 0.2);
    const sown = yard.plot.get(PlotTrait);
    expect(yard.plot.get(WateredTrait)?.state).toBe(sown?.state);
    const start = sown?.waitStartAtSeconds;
    //  The can's pour on a stage the sprinkler watered takes nothing more.
    stepSeconds(yard.farm, swingSeconds);
    await pressFromPath(yard, yard.plot);
    expect(yard.plot.get(PlotTrait)?.waitStartAtSeconds).toBe(start);
}, 60_000);

it("ripens a sprinkled plot through skipped time as fast as through played time, each stage it enters watered as it begins", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, UpgradesTrait, {
        steps: { [Upgrade.Sprinklers]: 1 },
    });
    await sow(yard);
    stepSeconds(yard.farm, 0.2);
    const { growSeconds } = farmCrops[FarmCrop.Wheat];
    const watered = (seconds: number) => seconds * (1 - wateringRules.share);
    //  What the sown stage has left, then the two it enters, each cut by
    //  the watering its sprinkler gives as it begins.
    const left =
        watered(growSeconds[CropStage.Seeded]) -
        0.2 +
        watered(growSeconds[CropStage.Sprouts]) +
        watered(growSeconds[CropStage.Growing]);
    runAuthoritativeSystemForTest(
        {
            world,
            step: (steps = 1) =>
                stepSeconds(yard.farm, steps / readTickRate(world)),
        },
        (step) =>
            advancePlot(step, step.world, yard.plot, {
                seconds: left - 0.1,
                run: createEmptyNightRun(),
            }),
    );
    expect(yard.plot.get(PlotTrait)?.state).toBe("growing");
    //  Its last watering came as that stage began, not as the run ended.
    const now = readGameSeconds(world);
    const wateredAgo = now - (yard.plot.get(WateredTrait)?.atSeconds ?? now);
    expect(wateredAgo).toBeCloseTo(
        left -
            0.1 -
            watered(growSeconds[CropStage.Seeded]) +
            0.2 -
            watered(growSeconds[CropStage.Sprouts]),
        //  Within half a second: the sowing's own steps run a few ticks
        //  past the 0.2 s asked for.
        0,
    );

    //  A long run ripens it, and leaves its soil dry once the minute
    //  since its last watering has passed.
    runAuthoritativeSystemForTest(
        {
            world,
            step: (steps = 1) =>
                stepSeconds(yard.farm, steps / readTickRate(world)),
        },
        (step) =>
            advancePlot(step, step.world, yard.plot, {
                seconds: wateringRules.drySeconds + 5,
                run: createEmptyNightRun(),
            }),
    );
    expect(yard.plot.get(PlotTrait)?.state).toBe("ripe");
    expect(
        readGameSeconds(world) - (yard.plot.get(WateredTrait)?.atSeconds ?? 0),
    ).toBeGreaterThan(wateringRules.drySeconds);
}, 60_000);

it("at the dawn switch, waters only in the morning's first hour, and as each stage begins at any hour", () => {
    expect(isSprinklingHour(SprinklerTiming.Dawn, 6.5)).toBe(true);
    expect(isSprinklingHour(SprinklerTiming.Dawn, 5.9)).toBe(false);
    expect(isSprinklingHour(SprinklerTiming.Dawn, 12)).toBe(false);
    expect(isSprinklingHour(SprinklerTiming.Dawn, undefined)).toBe(false);
    expect(isSprinklingHour(SprinklerTiming.StageStart, 12)).toBe(true);
    expect(isSprinklingHour(SprinklerTiming.StageStart, undefined)).toBe(true);
});

it("keeps the street's stage and the upgrades bought through a save", async ({
    scene,
}) => {
    const yard = await openBuiltStreet(scene);
    const price = upgradeRules[Upgrade.Larder].steps[0].coins;
    give(yard, {}, price);
    await standAt(yard, atCounter(Shop.Cooper));
    sendBuy(yard, Upgrade.Larder);

    //  The purchase is the player's: the village's larder reads it, and
    //  the street stands built on the way back.
    const village = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    expect(readLarderRules(village.farm.world)).toMatchObject(
        upgradeRules[Upgrade.Larder].steps[0].effect,
    );
    //  A press stores past the old 60 in all and 24 of one good.
    const larder =
        findLarder(village.farm.world) ?? expect.unreachable("no larder");
    give(village, { [FarmItem.Bread]: 30, [FarmItem.Flour]: 35 });
    const [larderX, , larderZ] = villagePlaces.larder;
    await standAt(village, [larderX, 1.5, larderZ + 1.2]);
    press(village, larder);
    stepSeconds(village.farm, swingSeconds);
    expect(larder.get(LarderTrait)?.goods).toEqual({
        [FarmItem.Bread]: 30,
        [FarmItem.Flour]: 35,
    });
    const harbour = await walkRoad(
        scene,
        village,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    expect(isCraftStreetBuilt(harbour.farm.world)).toBe(true);
    expect(readUpgradeStep(harbour.farm.world, Upgrade.Larder)).toBe(1);
    const record = readRecord(yard.session);
    await harbour.farm.unmount();

    const back = await openSavedHarbour(scene, record);
    expect(isCraftStreetBuilt(back.farm.world)).toBe(true);
    expect(readUpgradeStep(back.farm.world, Upgrade.Larder)).toBe(1);
}, 120_000);
