import { expect, describe } from "vitest";
import {
    hasTrait,
    InactiveTrait,
    InteractTrait,
    requireAuthority,
    stepSeconds,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { readVillagerDay } from "../../src/kits/diorama-village";
import {
    CartMiss,
    cartRules,
    findNextTripHours,
    CarterTrait,
    fillFarmCrate,
    readCartHireBlock,
    readCrateBread,
    readLarderGoods,
    type CartRecord,
} from "../../src/farm/cart";
import { jobHours, tobinPlaces } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import { readFarmHours } from "../../src/farm/farmHours";
import { Village } from "../../src/scenes/Village";
import { readFoot } from "../../src/farm/guide";
import { VillageHouse } from "../../src/farm/houses";
import { FarmMap, LeftMapTrait } from "../../src/farm/maps";
import { farmLand } from "../../src/farm/save";
import { Upgrade } from "../../src/farm/upgrades";
import {
    afternoonTrip,
    hireBefore,
    morningTrip,
    openFarmWithBread,
    keepHazelWorking,
    openVillageFed,
    readWorldCart,
    runTo,
} from "./cartYard";
import {
    farmRoadPosition,
    findLandOwner,
    it,
    openSavedFarm,
    openVillage,
    press,
    repairHouse,
    shakeWith,
    standBeside,
    readRecord,
    travel,
    villageRoadPosition,
} from "./farmyard";

//  Tobin's cart runs by the farm's clock on whichever map the player
//  stands: it loads the farm crate's bread at each trip's hour, unloads
//  into the village larder an hour on, one loaf in six his wage, and a
//  trip that cannot run is missed with why.

it("leaves and unloads every trip inside Tobin's hours", () => {
    for (const hour of cartRules.tripHours) {
        const unload = hour + cartRules.roadHours;
        const isMorning = hour >= jobHours.start && unload <= jobHours.noon;
        const isAfternoon =
            hour >= jobHours.afterNoon && unload <= jobHours.end;
        expect(isMorning || isAfternoon).toBe(true);
        expect(hour - cartRules.waitHours).toBeGreaterThanOrEqual(
            hour >= jobHours.afterNoon ? jobHours.afterNoon : jobHours.start,
        );
    }
});

describe("the hire", () => {
    it("says why Tobin takes no job before his house stands and Hazel holds hers, and shakes on it once she does", async ({
        scene,
    }) => {
        const yard = await openVillage(scene);
        expect(readCartHireBlock(yard.farm.world)).toBe(
            "The cart needs a driver. Repair the house by the road in the village.",
        );
        await repairHouse(yard, VillageHouse.CartDriver);
        const { world } = yard.farm;
        runTo(yard, 10);
        const tobin = world
            .query(CarterTrait)
            .find((npc) => !hasTrait(npc, InactiveTrait));
        if (!tobin) throw new Error("no Tobin in play on the village");
        const away = readFoot(yard.character);
        if (!away) throw new Error("no character");

        expect(readCartHireBlock(world)).toBe(
            "The cart needs Hazel's bread. Hire Hazel.",
        );
        await shakeWith(yard, tobin, away);
        expect(readWorldCart(world).isHired).toBe(false);

        keepHazelWorking(yard);
        await shakeWith(yard, tobin, away);

        expect(readWorldCart(world)).toMatchObject({
            isHired: true,
            nextTripAtHours: findNextTripHours(readFarmHours(world)),
        });
        expect(tobin.has(InteractTrait)).toBe(false);
        //  No press after the hire ends the job, however it is spaced.
        for (const wait of [0.1, 0.5, 5]) {
            await standBeside(yard, tobin);
            press(yard, tobin);
            stepSeconds(yard.farm, wait);
            expect(readWorldCart(world).isHired).toBe(true);
            expect(tobin.has(InteractTrait)).toBe(false);
        }
    }, 90_000);
});

/** The village's Tobin, in play or gone by the road. */
const findVillageTobin = (yard: Awaited<ReturnType<typeof openVillageFed>>) => {
    const tobin = yard.farm.world.query(CarterTrait)[0];
    if (!tobin) throw new Error("no Tobin on the village");
    return tobin;
};

describe("a missed trip", () => {
    it("keeps Tobin at the farm's post through the trip's hours, and takes him to the larder again once a trip loads", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 0);
        await repairHouse(village, VillageHouse.CartDriver);

        runTo(village, morningTrip + cartRules.roadHours);

        expect(readWorldCart(village.farm.world).missed?.reason).toBe(
            CartMiss.CrateEmpty,
        );
        expect(readVillagerDay(findVillageTobin(village))).toMatchObject({
            place: tobinPlaces.farm.name,
            scene: FarmMap.Farm,
        });

        const { world } = village.farm;
        fillFarmCrate(requireAuthority(world), world, 6);
        //  Half an hour on, past the kit's spread of his stop's start.
        runTo(village, afternoonTrip + 0.5);

        expect(readWorldCart(village.farm.world).missed).toBeNull();
        expect(readVillagerDay(findVillageTobin(village))).toMatchObject({
            place: tobinPlaces.larder.name,
            scene: FarmMap.Village,
        });
    }, 90_000);

    it("stands Tobin at the farm's post from the first step after a load on the village", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 0);
        await repairHouse(village, VillageHouse.CartDriver);
        runTo(village, morningTrip + 0.5);
        const record = readRecord(village.session);
        await village.farm.unmount();

        const loaded = await openSavedFarm(scene, record, Village);
        const tobin = findVillageTobin(loaded);

        expect(readWorldCart(loaded.farm.world).missed?.reason).toBe(
            CartMiss.CrateEmpty,
        );
        //  Placed at the farm's post as he mounts, so out of play on the
        //  village, never walking off from the larder.
        expect(readVillagerDay(tobin)).toMatchObject({
            place: tobinPlaces.farm.name,
            isAtScheduledStop: true,
        });
        expect(hasTrait(tobin, InactiveTrait)).toBe(true);
    }, 90_000);

    it("stands Tobin at the farm's post as the farm mounts", async ({
        scene,
    }) => {
        const fed = await openFarmWithBread(scene, 0);
        const village = await travel(scene, fed, farmRoadPosition);
        hireBefore(village, morningTrip - 1);
        await repairHouse(village, VillageHouse.CartDriver);
        runTo(village, morningTrip + 0.5);
        expect(readWorldCart(village.farm.world).missed?.reason).toBe(
            CartMiss.CrateEmpty,
        );

        const farm = await travel(scene, village, villageRoadPosition);
        const tobin = farm.farm.world
            .query(CarterTrait)
            .find((npc) => !hasTrait(npc, LeftMapTrait));
        if (!tobin) throw new Error("no Tobin on the farm");

        expect(hasTrait(tobin, InactiveTrait)).toBe(false);
        expect(readVillagerDay(tobin)).toMatchObject({
            place: tobinPlaces.farm.name,
            isAtScheduledStop: true,
        });
    }, 120_000);
});

