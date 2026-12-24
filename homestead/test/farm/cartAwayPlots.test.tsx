// @vitest-environment node
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { FarmItem } from "../../src/farm/items";
import { PlotTrait } from "../../src/farm/plot";
import { farmRoadPosition, it, travel } from "./farmyard";
import {
    BakeSource,
    countBaked as countHazelsBaked,
    findHand,
} from "./farmJobYard";
import { passTo } from "./cartYard";
import {
    comeHome,
    expectFirstBakeKeepsGrain,
    openFirstBake,
    settleFarmNow,
} from "./cartAwayYard";

for (const isSettled of [true, false])
    it(`stacks a first bake from her plot by ${isSettled ? "a settle" : "a walk home"} at 17:00 after a leaving at 13:00, her oven idle`, async ({
        scene,
    }) => {
        const farm = await openFirstBake(scene, { source: BakeSource.Plot });
        const village = await travel(scene, farm, farmRoadPosition);
        passTo(village, 17);
        if (isSettled) settleFarmNow(village);
        const home = await comeHome(scene, village);

        expect(countHazelsBaked(home)).toBeGreaterThan(0);
    }, 180_000);

it("cuts no plot of hers that ripened while the player was away, for a return with or without a settle before it ripened", async ({
    scene,
}) => {
    for (const settleAt of [null, 13.02]) {
        const farm = await openFirstBake(scene, {
            source: BakeSource.Plot,
        });
        //  Her plot a few seconds from ripe as the player leaves.
        setTrait(requireAuthority(farm.farm.world), farm.plot, PlotTrait, {
            state: "growing",
            waitStartAtSeconds: readGameSeconds(farm.farm.world),
        });
        stepSeconds(farm.farm, 0.05);
        const village = await travel(scene, farm, farmRoadPosition);
        if (settleAt !== null) {
            passTo(village, settleAt);
            settleFarmNow(village);
        }
        passTo(village, 13.4);
        const home = await comeHome(scene, village);
        const hand = findHand(home);

        expect(home.plot.get(PlotTrait)?.state, `settled at ${settleAt}`).toBe(
            "ripe",
        );
        expect(hand ? countItem(hand, FarmItem.Wheat) : NaN).toBe(0);
        await home.farm.unmount();
    }
}, 180_000);

it("keeps every sack of grain a first bake from her plot took but her wage, for a return before and after it", async ({
    scene,
}) => {
    await expectFirstBakeKeepsGrain(scene, {
        source: BakeSource.Plot,
        earlierHours: [0.1],
    });
}, 360_000);
