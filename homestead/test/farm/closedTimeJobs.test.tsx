// @vitest-environment node
import { expect } from "vitest";
import { stepSeconds } from "@spawnite/engine/core";
import { jobRules } from "../../src/farm/farmJob";
import { fieldsRules } from "../../src/farm/fieldsJob";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { WelcomeBackTrait } from "../../src/farm/closedTime";
import { woodlotRules } from "../../src/farm/woodlotJob";
import { villageBakery } from "../../src/farm/workshops";
import { bakeryPace, puddingLarder } from "./bakeryYard";
import {
    closeSaveFor,
    it,
    mapScenes,
    openSavedFarm,
    readRecord,
    type ClosedPaceOptions,
} from "./farmyard";
import { farmPace } from "./farmJobYard";
import { fieldsPace } from "./fieldsYard";
import { woodlotPace } from "./woodlotYard";
import { openHiredFarm } from "./cartYard";

/** Each job of the farm and the village, how its map opens working on a
 *  kept save, and the most its run can stack: its crate's room, or the
 *  pastries the baker's larder holds the goods of. */
const villageJobs = [
    {
        job: VillagerJob.Farm,
        pace: { ...farmPace, open: openHiredFarm },
        most: jobRules.crateLoaves,
    },
    { job: VillagerJob.Fields, pace: fieldsPace, most: fieldsRules.crateRoom },
    {
        job: VillagerJob.Woodlot,
        pace: woodlotPace,
        most: woodlotRules.crateRoom,
    },
    {
        job: VillagerJob.Bakery,
        pace: bakeryPace,
        most: ((puddingLarder[FarmItem.Bread] ?? 0) / 6) * villageBakery.most,
    },
] satisfies {
    job: VillagerJob;
    pace: Omit<ClosedPaceOptions, "seconds">;
    most: number;
}[];

it.for(villageJobs)(
    "runs the $job job through the hours the game stood closed, within its bound, and the card on the load counts it",
    { timeout: 300_000 },
    async ({ job, pace, most }, { scene }) => {
        const seconds = 30 * 60;
        const opened = await pace.open(scene);
        const record = readRecord(opened.session);
        await opened.farm.unmount();
        closeSaveFor(record, seconds);
        const back = await openSavedFarm(scene, record, mapScenes[pace.map]);
        stepSeconds(back.farm, 0.5);
        const closed = pace.count(back);
        const card = back.farm.world.get(WelcomeBackTrait);

        expect(closed).toBeGreaterThan(0);
        expect(closed).toBeLessThanOrEqual(most);
        expect(card?.isShown).toBe(true);
        //  The wall clock runs on through the test's own load, and a
        //  landing in the night runs on to the wake.
        expect(card?.closedSeconds).toBeCloseTo(seconds, -1);
        expect(card?.movedSeconds).toBeGreaterThanOrEqual(seconds);
        expect(Object.keys(card?.run.stacked[job] ?? {})).not.toHaveLength(0);
        await back.farm.unmount();
    },
);
