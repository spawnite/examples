import {
    createQuery,
    findEntity,
    Not,
    type World,
} from "@spawnite/engine/core";
import {
    DebrisKind,
    GatherableKind,
    readGoodInputs,
    type WorkshopRecipe,
} from "../kits/diorama-village";
import {
    driftGlowcaps,
    findNodeRoom,
    geodeFinds,
    mineCaches,
    veinLoad,
} from "./mineInside";
import { MineDoor, MineRoom, roomDoors } from "./mineRooms";
import { barnRules } from "./barn";
import { handName } from "./farmJob";
import { cropsOnMap, farmCrops } from "./crops";
import {
    debrisYields,
    readSpotRules,
    treeSeedDrop,
    type GatherableSpot,
} from "./gathering";
import { HillHouse, hillHouseRules } from "./hill";
import { houseRules } from "./houses";
import {
    FarmItem,
    foundryOres,
    isFarmItem,
    itemOrder,
    itemPrices,
    listItemCounts,
    type FarmItemCount,
} from "./items";
import { standSpots } from "./stands";
import { JobTrait, VillagerJob, VillagerJobTrait } from "./jobs";
import { SavedLandTrait } from "./keptLand";
import { FarmMap, FarmMapTrait, isMapOpen, LeftMapTrait } from "./maps";
import { orchardRules, orchardSpots } from "./orchard";
import { foundryShipOrders, shipOrders } from "./quay";
import {
    farmRequests,
    isWorkshopStanding,
    readRequestMap,
    workshopPlaces,
} from "./requests";
import { villagerJobs } from "./villagerJobs";
import { treeSeedPrice, woodlotTree } from "./woodlot";
import { bakery, farmWorkshops, mill, villageBakery } from "./workshops";
import { isMouthOpen } from "./mineDoors";
import { ForgeTool, isEveryToolForged } from "./forged";
import { isFoundryOpen } from "./foundry";
import { isShelfFull, shelfRules } from "./mineFinds";
import { isFarmHeld, readStallPrice } from "./plot";
import { isFarmCleared } from "./areas";

//  Anno 1800's production chain shows grain farm, flour mill and bakery
//  under bread, and Factorio's Factoriopedia lists what makes an item and
//  what it goes into, each input a link. The book reads both ends from
//  the game's own recipes, crops, barn, orchard, stands and jobs, so a
//  recipe changed is a book changed, with no second table to drift.

/** A place a good is grown, made, gathered or bought. */
export enum BookPlace {
    Plot = "plot",
    Orchard = "orchard",
    Barn = "barn",
    Mill = "mill",
    Bakery = "bakery",
    VillageBakery = "village-bakery",
    Oaks = "oaks",
    Boulders = "boulders",
    Seams = "seams",
    Workings = "workings",
    Drift = "drift",
    Grotto = "grotto",
    Crystals = "crystals",
    Vein = "vein",
    Geodes = "geodes",
    Caches = "caches",
    Stumps = "stumps",
    Rocks = "rocks",
    Woodlot = "woodlot",
    SeedBin = "seed-bin",
}

/** One way a good comes: where, on which map, what a run takes, what it
 *  gives, and how long it runs. */
export interface GoodSource {
    place: BookPlace;
    map: FarmMap;
    inputs: readonly FarmItemCount[];
    /** What one run gives: a batch's unit, a feeding's eggs, a tree's
     *  crown. */
    output: FarmItemCount;
    /** The most a run gives, where it gives a few, such as a felled oak's
     *  1 to 2 wood. */
    upTo?: number;
    /** The seconds a run takes, or null where it gives at the next dawn,
     *  as the barn does. */
    seconds: number | null;
    /** The workshop that must stand, where one makes it. */
    workshop?: WorkshopRecipe;
    /** The coins one costs, where it is bought rather than made. */
    coins?: number;
    /** The share of runs that give it, where a run gives it by chance,
     *  such as a felled tree's seed.
     *  @defaultValue `1` */
    chance?: number;
    /** Whether it gives once and never again, as the meadow's debris
     *  clears. */
    isOnce?: boolean;
    /** The mine's door whose room it stands in, which must stand open,
     *  where it is in one room of the mine's inside. */
    door?: MineDoor;
}

