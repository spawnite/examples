import { expect } from "vitest";
import type { Position } from "@spawnite/engine";
import {
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    stepUntil,
    type Entity,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import { pastryItems } from "../../src/farm/bakeryJob";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import {
    JobCrateTrait,
    JobHeldTrait,
    VillagerJob,
    VillagerJobTrait,
} from "../../src/farm/jobs";
import { LarderTrait } from "../../src/farm/larder";
import { FarmMap } from "../../src/farm/maps";
import { breadPudding, villageBakery } from "../../src/farm/workshops";
import { villagePlaces } from "../../src/maps/villagePlaces";
import { Village } from "../../src/scenes/Village";
import { WorkshopMachine, WorkshopTrait } from "../../src/kits/diorama-village";
import {
    findJobCrate,
    findWorkshop,
    openSavedFarm,
    repairHouse,
    shakeWith,
    standWorkshopBuilt,
    type Farmyard,
} from "./farmyard";
import { stepAtStations } from "./workerYard";
import { setTrait } from "../writes";

//  The village bakery as the baker's tests stand it, shared by the
//  standard file and the extended sweep.

/** Where the farmer waits clear of the baker's work. */
export const awayPosition: Position = [20, 1.5, -10];

/** The baker, once she lives on the village. */
export const findBaker = ({ farm }: Farmyard): Entity | undefined =>
    farm.world
        .query(VillagerJobTrait)
        .find(
            (villager) =>
                villager.get(VillagerJobTrait)?.job === VillagerJob.Bakery,
        );

/** The baker, at work on the village. */
export const requireBaker = (yard: Farmyard): Entity =>
    findBaker(yard) ?? expect.unreachable("no baker on the village");

/** Before the bakery's door, within reach of it. */
export const bakerySide = [
    villagePlaces.bakery[0],
    villagePlaces.bakery[1] + 0.5,
    villagePlaces.bakery[2] + 0.6,
] as const;

/** The larder. */
export function findLarder({ farm }: Farmyard): Entity {
    const larder = farm.world.query(LarderTrait)[0];
    if (!larder) throw new Error("no larder on the village");
    return larder;
}

export const readLarder = (yard: Farmyard) =>
    findLarder(yard).get(LarderTrait)?.goods ?? {};

/** Stands the larder holding `goods`. */
export function stockLarder(
    yard: Farmyard,
    goods: Partial<Record<FarmItem, number>>,
) {
    setTrait(requireAuthority(yard.farm.world), findLarder(yard), LarderTrait, {
        goods,
    });
}

/** Stands `job`'s crate holding `goods`. */
export function stockCrate(
    yard: Farmyard,
    job: VillagerJob,
    goods: Partial<Record<FarmItem, number>>,
) {
    setTrait(
        requireAuthority(yard.farm.world),
        findJobCrate(yard, job),
        JobCrateTrait,
        { goods },
    );
}

export const readBakerCrate = (yard: Pick<Farmyard, "farm">) =>
    findJobCrate(yard, VillagerJob.Bakery).get(JobCrateTrait)?.goods ?? {};

/** The bakery built, the baker moved in, and the job given. */
export async function openBakeryVillage(yard: Farmyard) {
    standWorkshopBuilt(yard, villageBakery.name);
    const baker = await repairHouse(yard, VillageHouse.Baker);
    if (!baker) throw new Error("the baker did not move in");
    await shakeWith(yard, baker, awayPosition);
    return baker;
}

/** A larder of three bread puddings' batches' goods and nothing else, so
 *  the baker bakes puddings alone. */
export const puddingLarder: Partial<Record<FarmItem, number>> = {
    [FarmItem.Bread]: 18,
    [FarmItem.Milk]: 18,
    [FarmItem.Egg]: 18,
};

/** The village from a fresh save, the larder stocked with `larder`,
 *  puddings' goods by default, and the baker at work. */
export async function openWorkingBakery(
    scene: Scene,
    larder: Partial<Record<FarmItem, number>> = puddingLarder,
) {
    const yard = await openSavedFarm(scene, null, Village);
    stockLarder(yard, larder);
    await openBakeryVillage(yard);
    return yard;
}

/** Steps until the baker's batch is in the oven, the baker stood at each
 *  of her stations in place of the walk there, or walking to each where
 *  `isWalked`. Returns the oven and the game seconds of the step before
 *  she filled it. */
export function stepUntilBaking(yard: Farmyard, isWalked = false) {
    const oven = findWorkshop(yard, villageBakery.name);
    let before = readGameSeconds(yard.farm.world);
    const isBaking = () => {
        if (oven.has(JobHeldTrait)) return true;
        before = readGameSeconds(yard.farm.world);
        return false;
    };
    if (isWalked) stepUntil(yard.farm, isBaking, { maxSeconds: 240 });
    else stepAtStations(yard, requireBaker(yard), isBaking);
    return { oven, before };
}

/** The working bakery with the baker's first batch of puddings in the oven,
 *  `leftSeconds` of its bake left, the larder holding two more batches. */
export async function openOvenPartBaked(scene: Scene, leftSeconds: number) {
    const yard = await openWorkingBakery(scene);
    const { oven } = stepUntilBaking(yard);
    leaveBakeLeft(yard, oven, leftSeconds);
    return { yard, oven };
}

/** Sets her batch in `oven` to `leftSeconds` of its bake left. */
export function leaveBakeLeft(
    yard: Farmyard,
    oven: Entity,
    leftSeconds: number,
) {
    setTrait(requireAuthority(yard.farm.world), oven, WorkshopTrait, {
        waitStartAtSeconds:
            readGameSeconds(yard.farm.world) -
            breadPudding.seconds +
            leftSeconds,
    });
}

/** Steps until the baker's crate holds `item`, the baker stood at each of
 *  her stations in place of the walk there. */
export function stepUntilStacked(yard: Farmyard, item: FarmItem) {
    stepAtStations(
        yard,
        requireBaker(yard),
        () => (readBakerCrate(yard)[item] ?? 0) > 0,
    );
}

/** Steps the bakery's batch across the end of its 30 s, from a fifth of
 *  a second short of it, reading the oven on both sides, in place of
 *  waiting the bake out. Its timer must have started between `startedAfter`,
 *  the game seconds before the press or the fill, and now. */
export function crossBake(yard: Farmyard, startedAfter: number) {
    const { farm } = yard;
    const oven = findWorkshop(yard, villageBakery.name);
    expect(oven.has(WorkshopMachine.is.working)).toBe(true);
    const started = oven.get(WorkshopTrait)?.waitStartAtSeconds ?? NaN;
    expect(started).toBeGreaterThanOrEqual(startedAfter);
    expect(started).toBeLessThanOrEqual(readGameSeconds(farm.world));
    setTrait(requireAuthority(farm.world), oven, WorkshopTrait, {
        waitStartAtSeconds: readGameSeconds(farm.world) - 30 + 0.2,
    });
    stepSeconds(farm, 0.1);
    expect(oven.has(WorkshopMachine.is.working)).toBe(true);
    stepSeconds(farm, 0.15);
    expect(oven.has(WorkshopMachine.is.ready)).toBe(true);
    return oven;
}

/** Every pastry her crate and her bag hold. */
export function countBaked(yard: Farmyard) {
    const baker = findBaker(yard);
    let total = 0;
    for (const item of pastryItems)
        total +=
            (readBakerCrate(yard)[item] ?? 0) +
            (baker ? countItem(baker, item) : 0);
    return total;
}

/** Her job's waited-against-away comparison: the village with a stocked
 *  larder, opened working, its pastries counted. */
export const bakeryPace = {
    map: FarmMap.Village,
    open: openWorkingBakery,
    count: countBaked,
} as const;
