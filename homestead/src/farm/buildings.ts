import type { Position } from "@spawnite/engine";
import {
    createQuery,
    findEntity,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    BuildStageTrait,
    readStageCost,
    type WorkshopCost,
    type WorkshopRecipe,
} from "../kits/diorama-village";
import { meadowPosition } from "../maps/farmPlaces";
import { handName } from "./farmJob";
import { findCraftStreet, craftStreetRules } from "./craftStreet";
import { jobRules } from "./farmJob";
import { isMovedIn } from "./guide";
import { goalPictures } from "./goalPictures";
import { findHillSite, hillHouseRules, hillRules, HillHouse } from "./hill";
import { findHome, homeRules, HomeTrait } from "./home";
import {
    houseRules,
    HouseRepairTrait,
    VillageHouse,
    type HouseRules,
    type TownHouse,
} from "./houses";
import { itemNames, isFarmItem } from "./items";
import { VillagerJob } from "./jobs";
import { readKeptMap } from "./keptLand";
import { FarmMap, FarmMapTrait } from "./maps";
import { PatchTrait, patchPrices } from "./plot";
import { innNightPrice } from "./sleep";
import { findQuay, quayRules } from "./quay";
import { readReputation, readWorkshopStage, workshopPlaces } from "./requests";
import { readPlaceKey, villagePatches, woodlotName } from "./villagePatches";
import { bakery, farmWorkshops, mill, villageBakery } from "./workshops";

//  Anno 1800's construction menu and Satisfactory's build menu list each
//  building with its cost; Stardew Valley's Robin lists each with its
//  bill. The book lists every building and site each map holds, from the
//  game's own costs and stages, so a cost changed is a book changed.

/** What a building's next press takes, or its whole cost. */
export type BuildingBill = WorkshopCost;

/** Where a building stands now. */
export interface BuildingProgress {
    isBuilt: boolean;
    /** The stages raised and of how many, where it rises in stages and
     *  has begun or can. */
    stage?: number;
    stages?: number;
    /** What its next press takes, where one raises or buys it. */
    next?: BuildingBill;
    /** The board's trust held against the mark its resident moves in
     *  at, for the cottage. */
    trust?: { have: number; need: number };
}

/** One building or site in the book. */
export interface BuildingEntry {
    /** Unique among the book's buildings, such as `workshop:mill`. */
    id: string;
    map: FarmMap;
    name: string;
    /** Its name until it stands built, where that differs: a house's,
     *  named by what stands beside it until its villager moves in. */
    unbuiltName?: string;
    image: string;
    /** What it makes or who it houses, as a phrase: "Makes flour". */
    makes: string;
    /** The job whose villager works it, where one does, but a house's,
     *  whose villager its phrase names. */
    job?: VillagerJob;
    /** Its whole cost, where it has one; a price before a repair, for
     *  the player's house. */
    whole?: BuildingBill;
    price?: number;
    /** The building whose finish opens it, on its map. */
    after?: string;
    readProgress: (world: World) => BuildingProgress;
}

/** Whether `map` is the one that stands now. */
const isStanding = (world: World, map: FarmMap) =>
    world.get(FarmMapTrait)?.map === map;

/** The progress of a build raised in stages: built at the last, else
 *  the next stage's share. */
function readStaged(
    build: Pick<WorkshopRecipe, "cost" | "buildStages">,
    stage: number,
): BuildingProgress {
    const stages = build.buildStages ?? 1;
    return stage >= stages
        ? { isBuilt: true, stage, stages }
        : { isBuilt: false, stage, stages, next: readStageCost(build, stage) };
}

/** A site's stages: its entity's where its map stands, else its map's
 *  kept land's. */
function readSiteStage(
    world: World,
    map: FarmMap,
    site: Entity | undefined,
    kept: (land: NonNullable<ReturnType<typeof readKeptMap>>) => number,
) {
    if (isStanding(world, map)) return site?.get(BuildStageTrait)?.stage ?? 0;
    const land = readKeptMap(world, map);
    return land ? kept(land) : 0;
}

const repairs = createQuery(HouseRepairTrait, BuildStageTrait);

/** The stages `house`'s repair stands raised by, the village's or the
 *  hill's: the house's own where its map stands, else the kept land's. */
function readTownHouseStage(world: World, map: FarmMap, house: TownHouse) {
    const rules: HouseRules = isVillageHouse(house)
        ? houseRules[house]
        : hillHouseRules[house];
    const [x, , z] = rules.position;
    const at = readPlaceKey(x, z);
    return readSiteStage(
        world,
        map,
        findEntity(
            world,
            repairs,
            (home) => home.get(HouseRepairTrait)?.house === house,
        ),
        (land) => land.houses.find((kept) => kept.at === at)?.stage ?? 0,
    );
}

const villageHouses: readonly string[] = Object.values(VillageHouse);

const isVillageHouse = (house: TownHouse): house is VillageHouse =>
    villageHouses.includes(house);

