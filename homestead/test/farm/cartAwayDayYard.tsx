import { expect } from "vitest";
import {
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import type { Scene } from "@spawnite/engine/testing";
import { cartRules, readLarderGoods } from "../../src/farm/cart";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import { JobCrateTrait, readWage } from "../../src/farm/jobs";
import {
    farmRoadPosition,
    holdToWait,
    meadowPosition,
    travel,
    villageRoadPosition,
    writePatchOpen,
    type AwayRow,
} from "./farmyard";
import { readKeptCrate, settleFarmNow } from "./cartAwayYard";
import { findCrate, readLoaves } from "./farmJobYard";
import {
    afternoonTrip,
    hazelsBatch,
    hireTobin,
    morningTrip,
    openHiredFarm,
    passTo,
    past,
    readHoursSeconds,
    type Yard,
} from "./cartYard";

/** The most the larder may hold past the time away: one of her bakes, less
 *  her wage. */
const bakeLeft = hazelsBatch - readWage(hazelsBatch);

//  A day of the cart's trips off the farm, held to the same day waited,
//  shared by the extended files of one plot and of the meadow open.

/** The farm as Hazel's day starts, she and Tobin hired and the crate empty,
 *  the village visited once so its empty larder stands in the kept land. */
async function openCartedFarm(scene: Scene, isMeadowOpen: boolean) {
    const first = await openHiredFarm(scene);
    if (isMeadowOpen) await writePatchOpen(first, meadowPosition);
    const village = await travel(scene, first, farmRoadPosition);
    const farm = await travel(scene, village, villageRoadPosition);
    stepSeconds(farm.farm, 0.5);
    const authority = requireAuthority(farm.farm.world);
    setTrait(authority, findCrate(farm), JobCrateTrait, { goods: {} });
    setTimeOfDay(authority, jobHours.start);
    hireTobin(farm);
    return farm;
}

/** The bread on the village larder's shelves, kept or standing. */
const readLarderBread = ({ farm }: Yard) =>
    readLarderGoods(farm.world)[FarmItem.Bread] ?? 0;

/** The hours each trip has unloaded by. */
const unloads = [morningTrip, afternoonTrip].map(
    (trip) => trip + cartRules.roadHours + past,
);

/** The hour her crate is read at, between the trips. The cart carries less
 *  than she bakes by the afternoon's, so the larder alone would show the same
 *  bread from a time away that ran too fast. */
const crateHour = 12;

/** What `expectDayDelivered` takes: whether the farm's locked meadow plot is
 *  open beside the home one, and the hours of her day played on the farm
 *  before each leaving. */
export interface DayDeliveredOptions {
    isMeadowOpen: boolean;
    leavings: number[];
}

/** Holds what the larder has after each of a day's trips, left at each of
 *  `leavings`, to one wait from her day's start: never more, and within one
 *  of her bakes. Her crate between the trips holds no more than waiting
 *  fills it with. Left as her day starts, her stations stand empty, so a trip
 *  before the run's first bake loads only what the crate held. Left later,
 *  her work is in progress. */
export async function expectDayDelivered(
    scene: Scene,
    { isMeadowOpen, leavings }: DayDeliveredOptions,
) {
    /** The village, the farm left `worked` hours into her day. */
    const leaveFarm = async (worked: number) => {
        const left = await openCartedFarm(scene, isMeadowOpen);
        stepSeconds(left.farm, readHoursSeconds(left, worked));
        return travel(scene, left, farmRoadPosition);
    };
    const larderRows: AwayRow[] = [];
    const crateRows: AwayRow[] = [];
    for (const worked of leavings) {
        const village = await leaveFarm(worked);
        for (const hour of unloads) {
            passTo(village, hour);
            larderRows.push({
                name: `the larder at ${hour}, left ${worked} h into her day`,
                atLeast: readLarderBread(village),
                bySeconds: readHoursSeconds(village, hour - jobHours.start),
                within: bakeLeft,
            });
        }
        expect(readLarderBread(village)).toBeGreaterThan(0);
        await village.farm.unmount();

        //  A farm of its own, since a settle at noon would split the span
        //  the afternoon's trip settles above.
        const noon = await leaveFarm(worked);
        passTo(noon, unloads[0]);
        passTo(noon, crateHour);
        settleFarmNow(noon);
        const atLeast = readKeptCrate(noon);
        expect(atLeast).toBeGreaterThan(0);
        crateRows.push({
            name: `her crate at ${crateHour}, left ${worked} h into her day`,
            atLeast,
            bySeconds: readHoursSeconds(noon, crateHour - jobHours.start),
        });
        await noon.farm.unmount();
    }

    const stayed = await openCartedFarm(scene, isMeadowOpen);
    holdToWait({
        farm: stayed.farm,
        count: () => readLarderBread(stayed),
        rows: [
            ...larderRows,
            ...crateRows.map((row) => ({
                ...row,
                count: () => readLoaves(stayed),
            })),
        ],
    });
}