/** A farm item count from a kit's item count, whose item is any string:
 *  every recipe here names a farm item, so another is a mistake in the
 *  recipe, caught as the module loads. */
function requireFarmCount({
    item,
    count,
}: {
    item: string;
    count: number;
}): FarmItemCount {
    if (!isFarmItem(item))
        throw new Error(
            `book: a recipe names "${item}", which is no farm item: name a FarmItem in workshops.ts.`,
        );
    return { item, count };
}

/** Where each workshop stands in the book. */
export const workshopBookPlaces: Record<string, BookPlace> = {
    [mill.name]: BookPlace.Mill,
    [bakery.name]: BookPlace.Bakery,
    [villageBakery.name]: BookPlace.VillageBakery,
};

const sum = (values: Record<string, number>) =>
    Object.values(values).reduce((total, value) => total + value, 0);

/** What every workshop bakes or grinds: its own good, then each it also
 *  makes. */
const workshopSources: GoodSource[] = farmWorkshops.flatMap((workshop) => {
    const place = workshopBookPlaces[workshop.name];
    const map = workshopPlaces[workshop.name]?.map;
    if (!place || !map)
        throw new Error(
            `book: the workshop "${workshop.name}" has no place in the book or no map: add it to workshopBookPlaces in book.ts and workshopPlaces in requests.ts.`,
        );
    return [workshop, ...(workshop.alsoMakes ?? [])].map((good) => ({
        place,
        map,
        inputs: readGoodInputs(good).map(requireFarmCount),
        output: requireFarmCount(good.output),
        seconds: good.seconds,
        workshop,
    }));
});

/** What each map's plots grow, a crop to a sown cell. */
const plotSources: GoodSource[] = Object.values(FarmMap).flatMap((map) =>
    cropsOnMap[map].map((crop) => ({
        place: BookPlace.Plot,
        map,
        inputs: [],
        output: { item: farmCrops[crop].item, count: 1 },
        seconds: sum(farmCrops[crop].growSeconds),
    })),
);

/** What the barn gives at the dawn after a feeding. */
const barnSources: GoodSource[] = [
    { item: FarmItem.Egg, count: barnRules.eggs },
    { item: FarmItem.Milk, count: barnRules.milk },
].map((output) => ({
    place: BookPlace.Barn,
    map: FarmMap.Village,
    inputs: [{ item: FarmItem.Wheat, count: barnRules.feedWheat }],
    output,
    seconds: null,
}));

/** What the orchard's trees bear, a crown a pick. */
const orchardSources: GoodSource[] = [
    ...new Set(orchardSpots.map(({ item }) => item)),
].map((item) => ({
    place: BookPlace.Orchard,
    map: FarmMap.Village,
    inputs: [],
    output: { item, count: orchardRules.fruit },
    seconds: orchardRules.regrowSeconds,
}));

/** Where `spot` stands in the book: a seam in the drift's walls or the
 *  workings', the gallery's crystals, a mouth's seam, or its kind's
 *  place. */
function readStandPlace(spot: GatherableSpot) {
    if (spot.wallFace) return BookPlace.Crystals;
    if (spot.ore)
        return spot.id && findNodeRoom(spot.id) === MineRoom.Drift
            ? BookPlace.Drift
            : BookPlace.Workings;
    if (spot.seam) return BookPlace.Seams;
    return spot.kind === GatherableKind.Tree
        ? BookPlace.Oaks
        : BookPlace.Boulders;
}

/** One spot of each place, good and room a map's stand holds: the
 *  inside's seams give copper ore, coal and iron ore, and its boulders
 *  stand in two rooms behind two doors. The vein, which gives its
 *  load at the next dawn, its own sources list. */
const listStandPlaces = (spots: readonly GatherableSpot[] = []) => [
    ...new Map(
        spots.flatMap((spot) => {
            const rules = readSpotRules(spot);
            if (rules.rolled) return [];
            const room = (spot.id && findNodeRoom(spot.id)) ?? "";
            return [
                [
                    `${readStandPlace(spot)}:${rules.gives.item}:${room}`,
                    { spot, rules },
                ] as const,
            ];
        }),
    ).values(),
];

/** What each map's stand gives, each place once a map: a fell's wood
 *  and, by chance, its seed, a split boulder's stone and a seam's ore. */
