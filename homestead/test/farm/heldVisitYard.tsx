import { expect } from "vitest";
import {
    findTimeOfDay,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    type Scene,
} from "@spawnite/engine/testing";
import { BakeryCustomersTrait } from "../../src/farm/customers";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { isLandRestoring, writeKeptJob } from "../../src/farm/keptLand";
import { settleKeptMaps } from "../../src/farm/keptRun";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { readDaySeconds } from "../../src/farm/workHours";
import { bakeryPace, readBakerCrate, stockCrate } from "./bakeryYard";
import {
    farmRoadPosition,
    leaveEarlier,
    loadFarmWorld,
    mapScenes,
    openRoad,
    readCoins,
    readRecord,
    readResumedMap,
    repairHouse,
    standAt,
    travel,
    villageRoadPosition,
    type Farmyard,
} from "./farmyard";
import { readLand } from "./landYard";

//  The village's bakery visits held across a save, as heldVisitSave.test
//  and its extended comparison play them.

/** The seconds between two settles of the village, so a settle lands
 *  within a stop's last seconds. */
export const settleEverySeconds = 0.5;

/** What `playFromMount` takes: the village as it opened on its save, the
 *  farm walked to from it, the seconds played from the village's mount,
 *  and whether a save and its load stand between the two. */
interface MountPlayOptions {
    opened: Awaited<ReturnType<typeof bakeryPace.open>>;
    farm: Awaited<ReturnType<typeof travel>>;
    seconds: number;
    isSaved: boolean;
}

/** Plays on from the village's mount, at whose first step its arrival
 *  runs, for `seconds`: at once, or through a save taken at the mount and
 *  the load of it. */
export async function playFromMount(
    scene: Scene,
    { opened, farm, seconds, isSaved }: MountPlayOptions,
) {
    openRoad(farm);
    await standAt(farm, farmRoadPosition);
    const { world } = farm.farm;
    expect(world.get(FarmMapTrait)?.requested).toBe(FarmMap.Village);
    await farm.farm.unmount();
    let village = await scene(mapScenes[FarmMap.Village], world);
    let { player } = farm;
    expect(world.get(FarmMapTrait)?.requested).toBeNull();
    expect(isLandRestoring(world)).toBe(true);
    if (isSaved) {
        const record = readRecord(opened.session);
        await village.unmount();
        expect(readLand(record).map).toBe(FarmMap.Village);
        const loaded = loadFarmWorld(record);
        player = addPlayer(loaded.world, { name: "Ada" });
        loaded.session.attachPlayer(player, requireAuthority(loaded.world));
        village = await scene(
            mapScenes[readResumedMap(loaded.world, player)],
            loaded.world,
        );
    }
    stepSeconds(village, seconds);
    const played = {
        coins: readCoins({ player }),
        crate: { ...readBakerCrate({ farm: village }) },
    };
    await village.unmount();
    return played;
}

/** A bakery at work with the farmhand, its crate empty, at `hour`, and
 *  the farm walked to from it. */
export async function leaveEmptyBakery(scene: Scene, hour: number) {
    const opened = await bakeryPace.open(scene);
    if (!(await repairHouse(opened, VillageHouse.Farmhand)))
        throw new Error("no one moved into the farmhand's house");
    stockCrate(opened, VillagerJob.Bakery, {});
    setTimeOfDay(requireAuthority(opened.farm.world), hour);
    return { opened, farm: await travel(scene, opened, villageRoadPosition) };
}

/** Seconds from 11:30 to a few before a settle serves Rowan's noon visit. */
const beforeVisitSeconds = 48;

/** Moves the clock on the farm from 11:30 to shortly before Rowan's noon
 *  visit, and the village's leaving back as far, in place of the wait:
 *  the next settle runs the span whole. */
export function skipToNoonVisit(yard: Pick<Farmyard, "farm">) {
    const { world } = yard.farm;
    const daySeconds =
        readDaySeconds(world) ?? expect.unreachable("no day clock");
    const hour = findTimeOfDay(world) ?? expect.unreachable("no hour");
    setTimeOfDay(
        requireAuthority(world),
        hour + (beforeVisitSeconds * 24) / daySeconds,
    );
    leaveEarlier(yard, FarmMap.Village, beforeVisitSeconds);
}

/** Seconds from a settled visit to past Rowan's noon stop, his lateness
 *  included, after which live play sells him nothing. */
const pastNoonStopSeconds = 30;

/** Rowan's noon visit settled against an empty crate, a muffin baked
 *  after it, then the rest of his noon stop played from the village's
 *  mount, at once or through a save at the mount and its load. Returns
 *  the coins that paid and the crate after it. */
export async function missOneVisit(scene: Scene, isSaved: boolean) {
    const { opened, farm } = await leaveEmptyBakery(scene, 11.5);
    const { world } = farm.farm;
    const authority = requireAuthority(world);
    const stockKept = (crate: Partial<Record<FarmItem, number>>) =>
        writeKeptJob(authority, world, {
            map: FarmMap.Village,
            job: VillagerJob.Bakery,
            fields: { crate },
        });
    const readSettled = () =>
        world.get(BakeryCustomersTrait)?.lastVisits[VillagerJob.Fields];
    skipToNoonVisit(farm);
    for (
        let seconds = 0;
        seconds < 60 && !readSettled();
        seconds += settleEverySeconds
    ) {
        //  No bake lands before the visit.
        stockKept({});
        stepSeconds(farm.farm, settleEverySeconds);
        runAuthoritativeSystemForTest(
            {
                world,
                step: (steps = 1) =>
                    stepSeconds(farm.farm, steps / readTickRate(world)),
            },
            settleKeptMaps,
        );
    }
    expect(readSettled()).toBeDefined();
    stockKept({ [FarmItem.CornMuffin]: 1 });
    const coins = readCoins(farm);
    const played = await playFromMount(scene, {
        opened,
        farm,
        seconds: pastNoonStopSeconds,
        isSaved,
    });
    return { ...played, coins: played.coins - coins };
}
