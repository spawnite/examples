import { expect, describe } from "vitest";
import {
    hasTrait,
    InactiveTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    CartMiss,
    cartMissLines,
    cartRules,
    CarterTrait,
    readCrateBread,
    readLarderGoods,
} from "../../src/farm/cart";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { readCartWhere } from "../../src/farm/Carter";
import { VillagerTrait } from "../../src/kits/diorama-village/townsfolk";
import { FarmItem } from "../../src/farm/items";
import { JobCrateTrait, readWage, VillagerJob } from "../../src/farm/jobs";
import { LarderTrait, larderRules } from "../../src/farm/larder";
import { readFarmHours } from "../../src/farm/farmHours";
import { DayTallyTrait } from "../../src/farm/tally";
import { Village } from "../../src/scenes/Village";
import { VillageHouse } from "../../src/farm/houses";
import {
    afternoonTrip,
    hireBefore,
    morningTrip,
    openFarmWithBread,
    openVillageFed,
    readWorldCart,
    runTo,
    setCart,
} from "./cartYard";
import {
    farmRoadPosition,
    findJobCrate,
    it,
    openSavedFarm,
    press,
    readPosition,
    repairHouse,
    readRecord,
    standAt,
    travel,
    villageRoadPosition,
} from "./farmyard";

//  Tobin's cart runs by the farm's clock on whichever map the player
//  stands: it loads the farm crate's bread at each trip's hour, unloads
//  into the village larder an hour on, one loaf in six his wage, and a
//  trip that cannot run is missed with why.

