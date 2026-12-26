import type { Position } from "@spawnite/engine";
import {
    addOrSetTrait,
    readGameSeconds,
    requireAuthority,
    stepUntil,
    type Entity,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import { RequestBoardTrait } from "../../src/kits/diorama-village";
import { CropChoice, FarmCrop } from "../../src/farm/crops";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import {
    JobCrateTrait,
    JobHeldTrait,
    VillagerJob,
    VillagerJobTrait,
} from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import {
    PlotCropChoiceTrait,
    PlotTrait,
    type PlotState,
} from "../../src/farm/plot";
import { requestSlots } from "../../src/farm/requests";
import { Village } from "../../src/scenes/Village";
import {
    farmRoadPosition,
    findBoard,
    findJobCrate,
    harvestCount,
    openSavedFarm,
    travel,
    repairHouse,
    shakeWith,
    stepCropStages,
    type Farmyard,
} from "./farmyard";
import { keepHarbourAsking } from "./minerYard";
import { setTrait } from "../writes";

//  The village's fields as the farmhand's tests stand them, shared by the
//  standard file and the extended sweep.

/** The farmhand, once he lives on the village. */
export const findFarmhand = ({ farm }: Farmyard): Entity | undefined =>
    farm.world
        .query(VillagerJobTrait)
        .find(
            (villager) =>
                villager.get(VillagerJobTrait)?.job === VillagerJob.Fields,
        );

/** The fields' crate. */
export const findCrate = (yard: Pick<Farmyard, "farm">) =>
    findJobCrate(yard, VillagerJob.Fields);

export const readCrate = (yard: Pick<Farmyard, "farm">) =>
    findCrate(yard).get(JobCrateTrait)?.goods ?? {};

/** The village's plots. */
export const findPlots = ({ farm }: Farmyard): readonly Entity[] =>
    farm.world.query(PlotTrait);

/** Sets every open village plot's sign to `choice`. */
export function chooseEvery(yard: Farmyard, choice: CropChoice) {
    const authority = requireAuthority(yard.farm.world);
    for (const plot of findPlots(yard))
        setTrait(authority, plot, PlotCropChoiceTrait, { choice });
}

/** Where the farmer waits clear of the farmhand's work. */
const awayPosition: Position = [20, 1.5, -10];

/** A village whose farmhand has moved in and holds the job. */
export async function openFieldsVillage(yard: Farmyard) {
    const farmhand = await repairHouse(yard, VillageHouse.Farmhand);
    if (!farmhand) throw new Error("the farmhand did not move in");
    await shakeWith(yard, farmhand, awayPosition);
    return farmhand;
}

/** Every unit of the fields' goods his crate and his bag hold. */
export function countHarvested(yard: Farmyard) {
    const farmhand = findFarmhand(yard);
    let total = 0;
    for (const item of [FarmItem.Wheat, FarmItem.Carrot, FarmItem.Corn])
        total +=
            (readCrate(yard)[item] ?? 0) +
            (farmhand ? countItem(farmhand, item) : 0);
    return total;
}

/** The village from a fresh save, its plots under corn signs and the
 *  farmhand at work. */
export async function openCornFields(scene: Scene) {
    const yard = await openSavedFarm(scene, null, Village);
    chooseEvery(yard, CropChoice.Corn);
    await openFieldsVillage(yard);
    return yard;
}

/** His job's waited-against-away comparison: the village under corn
 *  signs, opened working, its crops counted. */
export const fieldsPace = {
    map: FarmMap.Village,
    open: openCornFields,
    count: countHarvested,
} as const;

/** The village from a fresh save, reached by the road, the harbour's
 *  board asking for `request` as the player left it. No other board asks
 *  for anything, so Auto reads that one request. */
export async function openVillageAsking(scene: Scene, request: string) {
    const farm = await openSavedFarm(scene, null);
    const now = readGameSeconds(farm.farm.world);
    //  The board's slots wait out their new request's wait from now,
    //  longer than the walk to the road.
    setTrait(
        requireAuthority(farm.farm.world),
        findBoard(farm),
        RequestBoardTrait,
        {
            slots: Array.from({ length: requestSlots }, () => ({
                request: null,
                waitStartAtSeconds: now,
            })),
        },
    );
    keepHarbourAsking(farm, request);
    const village = await travel(scene, farm, farmRoadPosition);
    const authority = requireAuthority(village.farm.world);
    for (const board of village.farm.world.query(RequestBoardTrait))
        setTrait(authority, board, RequestBoardTrait, { slots: [] });
    return { ...village, session: farm.session };
}

/** A crop of Rowan's as a test stands it: its crop and stage, and the
 *  seconds it has waited in that stage, unwatered. */
export interface HisCrop {
    crop: FarmCrop;
    state: PlotState;
    waitedSeconds: number;
}

/** Leaves every village plot but the first few to the player, a crop of
 *  the player's growing in each, and the first few to Rowan under corn
 *  signs: each with the crop `crops` gives it, or fallow past its end. */
export function standHisPlots(
    yard: Farmyard,
    crops: readonly (HisCrop | null)[],
) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const all = findPlots(yard);
    const his = all.slice(0, crops.length);
    for (const plot of all.slice(crops.length))
        setTrait(authority, plot, PlotTrait, {
            state: "growing",
            planted: harvestCount,
            crop: FarmCrop.Carrot,
        });
    his.forEach((plot, index) => {
        setTrait(authority, plot, PlotCropChoiceTrait, {
            choice: CropChoice.Corn,
        });
        const crop = crops[index];
        if (!crop) {
            setTrait(authority, plot, PlotTrait, {
                state: "fallow",
                planted: 0,
                waitStartAtSeconds: null,
            });
            return;
        }
        setTrait(authority, plot, PlotTrait, {
            state: crop.state,
            planted: harvestCount,
            crop: crop.crop,
            waitStartAtSeconds:
                crop.state === "ripe"
                    ? null
                    : readGameSeconds(world) - crop.waitedSeconds,
            waitHeldAtSeconds: null,
        });
        addOrSetTrait(authority, plot, JobHeldTrait, {
            job: VillagerJob.Fields,
        });
    });
    return his;
}

/** Grows a plot of his through each stage left, as farmyard's `growRipe`
 *  does, and steps on until he has harvested it, which he does the step it
 *  ripens where he stands by it. */
export function growToHarvest(yard: Farmyard, plot: Entity) {
    stepCropStages(yard, plot);
    stepUntil(yard.farm, () => plot.get(PlotTrait)?.state === "stubble", {
        maxSeconds: 60,
    });
}