describe("a reload mid-trip", () => {
    it("unloads at the larder on schedule after a load on the village", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 24);
        runTo(village, morningTrip + 0.05);
        const record = readRecord(village.session);
        await village.farm.unmount();

        //  A load returns the player to the village, where it was read.
        const loaded = await openSavedFarm(scene, record, Village);
        expect(readWorldCart(loaded.farm.world)).toMatchObject({
            load: cartRules.room,
        });
        runTo(loaded, morningTrip + cartRules.roadHours + 0.05);

        expect(readWorldCart(loaded.farm.world)).toMatchObject({
            load: 0,
            delivered: 10,
        });
        expect(readLarderGoods(loaded.farm.world)[FarmItem.Bread]).toBe(10);
    }, 90_000);

    it("keeps the crate's loaves taken after a load on the farm", async ({
        scene,
    }) => {
        const farm = await openFarmWithBread(scene, 24);
        const village = await travel(scene, farm, farmRoadPosition);
        const back = await travel(scene, village, villageRoadPosition);
        hireBefore(back, morningTrip - 1);
        runTo(back, morningTrip + 0.05);
        const record = readRecord(farm.session);
        await back.farm.unmount();

        const loaded = await openSavedFarm(scene, record);

        expect(readCrateBread(loaded.farm.world)).toBe(24 - cartRules.room);
        expect(readWorldCart(loaded.farm.world)).toMatchObject({
            load: cartRules.room,
        });
        runTo(loaded, morningTrip + cartRules.roadHours + 0.05);
        expect(readLarderGoods(loaded.farm.world)[FarmItem.Bread]).toBe(10);
    }, 120_000);
});

it("refuses a saved cart whose load is all wage, whose empty cart is on the road, or whose seen loaves pass those delivered", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const record = readRecord(first.session);
    await first.farm.unmount();
    const owner = findLandOwner(record);
    if (!owner) throw new Error("the record keeps no land");
    const land = z.parse(farmLand.schema, owner.state);
    const isKept = (cart: Partial<CartRecord>) =>
        z.safeParse(farmLand.schema, {
            ...land,
            cart: { ...land.cart, ...cart },
        }).success;

    expect(isKept({ load: 2, wageDue: 1, loadedAtHours: 9 })).toBe(true);
    expect(isKept({ load: 1, wageDue: 2 })).toBe(false);
    //  Every load holds bread beside his wage, and a load on the road
    //  holds loaves.
    expect(isKept({ load: 2, wageDue: 2 })).toBe(false);
    expect(isKept({ load: 0, loadedAtHours: 9 })).toBe(false);
    expect(isKept({ delivered: 1, seenDelivered: 2 })).toBe(false);
}, 60_000);

it("keeps a saved cart loaded to the room of the cart bought, and refuses a load past it", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const record = readRecord(first.session);
    await first.farm.unmount();
    const owner = findLandOwner(record);
    if (!owner) throw new Error("the record keeps no land");
    const land = z.parse(farmLand.schema, owner.state);
    /** Whether a land with `load` loaves on the cart, `cartSteps` of the
     *  cartwright's bought, parses. */
    const isKept = (load: number, cartSteps: number) =>
        z.safeParse(farmLand.schema, {
            ...land,
            upgrades: { ...land.upgrades, [Upgrade.Cart]: cartSteps },
            cart: { ...land.cart, load, wageDue: 1, loadedAtHours: 9 },
        }).success;

    expect(isKept(12, 0)).toBe(true);
    expect(isKept(13, 0)).toBe(false);
    expect(isKept(24, 0)).toBe(false);
    expect(isKept(18, 1)).toBe(true);
    expect(isKept(19, 1)).toBe(false);
    expect(isKept(24, 2)).toBe(true);
    expect(isKept(25, 2)).toBe(false);
}, 60_000);
