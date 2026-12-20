// @vitest-environment node
import { expect } from "vitest";
import { countItem } from "@spawnite/engine/inventory";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { mill } from "../../src/farm/workshops";
import { farmRoadPosition, findWorkshop, it, travel } from "./farmyard";
import {
    BakeSource,
    countBaked as countHazelsBaked,
    findHand,
} from "./farmJobYard";
import { passTo } from "./cartYard";
import {
    bakeLoaves,
    comeHome,
    millLeaving,
    openFirstBake,
    settleFarmNow,
} from "./cartAwayYard";

//  A first bake counts the flour and wheat it leaves after the grind.
for (const { source, hour, leftAt = 13, left } of [
    {
        source: BakeSource.Mill,
        hour: 15,
        leftAt: millLeaving,
        left: { bread: bakeLoaves, flour: 1, wheat: 0 },
    },
    {
        source: BakeSource.Wheat,
        hour: 17,
        left: { bread: 1, flour: 0, wheat: 0 },
    },
    {
        source: BakeSource.ShortGrind,
        hour: 17,
        left: { bread: bakeLoaves, flour: 0, wheat: 0 },
    },
])
    for (const isSettled of [true, false])
        it(`stacks a first bake from her ${source} by ${isSettled ? "a settle" : "a walk home"} at ${hour}:00 after a leaving at ${leftAt}:00, her oven idle`, async ({
            scene,
        }) => {
            const farm = await openFirstBake(scene, { source, hour: leftAt });
            const village = await travel(scene, farm, farmRoadPosition);
            passTo(village, hour);
            if (isSettled) settleFarmNow(village);
            const home = await comeHome(scene, village);
            const away = countHazelsBaked(home);
            const hand = findHand(home);

            expect(away).toBeGreaterThan(0);
            if (left && hand) {
                expect({
                    bread: away,
                    flour: countItem(hand, FarmItem.Flour),
                    wheat: countItem(hand, FarmItem.Wheat),
                }).toEqual(left);
                expect(
                    findWorkshop(home, mill.name).get(WorkshopTrait)?.state,
                ).toBe("idle");
            }
        }, 180_000);