const standSources: GoodSource[] = Object.values(FarmMap).flatMap((map) =>
    listStandPlaces(standSpots[map]).flatMap(({ spot, rules }) => {
        const { gives, drop, depletedSeconds, regrowSeconds } = rules;
        const room = spot.id ? findNodeRoom(spot.id) : null;
        const source = {
            place: readStandPlace(spot),
            map,
            inputs: [],
            seconds: depletedSeconds + regrowSeconds,
            ...(room && { door: roomDoors[room] }),
        };
        return [
            {
                ...source,
                output: requireFarmCount({
                    item: gives.item,
                    count: gives.min,
                }),
                upTo: gives.max,
            },
            ...(drop
                ? [
                      {
                          ...source,
                          output: requireFarmCount({
                              item: drop.item,
                              count: 1,
                          }),
                          chance: drop.chance,
                      },
                  ]
                : []),
        ];
    }),
);

/** What the mine's inside gives besides its seams and crystals, as the
 *  design's table of finds sets it (call 10 a): the vein's load at the
 *  next dawn, the grotto's glowcaps each dawn, each geode's find by its
 *  chance, and the caches' goods, once. */
const insideSources: GoodSource[] = [
    ...[
        { item: FarmItem.CopperOre, count: veinLoad.copperOre },
        { item: FarmItem.Amethyst, count: veinLoad.amethyst },
    ].map((output) => ({
        place: BookPlace.Vein,
        map: FarmMap.MineInside,
        inputs: [],
        output,
        seconds: null,
        door: MineDoor.Ledge,
    })),
    {
        place: BookPlace.Vein,
        map: FarmMap.MineInside,
        inputs: [],
        output: { item: FarmItem.Ruby, count: 1 },
        seconds: null,
        chance: veinLoad.rubyChance,
        door: MineDoor.Ledge,
    },
    {
        place: BookPlace.Grotto,
        map: FarmMap.MineInside,
        inputs: [],
        output: { item: FarmItem.Glowcaps, count: driftGlowcaps.length },
        seconds: null,
        door: MineDoor.West,
    },
    ...geodeFinds.flatMap(({ reward, chance }) =>
        reward.map(({ item, count }) => ({
            place: BookPlace.Geodes,
            map: FarmMap.MineInside,
            inputs: [],
            output: requireFarmCount({ item, count }),
            seconds: null,
            chance,
        })),
    ),
    ...mineCaches.flatMap(({ items, spot }) =>
        items.map(({ item, count }) => ({
            place: BookPlace.Caches,
            map: FarmMap.MineInside,
            inputs: [],
            output: requireFarmCount({ item, count }),
            seconds: null,
            isOnce: true,
            door: roomDoors[spot.room],
        })),
    ),
];

/** Where each kind of the meadow's debris stands in the book. */
const debrisPlaces: Partial<Record<DebrisKind, BookPlace>> = {
    [DebrisKind.Stump]: BookPlace.Stumps,
    [DebrisKind.Rock]: BookPlace.Rocks,
};

/** What the farm meadow's stumps and rocks give, once each. */
const debrisSources: GoodSource[] = Object.values(DebrisKind).flatMap(
    (kind) => {
        const gives = debrisYields[kind];
        const place = debrisPlaces[kind];
        if (!gives || !place) return [];
        return [
            {
                place,
                map: FarmMap.Farm,
                inputs: [],
                output: requireFarmCount({
                    item: gives.item,
                    count: gives.min,
                }),
                upTo: gives.max,
                seconds: null,
                isOnce: true,
            },
        ];
    },
);

/** What the woodlot's planted trees give, a fell's wood and by chance
 *  its seed, and the seed bin's seed for its coins. */
const plantedSources: GoodSource[] = [
    {
        place: BookPlace.Woodlot,
        map: FarmMap.Village,
        inputs: [requireFarmCount({ item: woodlotTree.plant.item, count: 1 })],
        output: requireFarmCount({
            item: woodlotTree.gives.item,
            count: woodlotTree.gives.min,
        }),
        upTo: woodlotTree.gives.max,
        seconds: sum(woodlotTree.plant.growSeconds),
    },
    ...(woodlotTree.drop
        ? [
              {
                  place: BookPlace.Woodlot,
                  map: FarmMap.Village,
                  inputs: [
                      requireFarmCount({
                          item: woodlotTree.plant.item,
                          count: 1,
                      }),
                  ],
                  output: requireFarmCount({
                      item: woodlotTree.drop.item,
                      count: 1,
                  }),
                  seconds: sum(woodlotTree.plant.growSeconds),
                  chance: woodlotTree.drop.chance,
              },
          ]
        : []),
    {
        place: BookPlace.SeedBin,
        map: FarmMap.Farm,
        inputs: [],
        output: requireFarmCount({ item: treeSeedDrop.item, count: 1 }),
        seconds: null,
        coins: treeSeedPrice,
    },
];

