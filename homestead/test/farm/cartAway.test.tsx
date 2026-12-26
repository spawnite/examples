// @vitest-environment node
import { describe, expect } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
} from "@spawnite/engine/core";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { cartRules, CartTrait, readCrateBread } from "../../src/farm/cart";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { FarmCrop } from "../../src/farm/crops";
import { farmPlaces, jobHours } from "../../src/farm/days";
import { jobRules } from "../../src/farm/farmJob";
import {
    JobHeldTrait,
    measureWalkSeconds,
    VillagerJob,
    villagerWalkSpeed,
} from "../../src/farm/jobs";
import { LarderTrait } from "../../src/farm/larder";
import { PlotTrait } from "../../src/farm/plot";
import { bakery } from "../../src/farm/workshops";
import {
    farmRoadPosition,
    findWorkshop,
    harvestCount,
    it,
    meadowPosition,
    travel,
    writePatchOpen,
} from "./farmyard";
import { readLoaves } from "./farmJobYard";
import {
    afternoonTrip,
    hazelsBatch,
    hireTobin,
    leaveHiredFarm,
    morningTrip,
    openHiredFarm,
    passTo,
    past,
    readCart,
    sendTrip,
    type Yard,
} from "./cartYard";
import {
    comeHome,
    firstTrip,
    homeBy,
    loadTrip,
    readCardLoaves,
    secondTrip,
} from "./cartAwayYard";
import { setTrait } from "../writes";

//  Hazel's job runs on for the cart while the player stands off the farm:
//  each trip loads what she baked by its hour, and the time away never
//  earns more than waiting.

/** The game hours Hazel walks from the market to her fields at 13:00,
 *  before her afternoon's first bake. */
const walkFromMarketHours =
    (measureWalkSeconds({
        speed: villagerWalkSpeed,
        from: farmPlaces.hazelMarket.at,
        to: farmPlaces.fields.at,
    }) *
        24) /
    farmDaySeconds;

/** The loaves of one round of her plots with the meadow open, her wage
 *  kept, in bakes of 7, 7 and 1. */
const meadowRound = 15;

/** The loaves of that round's last bake. */
const meadowLastBake = 1;

describe("the cart's trips while the player stays on the village", () => {
    it("leave loaded twice a day for two days, from a crate left empty", async ({
        scene,
    }) => {
        const village = await leaveHiredFarm(scene, { isCarted: false });
        const { world } = village.farm;
        passTo(village, morningTrip + 1);
        hireTobin(village);
        for (let day = 0; day < 2; day += 1)
            for (const hour of [afternoonTrip, morningTrip]) {
                expect(loadTrip(village, hour)).toBeGreaterThan(0);
                passTo(village, hour + cartRules.roadHours + past);
                expect(readCart(village)).toMatchObject({
                    load: 0,
                    missed: null,
                });
                //  Elsie's larder empties between trips.
                const [larder] = world.query(LarderTrait);
                setTrait(requireAuthority(world), larder, LarderTrait, {
                    goods: {},
                });
            }
        expect(readCart(village).delivered).toBeGreaterThan(0);
    }, 120_000);

    it("take no more than Hazel bakes inside her hours: none of the night's", async ({
        scene,
    }) => {
        const village = await leaveHiredFarm(scene);
        const { world } = village.farm;
        sendTrip(village, jobHours.end + 1);
        const evening = readCrateBread(world);
        setTrait(requireAuthority(world), world, CartTrait, {
            load: 0,
            wageDue: 0,
            loadedAtHours: null,
        });
        sendTrip(village, jobHours.start - 1);

        expect(evening).toBeGreaterThan(0);
        expect(readCrateBread(world) + readCart(village).load).toBe(evening);
    }, 120_000);
});

