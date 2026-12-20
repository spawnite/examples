import {
    carrotCrop,
    cornCrop,
    CropHarvest,
    CropStage,
    wheatCrop,
    type CropGrowSeconds,
    type CropLook,
} from "../kits/diorama-village";
import { FarmItem } from "./items";
import { FarmMap } from "./maps";

/** A crop the farm grows, by the name its plots and the save keep. */
export enum FarmCrop {
    Wheat = "wheat",
    Carrot = "carrot",
    Corn = "corn",
}

/** A crop the farm grows: its stages' looks and seconds, how it comes
 *  up at its harvest and the mark that leaves, and the item a harvest
 *  gives, which `itemPrices` prices. */
export interface Crop {
    look: CropLook;
    growSeconds: CropGrowSeconds;
    harvest: CropHarvest;
    item: FarmItem;
}

//  Hay Day's wheat ripens in 2 minutes, its corn in 5 and its carrots in
//  10; Stardew Valley's parsnip in 4 days and its corn in 14. The farm
//  runs each as a time-lapse, so wheat's loop plays in a quarter of a
//  minute. A slower crop pays more a harvest and a little more a second:
//  wheat 48 coins in 11 s, carrots 72 in 16 s, corn 120 in 22 s. Each
//  comes up as it does by hand: wheat cut to stubble, a carrot pulled
//  with its soil, a cob snapped from its stalk.
/** Every crop the farm grows, by its name. */
export const farmCrops: Record<FarmCrop, Crop> = {
    [FarmCrop.Wheat]: {
        look: wheatCrop,
        harvest: CropHarvest.Cut,
        growSeconds: {
            [CropStage.Seeded]: 3,
            [CropStage.Sprouts]: 4,
            [CropStage.Growing]: 4,
        },
        item: FarmItem.Wheat,
    },
    [FarmCrop.Carrot]: {
        look: carrotCrop,
        harvest: CropHarvest.Pull,
        growSeconds: {
            [CropStage.Seeded]: 4,
            [CropStage.Sprouts]: 6,
            [CropStage.Growing]: 6,
        },
        item: FarmItem.Carrot,
    },
    [FarmCrop.Corn]: {
        look: cornCrop,
        harvest: CropHarvest.Snap,
        growSeconds: {
            [CropStage.Seeded]: 5,
            [CropStage.Sprouts]: 8,
            [CropStage.Growing]: 9,
        },
        item: FarmItem.Corn,
    },
};

//  Stardew Valley's crops grow by season and Hay Day's by level; here a
//  map holds its own: the farm grows wheat alone, its loop wheat, flour,
//  bread and sale, and the village every crop, carrots and corn only
//  there.
/** The crops each map's plots take, in the stake's picker's order: none
 *  on a map with no plots, as the harbour and the mine. A map of one crop
 *  takes no choice at its stakes. */
export const cropsOnMap: Record<FarmMap, readonly FarmCrop[]> = {
    [FarmMap.Farm]: [FarmCrop.Wheat],
    [FarmMap.Village]: [FarmCrop.Wheat, FarmCrop.Carrot, FarmCrop.Corn],
    [FarmMap.Harbour]: [],
    [FarmMap.Mine]: [],
    [FarmMap.MineInside]: [],
    [FarmMap.Glade]: [],
};

/** The crop a sowing on `map` plants for a character who chose `chosen`:
 *  the choice where the map takes it, and the map's first crop where it
 *  does not, so a choice made on the village waits there. A map with no
 *  plots sows nothing, and keeps the choice. */
export function readSownCrop(map: FarmMap, chosen: FarmCrop) {
    const crops = cropsOnMap[map];
    return crops.includes(chosen) ? chosen : (crops[0] ?? chosen);
}

/** What a village plot's sign sets its villager to sow: a crop, or Auto,
 *  which sows what the open requests need most. */
export enum CropChoice {
    Auto = "auto",
    Wheat = "wheat",
    Carrot = "carrot",
    Corn = "corn",
}

/** The crop each choice but Auto sows. */
export const chosenCrops: Record<
    Exclude<CropChoice, CropChoice.Auto>,
    FarmCrop
> = {
    [CropChoice.Wheat]: FarmCrop.Wheat,
    [CropChoice.Carrot]: FarmCrop.Carrot,
    [CropChoice.Corn]: FarmCrop.Corn,
};

/** The choice that sows each crop. */
export const cropChoices: Record<
    FarmCrop,
    Exclude<CropChoice, CropChoice.Auto>
> = {
    [FarmCrop.Wheat]: CropChoice.Wheat,
    [FarmCrop.Carrot]: CropChoice.Carrot,
    [FarmCrop.Corn]: CropChoice.Corn,
};

/** The choice a press on a plot's sign moves to after `choice`, in the
 *  enum's order and round again. */
export function readNextCropChoice(choice: CropChoice) {
    const choices = Object.values(CropChoice);
    return choices[(choices.indexOf(choice) + 1) % choices.length];
}
