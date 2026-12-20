// @vitest-environment node
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { describe, expect } from "vitest";
import { FarmItem } from "../../src/farm/items";
import {
    JobBlock,
    JobCrateTrait,
    JobTrait,
    VillagerJob,
} from "../../src/farm/jobs";
import { findWageGood, mineJobRules, MinerTrait } from "../../src/farm/mineJob";
import { findJobCrate, it } from "./farmyard";
import { countLoad, findIsla, openPreparedMiner } from "./minerYard";
import { countCrate, fillCrate, findHeld } from "./mineJobYard";

describe("Isla's cart", () => {
    it("tips a full cart into the crate and keeps one good as her wage", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        addItem(requireAuthority(yard.farm.world), findIsla(yard), {
            item: FarmItem.CopperOre,
            count: mineJobRules.loadUnits,
        });
        stepUntil(yard.farm, () => countCrate(yard) > 0, { maxSeconds: 20 });
        expect(
            findJobCrate(yard, VillagerJob.Mine).get(JobCrateTrait)?.goods,
        ).toEqual({ [FarmItem.CopperOre]: 5 });
        expect(countLoad(yard)).toBe(0);
    }, 60_000);

    it("keeps her wage from the good her load holds most of, a tie going to copper, then coal", () => {
        expect(
            findWageGood({ [FarmItem.CopperOre]: 3, [FarmItem.Stone]: 3 }),
        ).toBe(FarmItem.CopperOre);
        expect(findWageGood({ [FarmItem.Coal]: 3, [FarmItem.Stone]: 3 })).toBe(
            FarmItem.Coal,
        );
        expect(
            findWageGood({ [FarmItem.CopperOre]: 2, [FarmItem.Stone]: 4 }),
        ).toBe(FarmItem.Stone);
    });

    it("tips what fits into a crate with five spaces free, with no wage, and starts no source until room frees", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { crateRoom, loadUnits } = mineJobRules;
        fillCrate(yard, { [FarmItem.Stone]: crateRoom - 5 });
        const isla = findIsla(yard);
        addItem(requireAuthority(yard.farm.world), isla, {
            item: FarmItem.CopperOre,
            count: loadUnits,
        });
        stepUntil(yard.farm, () => countCrate(yard) === crateRoom, {
            maxSeconds: 60,
        });
        const crate = findJobCrate(yard, VillagerJob.Mine).get(JobCrateTrait);
        expect(crate?.goods[FarmItem.CopperOre]).toBe(5);
        addOrSetTrait(requireAuthority(yard.farm.world), isla, MinerTrait, {
            nextSourceAtSeconds: readGameSeconds(yard.farm.world),
        });
        stepSeconds(yard.farm, 3);
        expect(countLoad(yard)).toBe(countItem(isla, FarmItem.CopperOre));
        expect(countItem(isla, FarmItem.CopperOre)).toBeGreaterThanOrEqual(1);
        expect(isla.get(JobTrait)?.blocked).toBe(JobBlock.CrateFull);
        expect(findHeld(yard)).toEqual([]);
    }, 60_000);

    it("tips a short cart that fills the crate's last spaces, with no wage", async ({
        scene,
    }) => {
        const yard = await openPreparedMiner(scene);
        const { crateRoom } = mineJobRules;
        fillCrate(yard, { [FarmItem.Stone]: crateRoom - 5 });
        addItem(requireAuthority(yard.farm.world), findIsla(yard), {
            item: FarmItem.Coal,
            count: 5,
        });
        //  Short of six, her cart fills the room left, so she tips it
        //  rather than stand by the crate.
        stepUntil(yard.farm, () => countCrate(yard) === crateRoom, {
            maxSeconds: 60,
        });
        expect(
            findJobCrate(yard, VillagerJob.Mine).get(JobCrateTrait)?.goods[
                FarmItem.Coal
            ],
        ).toBe(5);
        expect(countLoad(yard)).toBe(0);
        stepSeconds(yard.farm, 5);
        expect(findIsla(yard).get(JobTrait)?.blocked).toBe(JobBlock.CrateFull);
    }, 60_000);

    it("waits at a full crate, at no source", async ({ scene }) => {
        const yard = await openPreparedMiner(scene);
        fillCrate(yard, { [FarmItem.Stone]: mineJobRules.crateRoom });
        addOrSetTrait(
            requireAuthority(yard.farm.world),
            findIsla(yard),
            MinerTrait,
            {
                nextSourceAtSeconds: readGameSeconds(yard.farm.world) + 0.1,
            },
        );
        stepSeconds(yard.farm, 2);
        expect(findIsla(yard).get(JobTrait)?.blocked).toBe(JobBlock.CrateFull);
        expect(findHeld(yard)).toEqual([]);
        expect(countLoad(yard)).toBe(0);
    }, 60_000);
});