describe("the arrival after the cart's trips", () => {
    /** Hires Tobin and sends the first trip. */
    function sendFirstTrip(yard: Yard) {
        hireTobin(yard);
        return sendTrip(yard, firstTrip);
    }

    it("stacks what the trips took and the crate holds in all as one run through the same time would, and its card says so", async ({
        scene,
    }) => {
        const uncarted = await leaveHiredFarm(scene, { isCarted: false });
        passTo(uncarted, homeBy);
        const alone = await comeHome(scene, uncarted);
        const whole = readLoaves(alone);
        expect(readCardLoaves(alone)).toBe(whole);
        await alone.farm.unmount();

        const village = await leaveHiredFarm(scene);
        const carted =
            sendTrip(village, firstTrip) + sendTrip(village, secondTrip);
        passTo(village, homeBy);
        const home = await comeHome(scene, village);

        expect(whole).toBeLessThan(jobRules.crateLoaves);
        expect(carted).toBeGreaterThan(0);
        expect(readLoaves(home) + carted).toBe(whole);
        expect(readCardLoaves(home)).toBe(whole);
    }, 180_000);

    it("stacks the rest of a round whose first bakes a trip met, and no bake twice, with the meadow open", async ({
        scene,
    }) => {
        /** The loaves the crate and a trip hold once home, past the round's
         *  third bake and the next round's first, the trip sent at
         *  `tripHour` where it is given. */
        async function spendAway(tripHour?: number) {
            const farm = await openHiredFarm(scene);
            await writePatchOpen(farm, meadowPosition);
            const village = await travel(scene, farm, farmRoadPosition);
            if (tripHour !== undefined) hireTobin(village);
            const carted =
                tripHour === undefined ? 0 : sendTrip(village, tripHour);
            passTo(village, 14.8);
            const home = await comeHome(scene, village);
            const loaves = readLoaves(home);
            const stacked = readCardLoaves(home);
            await home.farm.unmount();
            return { carted, loaves, stacked };
        }

        //  The next round's first bake is in the crate by 14:48 too.
        const whole = await spendAway();
        expect(whole.loaves).toBe(meadowRound + hazelsBatch);

        //  Her first bake is in the crate by about 9:05, her second by about
        //  10:45 and her third by about 11:45, so a trip at 10:00 meets the
        //  first alone, and one at 11:15 the first two.
        for (const [tripHour, carted] of [
            [10, hazelsBatch],
            [11.25, cartRules.room],
        ] as const) {
            const split = await spendAway(tripHour);
            expect(split.carted).toBe(carted);
            expect(split.loaves + split.carted).toBe(whole.loaves);
            expect(split.stacked).toBe(whole.stacked);
        }
    }, 180_000);

    it("starts a whole round again where a bake filled the crate mid-round, and counts no bake it had no room for", async ({
        scene,
    }) => {
        const held = jobRules.crateLoaves - hazelsBatch;
        const farm = await openHiredFarm(scene, held);
        await writePatchOpen(farm, meadowPosition);
        const village = await travel(scene, farm, farmRoadPosition);
        passTo(village, 13.2);
        hireTobin(village);
        //  The round's first bake fills the crate by the trip, its second
        //  finds no room.
        expect(sendTrip(village, 13.3 + walkFromMarketHours)).toBe(
            cartRules.room,
        );
        expect(readCrateBread(village.farm.world)).toBe(
            jobRules.crateLoaves - cartRules.room,
        );

        //  The afternoon's trip takes the rest, and a whole round runs
        //  after the trip that freed room. Its last bake goes in once she
        //  has collected the second, so the return finds it still in her
        //  oven.
        passTo(village, 18.4);
        const home = await comeHome(scene, village);
        const oven = findWorkshop(home, bakery.name).get(WorkshopTrait);
        expect(oven?.state).toBe("working");
        expect(oven?.units).toBe(meadowLastBake);
        expect(readLoaves(home)).toBe(meadowRound - meadowLastBake);
        expect(readCardLoaves(home)).toBe(
            hazelsBatch + meadowRound - meadowLastBake,
        );
    }, 180_000);

    it("starts Hazel again from the trip that frees a full crate, and not before it", async ({
        scene,
    }) => {
        const atOnce = await leaveHiredFarm(scene, {
            loaves: jobRules.crateLoaves,
            isCarted: false,
        });
        passTo(atOnce, firstTrip - 0.1);
        expect(sendFirstTrip(atOnce)).toBe(cartRules.room);
        const soon = await comeHome(scene, atOnce);
        expect(readLoaves(soon)).toBe(jobRules.crateLoaves - cartRules.room);
        await soon.farm.unmount();

        const village = await leaveHiredFarm(scene, {
            loaves: jobRules.crateLoaves,
            isCarted: false,
        });
        passTo(village, firstTrip - 0.1);
        sendFirstTrip(village);
        passTo(village, afternoonTrip - 0.5);
        const home = await comeHome(scene, village);

        expect(readLoaves(home)).toBeGreaterThan(
            jobRules.crateLoaves - cartRules.room,
        );
        expect(readLoaves(home)).toBeLessThanOrEqual(jobRules.crateLoaves);
    }, 180_000);
});

it("cuts a sown plot of Hazel's to stubble where the player comes home between the bakes of a round a trip met", async ({
    scene,
}) => {
    const farm = await openHiredFarm(scene);
    await writePatchOpen(farm, meadowPosition);
    const { world } = farm.farm;
    const authority = requireAuthority(world);
    setTrait(authority, farm.plot, PlotTrait, {
        state: "seeded",
        planted: harvestCount,
        crop: FarmCrop.Wheat,
        waitStartAtSeconds: readGameSeconds(world),
        waitHeldAtSeconds: null,
    });
    addOrSetTrait(authority, farm.plot, JobHeldTrait, {
        job: VillagerJob.Farm,
    });
    const village = await travel(scene, farm, farmRoadPosition);
    hireTobin(village);
    //  The trip loads the round's first bakes, and the player is home
    //  before its last.
    const carted = sendTrip(village, 10);
    const home = await comeHome(scene, village);

    expect(carted).toBeGreaterThan(0);
    expect(carted + readLoaves(home)).toBeLessThan(meadowRound);
    expect(home.plot.get(PlotTrait)?.state).toBe("stubble");
}, 180_000);
