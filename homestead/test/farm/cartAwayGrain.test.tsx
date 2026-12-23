// @vitest-environment node
import { describe, expect } from "vitest";
import {
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { FarmItem } from "../../src/farm/items";
import { farmRoadPosition, it, travel } from "./farmyard";
import { BakeSource, findHand } from "./farmJobYard";
import { openHiredFarm, passTo } from "./cartYard";
import {
    comeHome,
    countFlourWorth,
    expectFirstBakeKeepsGrain,
    settleFarmNow,
} from "./cartAwayYard";

describe("the first trip after a leaving with Hazel's oven under way", () => {
    //  Two bakes of 18 flour land 7 loaves, then 1. The extended file
    //  returns every quarter hour across them.
    it("keeps no flour that loaves it landed were baked from, for a return before, between and after her bakes", async ({
        scene,
    }) => {
        for (const hours of [0.25, 1, 2]) {
            const farm = await openHiredFarm(scene);
            const hand = findHand(farm);
            if (!hand) throw new Error("no hand on the farm");
            const authority = requireAuthority(farm.farm.world);
            setTimeOfDay(authority, 13);
            addItem(authority, hand, { item: FarmItem.Flour, count: 18 });
            stepSeconds(farm.farm, 0.05);
            const left = countFlourWorth(farm);
            const village = await travel(scene, farm, farmRoadPosition);
            passTo(village, 13 + hours);
            settleFarmNow(village);
            const home = await comeHome(scene, village);

            expect(
                countFlourWorth(home),
                `returned ${hours} h after a leaving at 13:00`,
            ).toBeLessThanOrEqual(left);
            await home.farm.unmount();
        }
    }, 360_000);

    for (const source of [BakeSource.Mill, BakeSource.ShortGrind])
        it(`keeps every sack of grain a first bake from her ${source} took but her wage, for a return before and after it`, async ({
            scene,
        }) => {
            //  A first bake from her mill lands by 15:25, and her next
            //  round puts its bake in by 17:00.
            await expectFirstBakeKeepsGrain(
                scene,
                source,
                source === BakeSource.Mill ? 3 : 4,
            );
        }, 360_000);
});
