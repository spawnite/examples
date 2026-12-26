// @vitest-environment node
import { act } from "react";
import { describe, expect } from "vitest";
import {
    readTickRate,
    requireAuthority,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import { BuildStageTrait, WorkshopTrait } from "../../src/kits/diorama-village";
import {
    cartRules,
    CartMiss,
    CartTrait,
    readCrateBread,
} from "../../src/farm/cart";
import { craftStreetRules, findCraftStreet } from "../../src/farm/craftStreet";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { jobRules } from "../../src/farm/farmJob";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { writeKeptJob } from "../../src/farm/keptLand";
import { LarderTrait, larderRules } from "../../src/farm/larder";
import { FarmMap } from "../../src/farm/maps";
import { readFarmHours } from "../../src/farm/farmHours";
import {
    readCrateRules,
    readUpgradeStep,
    Shop,
    Upgrade,
} from "../../src/farm/upgrades";
import { mill } from "../../src/farm/workshops";
import { craftLots, readLotPoint } from "../../src/maps/harbourPlaces";
import {
    farmRoadPosition,
    findWorkshop,
    give,
    it,
    onRoad,
    openSavedHarbour,
    readRecord,
    standAt,
    travel,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import { findHand, readLoaves } from "./farmJobYard";
import {
    afternoonTrip,
    hazelsBatch,
    hireTobin,
    leaveHiredFarm,
    morningTrip,
    openHiredFarm,
    passTo,
    past,
    readCart,
    readHoursSeconds,
    type Yard,
} from "./cartYard";
import {
    comeHome,
    loadTrip,
    readCardLoaves,
    readFarmAwaySeconds,
} from "./cartAwayYard";
import { setTrait } from "../writes";

/** Fills the village's larder with bread, or empties it. */
function setLarderBread({ farm }: Yard, bread: number) {
    const [larder] = farm.world.query(LarderTrait);
    if (!larder) throw new Error("no larder on the village");
    setTrait(requireAuthority(farm.world), larder, LarderTrait, {
        goods: bread > 0 ? { [FarmItem.Bread]: bread } : {},
    });
}

/** Walks on from `village` to the harbour with its craft street built, and
 *  stands at the cooper's counter with the coins for his crates. */
async function visitCooper(scene: Scene, village: Farmyard) {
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
    const [x, , z] = readLotPoint(craftLots[Shop.Cooper], 1.8);
    await standAt(harbour, [x, 1.5, z]);
    give(harbour, {}, 10_000);
    return harbour;
}

/** Sends the player's purchase of the cooper's first crates. */
const writeCratesBuy = ({ farm, player }: Pick<Farmyard, "farm" | "player">) =>
    writeCommand(requireAuthority(farm.world), player, {
        command: farmPlugin.commands.buyUpgrade,
        payload: { upgrade: Upgrade.Crates, bought: 0 },
    });

/** A full farm's crate, left through the morning's trip while the larder
 *  is full, and larger crates bought short of the afternoon's. */
async function buyCratesPastFull(scene: Scene) {
    const village = await leaveHiredFarm(scene, {
        loaves: jobRules.crateLoaves,
    });
    setLarderBread(village, larderRules.goodRoom);
    passTo(village, afternoonTrip - 0.3);
    setLarderBread(village, 0);
    const harbour = await visitCooper(scene, village);
    const { world } = harbour.farm;
    writeCratesBuy(harbour);
    stepSeconds(harbour.farm, 0.1);
    expect(readUpgradeStep(world, Upgrade.Crates)).toBe(1);
    expect(readCrateRules(world, jobRules.crateLoaves)).toBeGreaterThan(
        jobRules.crateLoaves,
    );
    return { ...harbour, plot: village.plot, session: village.session };
}

/** Walks home from the harbour by the village. */
async function comeHomeFromHarbour(scene: Scene, harbour: Farmyard) {
    const village = await walkRoad(
        scene,
        harbour,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    return comeHome(scene, { ...harbour, ...village });
}

describe("what changes while the player is off the farm", () => {
    it("bakes nothing for a trip into a crate bought larger for the time she stood blocked by a full one", async ({
        scene,
    }) => {
        const harbour = await buyCratesPastFull(scene);

        passTo(harbour, afternoonTrip + past);
        expect(readCart(harbour).load).toBe(cartRules.room);
        expect(readCrateBread(harbour.farm.world)).toBe(
            jobRules.crateLoaves - cartRules.room,
        );
        const home = await comeHomeFromHarbour(scene, harbour);
        expect(readLoaves(home)).toBe(jobRules.crateLoaves - cartRules.room);
    }, 180_000);

    it("bakes nothing for the arrival before the next trip into a crate bought larger for the time she stood blocked, across a save and a load", async ({
        scene,
    }) => {
        const harbour = await buyCratesPastFull(scene);
        const record = readRecord(harbour.session);
        await harbour.farm.unmount();
        const loaded = await openSavedHarbour(scene, record);

        const home = await comeHomeFromHarbour(scene, {
            ...loaded,
            plot: harbour.plot,
        });
        expect(readLoaves(home)).toBe(jobRules.crateLoaves);
    }, 180_000);

    for (const { side, landsAfterSeconds, loaves } of [
        {
            side: "lands before the trip leaves",
            landsAfterSeconds: -0.005,
            loaves: 7,
        },
        {
            side: "lands after the trip leaves",
            landsAfterSeconds: 0.005,
            loaves: 0,
        },
    ])
        it(`loads a batch on the step of a purchase only where it ${side}`, async ({
            scene,
        }) => {
            const village = await leaveHiredFarm(scene, { isCarted: false });
            passTo(village, afternoonTrip - 0.3);
            const harbour = await visitCooper(scene, village);
            const { world } = harbour.farm;
            hireTobin(harbour);
            const authority = requireAuthority(world);
            //  The next step runs the trip half a tick past its hour and the
            //  batch to either side of it, its seven loaves the crate's
            //  only ones.
            const pastSeconds = 0.5 / readTickRate(world);
            setTrait(authority, world, CartTrait, {
                nextTripAtHours:
                    readFarmHours(world) -
                    pastSeconds / readHoursSeconds(harbour, 1),
            });
            writeKeptJob(authority, world, {
                map: FarmMap.Farm,
                job: VillagerJob.Farm,
                fields: {
                    crate: {},
                    run: {
                        batch: {
                            rate: {
                                labourSeconds: 1,
                                readySeconds: 0,
                                longestStepSeconds: 0,
                                batchGoods: { [FarmItem.Bread]: 7 },
                            },
                            claimed: {},
                        },
                        labourFromSeconds:
                            readFarmAwaySeconds(harbour) -
                            pastSeconds +
                            landsAfterSeconds -
                            1,
                        stationFreeSeconds: 0,
                        landedUnits: 0,
                        credited: {},
                        next: null,
                        claimAtSeconds: null,
                    },
                },
            });
            writeCratesBuy(harbour);
            stepSeconds(harbour.farm, 1 / readTickRate(world));

            expect(readUpgradeStep(world, Upgrade.Crates)).toBe(1);
            expect(readCart(harbour).load).toBe(loaves);
        }, 180_000);

    it("unloads on the step of a purchase of the larder's room by the room it had before it", async ({
        scene,
    }) => {
        const village = await leaveHiredFarm(scene, { isCarted: false });
        setLarderBread(village, larderRules.goodRoom);
        passTo(village, afternoonTrip - 0.3);
        const harbour = await visitCooper(scene, village);
        const { world } = harbour.farm;
        //  The next step runs the unload half a tick past its hour.
        const pastSeconds = 0.5 / readTickRate(world);
        setTrait(requireAuthority(world), world, CartTrait, {
            load: hazelsBatch,
            wageDue: 1,
            loadedAtHours:
                readFarmHours(world) -
                cartRules.roadHours -
                pastSeconds / readHoursSeconds(harbour, 1),
        });
        writeCommand(requireAuthority(world), harbour.player, {
            command: farmPlugin.commands.buyUpgrade,
            payload: { upgrade: Upgrade.Larder, bought: 0 },
        });
        stepSeconds(harbour.farm, 1 / readTickRate(world));

        expect(readUpgradeStep(world, Upgrade.Larder)).toBe(1);
        expect(readCart(harbour)).toMatchObject({
            load: hazelsBatch,
            delivered: 0,
            missed: { reason: CartMiss.LarderFull },
        });
    }, 180_000);

    it("stacks the bread Hazel carried for the cart while the player's batch holds the mill, as the crate has room for it", async ({
        scene,
    }) => {
        const carried = 5;
        const yard = await openHiredFarm(scene, jobRules.crateLoaves);
        const authority = requireAuthority(yard.farm.world);
        const hand = findHand(yard);
        if (!hand) throw new Error("no hand");
        setTrait(authority, findWorkshop(yard, mill.name), WorkshopTrait, {
            state: "ready",
            units: 1,
        });
        addItem(authority, hand, { item: FarmItem.Bread, count: carried });
        const village = await travel(scene, yard, farmRoadPosition);
        hireTobin(village);
        const { world } = village.farm;

        //  Full, the crate takes none of it until a trip has loaded.
        expect(loadTrip(village, morningTrip)).toBe(cartRules.room);
        expect(readCrateBread(world)).toBe(
            jobRules.crateLoaves - cartRules.room,
        );
        setLarderBread(village, 0);
        passTo(village, morningTrip + cartRules.roadHours + past);
        setLarderBread(village, 0);
        expect(loadTrip(village, afternoonTrip)).toBe(cartRules.room);
        expect(readCrateBread(world)).toBe(
            jobRules.crateLoaves - 2 * cartRules.room + carried,
        );

        const home = await comeHome(scene, village);
        expect(readLoaves(home)).toBe(
            jobRules.crateLoaves - 2 * cartRules.room + carried,
        );
        expect(readCardLoaves(home)).toBe(carried);
    }, 180_000);
});