const patches = createQuery(PatchTrait, TransformTrait);

/** Whether the locked plot at `position` on `map` stands bought. */
function isPatchOpen(world: World, map: FarmMap, position: Position) {
    const [x, , z] = position;
    if (!isStanding(world, map))
        return !!readKeptMap(world, map)?.open.includes(readPlaceKey(x, z));
    return !!findEntity(world, patches, (patch) => {
        const at = patch.get(TransformTrait)?.position;
        return at?.x === x && at.z === z;
    })?.get(PatchTrait)?.open;
}

/** A locked plot's entry: bought for its price at its sign. */
function patchEntry(options: {
    id: string;
    map: FarmMap;
    name: string;
    image: string;
    makes: string;
    job?: VillagerJob;
    position: Position;
    price: number;
}): BuildingEntry {
    const { position, price, ...entry } = options;
    const { map } = entry;
    return {
        ...entry,
        whole: { coins: price, items: {} },
        readProgress: (world) =>
            isPatchOpen(world, map, position)
                ? { isBuilt: true }
                : { isBuilt: false, next: { coins: price, items: {} } },
    };
}

/** What each house gives, after its villager's name. */
const houseWorks: Record<TownHouse, string> = {
    [VillageHouse.Farmhand]: "the fields",
    [VillageHouse.Woodcutter]: "the woodlot",
    [VillageHouse.Baker]: "the village bakery",
    [VillageHouse.CartDriver]: "the cart",
    [HillHouse.Stallkeeper]: "the till",
    [HillHouse.QuayHand]: "ship loading",
    [HillHouse.Carter]: "",
};

/** The id of the hill's site, which opens the hill's houses. */
const hillId = "site:hill";

/** A town house's entry: repaired in stages for its villager. */
function houseEntry(map: FarmMap, house: TownHouse): BuildingEntry {
    const rules = isVillageHouse(house)
        ? houseRules[house]
        : hillHouseRules[house];
    const work = houseWorks[house];
    return {
        id: `house:${house}`,
        map,
        name: `${rules.villager}'s house`,
        unbuiltName: `House ${rules.landmark}`,
        image: goalPictures.cottage,
        makes: work
            ? `Houses ${rules.villager}, for ${work}`
            : `Houses ${rules.villager}`,
        whole: rules.cost,
        after: isVillageHouse(house) ? undefined : hillId,
        readProgress: (world) =>
            readStaged(rules, readTownHouseStage(world, map, house)),
    };
}

/** What a workshop makes, its goods by name: "Makes flour" for
 *  the mill. */
function readWorkshopGoods(workshop: WorkshopRecipe) {
    const names = [workshop, ...(workshop.alsoMakes ?? [])].flatMap(
        ({ output }) =>
            isFarmItem(output.item)
                ? [itemNames[output.item].many.toLowerCase()]
                : [],
    );
    const last = names.pop();
    return `Makes ${names.length > 0 ? `${names.join(", ")} and ${last}` : last}`;
}

/** The id of the workshop recipe named `name`'s entry. */
export const readWorkshopBuildingId = (name: string) => `workshop:${name}`;

/** Each workshop's name and picture in the book, and the job that
 *  works it, by its recipe's name. */
const workshopLooks: Record<
    string,
    { name: string; image: string; job: VillagerJob }
> = {
    [mill.name]: {
        name: "Mill",
        image: goalPictures.mill,
        job: VillagerJob.Farm,
    },
    [bakery.name]: {
        name: "Bakery",
        image: goalPictures.bakery,
        job: VillagerJob.Farm,
    },
    [villageBakery.name]: {
        name: "Village bakery",
        image: goalPictures.bakery,
        job: VillagerJob.Bakery,
    },
};

/** Each workshop's entry: the mill, the bakery and the village bakery. */
const workshopEntries: BuildingEntry[] = farmWorkshops.map((workshop) => {
    const map = workshopPlaces[workshop.name]?.map;
    const look = workshopLooks[workshop.name];
    if (!map || !look)
        throw new Error(
            `buildings: the workshop "${workshop.name}" has no map or no look in the book: add it to workshopPlaces in requests.ts and workshopLooks in buildings.ts.`,
        );
    return {
        id: readWorkshopBuildingId(workshop.name),
        map,
        ...look,
        makes: readWorkshopGoods(workshop),
        whole: workshop.cost,
        readProgress: (world) =>
            readStaged(workshop, readWorkshopStage(world, workshop.name)),
    };
});

const cottageEntry: BuildingEntry = {
    id: "cottage",
    map: FarmMap.Farm,
    name: "Cottage",
    image: goalPictures.cottage,
    makes: `Houses ${handName}`,
    readProgress: (world) => {
        //  Hazel moves in before the road to the village opens, so off
        //  the farm she lives in it.
        if (!isStanding(world, FarmMap.Farm) || isMovedIn(world))
            return { isBuilt: true };
        return {
            isBuilt: false,
            trust: {
                have: readReputation(world),
                need: jobRules.reputationMark,
            },
        };
    },
};

