import {
    addOrSetTrait,
    addTrait,
    ControlledTrait,
    createQuery,
    DayClockTrait,
    defineSave,
    defineTrait,
    findEntity,
    Not,
    readEach,
    random,
    readGameSeconds,
    readSecondsSince,
    readTriggerOccupants,
    setTimeOfDay,
    setTrait,
    TransformTrait,
    type Authority,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { WorkerTrait } from "@spawnite/engine/orders";
import { z } from "@spawnite/schema";
import { AreaCoinsTrait } from "./areaCoins";
import {
    advanceGatherable,
    BuildStageTrait,
    DebrisTrait,
    findWorkshopGood,
    GatherableMachine,
    GatherableTrait,
    isGatherableReachable,
    RequestBoardTrait,
    ResidenceTrait,
    WorkshopMachine,
    WorkshopTrait,
    type GatherableReward,
    type GatherableState,
    type WorkshopRecipe,
    type WorkshopState,
} from "../kits/diorama-village";
import { barnRules, BarnTrait } from "./barn";
import { orchardRules, OrchardTrait } from "./orchard";
import { LarderTrait } from "./larder";
import { CropChoice, FarmCrop } from "./crops";
import {
    copyReport,
    createEmptyReport,
    isJobPending,
    isLandRestoring,
    readKeptMap,
    SavedLandTrait,
    writeKeptMap,
} from "./keptLand";
import { clearArea, FarmArea } from "./areas";
import { FarmItem, isFarmItem } from "./items";
import {
    BakeryCustomersTrait,
    BakeryMiss,
    findCounterStop,
    pastriesPerVisit,
} from "./customers";
import { customerDays } from "./days";
import { homeRules, HomeTrait } from "./home";
import { HouseRepairTrait, readHouseStage } from "./houses";
import { CraftStreetTrait, craftStreetRules } from "./craftStreet";
import { findShipOrder, QuayHandLoadTrait, QuayTrait, quayRules } from "./quay";
import { HillSiteTrait, hillHouseRules, hillRules } from "./hill";
import { readLeavingCursor } from "./keptRun";
import {
    noteClosedMove,
    readClosedMove,
    readClosedSeconds,
    readLandCoins,
    WelcomeBackTrait,
} from "./closedTime";
import { CartMiss, CartTrait, readCartRoomAtStep } from "./cart";
import { Upgrade, upgradeRules, UpgradesTrait } from "./upgrades";
import { MineMilestoneTrait, readMouthSeamName } from "./mine";
import {
    findEntityRoom,
    findNodeSpot,
    readGeodeKey,
    MineCacheTrait,
    MineGlowcapsTrait,
    MineRubbleTrait,
    MineShelfTrait,
    MineTorchTrait,
} from "./mineInside";
import { MineFindsTrait } from "./mineFinds";
import { MineDoor, MineRoom } from "./mineRooms";
import {
    clearPassedAreas,
    GuideStep,
    GuideTrait,
    isStepReached,
    readGuideStep,
} from "./guide";
import { HoeState, HoeTrait } from "./hoe";
import { GuideMoment, MomentsTrait } from "./moments";
import { readPlaceKey } from "./villagePatches";
import {
    copyRate,
    JobCrateTrait,
    JobHeldTrait,
    JobTrait,
    VillagerJob,
    VillagerJobTrait,
    type JobAdvanceOptions,
    type JobCursor,
} from "./jobs";
import {
    isPlantedState,
    PatchTrait,
    PlotCropChoiceTrait,
    PlotMachine,
    PlotTrait,
    WateredTrait,
    type PlotState,
} from "./plot";
import {
    farmRequests,
    isRequestOnMap,
    readPinnedItems,
    readSlotsPinnedItems,
    readWorkshopStage,
    requestSlots,
    requestWaitSeconds,
} from "./requests";
import {
    countStacked,
    countUp,
    createEmptyDayTally,
    createEmptyNightRun,
    DayTallyTrait,
    type ItemCounts,
} from "./tally";
import { readClockHeldSeconds, wakeHour } from "./sleep";
import { drawSpell, FarmCalendarTrait, FarmWeather } from "./weather";
import { bakery, farmWorkshops, mill } from "./workshops";
import {
    catchUpLandPart,
    clearArrivalReport,
    countArrivalRun,
} from "./arrival";
import { readKeptReady } from "./jobLand";
import { stallJobRules } from "./harbourJobs";
import { TillTrait } from "./till";
import {
    advanceJobs,
    findStandingVillager,
    readSpanStartHour,
    resumeJob,
} from "./villagerJobs";
import {
    FarmMap,
    FarmMapTrait,
    LeftMapTrait,
    RoadGateTrait,
    RoadTrait,
    signpostMaps,
    SignpostTrait,
    type RoadEnd,
} from "./maps";
import { ForgeTool, ForgedTrait } from "./forged";
import { AxePulledTrait, FelledOaksTrait } from "./gladeGoals";
import { SwordCraftedTrait } from "./benchWeapons";
import {
    postSkillFlags,
    PostTrainingTrait,
    readPostTraining,
    readPostTrainingRecord,
    type PostSkill,
} from "./postTraining";
import { DummyTrainingTrait } from "./dummyTraining";
import { findMouth, MineMouthTrait, mouthRules } from "./mineDoors";

//  The farm's land in the world's record, as the saves page homes "the
//  farm's fields", a part for each map: each piece of debris cleared, each patch opened, each
//  plot's state, its cells sown and the seconds its stage has grown, and
//  each workshop's state, its site's stage, its batch's units and the
//  seconds it has worked,
//  and the request board's slots, each slot's wait and its reputation,
//  and each tree's and boulder's swings taken and the seconds it has lain
//  depleted or regrown, and each woodlot spot's tree and the seconds it has
//  grown or its stump has waited, and the barn's feeding and the eggs and
//  milk waiting in it, and each orchard tree's fruit and the seconds a
//  bare one has regrown, and the seconds since the player left the map.
//  Beside the parts, the farm's day and its spell of weather, the hour,
//  the guide and the day's tally, one for the whole game. A part also
//  keeps each villager's standing job there and the job's crate.
//  Every piece of a part is a scene entity, found again by its place on
//  its map.
//  The page loads the record before the scene mounts, so the restore
//  keeps the land on the world and each entity takes its part as it
//  spawns, before its view mounts and would play a clearing, a fall or a
//  growth it never saw.
//  ponytail: one value for the whole farm, a few dozen places a map; a farm
//  that grows past a few thousand moves to a save with `each`, keyed scene
//  entities and a machine wait a reload keeps, as the saves page says,
//  which also keeps each level's records apart across a level change.

const plotStates = [
    "wild",
    "fallow",
    "tilled",
    "seeded",
    "sprouts",
    "growing",
    "ripe",
    "stubble",
] as const satisfies readonly PlotState[];

const savedPlot = z.object({
    at: z.string(),
    state: z.enum(plotStates),
    planted: z.int().check(z.nonnegative()),
    crop: z.enum(FarmCrop),
    /** Seconds the plot's stage has grown, where the stage grows. */
    waitedSeconds: z.nullable(z.number().check(z.nonnegative())),
    /** The stage a watering sped, which takes no second. */
    watered: z.nullable(z.enum(plotStates)),
    /** Seconds since its soil was watered, which dries over a minute. */
    wateredSecondsAgo: z.nullable(z.number().check(z.nonnegative())),
    /** The crop its sign sets its villager to sow, or Auto. */
    choice: z.enum(CropChoice),
});

/** The lessons an older save can name that no longer show. */
const retiredMoments = ["orchard", "pie"] as const;

const savedMoment = z.enum([...Object.values(GuideMoment), ...retiredMoments]);

/** The lessons of `saved` that still show. */
const keepMoments = (saved: readonly z.infer<typeof savedMoment>[]) =>
    saved.filter(
        (moment): moment is GuideMoment =>
            !retiredMoments.some((retired) => retired === moment),
    );

const workshopStates = [
    "unbuilt",
    "idle",
    "working",
    "ready",
] as const satisfies readonly WorkshopState[];

const savedWorkshop = z.object({
    at: z.string(),
    state: z.enum(workshopStates),
    units: z.int().check(z.nonnegative()),
    /** The stages its site stands raised by, which its `BuildStageTrait`
     *  holds. */
    stage: z.int().check(z.nonnegative()),
    /** Seconds its batch has worked, while it works. */
    waitedSeconds: z.nullable(z.number().check(z.nonnegative())),
    /** The good its batch makes, empty for its recipe's own. */
    good: z.string(),
});

const gatherableStates = [
    "whole",
    "depleted",
    "regrowing",
    "felled",
    "empty",
    "sprout",
    "sapling",
    "young",
] as const satisfies readonly GatherableState[];

const savedGatherable = z.object({
    at: z.string(),
    state: z.enum(gatherableStates),
    /** Swings taken while it stands whole. */
    hits: z.int().check(z.nonnegative()),
    /** Seconds it has lain depleted, regrown or grown from its seed,
     *  while it does. */
    waitedSeconds: z.nullable(z.number().check(z.nonnegative())),
    /** The reward its last swing rolled that no bag has taken yet, each
     *  good and its count in the order the bag tries them: the vein's load
     *  or a geode's find. Absent from a save written before it, and for a
     *  source that keeps none. */
    pendingReward: z.optional(
        z.nullable(
            z.array(
                z.object({
                    item: z.enum(FarmItem),
                    count: z.int().check(z.positive()),
                }),
            ),
        ),
    ),
});

const savedSlot = z.object({
    request: z.nullable(z.string()),
    /** Seconds an empty slot has waited for its next request. */
    waitedSeconds: z.nullable(z.number().check(z.nonnegative())),
});

const savedBoard = z.object({
    at: z.string(),
    slots: z.array(savedSlot),
    reputation: z.int().check(z.nonnegative()),
});

const savedBarn = z.object({
    at: z.string(),
    /** Whether its animals were fed for the next dawn. */
    fed: z.boolean(),
    /** The eggs and pails of milk waiting since the last dawn. */
    eggs: z.int().check(z.nonnegative()),
    milk: z.int().check(z.nonnegative()),
});

const savedOrchard = z.object({
    at: z.string(),
    /** The fruit on the tree, 0 once picked bare. */
    fruit: z.int().check(z.nonnegative()),
    /** Seconds a bare tree has regrown, or null while it bears. */
    regrownSeconds: z.nullable(z.number().check(z.nonnegative())),
});

const savedLarder = z.object({
    at: z.string(),
    /** The goods on its shelves. */
    goods: z.partialRecord(z.enum(FarmItem), z.int().check(z.nonnegative())),
});

const savedSpell = z.object({
    weather: z.enum(FarmWeather),
    fromHour: z.number().check(z.gte(0), z.lte(24)),
    toHour: z.number().check(z.gte(0), z.lte(24)),
});

const count = z.int().check(z.nonnegative());
const itemCounts = z.partialRecord(z.enum(FarmItem), count);

const savedTally = z.object({
    sold: itemCounts,
    saleCoins: count,
    shipped: itemCounts,
    shipCoins: count,
    filled: count,
    fillCoins: count,
    reputation: count,
    taken: itemCounts,
    bakery: z.partialRecord(
        z.enum(VillagerJob),
        z.object({
            bought: itemCounts,
            coins: count,
            missed: z.partialRecord(z.enum(BakeryMiss), count),
        }),
    ),
    carted: itemCounts,
    /** The coins each good paid. Left out, as a tally from before it
     *  was, it holds none. */
    goodsCoins: z.optional(itemCounts),
    /** The goods each villager's job stacked or sold while the player
     *  played, and the coins its sales paid. Left out, as a tally from
     *  before them, they hold none. */
    jobGoods: z.optional(z.partialRecord(z.enum(VillagerJob), itemCounts)),
    jobCoins: z.optional(z.partialRecord(z.enum(VillagerJob), count)),
    fromHours: z.nullable(z.number().check(z.nonnegative())),
});

/** Tobin's cart, one for the whole game: whether he holds the job, the
 *  loaves on it and how many of them are his wage still due, the farm hour they
 *  were loaded at, the next trip's farm hour, the last missed trip, and
 *  the loaves delivered all told and as the player last saw the
 *  village. Farm hours count from the farm's first day, as the day and
 *  the hour the record keeps read them. */
const savedCart = z
    .object({
        isHired: z.boolean(),
        //  The land's check bounds the load by the cart bought.
        load: count,
        wageDue: count,
        loadedAtHours: z.nullable(z.number().check(z.nonnegative())),
        nextTripAtHours: z.nullable(z.number().check(z.nonnegative())),
        missed: z.nullable(
            z.object({
                reason: z.enum(CartMiss),
                atHours: z.number().check(z.nonnegative()),
            }),
        ),
        delivered: count,
        seenDelivered: count,
    })
    .check(
        //  Every unload leaves bread on the cart beside the wage still
        //  due, or an empty cart.
        z.refine(
            (cart) =>
                cart.load === 0 ? cart.wageDue === 0 : cart.wageDue < cart.load,
            {
                message:
                    "the wage due is loaves on the cart, and a load holds bread beside it",
                path: ["wageDue"],
            },
        ),
        z.refine((cart) => cart.loadedAtHours === null || cart.load > 0, {
            message: "a cart on the road carries loaves",
            path: ["loadedAtHours"],
        }),
        z.refine((cart) => cart.seenDelivered <= cart.delivered, {
            message: "the loaves seen are loaves delivered",
            path: ["seenDelivered"],
        }),
    );

/** A cart whose driver holds no job, empty, as a new farm and a record
 *  from before the cart start it. */
const createIdleCart = (): z.infer<typeof savedCart> => ({
    isHired: false,
    load: 0,
    wageDue: 0,
    loadedAtHours: null,
    nextTripAtHours: null,
    missed: null,
    delivered: 0,
    seenDelivered: 0,
});

const seconds = z.number().check(z.nonnegative());

/** Whether `run`'s batch under way is one its rate can land in parts:
 *  each earlier in the batch's wait than the next, the last with the
 *  batch, their units the batch's, and those landed none of them or the
 *  first whole parts short of the last. */
function isRoundWhole({
    batch,
    landedUnits,
}: Pick<JobCursor, "batch" | "landedUnits">) {
    const rate = batch?.rate;
    const landings = rate?.landings;
    if (!rate || !landings) return landedUnits === 0;
    let units = 0;
    let laterThan = rate.readySeconds;
    let isLandedWhole = false;
    for (const landing of landings) {
        isLandedWhole ||= landedUnits === units;
        if (landing.earlierSeconds > laterThan) return false;
        laterThan = landing.earlierSeconds;
        units += landing.units;
    }
    const batchUnits = Object.values(rate.batchGoods).reduce(
        (sum, count) => sum + (count ?? 0),
        0,
    );
    return laterThan === 0 && units === batchUnits && isLandedWhole;
}

/** Each good's count, a share of a unit included, such as the woodlot's
 *  mean wood a fell. */
const itemShares = z.partialRecord(z.enum(FarmItem), seconds);

const savedRate = z.object({
    labourSeconds: seconds,
    readySeconds: seconds,
    longestStepSeconds: seconds,
    batchGoods: itemShares,
    stationUnits: z.optional(seconds),
    landings: z.optional(
        z
            .array(
                z.object({
                    units: z.int().check(z.positive()),
                    earlierSeconds: seconds,
                }),
            )
            .check(z.minLength(1)),
    ),
});

/** A batch a job started that has not landed, its `CommittedBatch`. */
const savedBatch = z.object({
    rate: savedRate,
    claimed: itemCounts,
});

/** A job's run while the player is off its map, its `JobCursor`, in
 *  seconds since the map was left. */
const savedRun = z
    .object({
        labourFromSeconds: seconds,
        stationFreeSeconds: seconds,
        landedUnits: count,
        credited: itemShares,
        batch: z.nullable(savedBatch),
        next: z.nullable(savedBatch),
        claimAtSeconds: z.nullable(seconds),
        /** Absent from a save written before it, whose run then leaves
         *  its stations as the land's timers do. */
        worked: z.optional(z.object({ atSeconds: seconds, units: seconds })),
    })
    .check(
        z.refine(isRoundWhole, {
            message:
                "a batch's parts sum to its units, the last ready with the batch, and whole parts short of the last have landed",
            path: ["landedUnits"],
        }),
    );

/** What a map's settles ran since the player left it, which the arrival's
 *  card shows with the rest: each villager's goods and coins, and the
 *  coins its sales paid. */
const savedReport = z.object({
    stacked: z.partialRecord(z.enum(VillagerJob), itemCounts),
    earned: z.partialRecord(z.enum(VillagerJob), count),
    coins: count,
});

const savedJob = z.object({
    /** Whether the villager holds the standing job. */
    working: z.boolean(),
    /** The goods the villager carries between the job's steps. */
    carried: itemCounts,
    /** The places of the plots, spots and workshops whose crop, tree or
     *  batch is the job's. */
    held: z.array(z.string()),
    /** The goods in the job's crate. */
    crate: itemCounts,
    /** The job's run while the player is off its map, kept at the
     *  leaving and moved on by each settle. Absent on the map the player
     *  stands on, and for a job its villager does not hold. */
    run: z.optional(savedRun),
});

/** A job's run while the player is off its map as the save keeps it. */
export type SavedRun = z.infer<typeof savedRun>;

/** What a map's settles ran since the player left it, as the save keeps
 *  it. */
export type SavedReport = z.infer<typeof savedReport>;

/** One villager's standing job as the save keeps it. */
export type SavedJob = z.infer<typeof savedJob>;

/** One villager's standing job as the world keeps it. */
export type KeptJob = DeepReadonly<SavedJob>;

/** A standing job never given, with an empty crate. */
export const createEmptySavedJob = (): SavedJob => ({
    working: false,
    carried: {},
    held: [],
    crate: {},
});

const savedHouse = z.object({
    at: z.string(),
    stage: z.int().check(z.nonnegative()),
});

/** The player's own house on the village: whether it is bought, and the
 *  stages its repair stands raised by, none before it is bought and at
 *  most its repair's stages after. */
const savedHome = z.discriminatedUnion("isBought", [
    z.object({ isBought: z.literal(false), stage: z.literal(0) }),
    z.object({
        isBought: z.literal(true),
        stage: z.int().check(z.nonnegative(), z.lte(homeRules.buildStages)),
    }),
]);

/** The harbour's quay: the stages its site stands raised by, the ship at
 *  it, with its order, the farm hours it docked, sails and cast off at
 *  and what is loaded, and the farm's day the last ship docked on. */
const savedQuay = z.object({
    stage: z.int().check(z.nonnegative(), z.lte(quayRules.buildStages)),
    ship: z.nullable(
        z.object({
            order: z.string().check(
                z.refine((name) => !!findShipOrder(name), {
                    message: "no ship brings this order",
                }),
            ),
            dockedAtHours: z.number().check(z.nonnegative()),
            sailsAtHours: z.number().check(z.nonnegative()),
            loaded: itemCounts,
            /** The hour it cast off, so a reload as it sails out keeps it
             *  sailing and the berth shut till it clears. */
            sailedAtHours: z.nullable(z.number().check(z.nonnegative())),
        }),
    ),
    lastDockedDay: z.int().check(z.gte(-1)),
});

/** The harbour's craft street: the stages its site stands raised by. */
const savedCraftStreet = z.object({
    stage: z.int().check(z.nonnegative(), z.lte(craftStreetRules.buildStages)),
});

/** The steps the player has bought of each upgrade, each at most its
 *  last. */
const savedUpgrades = z
    .partialRecord(z.enum(Upgrade), z.int().check(z.nonnegative()))
    .check(
        z.refine(
            (steps) =>
                (Object.entries(steps) as [Upgrade, number][]).every(
                    ([upgrade, step]) =>
                        step <= upgradeRules[upgrade].steps.length,
                ),
            { message: "an upgrade bought past its last step" },
        ),
    );

/** The harbour's hill: the stages its bridge's fence stands taken down
 *  by. */
const savedHill = z.object({
    stage: z.int().check(z.nonnegative(), z.lte(hillRules.buildStages)),
});

/** The mine's inside: the room the player last stood in, the door a
 *  crossing under way leads through, each landmark by its spot's id, the
 *  rubble with its hits and whether it stands cleared, and each cache
 *  whether it stands open and whether its reward is paid, and the
 *  player's milestones there: the first seam the player spent in each
 *  room, written at the swing, which the chapter's room pips read. */
const savedInside = z.object({
    room: z.enum(MineRoom),
    door: z.nullable(z.enum(MineDoor)),
    firstSeams: z.partialRecord(z.enum(MineRoom), z.string()),
    /** The drift's torches lit, by their spots' ids. Absent from a save
     *  written before the drift, which loads every torch out. */
    litTorches: z.optional(z.array(z.string())),
    /** The farm day each glowcap patch was last picked, by its spot's
     *  id, which grows back at the next dawn. */
    pickedGlowcaps: z.optional(z.record(z.string(), count)),
    /** The farm day the gallery's vein was cut out, or null while it
     *  stands whole or partway. */
    veinSpentOnDay: z.optional(z.nullable(count)),
    /** Each room's geode: its spot's id and the farm day it was placed. */
    geodes: z.optional(
        z.partialRecord(
            z.enum(MineRoom),
            z.object({
                spot: z.string(),
                placedOnDay: count,
                keptOnDay: z.optional(count),
            }),
        ),
    ),
    /** Whether the player has crossed the drift's bridge to its far
     *  shore, the chapter's fourth pip. */
    isDriftCrossed: z.optional(z.boolean()),
    /** Whether the player has cut the gallery's vein out, its sixth. */
    isVeinCut: z.optional(z.boolean()),
    /** Whether the player has hired Isla as the miner, its fifth. Absent
     *  from a save written before her job, which loads her not hired. */
    isMinerHired: z.optional(z.boolean()),
    rubble: z.array(
        z.object({ at: z.string(), hits: count, isCleared: z.boolean() }),
    ),
    caches: z.array(
        z.object({
            at: z.string(),
            isOpened: z.boolean(),
            isClaimed: z.boolean(),
        }),
    ),
});

/** The glade's opening: whether the axe stands pulled from its stump,
 *  the oaks felled so far, the swords made at the bench, what has landed
 *  on the breaking dummy: the string's place reached, whether a whole
 *  string landed, and the sword's skills that struck it; and whether a
 *  cut landed in the hayknot dummy's opening. */
const savedGlade = z.object({
    isAxePulled: z.boolean(),
    felledOaks: count,
    swordCrafts: count,
    post: z.optional(
        z.object({
            chainCuts: count,
            isComboLanded: z.boolean(),
            skills: z.array(
                z.enum(
                    Object.keys(postSkillFlags) as [PostSkill, ...PostSkill[]],
                ),
            ),
        }),
    ),
    isDodgeLanded: z.optional(z.boolean()),
});

/** The mine's inside as its record keeps it. */
export type SavedInside = z.infer<typeof savedInside>;

const savedMapLand = z.object({
    cleared: z.array(z.string()),
    open: z.array(z.string()),
    plots: z.array(savedPlot),
    workshops: z.array(savedWorkshop),
    boards: z.array(savedBoard),
    residents: z.array(z.string()),
    gatherables: z.array(savedGatherable),
    barns: z.array(savedBarn),
    orchards: z.array(savedOrchard),
    /** The village bakery's larder, by its place: its goods. */
    larders: z.array(savedLarder),
    /** Each village house's repair, by its place: the stages raised. */
    houses: z.array(savedHouse),
    /** The player's house, on the map that holds it. Absent from a save
     *  written before it, which loads it for sale. */
    home: z.optional(savedHome),
    /** The harbour's quay, on the map that holds it. Absent from a save
     *  written before it, which loads it shut. */
    quay: z.optional(savedQuay),
    /** The harbour's craft street, on the map that holds it. Absent from
     *  a save written before it, which loads it shut. */
    craftStreet: z.optional(savedCraftStreet),
    /** The harbour's hill, on the map that holds it. Absent from a save
     *  written before it, which loads it shut. */
    hill: z.optional(savedHill),
    /** Each mine mouth's stages taken down, on the mountainside. Absent
     *  from a save written before the inside, which loads each boarded. */
    mouths: z.optional(z.partialRecord(z.enum(MineDoor), count)),
    /** The mine's inside, on the map that is it. Absent from a save
     *  written before it, which loads it fresh. */
    inside: z.optional(savedInside),
    /** The fossils set on the miners' shelf, on the mountainside, of its
     *  six places. Absent from a save written before the shelf. */
    shelf: z.optional(z.int().check(z.nonnegative(), z.lte(6))),
    /** The glade's opening, on the map that is it. Absent from a save
     *  written before it, which loads it as a new farm's. */
    glade: z.optional(savedGlade),
    /** Each villager's standing job on the map, by the job: their goods,
     *  what is the job's, and its crate. */
    jobs: z.partialRecord(z.enum(VillagerJob), savedJob),
    /** The game seconds since the player left the map, 0 for the map the
     *  player stands on. A load adds the seconds it moves the clock on by
     *  to every map's. */
    awaySeconds: z.number().check(z.nonnegative()),
    /** The farm's day as the player left the map, from which its barn
     *  counts the dawns it missed. */
    leftOnDay: z.int().check(z.nonnegative()),
    /** The game seconds since the player left the map that its jobs have
     *  run through, by a cart's trip or a load: the next settle goes on
     *  from it. 0 for the map the player stands on. */
    settledSeconds: z.number().check(z.nonnegative()),
    /** What those settles ran. */
    report: savedReport,
    /** What the requests pinned on every board asked of each item as the
     *  player left the map, which its settles read, so a request filled
     *  later changes no crop its jobs chose before. A save is the leaving
     *  of the map the player stands on, whose closed time reads them. */
    pinned: itemCounts,
});

const savedLand = z.object({
    /** The map the player stood on, which a load returns the player to. */
    map: z.enum(FarmMap),
    /** The mine's door whose threshold the player's character stood on as
     *  the record was read, which a load moves them off. Absent from a
     *  save written before the inside, and null for none. */
    threshold: z.optional(z.nullable(z.enum(MineDoor))),
    /** Each map's land, by the map's name, for each map the player has
     *  stood on. */
    maps: z.partialRecord(z.enum(FarmMap), savedMapLand),
    /** The maps the player has opened past the farm. */
    opened: z.array(z.enum(FarmMap)),
    /** The outdoor maps the player has stood on, which a signpost takes
     *  them to. Absent from a save written before the signposts, which
     *  reads them from its land. */
    visited: z.optional(z.array(z.enum(FarmMap))),
    /** The guide's goal now. */
    guide: z.enum(GuideStep),
    /** The guide's moments: those shown and waiting, which stay until
     *  done, those done, which never show again, and the crop the crop
     *  lesson asked for. */
    moments: z.object({
        due: z.array(savedMoment),
        done: z.array(savedMoment),
        crop: z.nullable(z.enum(FarmCrop)),
    }),
    /** The wall clock's seconds since 1970 as the record was read, from
     *  which a load counts the seconds the game stood closed. */
    savedAtSeconds: z.nullable(z.number()),
    /** The hour of the day as the record was read. */
    hour: z.nullable(z.number().check(z.gte(0), z.lt(24))),
    /** The farm's day, counted from 0 at a new farm and turned at dawn. */
    day: z.int().check(z.nonnegative()),
    /** The steps bought of each upgrade at the craft street's shops: the
     *  player's, not a map's, so beside the maps. */
    upgrades: savedUpgrades,
    /** The tools the smith has forged: the player's, so beside the maps,
     *  each once. */
    forged: z.array(z.enum(ForgeTool)).check(
        z.refine((tools) => new Set(tools).size === tools.length, {
            message: "a tool forged twice",
        }),
    ),
    /** Whether the player has spent a cave mouth's seam: the mine's
     *  chapter's first pip, kept as done, since a seam regrows. */
    isMouthSeamMined: z.boolean(),
    /** Where the farm's hoe stands: by the home plot, taken there, or kept
     *  from a farm that farmed before it stood there. The player's, so
     *  beside the maps. */
    hoe: z.enum(HoeState),
    /** The day's spell of rain or snow, or null for a clear day. */
    spell: z.nullable(savedSpell),
    /** What the farm brought in since the last wake. */
    tally: savedTally,
    /** The coins each map made on each of the last farm days, which the
     *  world map's coin chips read. Left out, as a land from before it
     *  was, it holds none. */
    areaCoins: z.optional(
        z.array(
            z.object({
                day: z.int(),
                coins: z.partialRecord(
                    z.enum(FarmMap),
                    z.number().check(z.nonnegative()),
                ),
            }),
        ),
    ),
    /** Each bakery customer's last settled visit, by their job: the
     *  farm's day and the stop at the crate in their day. */
    customers: z.partialRecord(
        z.enum(VillagerJob),
        z.object({
            day: z.int().check(z.nonnegative()),
            stopIndex: z.int().check(z.nonnegative()),
        }),
    ),
    cart: savedCart,
    /** Whether the quay hand has loaded a docked ship with no press of
     *  the player's, which the guide's last harbour step reads. */
    isShipLoadedByHand: z.boolean(),
    /** Whether the welcome card is due: true for a save from before the
     *  chapters, until Show me around or Skip clears it, and false on a
     *  new farm. */
    isWelcomeDue: z.boolean(),
    /** The lessons a replay has passed, or null while none runs: those
     *  shown since "Replay lessons" began it, or, for the welcome card's
     *  tour, every lesson but its three from the start. */
    replay: z.nullable(z.array(savedMoment)),
});

/** The land a save keeps: its cart loaded within the room of the cart
 *  bought, as Tobin's cart is drawn by it. */
const keptLand = savedLand.check(
    z.refine(
        (land) =>
            land.cart.load <=
            readCartRoomAtStep(land.upgrades[Upgrade.Cart] ?? 0),
        {
            message: "a cart loaded past the room of the cart bought",
            path: ["cart", "load"],
        },
    ),
);

type SavedSlot = z.infer<typeof savedSlot>;

/** Whether `saved` is a slot the board can hold on `world`: a request the
 *  farm's list names that asks on this map's board, with no wait, or an
 *  empty slot within its wait. */
function isSlotReachable(world: World, { request, waitedSeconds }: SavedSlot) {
    if (request === null)
        return waitedSeconds !== null && waitedSeconds <= requestWaitSeconds;
    const listed = farmRequests.find(({ name }) => name === request);
    return !!listed && waitedSeconds === null && isRequestOnMap(world, listed);
}

type SavedWorkshop = z.infer<typeof savedWorkshop>;

/** The good an older save names a batch of the farm's bakery by, which
 *  bakes bread alone now. */
const retiredPieGood = "apple-pie";

/** Whether `saved` is a state `recipe`'s workshop can reach: a site
 *  raised short of its last stage while unbuilt, a batch of a good it
 *  makes, of 1 to the good's `most`, while it works, with its seconds,
 *  or waits ready, and none otherwise. */
function isReachable(
    { state, units, stage, waitedSeconds, good }: SavedWorkshop,
    recipe: WorkshopRecipe,
) {
    if (state === "unbuilt")
        return (
            units === 0 &&
            waitedSeconds === null &&
            stage < (recipe.buildStages ?? 1)
        );
    if (state === "idle") return units === 0 && waitedSeconds === null;
    const made = findWorkshopGood(recipe, good);
    if (good !== "" && made === recipe) return false;
    const isBatch = units >= 1 && units <= made.most;
    return state === "ready"
        ? isBatch && waitedSeconds === null
        : isBatch && waitedSeconds !== null && waitedSeconds <= made.seconds;
}

/** The farm's land as its record keeps it: a part for each map, the
 *  places of the debris cleared and the patches opened, and each plot and
 *  workshop by its place, and the game-wide day, hour, guide and tally. */
export type SavedLand = z.infer<typeof savedLand>;

/** One map's land as its record keeps it. */
export type SavedMapLand = z.infer<typeof savedMapLand>;

/** One map's land on the world: its record's part, with the game seconds
 *  the player left it at in place of the seconds away, or null for a map
 *  the player has not left since the load. */
export type MapLand = Omit<SavedMapLand, "awaySeconds"> & {
    leftAtSeconds: number | null;
};

/** One map's land as the world keeps it. */
export type KeptMapLand = DeepReadonly<MapLand>;

export { SavedLandTrait };

/** The traits of what the land save keeps, each restored as it spawns. */
export const landTraits = [
    DebrisTrait,
    PatchTrait,
    PlotTrait,
    WorkshopTrait,
    RequestBoardTrait,
    ResidenceTrait,
    GatherableTrait,
    BarnTrait,
    OrchardTrait,
    LarderTrait,
    JobCrateTrait,
    HouseRepairTrait,
    HomeTrait,
    QuayTrait,
    CraftStreetTrait,
    HillSiteTrait,
    MineMouthTrait,
    MineRubbleTrait,
    MineCacheTrait,
    //  The cave rooms' pieces and the miners' shelf, which keep nothing of
    //  their own but are marked left with their map.
    MineTorchTrait,
    MineGlowcapsTrait,
    MineShelfTrait,
    //  A house's stage, which its spawn may add after its repair.
    BuildStageTrait,
    //  The stall's till, whose wait the save does not keep.
    TillTrait,
] as const;

/** An entity's place: its middle's metres east and south, to the
 *  centimetre, which the same scene lays the same every load. */
function findPlace(entity: Entity) {
    const at = entity.get(TransformTrait)?.position;
    return at ? readPlaceKey(at.x, at.z) : null;
}

/** The key the land keeps `gatherable` under on `world`: a mine mouth's
 *  seam by its name, which outlives a move of its place, and any other
 *  by its place. */
function findGatherableKey(world: World, gatherable: Entity) {
    const name = readMouthSeamName(world, gatherable);
    if (name) return `seam:${name}`;
    const node = findNodeSpot(world, gatherable);
    return node ? `node:${node}` : findPlace(gatherable);
}

/** The game seconds a restored wait counts from: now less the seconds it
 *  had run, kept whole at any rate. The save keeps elapsed seconds because
 *  each load starts a new game clock. */
const readWaitStartAtSeconds = (world: World, waited: number | null) =>
    waited === null ? null : readGameSeconds(world) - waited;

/** The part of the land kept for the map the player stands on, and the
 *  game seconds and days it stood behind before the player arrived. */
function readArrivedLand(world: World) {
    const at = world.get(FarmMapTrait);
    const land = at && world.get(SavedLandTrait)?.maps[at.map];
    if (!at || !land) return null;
    const seconds =
        land.leftAtSeconds === null
            ? 0
            : Math.max(0, at.arrivedAtSeconds - land.leftAtSeconds);
    const days = Math.max(
        0,
        (world.get(FarmCalendarTrait)?.day ?? 0) - land.leftOnDay,
    );
    return { land, away: { seconds, days } };
}

/** Writes onto `entity` its part of the land the save kept for the map
 *  the player stands on, then runs it on by the time the player was
 *  away. */
export function restoreLandPart(
    writer: Authority,
    world: World,
    entity: Entity,
) {
    const arrived = readArrivedLand(world);
    const place = findPlace(entity);
    if (!arrived || !place) return;
    const { land } = arrived;
    //  The last sale may have come just before the save or the leaving,
    //  so a kept harbour's till waits a whole sale: none comes sooner
    //  than live play's. A run through time away sets its own after.
    if (entity.has(TillTrait))
        setTrait(writer, entity, TillTrait, {
            readyAtSeconds: readGameSeconds(world) + stallJobRules.saleSeconds,
        });
    const piece = entity.get(DebrisTrait);
    if (piece && !piece.cleared && land.cleared.includes(place))
        setTrait(writer, entity, DebrisTrait, { ...piece, cleared: true });
    const build = entity.has(HouseRepairTrait) && entity.get(BuildStageTrait);
    const house = build && land.houses.find(({ at }) => at === place);
    if (build && house)
        setTrait(writer, entity, BuildStageTrait, {
            stage: Math.min(house.stage, build.buildStages),
        });
    if (entity.has(HomeTrait) && entity.has(BuildStageTrait) && land.home) {
        setTrait(writer, entity, HomeTrait, { isBought: land.home.isBought });
        setTrait(writer, entity, BuildStageTrait, { stage: land.home.stage });
    }
    if (entity.has(QuayTrait) && entity.has(BuildStageTrait) && land.quay) {
        setTrait(writer, entity, BuildStageTrait, { stage: land.quay.stage });
        setTrait(writer, entity, QuayTrait, {
            ship: land.quay.ship && {
                ...land.quay.ship,
                loaded: { ...land.quay.ship.loaded },
            },
            lastDockedDay: land.quay.lastDockedDay,
        });
    }
    if (
        entity.has(CraftStreetTrait) &&
        entity.has(BuildStageTrait) &&
        land.craftStreet
    )
        setTrait(writer, entity, BuildStageTrait, {
            stage: land.craftStreet.stage,
        });
    if (entity.has(HillSiteTrait) && entity.has(BuildStageTrait) && land.hill)
        setTrait(writer, entity, BuildStageTrait, { stage: land.hill.stage });
    const mouth = entity.get(MineMouthTrait);
    const mouthStage = mouth && land.mouths?.[mouth.door];
    const mouthSite = entity.get(BuildStageTrait);
    if (mouthSite && mouthStage !== undefined)
        setTrait(writer, entity, BuildStageTrait, {
            stage: Math.min(mouthStage, mouthSite.buildStages),
        });
    const heap = entity.get(MineRubbleTrait);
    const keptHeap =
        heap && land.inside?.rubble.find(({ at }) => at === heap.spot);
    if (keptHeap)
        setTrait(writer, entity, MineRubbleTrait, {
            hits: keptHeap.hits,
            isCleared: keptHeap.isCleared,
        });
    const cache = entity.get(MineCacheTrait);
    const keptCache =
        cache && land.inside?.caches.find(({ at }) => at === cache.spot);
    if (keptCache)
        setTrait(writer, entity, MineCacheTrait, {
            isOpened: keptCache.isOpened,
            isClaimed: keptCache.isClaimed,
        });
    const home = entity.get(ResidenceTrait);
    if (home && !home.occupied && land.residents.includes(place))
        setTrait(writer, entity, ResidenceTrait, { occupied: true });
    const patch = entity.get(PatchTrait);
    if (patch && !patch.open && land.open.includes(place))
        setTrait(writer, entity, PatchTrait, { ...patch, open: true });
    const plot =
        entity.has(PlotTrait) && land.plots.find(({ at }) => at === place);
    if (plot)
        setTrait(writer, entity, PlotTrait, {
            state: plot.state,
            planted: plot.planted,
            crop: plot.crop,
            waitStartAtSeconds: readWaitStartAtSeconds(
                world,
                plot.waitedSeconds,
            ),
            waitHeldAtSeconds: null,
        });
    if (plot && entity.has(PlotCropChoiceTrait))
        setTrait(writer, entity, PlotCropChoiceTrait, { choice: plot.choice });
    const plotJob = plot && findHeldJob(land.jobs, place);
    if (plotJob) addOrSetTrait(writer, entity, JobHeldTrait, { job: plotJob });
    if (plot && plot.wateredSecondsAgo !== null)
        addOrSetTrait(writer, entity, WateredTrait, {
            state: plot.watered,
            atSeconds:
                readWaitStartAtSeconds(world, plot.wateredSecondsAgo) ?? 0,
        });
    //  A workshop spawns with its recipe's seconds, which its wait counts,
    //  and a batch of another of its goods takes that good's.
    const recipeName = entity.get(WorkshopTrait)?.recipe;
    const savedBatch =
        recipeName !== undefined &&
        land.workshops.find(({ at }) => at === place);
    //  A pie batch from before the farm's bakery baked bread alone gives a
    //  loaf for each pie, which the stall pays more for.
    const workshop =
        savedBatch &&
        recipeName === bakery.name &&
        savedBatch.good === retiredPieGood
            ? { ...savedBatch, good: "" }
            : savedBatch;
    const recipe = farmWorkshops.find(({ name }) => name === recipeName);
    if (workshop && recipe && !isReachable(workshop, recipe))
        console.warn(
            `The save's ${recipe.name} at ${place} holds a batch its recipe cannot make, so it stays as it spawned: ${JSON.stringify(workshop)}`,
        );
    else if (workshop)
        setTrait(writer, entity, WorkshopTrait, {
            state: workshop.state,
            good: workshop.good,
            ...(recipe && {
                seconds: findWorkshopGood(recipe, workshop.good).seconds,
            }),
            units: workshop.units,
            waitStartAtSeconds: readWaitStartAtSeconds(
                world,
                workshop.waitedSeconds,
            ),
            waitHeldAtSeconds: null,
        });
    //  Its site's stage, on the kit's build stage the workshop spawned
    //  with, as a house's is.
    const site = entity.get(BuildStageTrait);
    if (workshop && site && (!recipe || isReachable(workshop, recipe)))
        setTrait(writer, entity, BuildStageTrait, {
            stage: Math.min(workshop.stage, site.buildStages),
        });
    //  The job's mark goes with the batch it names.
    const batchJob =
        workshop &&
        (!recipe || isReachable(workshop, recipe)) &&
        findHeldJob(land.jobs, place);
    if (batchJob)
        addOrSetTrait(writer, entity, JobHeldTrait, { job: batchJob });
    //  A record past the crate's room keeps every good for the player to
    //  take; the villager stacks none until it has room again.
    const crate = entity.get(JobCrateTrait);
    if (crate)
        setTrait(writer, entity, JobCrateTrait, {
            goods: { ...land.jobs[crate.job]?.crate },
        });
    const larder =
        entity.has(LarderTrait) && land.larders.find(({ at }) => at === place);
    if (larder)
        setTrait(writer, entity, LarderTrait, { goods: { ...larder.goods } });
    const barn =
        entity.has(BarnTrait) && land.barns.find(({ at }) => at === place);
    if (barn)
        setTrait(writer, entity, BarnTrait, {
            fed: barn.fed,
            eggs: barn.eggs,
            milk: barn.milk,
        });
    const orchard =
        entity.has(OrchardTrait) &&
        land.orchards.find(({ at }) => at === place);
    //  A tree bears its whole crop with no regrowth, or less, and bare
    //  regrows.
    const isOrchardReachable =
        orchard &&
        orchard.fruit <= orchardRules.fruit &&
        (orchard.fruit === 0) === (orchard.regrownSeconds !== null);
    if (orchard && !isOrchardReachable)
        console.warn(
            `The save's orchard tree at ${place} holds fruit it cannot bear, so it stands as it spawned: ${JSON.stringify(orchard)}`,
        );
    else if (orchard)
        setTrait(writer, entity, OrchardTrait, {
            fruit: orchard.fruit,
            bareAtSeconds: readWaitStartAtSeconds(
                world,
                orchard.regrownSeconds,
            ),
        });
    if (entity.has(RequestBoardTrait))
        restoreBoard(writer, world, entity, land.boards, place);
    if (entity.has(GatherableTrait)) {
        restoreGatherable(
            writer,
            world,
            entity,
            land.gatherables,
            findGatherableKey(world, entity) ?? place,
        );
        const treeJob = findHeldJob(land.jobs, place);
        if (treeJob)
            addOrSetTrait(writer, entity, JobHeldTrait, { job: treeJob });
    }
    catchUpLandPart(writer, world, {
        entity,
        place,
        away: arrived.away,
    });
}

/** A kept reward as the save holds it: the farm's rolls give only farm
 *  goods, with no data, so a stack of another item is no farm roll's and
 *  the load would refuse it. */
const readSavedReward = (reward: GatherableReward) =>
    reward.flatMap(({ item, count }) =>
        isFarmItem(item) ? [{ item, count }] : [],
    );

/** Writes onto `entity`, a tree, a boulder or a woodlot spot, the state
 *  the save kept at `place`, its wait run on through each stage the
 *  seconds the game stood closed carried it past. */
function restoreGatherable(
    writer: Authority,
    world: World,
    entity: Entity,
    gatherables: KeptMapLand["gatherables"],
    place: string,
) {
    const saved = gatherables.find(({ at }) => at === place);
    const rules = entity.get(GatherableTrait);
    if (!saved || !rules) return;
    if (!isGatherableReachable(rules, saved)) {
        console.warn(
            `The save's ${rules.kind} at ${place} holds a state it cannot reach, so it stands as it spawned: ${JSON.stringify(saved)}`,
        );
        return;
    }
    //  The saved stage from now, then its wait run on by the seconds it had
    //  waited, the closed seconds among them, through each stage they pass.
    setTrait(writer, entity, GatherableTrait, {
        state: saved.state,
        hits: saved.hits,
        pendingReward: saved.pendingReward ?? null,
        waitStartAtSeconds: readWaitStartAtSeconds(
            world,
            saved.waitedSeconds === null ? null : 0,
        ),
        waitHeldAtSeconds: null,
    });
    advanceGatherable(writer, entity, saved.waitedSeconds ?? 0);
}

/** The wall clock's seconds since 1970. */
const readWallSeconds = () => Date.now() / 1000;

/** Whether `slots` is a layout the board can hold: its number of slots,
 *  with no request pinned twice. */
function isLayoutReachable(slots: readonly SavedSlot[]) {
    const pinned = slots.flatMap(({ request }) => (request ? [request] : []));
    return (
        slots.length === requestSlots && new Set(pinned).size === pinned.length
    );
}

/** Writes onto `entity`, a request board, the slots and the reputation
 *  the save kept at `place`. A slot the board cannot hold empties to wait
 *  the whole wait, and a layout it cannot hold leaves the board to pin a
 *  new set, keeping the reputation. */
function restoreBoard(
    writer: Authority,
    world: World,
    entity: Entity,
    boards: KeptMapLand["boards"],
    place: string,
) {
    const board = boards.find(({ at }) => at === place);
    if (!board) return;
    const isLayout = isLayoutReachable(board.slots);
    if (!isLayout)
        console.warn(
            `The save's request board at ${place} holds a layout it cannot pin, so it pins a new set: ${JSON.stringify(board.slots)}`,
        );
    const slots = !isLayout
        ? []
        : board.slots.map((slot) => {
              if (isSlotReachable(world, slot))
                  return {
                      request: slot.request,
                      waitStartAtSeconds: readWaitStartAtSeconds(
                          world,
                          slot.waitedSeconds,
                      ),
                  };
              console.warn(
                  `The save's request board at ${place} holds a slot its list cannot pin, so it waits for a new request: ${JSON.stringify(slot)}`,
              );
              return {
                  request: null,
                  waitStartAtSeconds: readGameSeconds(world),
              };
          });
    setTrait(writer, entity, RequestBoardTrait, {
        slots,
        reputation: board.reputation,
    });
}

/** The job whose crop, tree or batch the save kept at `place`, or null. */
function findHeldJob(jobs: KeptMapLand["jobs"], place: string) {
    for (const job of Object.values(VillagerJob))
        if (jobs[job]?.held.includes(place)) return job;
    return null;
}

const standingVillagers = createQuery(
    VillagerJobTrait,
    WorkerTrait,
    Not(LeftMapTrait),
);

/** The jobs of the map the player stands on as its entities hold them:
 *  each villager's, the marks and the crates', each from what the land
 *  kept where its entity has not spawned or taken it up yet. */
function readJobs(
    world: World,
    kept: KeptMapLand["jobs"] | undefined,
    query: <T extends (typeof landTraits)[number]>(
        trait: T,
    ) => readonly Entity[],
): SavedMapLand["jobs"] {
    const jobs = copyJobs(kept);
    const readJob = (job: VillagerJob) => (jobs[job] ??= createEmptySavedJob());
    for (const villager of world.query(standingVillagers)) {
        const job = villager.get(VillagerJobTrait)?.job;
        if (!job || isJobPending(readJob(job))) continue;
        const record = readJob(job);
        record.working = villager.has(JobTrait);
        record.carried = {};
        for (const item of Object.values(FarmItem)) {
            const count = countItem(villager, item);
            if (count > 0) record.carried[item] = count;
        }
    }
    const held = [
        ...query(WorkshopTrait),
        ...query(PlotTrait),
        ...query(GatherableTrait),
    ].filter(isOnMap);
    //  Where any of them stands, the marks are read from them.
    if (held.length > 0) {
        for (const record of Object.values(jobs)) record.held = [];
        for (const station of held) {
            const job = station.get(JobHeldTrait)?.job;
            const at = job && findPlace(station);
            if (job && at) readJob(job).held.push(at);
        }
    }
    for (const crate of query(JobCrateTrait).filter(isOnMap)) {
        const record = crate.get(JobCrateTrait);
        if (record) readJob(record.job).crate = { ...record.goods };
    }
    return jobs;
}

/** Whether `entity` stands on the map the player stands on. */
const isOnMap = (entity: Entity) => !entity.has(LeftMapTrait);

const characters = createQuery(ControlledTrait, TransformTrait);

/** The player's character, where its map stands. */
const findPlayersCharacter = (world: World) =>
    findEntity(
        world,
        characters,
        (entity) =>
            !!entity.get(ControlledTrait)?.controller && isOnMap(entity),
    );

/** The room behind each door. */
const doorRooms: Record<MineDoor, MineRoom> = {
    [MineDoor.West]: MineRoom.Drift,
    [MineDoor.Main]: MineRoom.Workings,
    [MineDoor.Ledge]: MineRoom.Gallery,
};

/** The inside's part as it stands: its landmarks read from their
 *  entities where its scene stands, over what the world kept, and the
 *  room the player's character stands in, or none for a map that is not
 *  the inside. */
function readInside(
    world: World,
    kept: KeptMapLand["inside"] | undefined,
    query: (trait: (typeof landTraits)[number]) => Iterable<Entity>,
) {
    const rubble = new Map(kept?.rubble.map((heap) => [heap.at, { ...heap }]));
    const caches = new Map(
        kept?.caches.map((cache) => [cache.at, { ...cache }]),
    );
    let isStanding = false;
    for (const entity of query(MineRubbleTrait)) {
        const heap = entity.get(MineRubbleTrait);
        if (entity.has(LeftMapTrait) || !heap) continue;
        isStanding = true;
        rubble.set(heap.spot, {
            at: heap.spot,
            hits: heap.hits,
            isCleared: heap.isCleared,
        });
    }
    for (const entity of query(MineCacheTrait)) {
        const cache = entity.get(MineCacheTrait);
        if (entity.has(LeftMapTrait) || !cache) continue;
        isStanding = true;
        caches.set(cache.spot, {
            at: cache.spot,
            isOpened: cache.isOpened,
            isClaimed: cache.isClaimed,
        });
    }
    if (!kept && !isStanding) return undefined;
    const character = isStanding ? findPlayersCharacter(world) : undefined;
    const part: SavedInside = {
        room:
            (character && findEntityRoom(world, character)) ??
            kept?.room ??
            MineRoom.Workings,
        door: kept?.door ?? null,
        firstSeams: { ...world.get(MineMilestoneTrait)?.firstSeams },
        rubble: [...rubble.values()],
        caches: [...caches.values()],
    };
    return { part, isStanding };
}

/** The inside's part with the door a crossing under way leads through,
 *  in or out, so a load finishes it; none once the crossing is done. A
 *  crossing into an inside never stood on starts its part in the room
 *  behind the door. */
function readCrossedInside(
    world: World,
    inside: SavedInside | undefined,
): SavedInside | undefined {
    const at = world.get(FarmMapTrait);
    const door = at?.requested !== null ? (at?.door ?? null) : null;
    if (!inside && door === null) return undefined;
    return {
        room: inside?.room ?? doorRooms[door ?? MineDoor.Main],
        firstSeams: {},
        rubble: [],
        caches: [],
        ...inside,
        door,
    };
}

/** The inside's finds and its later milestones, as the world holds
 *  them: every torch lit, each glowcap patch's day picked, the vein's
 *  day cut out, each room's geode, and the drift's and the vein's pips. */
function readFindsPart(world: World) {
    const finds = world.get(MineFindsTrait);
    const milestone = world.get(MineMilestoneTrait);
    return {
        litTorches: [...(finds?.litTorches ?? [])],
        pickedGlowcaps: { ...finds?.pickedGlowcaps },
        veinSpentOnDay: finds?.veinSpentOnDay ?? null,
        geodes: Object.fromEntries(
            Object.entries(finds?.geodes ?? {}).map(([room, geode]) => [
                room,
                { ...geode },
            ]),
        ),
        isDriftCrossed: milestone?.isDriftCrossed ?? false,
        isVeinCut: milestone?.isVeinCut ?? false,
        isMinerHired: milestone?.isMinerHired ?? false,
    } satisfies Partial<SavedInside>;
}

/** `gatherables` less every geode of a day no room stands its geode on
 *  any longer, so the keys of past days' geodes never pile up. */
function dropOldGeodes(world: World, gatherables: SavedMapLand["gatherables"]) {
    const geodes = world.get(MineFindsTrait)?.geodes ?? {};
    const current = new Set(
        Object.entries(geodes).map(
            ([room, geode]) =>
                `node:${readGeodeKey(room as MineRoom, geode.placedOnDay)}`,
        ),
    );
    return gatherables.filter(
        ({ at }) => !at.startsWith("node:geode-") || current.has(at),
    );
}

/** A job's run as a record of its own, apart from the kept one. */
/** A job's run as a record of its own, apart from the kept one. */
const copyRun = (run: DeepReadonly<SavedRun>): SavedRun => ({
    ...run,
    credited: { ...run.credited },
    batch: run.batch && {
        rate: copyRate(run.batch.rate),
        claimed: { ...run.batch.claimed },
    },
    next: run.next && {
        rate: copyRate(run.next.rate),
        claimed: { ...run.next.claimed },
    },
});

/** A job as a record of its own, apart from the kept one. */
const copyJob = (job: KeptJob): SavedJob => ({
    working: job.working,
    carried: { ...job.carried },
    held: [...job.held],
    crate: { ...job.crate },
    ...(job.run && { run: copyRun(job.run) }),
});

/** Each job as a record of its own, apart from the kept ones. */
const copyJobs = (jobs: KeptMapLand["jobs"] | undefined) => {
    const copied: SavedMapLand["jobs"] = {};
    for (const [job, saved] of Object.entries(jobs ?? {}) as [
        VillagerJob,
        DeepReadonly<SavedJob>,
    ][])
        copied[job] = copyJob(saved);
    return copied;
};

/** The day's tally as it stands. */
const readDayTally = (world: World) => world.get(DayTallyTrait);

/** Leaves the sales of a load's own run to the welcome-back card, where
 *  the load turned the calendar: the day it opens on starts its tally
 *  with none, as a wake's does, and its night report counts only that
 *  day's. `tally` is the day's tally before the run. */
function leaveLoadToCard(
    step: AuthoritativeStep,
    tally: ReturnType<typeof readDayTally>,
) {
    const { world } = step;
    const card = world.get(WelcomeBackTrait);
    if (
        !tally ||
        !card?.isDayTurned ||
        card.counted.includes("jobs") ||
        world.get(FarmMapTrait)?.from !== null
    )
        return;
    setTrait(step, world, DayTallyTrait, tally);
    setTrait(step, world, WelcomeBackTrait, {
        untalliedAtSeconds: readGameSeconds(step),
    });
}

/** Gives each villager back the job the land kept for the map the player
 *  stands on, with the goods they carried, on the first step every one of
 *  them stands as a worker, and runs the jobs on by the time the player
 *  was away, as a slept night does, counted on the arrival's card. They
 *  wait for each other so the jobs that feed another run first. */
export function resumeSavedJob(step: AuthoritativeStep) {
    const { world } = step;
    const arrived = readArrivedLand(world);
    const at = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
    const kept = world.get(SavedLandTrait);
    if (!arrived || !kept) return;
    const pending = (
        Object.entries(arrived.land.jobs) as [
            VillagerJob,
            DeepReadonly<SavedJob>,
        ][]
    ).filter(([, job]) => isJobPending(job));
    if (pending.length === 0) return;
    const villagers = pending.map(([job]) => findStandingVillager(world, job));
    if (!villagers.every((villager) => villager?.has(WorkerTrait))) return;
    const jobs = copyJobs(arrived.land.jobs);
    const run = createEmptyNightRun();
    const cursors: JobAdvanceOptions["cursors"] = {};
    pending.forEach(([job, saved], index) => {
        const villager = villagers[index];
        if (villager) resumeJob(step, villager, saved);
        const { run: cursor, ...resumed } = copyJob(saved);
        jobs[job] = { ...resumed, working: false, carried: {} };
        if (cursor) cursors[job] = cursor;
    });
    //  What the map's settles ran while the player was away, by a cart's
    //  trip or a load, joins the arrival's card.
    const { report, settledSeconds } = arrived.land;
    for (const [job, counts] of Object.entries(report.stacked) as [
        VillagerJob,
        ItemCounts,
    ][])
        for (const [item, count] of Object.entries(counts) as [
            FarmItem,
            number,
        ][])
            countStacked(run, { job, item, count });
    for (const [job, coins] of Object.entries(report.earned) as [
        VillagerJob,
        number,
    ][])
        countUp(run.earned, job, coins);
    setTrait(step, world, SavedLandTrait, {
        maps: {
            ...kept.maps,
            [at]: {
                ...arrived.land,
                jobs,
                settledSeconds: 0,
                report: createEmptyReport(),
            },
        },
    });
    const coins = readLandCoins(world);
    const tally = readDayTally(world);
    //  A batch a settle left under way hands its claim back even with no
    //  time left to run.
    if (
        arrived.away.seconds > settledSeconds ||
        Object.keys(cursors).length > 0
    )
        advanceJobs(step, {
            seconds: arrived.away.seconds,
            fromSeconds: settledSeconds,
            //  The span ends at the arrival's hour: a load's kept hour, which
            //  the clock takes a step or more later, or the clock's own on a
            //  walk in.
            fromHour: readSpanStartHour(world, {
                seconds: arrived.away.seconds,
                endHour: kept.hour ?? undefined,
            }),
            fromDay: arrived.land.leftOnDay,
            isMapStood: false,
            run,
            cursors,
            pinned: arrived.land.pinned,
            //  The scene's land ran on by the time away as it restored;
            //  the record stands as the last settle left it.
            readyAtStart: readKeptReady(arrived.land),
        });
    leaveLoadToCard(step, tally);
    countArrivalRun(step, world, {
        place: "jobs",
        run,
        coins: report.coins + readLandCoins(world) - coins,
    });
}

//  findTimeOfDay throws on the view of the world a world save reads, so
//  the hour is read off the clock's anchor here.
// ponytail: the engine's own read once it takes a save's view.
/** The hour the world's day clock reads, or null with no clock. */
function readClockHour(world: World) {
    const clock = world
        .query(DayClockTrait)
        .find((entity) => !entity.has(LeftMapTrait));
    const anchor = clock?.get(DayClockTrait);
    if (!anchor) return null;
    const elapsedSeconds = Math.max(
        0,
        readSecondsSince(world, anchor.atSeconds) -
            (anchor.pausedAtSeconds === null
                ? 0
                : readSecondsSince(world, anchor.pausedAtSeconds)),
    );
    const hours = (elapsedSeconds * 24) / anchor.dayLengthSeconds;
    return (anchor.hourAtTick + hours) % 24;
}

/** Puts the day clock at the hour a load or the road kept, where a clock
 *  stands, and clears it. */
export function putKeptHourBack(writer: Authority, world: World) {
    const hour = world.get(SavedLandTrait)?.hour;
    if (hour === null || hour === undefined) return;
    if (readClockHour(world) === null) return;
    setTimeOfDay(writer, hour);
    setTrait(writer, world, SavedLandTrait, { hour: null });
}

/** Puts the day clock at the hour the save kept, on the first step a
 *  clock stands, where the scene's mount has not already. */
export const resumeHour = (step: AuthoritativeStep) =>
    putKeptHourBack(step, step.world);

/** One map's land as it stands: what the world kept for it, and where
 *  `isHere`, the map the player stands on, under what each of its
 *  entities holds now, so a read before the scene mounts keeps the kept
 *  land rather than an empty one. `isStanding` is whether any of the
 *  map's entities stood. */
function readMapLand(
    world: World,
    kept: KeptMapLand | undefined,
    isHere: boolean,
) {
    const cleared = new Set(kept?.cleared);
    const open = new Set(kept?.open);
    const { plots, isStanding: isPlotStanding } = readMapPlots(world, {
        kept,
        isHere,
    });
    const workshops = new Map(
        kept?.workshops.map((workshop) => [workshop.at, workshop]),
    );
    const residents = new Set(kept?.residents);
    const houses = new Map(kept?.houses.map((house) => [house.at, house]));
    const gatherables = new Map(
        kept?.gatherables.map(({ pendingReward, ...gatherable }) => [
            gatherable.at,
            {
                ...gatherable,
                ...(pendingReward && {
                    pendingReward: pendingReward.map((stack) => ({ ...stack })),
                }),
            },
        ]),
    );
    const barns = new Map(kept?.barns.map((barn) => [barn.at, barn]));
    const larders = new Map(kept?.larders.map((larder) => [larder.at, larder]));
    const orchards = new Map(
        kept?.orchards.map((orchard) => [orchard.at, orchard]),
    );
    const boards = new Map(
        kept?.boards.map((board) => [
            board.at,
            { ...board, slots: [...board.slots] },
        ]),
    );
    let isStanding = false;
    //  A map the player has left keeps what the world kept for it.
    const query = <T extends (typeof landTraits)[number]>(trait: T) =>
        isHere ? world.query(trait) : [];
    //  A read, a few times a minute: a walk that makes its sets is fine.
    for (const entity of query(DebrisTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const place = findPlace(entity);
        if (!place) continue;
        const piece = entity.get(DebrisTrait);
        if (piece?.cleared) cleared.add(place);
        else cleared.delete(place);
    }
    for (const entity of query(ResidenceTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const place = findPlace(entity);
        if (!place) continue;
        if (entity.get(ResidenceTrait)?.occupied) residents.add(place);
        else residents.delete(place);
    }
    for (const entity of query(HouseRepairTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const at = findPlace(entity);
        if (at) houses.set(at, { at, stage: readHouseStage(entity) });
    }
    let home = kept?.home;
    for (const entity of query(HomeTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        home = entity.get(HomeTrait)?.isBought
            ? { isBought: true, stage: entity.get(BuildStageTrait)?.stage ?? 0 }
            : { isBought: false, stage: 0 };
    }
    let quay = kept?.quay;
    for (const entity of query(QuayTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const state = entity.get(QuayTrait);
        if (!state) continue;
        quay = {
            stage: entity.get(BuildStageTrait)?.stage ?? 0,
            ship: state.ship && {
                ...state.ship,
                loaded: { ...state.ship.loaded },
            },
            lastDockedDay: state.lastDockedDay,
        };
    }
    let craftStreet = kept?.craftStreet;
    for (const entity of query(CraftStreetTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        craftStreet = { stage: entity.get(BuildStageTrait)?.stage ?? 0 };
    }
    let hill = kept?.hill;
    for (const entity of query(HillSiteTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        hill = { stage: entity.get(BuildStageTrait)?.stage ?? 0 };
    }
    let mouths = kept?.mouths && { ...kept.mouths };
    for (const entity of query(MineMouthTrait)) {
        const door = entity.get(MineMouthTrait)?.door;
        if (entity.has(LeftMapTrait) || !door) continue;
        isStanding = true;
        mouths = {
            ...mouths,
            [door]: entity.get(BuildStageTrait)?.stage ?? 0,
        };
    }
    const inside = readInside(world, kept?.inside, query);
    if (inside?.isStanding) isStanding = true;
    for (const entity of query(PatchTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const place = findPlace(entity);
        if (!place) continue;
        if (entity.get(PatchTrait)?.open) open.add(place);
        else open.delete(place);
    }
    if (isPlotStanding) isStanding = true;
    for (const entity of query(WorkshopTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const at = findPlace(entity);
        if (!at) continue;
        const { value, context, waitedSeconds } = WorkshopMachine.read(entity);
        workshops.set(at, {
            at,
            state: value,
            units: context.units,
            stage: entity.get(BuildStageTrait)?.stage ?? 0,
            waitedSeconds: waitedSeconds ?? null,
            good: context.good,
        });
    }
    for (const entity of query(GatherableTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const at = findGatherableKey(world, entity);
        if (!at) continue;
        const { value, context, waitedSeconds } =
            GatherableMachine.read(entity);
        gatherables.set(at, {
            at,
            state: value,
            hits: context.hits,
            waitedSeconds: waitedSeconds ?? null,
            ...(context.pendingReward && {
                pendingReward: readSavedReward(context.pendingReward),
            }),
        });
    }
    for (const entity of query(BarnTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const at = findPlace(entity);
        const barn = entity.get(BarnTrait);
        if (!at || !barn) continue;
        barns.set(at, { at, fed: barn.fed, eggs: barn.eggs, milk: barn.milk });
    }
    for (const entity of query(LarderTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const at = findPlace(entity);
        const larder = entity.get(LarderTrait);
        if (!at || !larder) continue;
        larders.set(at, { at, goods: { ...larder.goods } });
    }
    for (const entity of query(OrchardTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const at = findPlace(entity);
        const tree = entity.get(OrchardTrait);
        if (!at || !tree) continue;
        orchards.set(at, {
            at,
            fruit: tree.fruit,
            regrownSeconds:
                tree.bareAtSeconds === null
                    ? null
                    : readSecondsSince(world, tree.bareAtSeconds),
        });
    }
    for (const entity of query(RequestBoardTrait)) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const at = findPlace(entity);
        const board = entity.get(RequestBoardTrait);
        //  A board whose first step has not pinned yet keeps what the
        //  save brought back.
        if (!at || !board || board.slots.length === 0) continue;
        boards.set(at, {
            at,
            slots: board.slots.map(({ request, waitStartAtSeconds }) => ({
                request,
                waitedSeconds:
                    waitStartAtSeconds === null
                        ? null
                        : readSecondsSince(world, waitStartAtSeconds),
            })),
            reputation: board.reputation,
        });
    }
    const land: Omit<MapLand, "leftAtSeconds"> = {
        cleared: [...cleared],
        open: [...open],
        plots: [...plots.values()],
        workshops: [...workshops.values()],
        boards: [...boards.values()],
        residents: [...residents],
        houses: [...houses.values()],
        ...(home && { home: { ...home } }),
        ...(quay && {
            quay: {
                ...quay,
                ship: quay.ship && {
                    ...quay.ship,
                    loaded: { ...quay.ship.loaded },
                },
            },
        }),
        ...(craftStreet && { craftStreet: { ...craftStreet } }),
        ...(hill && { hill: { ...hill } }),
        ...(mouths && { mouths }),
        ...(inside && { inside: inside.part }),
        gatherables: [...gatherables.values()],
        barns: [...barns.values()],
        orchards: [...orchards.values()],
        larders: [...larders.values()],
        jobs: isHere
            ? readJobs(world, kept?.jobs, query)
            : copyJobs(kept?.jobs),
        leftOnDay: kept?.leftOnDay ?? 0,
        //  The map the player stands on has nothing settled: its jobs run
        //  live.
        settledSeconds: isHere ? 0 : (kept?.settledSeconds ?? 0),
        report: isHere || !kept ? createEmptyReport() : copyReport(kept.report),
        pinned: isHere ? {} : { ...kept?.pinned },
    };
    return { land, isStanding };
}

/** `map`'s land as it stands now, as the save would keep it: the live
 *  tables of the map the player stands on, and what the world kept of
 *  any other, empty for one the player has never stood on. */
export function readStandingLand(world: World, map: FarmMap) {
    const { kept, isHere } = readStandingKept(world, map);
    return readMapLand(world, kept, isHere).land;
}

/** `map`'s plots as they stand, as `readStandingLand` gives them, with
 *  none of its other land read: what a view that draws the plots reads
 *  after every step. */
export function readStandingPlots(world: World, map: FarmMap) {
    return [
        ...readMapPlots(world, readStandingKept(world, map)).plots.values(),
    ];
}

/** What the world kept for `map`, and whether its entities stand for it
 *  now: it is the map the player stands on, and no load restores the
 *  land the world kept for it. */
function readStandingKept(world: World, map: FarmMap): MapPlotsOptions {
    const kept = world.get(SavedLandTrait)?.maps[map];
    const isHere =
        map === (world.get(FarmMapTrait)?.map ?? FarmMap.Farm) &&
        !(kept && isLandRestoring(world));
    return { kept, isHere };
}

/** Which plots `readMapPlots` reads: what the world kept for one map, and
 *  whether that map's standing plots go over it. */
interface MapPlotsOptions {
    kept: KeptMapLand | undefined;
    isHere: boolean;
}

/** `kept`'s plots by place, and where `isHere`, under what each standing
 *  plot holds now; `isStanding` is whether any plot stood. */
function readMapPlots(world: World, { kept, isHere }: MapPlotsOptions) {
    const plots = new Map(kept?.plots.map((plot) => [plot.at, plot]));
    let isStanding = false;
    for (const entity of isHere ? world.query(PlotTrait) : []) {
        if (entity.has(LeftMapTrait)) continue;
        isStanding = true;
        const at = findPlace(entity);
        if (!at) continue;
        const { value, context, waitedSeconds } = PlotMachine.read(entity);
        const watered = entity.get(WateredTrait);
        plots.set(at, {
            at,
            state: value,
            planted: context.planted,
            crop: context.crop,
            waitedSeconds: waitedSeconds ?? null,
            watered: watered?.state ?? null,
            wateredSecondsAgo: watered
                ? readSecondsSince(world, watered.atSeconds)
                : null,
            choice: entity.get(PlotCropChoiceTrait)?.choice ?? CropChoice.Auto,
        });
    }
    return { plots, isStanding };
}

/** The map whose scene stands, which the engine's save of the
 *  character's place belongs to: the map a road left while the switch to
 *  the next is under way, so a load puts the character back where the
 *  engine kept it, on the road it was taking. A crossing through one of
 *  the mine's doors names the map it leads to instead, so a load
 *  finishes the crossing the screen's fade began. */
function readStoodOnMap(world: World) {
    const at = world.get(FarmMapTrait);
    if (!at) return FarmMap.Farm;
    const isRoadTaken = at.requested !== null && at.from !== null;
    return isRoadTaken && at.door === null ? at.from : at.map;
}

const standingRoads = createQuery(RoadTrait, Not(LeftMapTrait));

/** The mine's door whose trigger holds the player's character, as the
 *  door itself counts it, on a map no crossing is leaving, or null. */
function readThreshold(world: World) {
    const at = world.get(FarmMapTrait);
    if (!at || at.requested !== null) return null;
    const road = findEntity(world, standingRoads, (entity) => {
        const door = entity.get(RoadTrait)?.door;
        return (
            !!door &&
            readTriggerOccupants(world, entity).some(
                (occupant) => !!occupant?.get(ControlledTrait)?.controller,
            )
        );
    });
    return road?.get(RoadTrait)?.door ?? null;
}

/** A copy of a replay's lessons, or null while none runs. */
const copyReplay = (replay: readonly GuideMoment[] | null) =>
    replay && [...replay];

/** The land as it stands:each map's part as the world keeps it, the
 *  part of the map the player stands on read from its entities, and the
 *  game-wide day, hour, guide and tally. */
/** A stamp in the wall clock's seconds, and the game second it was read
 *  at, which play since runs it on from. */
interface Stamp {
    atSeconds: number;
    gameSeconds: number;
}

//  Kept beside the save rather than on the world, since a save reads the
//  world and writes nothing to it, and a save between two steps must see
//  the stamp the one before it issued.
/** How long a stamp holds while no game second passes: the span of a
 *  page's read before it leaves, up to four reads that each wait 5 s for
 *  the store's answer.
 *  ponytail: the engine keeps that span to itself, so a pause shorter
 *  than it can stamp a close up to 20 s early. A save read handed the
 *  moment its save began lifts this. */
const stampHoldSeconds = 20;

/** Each world's latest stamp a save was issued. */
const issuedStamps = new WeakMap<World, Stamp>();

/** `stamp` run on by the game seconds played since it, or none. */
const readStampNow = (world: World, stamp: Stamp | undefined) =>
    stamp
        ? stamp.atSeconds + readSecondsSince(world, stamp.gameSeconds)
        : -Infinity;

/** The wall clock's seconds a save is stamped at, which it keeps as the
 *  world's latest: never before the load it came from, run on by the game
 *  seconds played since, and never before a save the world issued. Where
 *  the wall clock stands behind that save, as after it was set back, the
 *  stamp runs on from it by the play since. So a clock set back and
 *  corrected again pays no closed time twice.
 *  With no game second played since the last stamp, a read keeps it for
 *  `stampHoldSeconds`: a page's read before it leaves holds the step and
 *  reads until two reads agree, and a stamp that ran on with the wall
 *  clock never did. A longer pause, such as the menu held open, stamps
 *  the wall clock again, so a load soon after counts no time it did not
 *  stand closed.
 *  ponytail: game seconds run with the wall clock while the page plays,
 *  and faster under a devtools speed-up, which stamps a save ahead and
 *  counts less closed time at the next load, never more. */
function readSavedAtSeconds(world: World) {
    const card = world.get(WelcomeBackTrait);
    const wallSeconds = readWallSeconds();
    const issued = issuedStamps.get(world);
    if (
        issued &&
        issued.gameSeconds === readGameSeconds(world) &&
        wallSeconds < issued.atSeconds + stampHoldSeconds
    )
        return issued.atSeconds;
    const loaded =
        card?.creditedAtSeconds == null
            ? undefined
            : {
                  atSeconds: card.creditedAtSeconds,
                  gameSeconds: card.creditedAtGameSeconds,
              };
    const atSeconds = Math.max(
        wallSeconds,
        readStampNow(world, loaded),
        issued && wallSeconds < issued.atSeconds
            ? readStampNow(world, issued)
            : -Infinity,
    );
    issuedStamps.set(world, { atSeconds, gameSeconds: readGameSeconds(world) });
    return atSeconds;
}

/** On the world: the record a load brought back, which a save writes
 *  again while the load still settles, and null once it has. */
const LoadedLandTrait = defineTrait("loadedLand", {
    record: (): SavedLand | null => null,
});

/** Ends the load's checkpoint once the map's jobs and hour stand given
 *  back, so a later wait on the land, such as a road's crossing, never
 *  writes the loaded record over what the load paid since.
 *  ponytail: a load whose jobs never resume keeps saving its loaded
 *  record, which pays its closed time again at the next load and never
 *  twice over. */
export function endLoadCheckpoint(step: AuthoritativeStep) {
    const { world } = step;
    if (
        !world.get(LoadedLandTrait)?.record ||
        isLandRestoring(world) ||
        world.get(SavedLandTrait)?.isLoadSettling
    )
        return;
    setTrait(step, world, LoadedLandTrait, { record: null });
}

/** The record a load brought back, while the load still settles: before
 *  the map's jobs run through its closed time, a save of the land as it
 *  stands would keep the moved clock and none of the time to run. */
function readSettlingRecord(world: World) {
    const record = world.get(LoadedLandTrait)?.record;
    //  The world hands its record back read-only; the clone is a fresh
    //  copy a save may hold as its own.
    return record ? (structuredClone(record) as SavedLand) : null;
}

/** What the requests pinned on the boards of `parts`, a record's maps,
 *  ask of each item, together. */
const readMapsPinnedItems = (
    parts: readonly Partial<Pick<SavedMapLand, "boards">>[],
) => ({
    ...readSlotsPinnedItems(
        parts.flatMap(({ boards }) => (boards ?? []).map(({ slots }) => slots)),
    ),
});

function readLand(world: World): SavedLand {
    const settling = readSettlingRecord(world);
    if (settling) return settling;
    const kept = world.get(SavedLandTrait);
    const at = world.get(FarmMapTrait);
    const now = readGameSeconds(world);
    //  A save that interrupts a sleep keeps no sleep, so the seconds it
    //  held the clock come out of the time away here, as the fade up
    //  takes them out live.
    const heldSeconds = readClockHeldSeconds(world);
    const day = world.get(FarmCalendarTrait)?.day ?? 0;
    const maps: SavedLand["maps"] = {};
    let standing: SavedLand["maps"][FarmMap];
    for (const map of Object.values(FarmMap)) {
        const part = kept?.maps[map];
        const isNamed = map === (at?.map ?? FarmMap.Farm);
        if (!part && !isNamed) continue;
        //  A map the player walked onto is kept as it was left until its
        //  arrival has run the time away, the step after its scene mounts.
        // ponytail: the end is a pending job's villager standing as a
        // worker, so one that never stands keeps every save of the map as
        // it was left while the player's own save goes on; a mark the
        // arrival sets as it runs lifts it.
        const isHere = isNamed && !(part && isLandRestoring(world));
        const read = readMapLand(world, part, isHere);
        const { land } = read;
        const inside =
            map === FarmMap.MineInside && readCrossedInside(world, land.inside);
        if (inside) land.inside = { ...inside, ...readFindsPart(world) };
        if (map === FarmMap.MineInside)
            land.gatherables = dropOldGeodes(world, land.gatherables);
        const shelf = world.get(MineFindsTrait)?.shelf ?? 0;
        if (map === FarmMap.Mine && shelf > 0) land.shelf = shelf;
        if (map === FarmMap.Glade)
            land.glade = {
                isAxePulled: world.get(AxePulledTrait)?.isPulled ?? false,
                felledOaks: world.get(FelledOaksTrait)?.count ?? 0,
                swordCrafts: world.get(SwordCraftedTrait)?.crafts ?? 0,
                post: readPostTraining(world),
                isDodgeLanded:
                    world.get(DummyTrainingTrait)?.isDodgeLanded ?? false,
            };
        //  A map whose scene has claimed it stands, its land entities or
        //  none, as the harbour has none yet; one a road named, whose
        //  scene has not mounted or whose arrival has not run, keeps its
        //  time away.
        const isStanding =
            read.isStanding || (isHere && at?.requested === null);
        const leftAtSeconds = part?.leftAtSeconds ?? null;
        //  A map that stands is left as the record is read, so a load
        //  counts no dawn it saw.
        maps[map] = {
            ...land,
            //  It keeps what its settles ran with it, until its arrival
            //  takes both.
            ...(part &&
                !isStanding && {
                    settledSeconds: part.settledSeconds,
                    report: copyReport(part.report),
                    pinned: { ...part.pinned },
                }),
            leftOnDay: isStanding ? day : land.leftOnDay,
            awaySeconds:
                isStanding || leftAtSeconds === null
                    ? 0
                    : Math.max(0, now - leftAtSeconds - heldSeconds),
        };
        if (isStanding) standing = maps[map];
    }
    if (standing) standing.pinned = readMapsPinnedItems(Object.values(maps));
    return {
        map: readStoodOnMap(world),
        threshold: readThreshold(world),
        maps,
        opened: [...(at?.opened ?? [])],
        visited: [...(at?.visited ?? [])],
        guide: readGuideStep(world),
        moments: {
            due: [...(world.get(MomentsTrait)?.due ?? [])],
            done: [...(world.get(MomentsTrait)?.done ?? [])],
            crop: world.get(MomentsTrait)?.crop ?? null,
        },
        savedAtSeconds: readSavedAtSeconds(world),
        hour: kept?.hour ?? readClockHour(world),
        day,
        spell: world.get(FarmCalendarTrait)?.spell ?? null,
        tally: world.get(DayTallyTrait) ?? createEmptyDayTally(),
        areaCoins: world.get(AreaCoinsTrait)?.days.map(({ day, coins }) => ({
            day,
            coins: { ...coins },
        })),
        customers: { ...world.get(BakeryCustomersTrait)?.lastVisits },
        upgrades: { ...world.get(UpgradesTrait)?.steps },
        forged: [...(world.get(ForgedTrait)?.tools ?? [])],
        isMouthSeamMined:
            world.get(MineMilestoneTrait)?.isMouthSeamMined ?? false,
        hoe: world.get(HoeTrait)?.state ?? HoeState.Standing,
        cart: { ...(world.get(CartTrait) ?? createIdleCart()) },
        isShipLoadedByHand:
            world.get(QuayHandLoadTrait)?.isShipLoadedByHand ?? false,
        isWelcomeDue: world.get(MomentsTrait)?.isWelcomeDue ?? false,
        replay: copyReplay(world.get(MomentsTrait)?.replay ?? null),
    };
}

/** The entities the land save reads, the hand, the day clock, the roads,
 *  their gates and the signpost, each not yet marked left. */
const leavingQueries = [
    ...landTraits,
    VillagerJobTrait,
    DayClockTrait,
    RoadTrait,
    RoadGateTrait,
    SignpostTrait,
].map((trait) => createQuery(trait, Not(LeftMapTrait)));

/** Where `leaveMap` takes the player. */
export interface LeaveMapOptions {
    /** The map the player goes to. */
    to: FarmMap;
    /** The mine's door the player goes through, which picks the end of
     *  its road; none for a road at a map's edge. */
    door?: MineDoor | null;
    /** Where the character arrives there; the end of the road it came by
     *  where none is given. */
    arrival?: RoadEnd | null;
}

/** Keeps the land of the map the player stands on as the world keeps a
 *  map the player has left: its record as it stands, the game second and
 *  the farm's day, and each job's run from the leaving. */
export function keepStandingMap(writer: Authority, world: World) {
    const at = world.get(FarmMapTrait);
    const kept = world.get(SavedLandTrait);
    if (!at || !kept) return;
    const { land } = readMapLand(world, kept.maps[at.map], true);
    for (const [job, record] of Object.entries(land.jobs) as [
        VillagerJob,
        SavedJob,
    ][]) {
        const cursor = readLeavingCursor(world, job);
        if (cursor) record.run = copyRun(cursor);
        else delete record.run;
    }
    const day = world.get(FarmCalendarTrait)?.day ?? 0;
    setTrait(writer, world, SavedLandTrait, {
        maps: {
            ...kept.maps,
            [at.map]: {
                ...land,
                leftAtSeconds: readGameSeconds(world),
                leftOnDay: day,
                pinned: { ...readPinnedItems(world) },
            },
        },
    });
}

/** Leaves the map the player stands on for `to`: keeps the map's land,
 *  with the hand's job, and the hour on the world, marks the map's
 *  entities left so no read takes them for the next map's while its scene
 *  unmounts, stands the map's arrival card down, and names `to` as the map the player now stands on, arrived
 *  at this step. The character arrives at `arrival` where one is given,
 *  as a playtest step's jump to a place does, and at the end of the road
 *  it came by otherwise. False, changing nothing, where the player stands
 *  on `to` already. */
export function leaveMap(
    writer: Authority,
    world: World,
    { to, door = null, arrival = null }: LeaveMapOptions,
) {
    const at = world.get(FarmMapTrait);
    if (!at || !world.has(SavedLandTrait) || at.map === to) return false;
    const now = readGameSeconds(world);
    keepStandingMap(writer, world);
    //  The next map's day clock opens on its map's own hour; the hour
    //  carries over as a load's does.
    setTrait(writer, world, SavedLandTrait, { hour: readClockHour(world) });
    markMapLeft(writer, world);
    //  The card of what ran on the map left stands down with it.
    clearArrivalReport(writer, world);
    setTrait(writer, world, FarmMapTrait, {
        map: to,
        from: at.map,
        requested: to,
        arrival,
        door,
        arrivedAtSeconds: now,
    });
    return true;
}

/** The harbour's land kept with the mine road's three steps met: the
 *  quay, the hill and its houses built, Posy and Corin at work, Isla
 *  moved in and the craft street built, and Corin's own load of a ship
 *  kept, a new land where the player has not been there yet. A
 *  playtest's jump to the mine, whose road then opens by its rule. */
export function keepMineRoadMet(writer: Authority, world: World) {
    const kept = readKeptMap(world, FarmMap.Harbour);
    const { land } = readMapLand(world, kept, false);
    const houses = new Map(land.houses.map((house) => [house.at, house]));
    const homes: string[] = [];
    for (const { position, buildStages } of Object.values(hillHouseRules)) {
        const at = readPlaceKey(position[0], position[2]);
        houses.set(at, { at, stage: buildStages });
        homes.push(at);
    }
    const jobs = { ...land.jobs };
    for (const job of [VillagerJob.Stall, VillagerJob.Quay])
        jobs[job] = {
            carried: {},
            held: [],
            crate: {},
            ...jobs[job],
            working: true,
        };
    writeKeptMap(writer, world, {
        map: FarmMap.Harbour,
        part: {
            ...land,
            leftAtSeconds: kept?.leftAtSeconds ?? null,
            leftOnDay:
                kept?.leftOnDay ?? world.get(FarmCalendarTrait)?.day ?? 0,
            quay: {
                ship: null,
                lastDockedDay: -1,
                ...land.quay,
                stage: quayRules.buildStages,
            },
            hill: { stage: hillRules.buildStages },
            houses: [...houses.values()],
            residents: [...new Set([...land.residents, ...homes])],
            jobs,
            craftStreet: { stage: craftStreetRules.buildStages },
        },
    });
    setTrait(writer, world, QuayHandLoadTrait, { isShipLoadedByHand: true });
}

/** Opens `door`'s mouth as its last stage does: its site on the
 *  mountainside where that stands, else the stage the mine's kept land
 *  holds, a new land where the player has not been there yet, and the
 *  inside opened. A playtest's jump into a room. */
export function keepMouthOpen(writer: Authority, world: World, door: MineDoor) {
    const rules = mouthRules[door];
    if (!rules)
        throw new Error(
            `The ${door} mouth has no price yet, so it cannot open: its room is not built.`,
        );
    const site = findMouth(world, door);
    if (site)
        setTrait(writer, site, BuildStageTrait, { stage: rules.buildStages });
    else {
        const kept = readKeptMap(world, FarmMap.Mine);
        const { land } = readMapLand(world, kept, false);
        writeKeptMap(writer, world, {
            map: FarmMap.Mine,
            part: {
                ...land,
                leftAtSeconds: kept?.leftAtSeconds ?? null,
                leftOnDay:
                    kept?.leftOnDay ?? world.get(FarmCalendarTrait)?.day ?? 0,
                mouths: { ...land.mouths, [door]: rules.buildStages },
            },
        });
    }
    const at = world.get(FarmMapTrait);
    if (at && !at.opened.includes(FarmMap.MineInside))
        setTrait(writer, world, FarmMapTrait, {
            opened: [...at.opened, FarmMap.MineInside],
        });
}

/** Marks every entity of the map whose scene stands left, so no read
 *  takes it for the next map's while its scene unmounts. */
export function markMapLeft(writer: Authority, world: World) {
    for (const query of leavingQueries)
        readEach(world, query, (_, entity) =>
            addTrait(writer, entity, LeftMapTrait),
        );
}

//  A record's parts are no proof of a visit: one stands for a map a road
//  named before its scene mounted, ages once a load saves it again, and
//  older migrations moved the farm's barn and orchard into the village's.
//  The opened roads are exact, so such a save lists a map whose road
//  opened before the player first walked it.
/** The outdoor maps a save from before the signposts takes as visited:
 *  the farm, the map it stood the player on, and each map whose road it
 *  opened, as the brief for the signposts sets the default. A save that
 *  keeps its visits reads them as kept. */
const readOpenedMaps = ({ map, opened }: SavedLand) =>
    signpostMaps.filter(
        (each) =>
            each === FarmMap.Farm || each === map || opened.includes(each),
    );

/** The land of a new farm before its first save: the player wakes on the
 *  glade at its first step, with no map stood on and no road open. */
const createNewLand = (): SavedLand => ({
    map: FarmMap.Farm,
    threshold: null,
    maps: {},
    opened: [],
    visited: [],
    guide: GuideStep.PullAxe,
    moments: { due: [], done: [], crop: null },
    savedAtSeconds: null,
    hour: null,
    day: 0,
    spell: null,
    tally: createEmptyDayTally(),
    areaCoins: [],
    customers: {},
    upgrades: {},
    forged: [],
    isMouthSeamMined: false,
    hoe: HoeState.Standing,
    cart: createIdleCart(),
    isShipLoadedByHand: false,
    isWelcomeDue: false,
    replay: null,
});

/** The land version that opened the game on the glade. Every farm saved
 *  before it starts over as a new farm, as the plan page says, so the
 *  steps up to it pass a record through unread. */
export const gladeLandVersion = 33;

//  ponytail: the engine asks for a step at every version from 2, so the
//  dead versions before the glade keep a pass-through each; a save option
//  that starts every record below a version over would take them out.
/** A pass-through step for each land version before the glade's. */
const passedVersions = Object.fromEntries(
    Array.from({ length: gladeLandVersion - 2 }, (_, index) => [
        index + 2,
        (saved: unknown) => saved,
    ]),
);

/** The land version that moved the farm's bakery beside the farmhouse. A
 *  land before it keeps the bakery by its place north of the stall. */
export const bakeryLandVersion = 34;
const bakeryPlaceByStall = "1.70,-2.00";
const bakeryPlaceByHouse = "1.70,-6.45";

/** `saved` with the farm's bakery kept by its place beside the
 *  farmhouse, so one built by the stall loads built there. */
const moveBakery = (saved: unknown) => {
    const land = saved as SavedLand;
    const farm = land.maps[FarmMap.Farm];
    if (!farm) return land;
    const move = (at: string) =>
        at === bakeryPlaceByStall ? bakeryPlaceByHouse : at;
    const job = farm.jobs[VillagerJob.Farm];
    return {
        ...land,
        maps: {
            ...land.maps,
            [FarmMap.Farm]: {
                ...farm,
                workshops: farm.workshops.map((workshop) => ({
                    ...workshop,
                    at: move(workshop.at),
                })),
                jobs: {
                    ...farm.jobs,
                    ...(job && {
                        [VillagerJob.Farm]: {
                            ...job,
                            held: job.held.map(move),
                        },
                    }),
                },
            },
        },
    } satisfies SavedLand;
};

/** The land version that asks for all four of the farm's areas before
 *  its farming. Before it the stall's and the meadow's fights came after
 *  the first harvest and the gathering. */
export const areaOrderLandVersion = 35;

/** The step a land saved under the old order goes back to: the first
 *  area the old order had not yet asked for, so a load clears none of
 *  them unfought. */
const areaOrderSteps: Partial<Record<GuideStep, GuideStep>> = {
    [GuideStep.Sow]: GuideStep.ClearStall,
    [GuideStep.Harvest]: GuideStep.ClearStall,
    [GuideStep.Sell]: GuideStep.ClearMeadow,
    [GuideStep.Gather]: GuideStep.ClearMeadow,
};

/** The old order's steps a land reached only once it had sown. */
const areaOrderFarmedSteps = new Set([
    GuideStep.Harvest,
    GuideStep.Sell,
    GuideStep.Gather,
]);

/** `saved` with its guide's step moved back to the first area its old
 *  order still held ahead, and the hoe kept where the step it leaves
 *  shows the land had farmed, since the step it moves to does not. */
const moveToAreaOrder = (saved: unknown) => {
    const land = saved as SavedLand;
    return {
        ...land,
        guide: areaOrderSteps[land.guide] ?? land.guide,
        ...(areaOrderFarmedSteps.has(land.guide) && { hoe: HoeState.Kept }),
    } satisfies SavedLand;
};

/** The land version that stands the hoe by the home plot. A land before
 *  it that farmed holds the hoe with no lesson, and one that never did
 *  finds it standing. */
export const hoeLandVersion = 36;

/** Whether `land`, saved before the hoe stood by the home plot, has
 *  farmed: its guide past the first sowing, or a plot on any map sown or
 *  cut. A home plot a new farm left tilled counts as no farming. */
function hasFarmed(land: SavedLand) {
    if (isStepReached(land.guide, GuideStep.Water)) return true;
    return Object.values(land.maps).some((map) =>
        map?.plots.some(
            ({ state }) => isPlantedState(state) || state === "stubble",
        ),
    );
}

/** `saved` with the hoe kept where the land has farmed. Where it never
 *  has, the hoe stands and a guide already past it goes back to it. */
const addHoe = (saved: unknown) => {
    const land = saved as SavedLand;
    if (land.hoe === HoeState.Kept || hasFarmed(land))
        return { ...land, hoe: HoeState.Kept } satisfies SavedLand;
    return {
        ...land,
        hoe: HoeState.Standing,
        guide: isStepReached(land.guide, GuideStep.TakeHoe)
            ? GuideStep.TakeHoe
            : land.guide,
    } satisfies SavedLand;
};

/** The land version that drops the bakery's held visits and the weed
 *  holes. A run through skipped time pays each visit as it serves it, so
 *  none is held, and no map stands a weed. */
export const heldVisitsLandVersion = 37;

/** A visit a land before the held visits' drop kept served and unpaid:
 *  the pastry it took, or null for an empty crate, the day it chose on,
 *  and whether its stop still stood as the run that served it ended. */
interface HeldVisit {
    job: VillagerJob;
    item: FarmItem | null;
    day: number;
    isCurrent: boolean;
}

/** A map's part of a land before the drop, with its weed holes. */
type MapLandWithHoles = SavedMapLand & { holes?: string[] };

/** A land as it stood before the held visits' drop. */
type LandWithHeldVisits = Omit<SavedLand, "maps"> & {
    heldVisits?: HeldVisit[];
    maps: Partial<Record<FarmMap, MapLandWithHoles>>;
};

/** `saved` with no held visit and no weed hole. Each held visit pays as
 *  live play paid it: a pastry goes back to the bakery's crate, for the
 *  customer's walk or the next settle to sell, and an empty crate's miss
 *  settles its customer's visit. */
const dropHeldVisits = (saved: unknown) => {
    const { heldVisits = [], ...land } = saved as LandWithHeldVisits;
    const maps: SavedLand["maps"] = {};
    for (const [map, part] of Object.entries(land.maps) as [
        FarmMap,
        MapLandWithHoles,
    ][]) {
        const kept = { ...part, jobs: { ...part.jobs } };
        delete kept.holes;
        maps[map] = kept;
    }
    const bakery = maps[FarmMap.Village]?.jobs[VillagerJob.Bakery];
    const crate = { ...bakery?.crate };
    const customers = { ...land.customers };
    for (const { job, item, day, isCurrent } of heldVisits) {
        const schedule = customerDays[job];
        if (item) countUp(crate, item, pastriesPerVisit);
        else if (isCurrent && schedule)
            customers[job] = { day, stopIndex: findCounterStop(schedule) };
    }
    const village = maps[FarmMap.Village];
    if (village && bakery)
        village.jobs[VillagerJob.Bakery] = { ...bakery, crate };
    return { ...land, maps, customers } satisfies SavedLand;
};

/** The farm's land in the world's record. */
export const farmLand = defineSave({
    scopes: ["world"],
    version: heldVisitsLandVersion,
    migrations: {
        ...passedVersions,
        [gladeLandVersion]: () => createNewLand(),
        [bakeryLandVersion]: moveBakery,
        [areaOrderLandVersion]: moveToAreaOrder,
        [hoeLandVersion]: addHoe,
        [heldVisitsLandVersion]: dropHeldVisits,
    },
    schema: keptLand,
    read: ({ world }) => readLand(world),
    restore: ({ world, writer }, saved) => {
        //  The game stood closed from the read to this load, and the
        //  load moves the farm's clock and calendar on by it, up to the
        //  cap, as a slept night moves them: every map stood behind that
        //  much longer, and runs it as the player next stands on it.
        // ponytail: the wall clock of the page that loads; a save's own
        // commit time from the engine would trust no device.
        const wallSeconds = readWallSeconds();
        //  A new farm's glade stands outside the farm's days, so its clock
        //  waits at the wake hour however long the game stood closed, and
        //  opens there, so the calendar meets no dawn in the move.
        const isGlade = saved.map === FarmMap.Glade;
        const closedSeconds = isGlade
            ? 0
            : readClosedSeconds(saved.savedAtSeconds, wallSeconds);
        const move = readClosedMove({
            seconds: closedSeconds,
            hour: isGlade ? wakeHour : saved.hour,
            day: saved.day,
        });
        noteClosedMove(writer, world, {
            closedSeconds,
            move,
            fromDay: saved.day,
            creditedAtSeconds: Math.max(
                saved.savedAtSeconds ?? -Infinity,
                wallSeconds,
            ),
        });
        const now = readGameSeconds(world);
        const maps: Partial<Record<FarmMap, MapLand>> = {};
        for (const [map, part] of Object.entries(saved.maps) as [
            FarmMap,
            SavedMapLand,
        ][]) {
            const { awaySeconds, ...land } = part;
            maps[map] = {
                ...land,
                leftAtSeconds: now - awaySeconds - move.seconds,
            };
        }
        setTrait(writer, world, SavedLandTrait, {
            maps,
            hour: move.hour,
            isLoadSettling: true,
        });
        addOrSetTrait(writer, world, LoadedLandTrait, { record: saved });
        //  A load returns the player to the map they stood on, whose scene the game's `resumeScene`
        //  opens first. Each other map runs on from the time it stood
        //  behind.
        //  A crossing through a mine's door that a save caught under way
        //  arrives at the door's end on the map it led to.
        const crossed = saved.maps[FarmMap.MineInside]?.inside?.door ?? null;
        setTrait(writer, world, FarmMapTrait, {
            map: saved.map,
            from:
                crossed === null
                    ? null
                    : saved.map === FarmMap.MineInside
                      ? FarmMap.Mine
                      : FarmMap.MineInside,
            door: crossed,
            threshold: crossed === null ? (saved.threshold ?? null) : null,
            arrival: null,
            arrivedAtSeconds: now,
            opened: [...saved.opened],
            visited: [...(saved.visited ?? readOpenedMaps(saved))],
        });
        //  A road the save brings back open plays no cheer again.
        setTrait(writer, world, GuideTrait, {
            step: saved.guide,
            cheerTo: null,
            cheerStartsAtSeconds: null,
            greetingStartsAtSeconds: null,
            leadStartsAtSeconds: null,
        });
        //  The game's own save restores after its plugins', so the enemies'
        //  groups stand restored here.
        clearPassedAreas(writer, world, saved.guide);
        //  A mill's site already paid toward stands open, whatever the step.
        if (readWorkshopStage(world, mill.name) > 0)
            clearArea(writer, world, FarmArea.Meadow);
        //  The title opens a new farm alone: a farm saved while it stood
        //  resumes past it, as one saved after it does.
        setTrait(writer, world, MomentsTrait, {
            due: keepMoments(saved.moments.due).filter(
                (moment) => moment !== GuideMoment.Title,
            ),
            done: [
                ...new Set([
                    ...keepMoments(saved.moments.done),
                    GuideMoment.Title,
                ]),
            ],
            crop: saved.moments.crop,
            isWelcomeDue: saved.isWelcomeDue,
            replay: saved.replay && keepMoments(saved.replay),
        });
        //  The calendar turns one day at a dawn the step sees, so a load
        //  that moved it past dawns writes the day it lands on and draws
        //  that day's weather, and the day starts its tally with none, as
        //  a wake's does.
        const isDayTurned = move.day !== saved.day;
        setTrait(writer, world, FarmCalendarTrait, {
            day: move.day,
            spell: isDayTurned
                ? drawSpell(move.day, () => random(writer))
                : saved.spell,
            isNight: null,
        });
        setTrait(
            writer,
            world,
            DayTallyTrait,
            //  A farm day begins at its dawn, as `readFarmHours` counts.
            isDayTurned
                ? createEmptyDayTally(move.day * 24 + barnRules.dawnHour)
                : {
                      ...saved.tally,
                      goodsCoins: { ...saved.tally.goodsCoins },
                      jobGoods: { ...saved.tally.jobGoods },
                      jobCoins: { ...saved.tally.jobCoins },
                  },
        );
        setTrait(writer, world, BakeryCustomersTrait, {
            lastVisits: { ...saved.customers },
        });
        setTrait(writer, world, UpgradesTrait, {
            steps: { ...saved.upgrades },
        });
        setTrait(writer, world, ForgedTrait, { tools: [...saved.forged] });
        setTrait(writer, world, AreaCoinsTrait, {
            days: (saved.areaCoins ?? []).map(({ day, coins }) => ({
                day,
                coins: { ...coins },
            })),
        });
        setTrait(writer, world, HoeTrait, { state: saved.hoe });
        const insideLand = saved.maps[FarmMap.MineInside];
        const inside = insideLand?.inside;
        setTrait(writer, world, MineMilestoneTrait, {
            isMouthSeamMined: saved.isMouthSeamMined,
            firstSeams: { ...inside?.firstSeams },
            isDriftCrossed: inside?.isDriftCrossed ?? false,
            isVeinCut: inside?.isVeinCut ?? false,
            //  Her kept job marks it too, so a save that kept her hire
            //  and missed the handshake's mark, such as one written
            //  between a playtest's hire and its next step, loads it.
            isMinerHired:
                (inside?.isMinerHired ?? false) ||
                !!insideLand?.jobs[VillagerJob.Mine]?.working,
        });
        setTrait(writer, world, MineFindsTrait, {
            litTorches: [...(inside?.litTorches ?? [])],
            pickedGlowcaps: { ...inside?.pickedGlowcaps },
            veinSpentOnDay: inside?.veinSpentOnDay ?? null,
            geodes: Object.fromEntries(
                Object.entries(inside?.geodes ?? {}).map(([room, geode]) => [
                    room,
                    { ...geode },
                ]),
            ),
            shelf: saved.maps[FarmMap.Mine]?.shelf ?? 0,
        });
        const glade = saved.maps[FarmMap.Glade]?.glade;
        setTrait(writer, world, AxePulledTrait, {
            isPulled: glade?.isAxePulled ?? false,
        });
        setTrait(writer, world, FelledOaksTrait, {
            count: glade?.felledOaks ?? 0,
        });
        setTrait(writer, world, SwordCraftedTrait, {
            crafts: glade?.swordCrafts ?? 0,
        });
        if (world.has(PostTrainingTrait))
            setTrait(
                writer,
                world,
                PostTrainingTrait,
                readPostTrainingRecord(
                    glade?.post ?? {
                        chainCuts: 0,
                        isComboLanded: false,
                        skills: [],
                    },
                ),
            );
        if (world.has(DummyTrainingTrait))
            setTrait(writer, world, DummyTrainingTrait, {
                isDodgeLanded: glade?.isDodgeLanded ?? false,
            });
        setTrait(writer, world, CartTrait, saved.cart);
        setTrait(writer, world, QuayHandLoadTrait, {
            isShipLoadedByHand: saved.isShipLoadedByHand,
        });
        //  A world whose scene stood before its record loaded, as a test
        //  mounts one, takes the land at once.
        for (const trait of landTraits)
            for (const entity of world.query(trait))
                restoreLandPart(writer, world, entity);
    },
});