/** Every way any good comes, in the land's order: plots, the orchard,
 *  the barn, the workshops, the stands, the meadow's debris, then the
 *  woodlot and the seed bin. */
export const goodSources: readonly GoodSource[] = [
    ...plotSources,
    ...orchardSources,
    ...barnSources,
    ...workshopSources,
    ...standSources,
    ...insideSources,
    ...debrisSources,
    ...plantedSources,
];

/** Each good's ways, filed once, so a read in a step makes no list. */
const sourcesByGood = new Map<FarmItem, readonly GoodSource[]>();
for (const source of goodSources)
    sourcesByGood.set(source.output.item, [
        ...(sourcesByGood.get(source.output.item) ?? []),
        source,
    ]);

/** The ways `item` comes. */
export const readGoodSources = (item: FarmItem): readonly GoodSource[] =>
    sourcesByGood.get(item) ?? [];

//  A job's own record names the goods it stacks and its map, not every
//  station it walks to: Hazel stacks bread, and grinds and sows on the
//  way. So a job runs a way on its map that gives one of its goods, and
//  each way up the chain from it that feeds it alone, as wheat feeds the
//  mill and flour the bakery. A pastry's oven takes several goods from
//  the larder, which other jobs and the player fill, so a chain stops
//  there.
/** The door of the one room of the mine's inside a job works, where it
 *  works one: Isla mines the workings' seams and boulders alone, never a
 *  find, a cache or another room's. */
const jobDoors: Partial<Record<VillagerJob, MineDoor>> = {
    [VillagerJob.Mine]: MineDoor.Main,
};

/** The one place a job works, where its map holds others that give its
 *  goods: Alder fells the woodlot's trees alone, never the village's
 *  stand. */
const jobPlaces: Partial<Record<VillagerJob, BookPlace>> = {
    [VillagerJob.Woodlot]: BookPlace.Woodlot,
};

/** Whether `job` runs `source`. */
function isRunBy(job: VillagerJob, source: GoodSource): boolean {
    const kind = villagerJobs[job];
    if (source.coins !== undefined || kind.map !== source.map) return false;
    const door = jobDoors[job];
    if (door && (source.door !== door || source.isOnce)) return false;
    const place = jobPlaces[job];
    if (place && source.place !== place) return false;
    if (kind.goods.includes(source.output.item)) return true;
    return goodSources.some(
        (fed) =>
            fed !== source &&
            fed.map === source.map &&
            fed.inputs.length === 1 &&
            fed.inputs[0]?.item === source.output.item &&
            isRunBy(job, fed),
    );
}

/** The jobs that run `source`. */
export const readSourceJobs = (source: GoodSource) =>
    Object.values(VillagerJob).filter((job) => isRunBy(job, source));

/** Each job's villager, by the house that gives the job, Hazel's by her
 *  cottage. */
const jobVillagers: Partial<Record<VillagerJob, string>> = {
    [VillagerJob.Farm]: handName,
    //  Her house gives no job: the workings' does.
    [VillagerJob.Mine]: hillHouseRules[HillHouse.Carter].villager,
};
for (const rules of [
    ...Object.values(houseRules),
    ...Object.values(hillHouseRules),
])
    if (rules.job) jobVillagers[rules.job] = rules.villager;

/** The villager who takes `job`. */
export const readJobVillager = (job: VillagerJob) => jobVillagers[job] ?? "";

const standingHands = createQuery(
    VillagerJobTrait,
    JobTrait,
    Not(LeftMapTrait),
);

/** Whether a villager holds `job`: on the map that stands, or in its
 *  map's land as the player left it. */