/** A building that stands from the start, with nothing to build. */
const standingEntry = (
    id: string,
    name: string,
    image: string,
    makes: string,
): BuildingEntry => ({
    id,
    map: FarmMap.Village,
    name,
    image,
    makes,
    readProgress: () => ({ isBuilt: true }),
});

const homeEntry: BuildingEntry = {
    id: "home",
    map: FarmMap.Village,
    name: "Your house",
    image: goalPictures.bed,
    makes: "A free bed",
    whole: homeRules.cost,
    price: homeRules.price,
    readProgress: (world) => {
        const home = isStanding(world, FarmMap.Village)
            ? findHome(world)
            : undefined;
        const kept = home
            ? {
                  isBought: !!home.get(HomeTrait)?.isBought,
                  stage: home.get(BuildStageTrait)?.stage ?? 0,
              }
            : readKeptMap(world, FarmMap.Village)?.home;
        if (!kept?.isBought)
            return {
                isBuilt: false,
                next: { coins: homeRules.price, items: {} },
            };
        return readStaged(homeRules, kept.stage);
    },
};

/** A site raised in stages on the harbour: the quay, the hill's fence or
 *  the craft street. */
function harbourSite(options: {
    id: string;
    name: string;
    image: string;
    makes: string;
    rules: { cost: WorkshopCost; buildStages: number };
    find: (world: World) => Entity | undefined;
    kept: (land: NonNullable<ReturnType<typeof readKeptMap>>) => number;
}): BuildingEntry {
    const { rules, find, kept, ...entry } = options;
    return {
        ...entry,
        map: FarmMap.Harbour,
        whole: rules.cost,
        readProgress: (world) =>
            readStaged(
                rules,
                readSiteStage(world, FarmMap.Harbour, find(world), kept),
            ),
    };
}

/** Every building and site in the book, by map, in the order the guide
 *  leads to them. */
export const bookBuildings: readonly BuildingEntry[] = [
    ...workshopEntries.filter(({ map }) => map === FarmMap.Farm),
    cottageEntry,
    patchEntry({
        id: "plot:meadow",
        map: FarmMap.Farm,
        name: "Meadow plot",
        image: goalPictures.plot,
        makes: "A second plot",
        position: meadowPosition,
        price: patchPrices.meadow,
    }),
    ...Object.values(VillageHouse).map((house) =>
        houseEntry(FarmMap.Village, house),
    ),
    ...workshopEntries.filter(({ map }) => map === FarmMap.Village),
    ...villagePatches.map(({ name, position, price }) =>
        name === woodlotName
            ? patchEntry({
                  id: `plot:${name}`,
                  map: FarmMap.Village,
                  name: "Woodlot",
                  image: goalPictures.tree,
                  makes: "Six tree spots",
                  job: VillagerJob.Woodlot,
                  position,
                  price,
              })
            : patchEntry({
                  id: `plot:${name}`,
                  map: FarmMap.Village,
                  name: `${name.charAt(0).toUpperCase()}${name.slice(1)} plot`,
                  image: goalPictures.plot,
                  makes: "A plot",
                  job: VillagerJob.Fields,
                  position,
                  price,
              }),
    ),
    homeEntry,
    standingEntry("barn", "Barn", goalPictures.barn, "Makes eggs and milk"),
    standingEntry(
        "orchard",
        "Orchard",
        goalPictures.orchard,
        "Grows apples and pears",
    ),
    standingEntry(
        "inn",
        "Inn",
        goalPictures.bed,
        `A bed for ${innNightPrice} coins`,
    ),
    harbourSite({
        id: "site:quay",
        name: "Quay",
        image: goalPictures.ship,
        makes: "Brings ships and the store",
        rules: quayRules,
        find: findQuay,
        kept: (land) => land.quay?.stage ?? 0,
    }),
    harbourSite({
        id: hillId,
        name: "Hill gate",
        image: goalPictures.road,
        makes: "Opens the hill",
        rules: hillRules,
        find: findHillSite,
        kept: (land) => land.hill?.stage ?? 0,
    }),
    ...Object.values(HillHouse).map((house) =>
        houseEntry(FarmMap.Harbour, house),
    ),
    harbourSite({
        id: "site:craft-street",
        name: "Craft street",
        image: goalPictures.stall,
        makes: "Opens the cooper, cartwright, tinker and forge",
        rules: craftStreetRules,
        find: findCraftStreet,
        kept: (land) => land.craftStreet?.stage ?? 0,
    }),
];

/** The building `id` names, or none. */
export const findBookBuilding = (id: string) =>
    bookBuildings.find((entry) => entry.id === id);

/** Whether `entry` stands open to build: its map open, and what opens
 *  it on its map finished. */
export function isBuildingReachable(world: World, entry: BuildingEntry) {
    if (!entry.after) return true;
    return !!findBookBuilding(entry.after)?.readProgress(world).isBuilt;
}