describe("a trip", () => {
    it("loads the kept crate's bread at the morning's hour and unloads it into the larder an hour on, his wage kept", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 24);
        const { world } = village.farm;

        runTo(village, morningTrip + 0.05);

        expect(readWorldCart(world)).toMatchObject({
            load: cartRules.room,
            missed: null,
        });
        expect(readCrateBread(world)).toBe(24 - cartRules.room);

        runTo(village, morningTrip + cartRules.roadHours + 0.05);

        //  One loaf in six of the twelve is Tobin's.
        expect(readWorldCart(world)).toMatchObject({ load: 0, delivered: 10 });
        expect(readLarderGoods(world)[FarmItem.Bread]).toBe(10);
        expect(world.get(DayTallyTrait)?.carted).toEqual({
            [FarmItem.Bread]: 10,
        });
        //  Watched on the village, the bread is no news on its card.
        expect(world.get(ArrivalReportTrait)?.run.carted ?? {}).toEqual({});
    }, 60_000);

    it("loads the farm's own crate and fills the village's kept larder while the player stands on the farm", async ({
        scene,
    }) => {
        const farm = await openFarmWithBread(scene, 24);
        const village = await travel(scene, farm, farmRoadPosition);
        const back = await travel(scene, village, villageRoadPosition);
        hireBefore(back, morningTrip - 1);
        const { world } = back.farm;

        runTo(back, morningTrip + 0.05);
        expect(
            findJobCrate(back, VillagerJob.Farm).get(JobCrateTrait)?.goods,
        ).toEqual({ [FarmItem.Bread]: 24 - cartRules.room });
        runTo(back, morningTrip + cartRules.roadHours + 0.05);

        expect(readLarderGoods(world)[FarmItem.Bread]).toBe(10);

        //  Back on the village, its card counts the bread carted while
        //  the player was away, once.
        const again = await travel(scene, back, farmRoadPosition);
        stepSeconds(again.farm, 1);
        const cardBread = () =>
            again.farm.world.get(ArrivalReportTrait)?.run.carted;
        expect(cardBread()).toEqual({ [FarmItem.Bread]: 10 });
        stepSeconds(again.farm, 1);
        expect(cardBread()).toEqual({ [FarmItem.Bread]: 10 });
    }, 120_000);

    it("loads what a press on the crate on the trip's own step left in it", async ({
        scene,
    }) => {
        const farm = await openFarmWithBread(scene, cartRules.room);
        const crate = findJobCrate(farm, VillagerJob.Farm);
        const { x, y, z } = readPosition(crate);
        await standAt(farm, [x, y + 0.5, z + 1]);
        setCart(farm.farm.world, {
            isHired: true,
            nextTripAtHours: readFarmHours(farm.farm.world),
        });
        press(farm, crate);

        expect(countItem(farm.character, FarmItem.Bread)).toBe(cartRules.room);
        expect(readWorldCart(farm.farm.world)).toMatchObject({
            load: 0,
            missed: { reason: CartMiss.CrateEmpty },
        });
    }, 60_000);

    it("misses the trip with an empty crate, and says so", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 0);

        runTo(village, morningTrip + 0.05);

        expect(readWorldCart(village.farm.world)).toMatchObject({
            load: 0,
            missed: { reason: CartMiss.CrateEmpty },
        });
    }, 60_000);

    it("misses the trip with the larder's bread full, and runs the next once it has room", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 24);
        const { world } = village.farm;
        const [larder] = world.query(LarderTrait);
        setTrait(requireAuthority(world), larder, LarderTrait, {
            goods: { [FarmItem.Bread]: larderRules.goodRoom },
        });

        runTo(village, morningTrip + 0.05);
        expect(readWorldCart(world)).toMatchObject({
            load: 0,
            missed: { reason: CartMiss.LarderFull },
        });
        expect(readCrateBread(world)).toBe(24);

        setTrait(requireAuthority(world), larder, LarderTrait, {
            goods: { [FarmItem.Bread]: larderRules.goodRoom - 5 },
        });
        runTo(village, afternoonTrip + 0.05);

        //  Only the five loaves the larder has room for go on the cart.
        expect(readWorldCart(world)).toMatchObject({ load: 5, missed: null });
    }, 60_000);

    it("keeps the loaves the larder has no room for on the cart, his wage only on what went in, and misses the next trip while it stays full", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 24);
        const { world } = village.farm;
        const [larder] = world.query(LarderTrait);
        const fillLarder = (bread: number) =>
            setTrait(requireAuthority(world), larder, LarderTrait, {
                goods: { [FarmItem.Bread]: bread },
            });

        runTo(village, morningTrip + 0.05);
        fillLarder(larderRules.goodRoom);
        runTo(village, morningTrip + cartRules.roadHours + 0.05);
        //  No room: nothing goes in, no wage is taken, and the post
        //  says why.
        expect(readWorldCart(world)).toMatchObject({
            load: cartRules.room,
            wageDue: readWage(cartRules.room),
            delivered: 0,
            missed: { reason: CartMiss.LarderFull },
        });

        runTo(village, afternoonTrip + 0.05);
        expect(readWorldCart(world)).toMatchObject({
            load: cartRules.room,
            missed: { reason: CartMiss.LarderFull },
        });
    }, 60_000);

    it("unloads only what the larder has room for, his wage on what went in", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 24);
        const { world } = village.farm;
        const [larder] = world.query(LarderTrait);

        runTo(village, morningTrip + 0.05);
        setTrait(requireAuthority(world), larder, LarderTrait, {
            goods: { [FarmItem.Bread]: larderRules.goodRoom - 5 },
        });
        runTo(village, morningTrip + cartRules.roadHours + 0.05);

        //  Five go in and one loaf is his; six stay, one loaf of his
        //  wage still due on them.
        expect(readWorldCart(world)).toMatchObject({
            load: cartRules.room - 6,
            wageDue: 1,
            delivered: 5,
        });
    }, 60_000);

    it("pays the wage still due on a load once its last loaves go in, across a save", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 6);
        const { world } = village.farm;
        const [larder] = world.query(LarderTrait);

        runTo(village, morningTrip + 0.05);
        expect(readWorldCart(world)).toMatchObject({ load: 6, wageDue: 1 });
        setTrait(requireAuthority(world), larder, LarderTrait, {
            goods: { [FarmItem.Bread]: larderRules.goodRoom - 1 },
        });
        runTo(village, morningTrip + cartRules.roadHours + 0.05);
        //  One goes in; five stay, the loaf of his wage still due on them.
        expect(readWorldCart(world)).toMatchObject({
            load: 5,
            wageDue: 1,
            delivered: 1,
        });
        const record = readRecord(village.session);
        await village.farm.unmount();

        const loaded = await openSavedFarm(scene, record, Village);
        const [kept] = loaded.farm.world.query(LarderTrait);
        setTrait(requireAuthority(loaded.farm.world), kept, LarderTrait, {
            goods: {},
        });
        runTo(loaded, afternoonTrip + cartRules.roadHours + 0.05);

        //  Four go in and the fifth is his: one in six of the six loaded,
        //  as one unload would have paid.
        expect(readWorldCart(loaded.farm.world)).toMatchObject({
            load: 0,
            wageDue: 0,
            delivered: 5,
        });
    }, 90_000);

    it("misses the second trip with no bread once the kept crate is empty", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, cartRules.room);
        const { world } = village.farm;

        runTo(village, morningTrip + 0.05);
        expect(readWorldCart(world)).toMatchObject({ load: cartRules.room });
        runTo(village, afternoonTrip + 0.05);

        const { missed } = readWorldCart(world);
        expect(missed?.reason).toBe(CartMiss.CrateEmpty);
        expect(missed && cartMissLines[missed.reason]).toBe("No bread");
    }, 60_000);

    it("counts the bread carted while the player was away on the village's card when an unload falls on the arrival's tick", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 24);
        const { world } = village.farm;
        runTo(village, morningTrip + 0.05);
        //  The tick the player arrives: ten loaves went in unseen, and
        //  this load's unload is due.
        setCart(world, { delivered: 10, seenDelivered: 0 });

        runTo(village, morningTrip + cartRules.roadHours + 0.05);

        expect(world.get(ArrivalReportTrait)?.run.carted).toEqual({
            [FarmItem.Bread]: 10,
        });
        expect(readWorldCart(world)).toMatchObject({
            delivered: 20,
            seenDelivered: 20,
        });
    }, 60_000);

    it("says the loaded cart is at the larder once Tobin stands there before the unload", async ({
        scene,
    }) => {
        const village = await openVillageFed(scene, 24);
        await repairHouse(village, VillageHouse.CartDriver);
        const { world } = village.farm;
        runTo(village, morningTrip + 0.5);
        const tobin = world
            .query(CarterTrait, VillagerTrait)
            .find((npc) => !hasTrait(npc, InactiveTrait));
        if (!tobin) throw new Error("no Tobin in play on the village");

        setTrait(requireAuthority(world), tobin, VillagerTrait, {
            isAtScheduledStop: false,
        });
        expect(readCartWhere(world, readWorldCart(world))).toBe(
            "On the road to the larder",
        );
        setTrait(requireAuthority(world), tobin, VillagerTrait, {
            isAtScheduledStop: true,
        });
        expect(readCartWhere(world, readWorldCart(world))).toBe(
            "At the larder",
        );
    }, 90_000);

    it("keeps the loaded cart on the road on the farm's post once Tobin has gone out by the road", async ({
        scene,
    }) => {
        //  Left from a farm that stood, so the walk back finds it whole.
        const fed = await openFarmWithBread(scene, 24);
        const village = await travel(scene, fed, farmRoadPosition);
        hireBefore(village, morningTrip - 1);
        await repairHouse(village, VillageHouse.CartDriver);
        const farm = await travel(scene, village, villageRoadPosition);
        const { world } = farm.farm;
        runTo(farm, morningTrip + 0.05);
        const tobin = world
            .query(CarterTrait, VillagerTrait)
            .find((npc) => !hasTrait(npc, InactiveTrait));
        if (!tobin) throw new Error("no Tobin in play on the farm");

        //  Out by the road, the farm's Tobin stands at the larder's stop
        //  as the farm maps it, out of play.
        stepUntil(farm.farm, () => hasTrait(tobin, InactiveTrait), {
            maxSeconds: 40,
        });

        expect(readWorldCart(world).loadedAtHours).not.toBeNull();
        expect(readCartWhere(world, readWorldCart(world))).toBe(
            "On the road to the larder",
        );
    }, 120_000);

    it("leaves no trip while Tobin holds no job", async ({ scene }) => {
        const village = await openVillageFed(scene, 24);
        setCart(village.farm.world, { isHired: false });

        runTo(village, afternoonTrip + 0.05);

        expect(readWorldCart(village.farm.world)).toMatchObject({
            load: 0,
            missed: null,
        });
        expect(readCrateBread(village.farm.world)).toBe(24);
    }, 60_000);
});
