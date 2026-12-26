// @vitest-environment node
import { act } from "react";
import { describe, expect } from "vitest";
import {
    requireAuthority,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { BuildStageTrait } from "../../src/kits/diorama-village";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { craftStreetRules, findCraftStreet } from "../../src/farm/craftStreet";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { FarmMap } from "../../src/farm/maps";
import {
    readUpgradeStep,
    Shop,
    Upgrade,
    UpgradesTrait,
} from "../../src/farm/upgrades";
import { craftLots, readLotPoint } from "../../src/maps/harbourPlaces";
import { Village } from "../../src/scenes/Village";
import {
    give,
    it,
    leaveEarlier,
    onRoad,
    openSavedFarm,
    readRecord,
    standAt,
    walkRoad,
} from "./farmyard";
import { readLoaves } from "./farmJobYard";
import {
    hazelsBatch,
    hireTobin,
    leaveHiredFarm,
    passTo,
    sendTrip,
} from "./cartYard";
import { comeHome, firstTrip, readFarmAwaySeconds } from "./cartAwayYard";
import { setTrait } from "../writes";

describe("what changes while the player is off the farm", () => {
    //  Home a few seconds before or after the original 253.8 s since the
    //  farm was left, the leaving kept at its hour. Left with no trip,
    //  her second batch lands at 251.7 s at the sprinkled pace and about
    //  262 s at the dry one, so a purchase that sped her work would change
    //  the count on either side. A trip's settle places it before the
    //  purchase, at 233.8 s at both paces.
    for (const { when, isTripSent, homeShiftSeconds, loaves } of [
        {
            when: "after a trip, home 5 s earlier",
            isTripSent: true,
            homeShiftSeconds: -5,
            loaves: 2 * hazelsBatch,
        },
        {
            when: "after a trip, home 15 s later",
            isTripSent: true,
            homeShiftSeconds: 15,
            loaves: 2 * hazelsBatch,
        },
        {
            when: "before the first trip, home before its second batch at either pace",
            isTripSent: false,
            homeShiftSeconds: -5,
            loaves: hazelsBatch,
        },
        {
            when: "before the first trip, home after its second batch at both paces",
            isTripSent: false,
            homeShiftSeconds: 15,
            loaves: 2 * hazelsBatch,
        },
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
                passTo(loaded, 11 + (homeShiftSeconds * 24) / farmDaySeconds);
                leaveEarlier(
                    loaded,
                    FarmMap.Farm,
                    253.8 + homeShiftSeconds - readFarmAwaySeconds(loaded),
                );
                const home = await comeHome(scene, loaded);
                const loaves = readLoaves(home) + carted;
                await home.farm.unmount();
                return loaves;
            }

            const bought = await spendAway(true);
            expect(bought).toBe(await spendAway(false));
            expect(bought).toBe(loaves);
        }, 180_000);
});

/** Seconds after the leaving the purchase settles the farm at: before
 *  her second batch lands at either pace, 251.7 s sprinkled and about
 *  262 s dry. */
const boughtAtSeconds = 250;

/** Seconds after the leaving the player comes home: past the sprinkled
 *  pace's second batch, before the dry one's. */
const homeAtSeconds = 253.8;

//  Through the tinker's real purchase, which settles the farm at the dry
//  pace before it writes the upgrade, so the sprinkled pace speeds only
//  the seconds after it. A start already sprinkled lands the second batch
//  by the same return.
it.for([
    {
        name: "bought at the tinker just before the return",
        isSprinkledAtLeaving: false,
        loaves: hazelsBatch,
    },
    {
        name: "standing from the leaving",
        isSprinkledAtLeaving: true,
        loaves: 2 * hazelsBatch,
    },
])(
    "speeds Hazel's work only from the purchase with the farm's sprinklers $name",
    { timeout: 180_000 },
    async ({ isSprinkledAtLeaving, loaves }, { scene }) => {
        const village = await leaveHiredFarm(scene, { isCarted: false });
        if (isSprinkledAtLeaving)
            setTrait(
                requireAuthority(village.farm.world),
                village.farm.world,
                UpgradesTrait,
                { steps: { [Upgrade.Sprinklers]: 1 } },
            );
        const harbour = await walkRoad(
            scene,
            village,
            onRoad(FarmMap.Village, FarmMap.Harbour),
        );
        const { world } = harbour.farm;
        const street = findCraftStreet(world);
        if (!street) throw new Error("no craft street");
        setTrait(requireAuthority(world), street, BuildStageTrait, {
            stage: craftStreetRules.buildStages,
        });
        stepSeconds(harbour.farm, 0.1);
        await act(async () => undefined);
        const [x, , z] = readLotPoint(craftLots[Shop.Tinker], 1.8);
        await standAt(harbour, [x, 1.5, z]);
        give(harbour, {}, 10_000);
        //  The leaving's hour as the other cases keep it: 11:00 at the
        //  return.
        passTo(
            harbour,
            11 - ((homeAtSeconds - boughtAtSeconds) * 24) / farmDaySeconds,
        );
        leaveEarlier(
            harbour,
            FarmMap.Farm,
            boughtAtSeconds - readFarmAwaySeconds(harbour),
        );
        if (!isSprinkledAtLeaving) {
            writeCommand(requireAuthority(world), harbour.player, {
                command: farmPlugin.commands.buyUpgrade,
                payload: { upgrade: Upgrade.Sprinklers, bought: 0 },
            });
            stepSeconds(harbour.farm, 0.1);
        }
        expect(readUpgradeStep(world, Upgrade.Sprinklers)).toBe(1);

        const back = await walkRoad(
            scene,
            harbour,
            onRoad(FarmMap.Harbour, FarmMap.Village),
        );
        passTo(back, 11);
        leaveEarlier(
            back,
            FarmMap.Farm,
            homeAtSeconds - readFarmAwaySeconds(back),
        );
        const home = await comeHome(scene, { ...back, plot: village.plot });
        const homeLoaves = readLoaves(home);
        await home.farm.unmount();

        expect(homeLoaves).toBe(loaves);
    },
);
