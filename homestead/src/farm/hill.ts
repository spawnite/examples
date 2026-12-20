import {
    createQuery,
    defineTrait,
    findEntity,
    InteractedEvent,
    readEvents,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    BuildStageTrait,
    RoofTexture,
    WallTexture,
    type WorkshopCost,
} from "../kits/diorama-village";
import { harbourPlaces } from "../maps/harbourPlaces";
import {
    HouseRepairTrait,
    houseRules,
    type HouseRules,
    raiseRepairStage,
    type TownHouse,
} from "./houses";
import { VillagerJob } from "./jobs";
import { FarmItem } from "./items";

//  The harbour's hill houses, the farm's rules and not the kit's. Stardew
//  Valley's and Animal Crossing's towns open a district the player funds,
//  and the village's houses here are repaired in stages for a villager to
//  move into each. The hill opens the same way: its bridge's fence is a
//  site the player pays to take down in stages, and each of its three
//  houses is then repaired in stages, its villager moving in at the last. Every number here is a
//  first pick, to tune after playing.

/** The hill's site, the fence across its bridge: about half the quay's,
 *  which the player has paid for before the hill's jobs can work. */
export const hillRules: { cost: WorkshopCost; buildStages: number } = {
    cost: {
        coins: 300,
        items: { [FarmItem.Wood]: 10, [FarmItem.Stone]: 6 },
    },
    buildStages: 3,
};

/** One of the hill's houses, by the villager who moves in. */
export enum HillHouse {
    Stallkeeper = "stallkeeper",
    QuayHand = "quay-hand",
    Carter = "carter",
}

/** What names each hill house until its villager moves in: the three
 *  stand alike from the bridge. */
export const hillLandmark = "on the hill";

//  Dearer than the village's 150 to 400, as the ships pay double the
//  stall: each house costs about one full ship's pay, 328 to 672 coins
//  by the day's order, or 274 to 561 once the quay hand keeps his wage,
//  so the town's first ships pay for the hill.
/** Each hill house, in the order the guide suggests repairing them, on
 *  the frames the hill's layout set: west, east, then north at the lane's
 *  head. The stallkeeper and the quay hand work from the store; the
 *  carter fills it. */
export const hillHouseRules: Record<HillHouse, HouseRules> = {
    [HillHouse.Stallkeeper]: {
        villager: "Posy",
        landmark: hillLandmark,
        job: VillagerJob.Stall,
        cost: {
            coins: 450,
            items: { [FarmItem.Wood]: 12, [FarmItem.Stone]: 8 },
        },
        buildStages: 4,
        position: harbourPlaces.hillHouses[HillHouse.Stallkeeper],
        width: 6,
        depth: 5,
        wall: WallTexture.Plaster,
        roof: RoofTexture.Thatch,
        stories: 1,
        seed: 341,
        villagerSeed: 17,
    },
    [HillHouse.QuayHand]: {
        villager: "Corin",
        landmark: hillLandmark,
        job: VillagerJob.Quay,
        cost: {
            coins: 500,
            items: { [FarmItem.Wood]: 14, [FarmItem.Stone]: 10 },
        },
        buildStages: 4,
        position: harbourPlaces.hillHouses[HillHouse.QuayHand],
        width: 6,
        depth: 5,
        wall: WallTexture.Planks,
        roof: RoofTexture.Slate,
        stories: 1,
        seed: 343,
        //  The vest in plum, which no other villager wears: Posy beside
        //  him wears the vest in olive.
        villagerSeed: 22,
    },
    [HillHouse.Carter]: {
        villager: "Isla",
        landmark: hillLandmark,
        job: null,
        cost: {
            coins: 550,
            items: { [FarmItem.Wood]: 16, [FarmItem.Stone]: 12 },
        },
        buildStages: 4,
        position: harbourPlaces.hillHouses[HillHouse.Carter],
        width: 6,
        depth: 5,
        wall: WallTexture.StoneWall,
        roof: RoofTexture.RoofTiles,
        stories: 2,
        seed: 347,
        villagerSeed: 25,
        villagerKind: "miner",
    },
};

/** On the hill's site, the fence across its bridge. Its stages are the
 *  kit's `BuildStageTrait` beside it. */
export const HillSiteTrait = defineTrait("hillSite", {});

const sites = createQuery(HillSiteTrait, BuildStageTrait);

/** The hill's site, where the harbour stands. */
export const findHillSite = (world: World) => findEntity(world, sites);

/** Whether `site` stands finished: its fence gone and the hill open. */
export function isHillOpen(site: Entity | undefined) {
    const build = site?.get(BuildStageTrait);
    return !!build && build.stage >= build.buildStages;
}

/** Raises the hill's site a stage at each press that pays one; a press
 *  short of it is refused to the presser's page. */
export function takeHillPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (entity?.has(HillSiteTrait) && presser)
            raiseRepairStage(step, entity, presser);
    }
}

const hillHouses: readonly string[] = Object.values(HillHouse);

const repairs = createQuery(HouseRepairTrait, BuildStageTrait);

/** The hill house `house`, where the harbour stands. */
export const findHillHouse = (world: World, house: HillHouse) =>
    findEntity(
        world,
        repairs,
        (home) => home.get(HouseRepairTrait)?.house === house,
    );

/** Whether `house` is one of the hill's. */
export const isHillHouse = (house: TownHouse): house is HillHouse =>
    hillHouses.includes(house);

/** The rules of `house`, the village's or the hill's. */
export const readHouseRules = (house: TownHouse) =>
    isHillHouse(house) ? hillHouseRules[house] : houseRules[house];
