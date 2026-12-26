import type { Position } from "@spawnite/engine";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    type Entity,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import { GatherableTrait } from "../../src/kits/diorama-village";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import {
    JobCrateTrait,
    JobHeldTrait,
    VillagerJob,
    VillagerJobTrait,
} from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { woodlotPosition } from "../../src/farm/woodlot";
import { Village } from "../../src/scenes/Village";
import {
    findJobCrate,
    openSavedFarm,
    readPosition,
    repairHouse,
    shakeWith,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import { setTrait } from "../writes";

//  The village's woodlot as the woodcutter's tests stand it, shared by the
//  standard file and the extended sweep.

/** Where the farmer waits clear of the woodcutter's work. */
export const awayPosition: Position = [20, 1.5, -10];

/** The woodlot's spots, west to east. */
export const findSpots = ({ farm }: Farmyard) =>
    farm.world
        .query(GatherableTrait)
        .filter((spot) => spot.get(GatherableTrait)?.isPlanted)
        .sort((one, other) => readPosition(one).x - readPosition(other).x);

export const readCrate = (yard: Farmyard) =>
    findJobCrate(yard, VillagerJob.Woodlot).get(JobCrateTrait)?.goods ?? {};

/** The woodcutter moved in, the woodlot bought, and the job given. */
export async function openWoodlotVillage(yard: Farmyard) {
    await writePatchOpen(yard, woodlotPosition);
    const woodcutter = await repairHouse(yard, VillageHouse.Woodcutter);
    if (!woodcutter) throw new Error("the woodcutter did not move in");
    await shakeWith(yard, woodcutter, awayPosition);
    return woodcutter;
}

/** The village from a fresh save, the woodcutter at work. */
export async function openWorkingWoodlot(scene: Scene) {
    const yard = await openSavedFarm(scene, null, Village);
    await openWoodlotVillage(yard);
    return yard;
}

/** Every spot of the lot just sprouted with his tree, as his first round
 *  of planting leaves it; woodlotJob.test.tsx plants them live. */
export function plantEverySpot(yard: Farmyard) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    for (const spot of findSpots(yard)) {
        setTrait(authority, spot, GatherableTrait, {
            state: "sprout",
            waitStartAtSeconds: readGameSeconds(world),
            waitHeldAtSeconds: null,
        });
        addOrSetTrait(authority, spot, JobHeldTrait, {
            job: VillagerJob.Woodlot,
        });
    }
}

/** Whether `spot` holds a tree the woodcutter planted. */
export const isHis = (spot: Entity) =>
    spot.get(JobHeldTrait)?.job === VillagerJob.Woodlot;

/** Every wood and seed his crate and his bag hold. */
export function countWoodlotGoods(yard: Farmyard) {
    const woodcutter = yard.farm.world
        .query(VillagerJobTrait)
        .find(
            (each) => each.get(VillagerJobTrait)?.job === VillagerJob.Woodlot,
        );
    let total = 0;
    for (const item of [FarmItem.Wood, FarmItem.TreeSeed])
        total +=
            (readCrate(yard)[item] ?? 0) +
            (woodcutter ? countItem(woodcutter, item) : 0);
    return total;
}

/** His job's waited-against-away comparison: the village, opened
 *  working, its wood and seeds counted. */
export const woodlotPace = {
    map: FarmMap.Village,
    open: openWorkingWoodlot,
    count: countWoodlotGoods,
} as const;
