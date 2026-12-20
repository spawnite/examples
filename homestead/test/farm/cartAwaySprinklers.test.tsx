// @vitest-environment node
import { describe, expect } from "vitest";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { FarmMap } from "../../src/farm/maps";
import { Upgrade, UpgradesTrait } from "../../src/farm/upgrades";
import { Village } from "../../src/scenes/Village";
import { it, leaveEarlier, openSavedFarm, readRecord } from "./farmyard";
import { readLoaves } from "./farmJobYard";
import { hireTobin, leaveHiredFarm, passTo, sendTrip } from "./cartYard";
import { comeHome, firstTrip, readFarmAwaySeconds } from "./cartAwayYard";

describe("what changes while the player is off the farm", () => {
    for (const { when, isTripSent } of [
        { when: "after a trip", isTripSent: true },
        { when: "before the first trip", isTripSent: false },
    ])
        it(`speeds no work Hazel did before the farm's sprinklers were bought ${when}, across a save and a load`, async ({
            scene,
        }) => {
            /** The loaves the crate and the trip hold once home, the
             *  farm's sprinklers bought where `isBought`. */
            async function spendAway(isBought: boolean) {
                const village = await leaveHiredFarm(scene, {
                    isCarted: false,
                });
                if (isTripSent) hireTobin(village);
                const carted = isTripSent ? sendTrip(village, firstTrip) : 0;
                if (isBought)
                    setTrait(
                        requireAuthority(village.farm.world),
                        village.farm.world,
                        UpgradesTrait,
                        { steps: { [Upgrade.Sprinklers]: 1 } },
                    );
                const record = readRecord(village.session);
                await village.farm.unmount();
                const loaded = await openSavedFarm(scene, record, Village);
                passTo(loaded, 11);
                //  Home between the second batch's landings at the two
                //  paces, 253 s and 255 s since the farm was left.
                leaveEarlier(
                    loaded,
                    FarmMap.Farm,
                    253.8 - readFarmAwaySeconds(loaded),
                );
                const home = await comeHome(scene, loaded);
                const loaves = readLoaves(home) + carted;
                await home.farm.unmount();
                return loaves;
            }

            expect(await spendAway(true)).toBe(await spendAway(false));
        }, 180_000);
});