export function isJobHeld(world: World, job: VillagerJob) {
    const map = villagerJobs[job].map;
    if (world.get(FarmMapTrait)?.map === map)
        return !!findEntity(
            world,
            standingHands,
            (hand) => hand.get(VillagerJobTrait)?.job === job,
        );
    return world.get(SavedLandTrait)?.maps[map]?.jobs[job]?.working ?? false;
}

/** One way a good comes, the sources of one place across the maps that
 *  give alike: wheat on any plot, flour at the mill. */
export interface GoodWay {
    place: BookPlace;
    sources: readonly GoodSource[];
    /** Whether the place gives otherwise on another map, as the village's
     *  oaks give a sure 2 wood, so the way names its maps. */
    isSplit: boolean;
}

/** What a way's row shows of a source, so sources that show alike share
 *  a row. */
const readWayFacts = ({
    place,
    inputs,
    output,
    upTo,
    seconds,
    coins,
    chance,
    isOnce,
}: GoodSource) =>
    JSON.stringify([
        place,
        inputs,
        output,
        upTo,
        seconds,
        coins,
        chance,
        isOnce,
    ]);

/** The ways `item` comes, one for each place and what it gives there, in
 *  the order its sources come. */
export function readGoodWays(item: FarmItem): GoodWay[] {
    const ways = new Map<string, GoodWay>();
    for (const source of readGoodSources(item)) {
        const facts = readWayFacts(source);
        const way = ways.get(facts);
        if (way) way.sources = [...way.sources, source];
        else
            ways.set(facts, {
                place: source.place,
                sources: [source],
                isSplit: false,
            });
    }
    const all = [...ways.values()];
    return all.map((way) => ({
        ...way,
        isSplit: all.some(
            (other) => other !== way && other.place === way.place,
        ),
    }));
}

/** Whether `source` can run now: its map open, its workshop standing and
 *  each good it takes open, `seen` holding the goods already asked up
 *  the chain, so a loop of seed and tree ends. */
function isSourceOpen(
    world: World,
    source: GoodSource,
    seen: ReadonlySet<FarmItem>,
): boolean {
    if (!isMapOpen(world, source.map)) return false;
    if (source.door && !isMouthOpen(world, source.door)) return false;
    if (source.workshop && !isWorkshopStanding(world, source.workshop.name))
        return false;
    return source.inputs.every(({ item }) => isGoodOpen(world, item, seen));
}

/** Whether the player can come by `item` now, any way it comes. */
export function isGoodOpen(
    world: World,
    item: FarmItem,
    seen: ReadonlySet<FarmItem> = new Set(),
): boolean {
    if (seen.has(item)) return false;
    const next = new Set(seen).add(item);
    return readGoodSources(item).some((source) =>
        isSourceOpen(world, source, next),
    );
}

/** What a locked good waits on first: a map not opened yet, or a
 *  workshop not built, by its recipe's name. */
export type GoodLock =
    | { map: FarmMap; workshop?: never; door?: never }
    | { workshop: string; map?: never; door?: never }
    | { door: MineDoor; map?: never; workshop?: never };

/** What a good's sale at the stall waits on: the smith's three tools,
 *  the gallery's door, the miners' fossil shelf, the enemies that hold
 *  the farm, or the hoe still in the soil. */
export enum SaleLock {
    Tools = "tools",
    Gallery = "gallery",
    Shelf = "shelf",
    Stall = "stall",
    Hoe = "hoe",
}

/** Each sale lock's line on a good's page, after the lock. */
export const saleLockLines: Record<SaleLock, string> = {
    [SaleLock.Tools]: "Forge the three tools",
    [SaleLock.Gallery]: "Open the gallery",
    [SaleLock.Shelf]: "Fill the fossil shelf",
    [SaleLock.Stall]: "Beat the farm's enemies",
    [SaleLock.Hoe]: "Pull out the hoe",
};

/** The coins the stall will pay for one `item` once its sale opens, or
 *  undefined for a good it never buys: its price now, the ores', and
 *  the fossil's once the shelf is full. */
export const readLaterPrice = (item: FarmItem) =>
    item === FarmItem.Fossil ? shelfRules.fossilPrice : itemPrices[item];

/** What the stall's purchase of `item` on `world` still waits on, or
 *  null where it buys the good now or never: an ore the foundry's
 *  tools and then its gallery, a fossil the full shelf, and any good it
 *  buys the fall of the enemies that hold the farm. */
