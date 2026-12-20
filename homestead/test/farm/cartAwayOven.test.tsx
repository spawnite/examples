// @vitest-environment node
import { describe, expect } from "vitest";
import { stepSeconds } from "@spawnite/engine/core";
import { cartRules } from "../../src/farm/cart";
import { jobRules } from "../../src/farm/farmJob";
import { mill } from "../../src/farm/workshops";
import { farmRoadPosition, it, travel } from "./farmyard";
import { countBakedAndOven, setOven, standHandAt } from "./farmJobYard";
import {
    afternoonTrip,
    hireTobin,
    openHiredFarm,
    passTo,
    past,
    readCart,
    readHoursSeconds,
} from "./cartYard";
import {
    bakeLoaves,
    comeHome,
    openBaking,
    openFullCrate,
    openOnOrder,
    openReadyOvenAtMill,
    openRoomForOven,
    openShortCrate,
    readKeptBread,
    readKeptCrate,
    settleFarmNow,
    shortRoom,
} from "./cartAwayYard";

describe("the first trip after a leaving with Hazel's oven under way", () => {
    it("loads none of a ready oven for a trip sooner than Hazel could walk to it from the mill", async ({
        scene,
    }) => {
        const stayed = await openReadyOvenAtMill(scene);
        hireTobin(stayed);
        stepSeconds(stayed.farm, 8 + readHoursSeconds(stayed, past));
        const waited = readCart(stayed).load;
        await stayed.farm.unmount();

        const farm = await openReadyOvenAtMill(scene);
        const village = await travel(scene, farm, farmRoadPosition);
        hireTobin(village);
        passTo(village, afternoonTrip + past);

        expect(readCart(village).load).toBeLessThanOrEqual(waited);
    }, 180_000);

    it("leaves Hazel's ready oven whole for a return before it lands, so the walk home pays her wage once", async ({
        scene,
    }) => {
        const farm = await openHiredFarm(scene);
        setOven(farm, { state: "ready" });
        standHandAt(farm, mill.name);
        const village = await travel(scene, farm, farmRoadPosition);
        settleFarmNow(village);
        const home = await comeHome(scene, village);

        expect(countBakedAndOven(home)).toBe(bakeLoaves);
    }, 180_000);

    it("loads the afternoon's trip from a bake a second from done at a leaving at 13:00", async ({
        scene,
    }) => {
        const farm = await openBaking(scene);
        const village = await travel(scene, farm, farmRoadPosition);
        hireTobin(village);
        passTo(village, afternoonTrip + past);

        expect(readCart(village).load).toBe(bakeLoaves);
    }, 180_000);

    it("stacks the oven's loaves in a crate with room for them alone, her bag full of flour", async ({
        scene,
    }) => {
        const farm = await openRoomForOven(scene);
        const village = await travel(scene, farm, farmRoadPosition);
        hireTobin(village);
        passTo(village, afternoonTrip + past);

        expect(readKeptCrate(village) + readCart(village).load).toBe(
            jobRules.crateLoaves,
        );
    }, 180_000);

    it("loads none of a bake a second from done for a trip sooner than Hazel's order at the mill and her walk back let her collect it", async ({
        scene,
    }) => {
        const stayed = await openOnOrder(scene);
        hireTobin(stayed);
        stepSeconds(stayed.farm, 8 + readHoursSeconds(stayed, past));
        const waited = readCart(stayed).load;
        await stayed.farm.unmount();

        const farm = await openOnOrder(scene);
        const village = await travel(scene, farm, farmRoadPosition);
        hireTobin(village);
        passTo(village, afternoonTrip + past);

        expect(readCart(village).load).toBeLessThanOrEqual(waited);
    }, 180_000);

    it("stacks what fits of the oven's loaves in a crate short of room and carries the rest", async ({
        scene,
    }) => {
        const farm = await openShortCrate(scene);
        const village = await travel(scene, farm, farmRoadPosition);
        hireTobin(village);
        passTo(village, afternoonTrip + past);

        expect(
            readKeptCrate(village) +
                readKeptBread(village) +
                readCart(village).load,
        ).toBe(jobRules.crateLoaves - shortRoom + bakeLoaves);
    }, 180_000);

    it("lands a ready oven a full crate held only after Hazel's collection, past the trip that freed room and a settle on its tick", async ({
        scene,
    }) => {
        const farm = await openFullCrate(scene);
        const village = await travel(scene, farm, farmRoadPosition);
        hireTobin(village);
        passTo(village, afternoonTrip + past);
        const carted = readCart(village).load;
        settleFarmNow(village);
        const atTrip = readKeptCrate(village);
        passTo(village, afternoonTrip + 0.5);
        settleFarmNow(village);
        const away = readKeptCrate(village) + readKeptBread(village) + carted;

        expect(carted).toBe(cartRules.room);
        expect(atTrip).toBe(jobRules.crateLoaves - cartRules.room);
        expect(away).toBe(jobRules.crateLoaves + bakeLoaves);
    }, 180_000);
});
