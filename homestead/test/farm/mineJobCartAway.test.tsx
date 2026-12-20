// @vitest-environment node
import { countItem } from "@spawnite/engine/inventory";
import { describe, expect } from "vitest";
import { FarmItem } from "../../src/farm/items";
import { JobCrateTrait, VillagerJob } from "../../src/farm/jobs";
import { mineJobRules } from "../../src/farm/mineJob";
import { findJobCrate, it } from "./farmyard";
import {
    countLoad,
    findIsla,
    spendAwayFromWorkings,
    openPreparedMiner,
} from "./minerYard";
import { countCrate } from "./mineJobYard";

describe("Isla's cart through a run", () => {
    it("tips a cart of seven as a run starts, its first six as play would, keeping one copper", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 30,
            job: {
                carried: { [FarmItem.CopperOre]: 3, [FarmItem.Coal]: 4 },
                crate: {},
            },
        });
        const crate = findJobCrate(back, VillagerJob.Mine).get(JobCrateTrait);
        //  The first six, three and three, a tie keeping one copper.
        expect(crate?.goods).toEqual({
            [FarmItem.CopperOre]: 2,
            [FarmItem.Coal]: 3,
        });
        expect(countItem(findIsla(back), FarmItem.Coal)).toBe(1);
        await back.farm.unmount();
    }, 60_000);

    it("tips a full cart into a crate's last five spaces as a run starts, with no wage, and mines no more", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { crateRoom } = mineJobRules;
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 150,
            job: {
                carried: { [FarmItem.CopperOre]: 3, [FarmItem.Coal]: 4 },
                crate: { [FarmItem.Stone]: crateRoom - 5 },
            },
        });
        const crate = findJobCrate(back, VillagerJob.Mine).get(JobCrateTrait);
        expect(crate?.goods).toEqual({
            [FarmItem.Stone]: crateRoom - 5,
            [FarmItem.CopperOre]: 3,
            [FarmItem.Coal]: 2,
        });
        expect(countItem(findIsla(back), FarmItem.Coal)).toBe(2);
        expect(countLoad(back)).toBe(2);
        await back.farm.unmount();
    }, 60_000);

    it("keeps a short cart through a run rather than tipping it", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 30,
            job: { carried: { [FarmItem.Stone]: 4 }, crate: {} },
        });
        expect(countLoad(back)).toBe(4);
        expect(countCrate(back)).toBe(0);
        await back.farm.unmount();
    }, 60_000);

    it("takes a short cart into the run's first load, filling a crate's last five spaces with one more good", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { crateRoom } = mineJobRules;
        const back = await spendAwayFromWorkings(scene, yard, {
            seconds: 150,
            job: {
                carried: { [FarmItem.Stone]: 4 },
                crate: { [FarmItem.Stone]: crateRoom - 5 },
            },
        });
        expect(countCrate(back)).toBe(crateRoom);
        //  Play keeps at most two in her cart, from the source that made
        //  the tip due.
        expect(countLoad(back)).toBeLessThanOrEqual(2);
        await back.farm.unmount();
    }, 60_000);
});