export function findSaleLock(world: World, item: FarmItem): SaleLock | null {
    if (foundryOres.includes(item) && !isFoundryOpen(world))
        return isEveryToolForged(world) ? SaleLock.Gallery : SaleLock.Tools;
    if (item === FarmItem.Fossil && !isShelfFull(world)) return SaleLock.Shelf;
    if (isFarmHeld(world) && readStallPrice(world, item) !== undefined)
        return isFarmCleared(world) ? SaleLock.Hoe : SaleLock.Stall;
    return null;
}

//  Ooblets and Factorio name what unlocks a locked entry, where Stardew
//  Valley and Animal Crossing hide it; a chain three steps deep gains
//  nothing from a hidden recipe.
/** The first thing `item` still waits on, by its first way, up its chain
 *  before its own workshop, or null where the player can come by it now. */
export function findGoodLock(
    world: World,
    item: FarmItem,
    seen: ReadonlySet<FarmItem> = new Set(),
): GoodLock | null {
    if (isGoodOpen(world, item, seen)) return null;
    const next = new Set(seen).add(item);
    const [source] = readGoodSources(item);
    if (!source) return null;
    if (!isMapOpen(world, source.map)) return { map: source.map };
    if (source.door && !isMouthOpen(world, source.door))
        return { door: source.door };
    //  Up the chain first, as the player builds it: the mill before the
    //  bakery its flour feeds.
    for (const { item: input } of source.inputs) {
        if (next.has(input)) continue;
        const lock = findGoodLock(world, input, next);
        if (lock) return lock;
    }
    if (source.workshop && !isWorkshopStanding(world, source.workshop.name))
        return { workshop: source.workshop.name };
    return null;
}

/** A request that asks for a good: its name, who asks and on which map's
 *  board, every good it asks for in the book's order, and its coins. */
export interface RequestUse {
    name: string;
    giver: string;
    map: FarmMap;
    items: readonly FarmItemCount[];
    coins: number;
}

/** Where a good goes past the stall: into another good, onto the board's
 *  requests, into the smith's tools, or onto a ship. */
export interface GoodUses {
    goods: readonly FarmItem[];
    requests: readonly RequestUse[];
    /** The tools the forge makes of it, in the forge's order. */
    tools: readonly ForgeTool[];
    /** Whether a ship's order asks for it, the foundry's among them
     *  once the foundry opens. */
    isShipped: boolean;
}

/** What `readGoodUses` takes past the good. */
export interface GoodUsesOptions {
    isFoundryOpen: boolean;
    /** The maps whose recipes count as uses, every map by default. */
    productionMaps?: readonly FarmMap[];
}

/** What `item` goes into: the goods made of it on `productionMaps`, in
 *  the book's order, then each request on either board
 *  that asks for it, as its card asks, the harbour's among the farm's
 *  table, the most coins first, then the smith's tools, and the ships,
 *  the foundry's once `isFoundryOpen`. */
export function readGoodUses(
    item: FarmItem,
    { isFoundryOpen, productionMaps = Object.values(FarmMap) }: GoodUsesOptions,
): GoodUses {
    const goods = new Set<FarmItem>();
    for (const source of goodSources)
        if (
            productionMaps.includes(source.map) &&
            source.output.item !== item &&
            source.inputs.some((input) => input.item === item)
        )
            goods.add(source.output.item);
    return {
        goods: itemOrder.filter((good) => goods.has(good)),
        requests: farmRequests
            .flatMap(({ name, giver, items, coins }) =>
                (items[item] ?? 0) > 0
                    ? [
                          {
                              name,
                              giver,
                              map: readRequestMap({ giver }),
                              items: listItemCounts(items),
                              coins,
                          },
                      ]
                    : [],
            )
            //  Hay Day's and Township's boards show each order's whole
            //  reward, as the book's row does, so the most coins come first.
            .sort((first, second) => second.coins - first.coins),
        //  The forge's offers ask for copper ore alone.
        tools: item === FarmItem.CopperOre ? Object.values(ForgeTool) : [],
        isShipped: (isFoundryOpen ? foundryShipOrders : shipOrders).some(
            ({ items }) => (items[item] ?? 0) > 0,
        ),
    };
}
