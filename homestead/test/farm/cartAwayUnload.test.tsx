// @vitest-environment node
import { describe, expect } from "vitest";
import {
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import type { Scene } from "@spawnite/engine/testing";
import { cartRules, CartTrait } from "../../src/farm/cart";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import { readKeptMap } from "../../src/farm/keptLand";
import { FarmMap } from "../../src/farm/maps";
import { readFarmHours } from "../../src/farm/farmHours";
import { villageBakery } from "../../src/farm/workshops";
import { Village } from "../../src/scenes/Village";
import {
    farmRoadPosition,
    it,
    openSavedFarm,
    travel,
    villageRoadPosition,
} from "./farmyard";
import { countBaked, openBakeryVillage, stockLarder } from "./bakeryYard";
import { passTo } from "./cartYard";

describe("a cart's unload on the village while the player is on the farm", () => {
    /** The hour the player leaves the village, and the hours later they
     *  walk back. */
    const [leftAt, awayHours] = [jobHours.start + 0.5, 3];

    /** The village left with the baker at work and her larder holding a
     *  batch's milk and eggs but no bread, then a load of a batch's
     *  loaves unloaded there `unloadAfter` hours later; the walk back
     *  `awayHours` after the leaving. */
    async function deliverAway(scene: Scene, unloadAfter: number) {
        const most = villageBakery.most;
        const village = await openSavedFarm(scene, null, Village);
        stockLarder(village, {
            [FarmItem.Milk]: most,
            [FarmItem.Egg]: most,
        });
        await openBakeryVillage(village);
        setTimeOfDay(requireAuthority(village.farm.world), leftAt);
        const farm = await travel(scene, village, villageRoadPosition);
        const { world } = farm.farm;
        setTrait(requireAuthority(world), world, CartTrait, {
            load: most,
            wageDue: 0,
            loadedAtHours:
                readFarmHours(world) + unloadAfter - cartRules.roadHours,
        });
        passTo(farm, leftAt + awayHours, { map: FarmMap.Village });
        const larder = readKeptMap(world, FarmMap.Village)?.larders.find(
            ({ goods }) => goods[FarmItem.Milk] !== undefined,
        );
        const back = await travel(scene, farm, farmRoadPosition);
        stepSeconds(back.farm, 0.5);
        return { larder, baked: countBaked(back) };
    }

    it("bakes the loaves from the unload's hour: a batch unloaded early is baked by the walk back", async ({
        scene,
    }) => {
        const { larder, baked } = await deliverAway(scene, 0.2);

        expect(larder?.goods[FarmItem.Bread]).toBe(villageBakery.most);
        expect(baked).toBeGreaterThan(0);
    }, 180_000);

    it("bakes nothing before the unload's hour: a batch unloaded just before the walk back is not baked by it", async ({
        scene,
    }) => {
        const { baked } = await deliverAway(scene, awayHours - 0.1);

        expect(baked).toBe(0);
    }, 180_000);
});
