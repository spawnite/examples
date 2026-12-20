import {
    ControlledTrait,
    createQuery,
    Not,
    findEntity,
    findTimeOfDay,
    measureLength,
    InactiveTrait,
    readEvents,
    setTrait,
    TransformTrait,
    WalletTrait,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { isSteered, moveLesson } from "./moveLesson";
import {
    BuildStageTrait,
    GatherableKind,
    GatherableMachine,
    GatherableTrait,
    NightSleptEvent,
    readCarriedState,
    readGatherableContext,
    RequestFilledEvent,
    type GatherableState,
    RequestBoardTrait,
    SleepPhase,
    SleepTrait,
} from "../kits/diorama-village";
import { barnRules, BarnTrait } from "./barn";
import { FarmCrop } from "./crops";
import {
    findBarnWaypoint,
    findGuideWaypoint,
    isSavingForMouth,
    isRepaired,
    isGreetingStep,
    isLeadShowing,
    stepLessons,
    findHomePlot,
    findPlayersCharacter,
    findRoad,
    GuideReveal,
    GuideStep,
    guideSteps,
    houseSteps,
    isAreaStep,
    isHouseStep,
    isLeadingFromGreeting,
    isPressedNow,
    isMovedIn,
    isRevealed,
    isWoodlotOpen,
    isWoodlotPatch,
    findWoodlotPatch,
    readWoodlotPrice,
    findOffMapWaypoint,
    findPatchSign,
    findPricedWaypoint,
    findShipWaypoint,
    readCostLeft,
    readGuideStep,
    readShownGuideStep,
    readHouseStageAnywhere,
    isGreeting,
    toPlace,
    type GuideNeed,
    type GuideWaypoint,
} from "./guide";
import { isAskMarking, isAskOnPlate } from "./track";
import { findGreeter } from "./greeters";
import { FarmItem } from "./items";
import { findHome, homeRules, HomeSignTrait, HomeTrait } from "./home";
import { readKeptMap, SavedLandTrait } from "./keptLand";
import { FarmMap, FarmMapTrait, LeftMapTrait } from "./maps";
import {
    CropSignTrait,
    type PlotState,
    isPlantedState,
    PatchTrait,
    PlotMachine,
    PlotTrait,
    StallKeeperTrait,
} from "./plot";
import { JobTrait, VillagerJob, VillagerJobTrait } from "./jobs";
import { findNextVillagePrice } from "./villagePatches";

import {
    BerthTrait,
    findQuay,
    isQuayBuilt,
    isShipBerthed,
    quayRules,
    ShipLoadedEvent,
} from "./quay";
import { ArrivalReportTrait, isArrivalRunShown } from "./arrival";
import {
    craftStreetRules,
    forgeReach,
    isCraftStreetBuilt,
} from "./craftStreet";
import { BakeryCustomersTrait } from "./customers";
import { UpgradesTrait } from "./upgrades";
import { harbourPlaces } from "../maps/harbourPlaces";
import {
    farmRequestsByName,
    isHarbourRequest,
    isWorkshopStanding,
} from "./requests";
import { isBedtime, SleepDoorTrait } from "./sleep";
import { FarmCalendarTrait, FarmWeather, readFarmWeather } from "./weather";
import { SeedBinTrait, treeSeedPrice, woodlotTree } from "./woodlot";
import { readAwaySeconds } from "./keptRun";
import { readJobLayout } from "./jobLayouts";
import { isWorkshopBuilt, mill, villageBakery } from "./workshops";
import { isBakerWorking } from "./bakeryJob";
import { CartPostTrait, CarterTrait, CartTrait } from "./cart";
import { houseRules, isHouseOccupied, VillageHouse } from "./houses";
import { hillRules } from "./hill";
import { findNextHillRepair, readHillStage } from "./harbourSites";
import { countLarderGoods, findLarder, LarderKind } from "./larder";
import { GuideMoment, guideMoments, MomentsTrait } from "./momentState";
import {
    AxeStumpTrait,
    gladeOaksToFell,
    isOnGlade,
    readFelledOaks,
} from "./gladeGoals";
import { hasDashed, isDodgeOn, isNoticedByEnemy } from "./dodgeLesson";
import { hasSlashed, isNoticedAfresh, isSlashOn } from "./skillLesson";
import {
    gladeThoughtMoments,
    gladeThoughtSteps,
    gladeTitle,
    nearAxeReach,
    type GladeThoughtMoment,
} from "./gladeThoughts";

//  Stardew Valley teaches a mechanic that opens mid-game by a letter and
//  a quest at the moment it opens, Hay Day by its pointing hand on the
//  new building as the level unlocks it, and Animal Crossing by a
//  villager's few words. Here each is a moment beside the guide's chain:
//  a trigger, one marker over the thing to use, its card, and a
//  villager's line where a picture cannot carry it. A moment shows once,
//  stays until its thing is done, and never returns.

export { GuideMoment, guideMoments, MomentsTrait } from "./momentState";

/** What a moment reads: the world, the guide's step, the player's
 *  character and their coins, whether a night was slept and whether a
 *  harbour special request was filled or a ship loaded this step, and
 *  the crop the crop lesson asked for. */
interface MomentRead {
    world: World;
    step: GuideStep;
    character: Entity;
    coins: number;
    wasNightSlept: boolean;
    wasSpecialRequestFilled: boolean;
    wasShipLoaded: boolean;
    crop: FarmCrop;
}

/** What happened this step that a moment reads. */
type MomentEvents = Pick<
    MomentRead,
    "wasNightSlept" | "wasSpecialRequestFilled" | "wasShipLoaded"
>;

/** A step with nothing in it a moment reads. */
const noMomentEvents: MomentEvents = {
    wasNightSlept: false,
    wasSpecialRequestFilled: false,
    wasShipLoaded: false,
};

/** A moment's rules. */
interface MomentRule {
    /** Whether it triggers now. */
    isDue: (read: MomentRead) => boolean;
    /** Whether its thing is done, from what stands, so a save from before
     *  the moments counts a standing thing done. `wasDue` says it showed. */
    isDone: (read: MomentRead, wasDue: boolean) => boolean;
    /** Where its marker stands, or none to wait for one; a moment with
     *  no marker only speaks. */
    findTarget?: (read: MomentRead) => GuideWaypoint | undefined;
    /** Whether it is the player's one way to tonight's bed now, a window
     *  that closes with the night, so it takes the plate and the marker
     *  from any goal while it holds: a first night with no word on where
     *  to sleep leaves a new player stuck. */
    isTonightsBed?: (read: MomentRead) => boolean;
    /** Due only while `isDue` holds, such as the door at bedtime. */
    isPassing?: boolean;
    /** Triggers under the night's report card too, where its trigger is
     *  the night itself, which a save during the card keeps. */
    isDueInTheDark?: boolean;
    /** A cue, which the player may close, and which with no target takes
     *  the plate's step row alone, never the marker, so it never holds
     *  the chain. */
    isCue?: boolean;
    /** A cue whose event passes in seconds, such as the arrival's card,
     *  which takes the step row from a lesson holding the marker while it
     *  lasts, so the player meets it. */
    isBrief?: boolean;
    /** Whether its event has passed, which ends it in a replay where its
     *  done test also reads a lasting fact that already holds, such as
     *  the rain's day past the first rain. */
    isReplayDone?: (read: MomentRead) => boolean;
    /** A key's tip its own piece shows at the corner, never the plate nor
     *  the marker, which its seconds' close ends as a cue's close does,
     *  and which no replay shows again. */
    isTip?: boolean;
}

const plots = createQuery(PlotTrait);
const carters = createQuery(CarterTrait, Not(InactiveTrait));
const cartPosts = createQuery(CartPostTrait, Not(LeftMapTrait));
const patches = createQuery(PatchTrait, TransformTrait);
const boards = createQuery(RequestBoardTrait);
const gatherables = createQuery(GatherableTrait);
const hands = createQuery(VillagerJobTrait);
const doors = createQuery(SleepDoorTrait);
const bins = createQuery(SeedBinTrait);
const homeSigns = createQuery(HomeSignTrait);

const isHoldingItem = (character: Entity, item: FarmItem, count = 1) =>
    countItem(character, item) >= count;

const farmItems = Object.values(FarmItem);

/** The crop the crop lesson teaches: the one it asked for as it
 *  triggered, or carrots. */
export const readMomentCrop = (world: World) =>
    world.get(MomentsTrait)?.crop ?? FarmCrop.Carrot;

/** Whether a plot stands sown with any crop but wheat: on the map the
 *  player stands on, or, off the village, in the village's kept land,
 *  whose plots alone take another crop. */
function isOtherCropSown(world: World) {
    const isLive = !!findEntity(
        world,
        plots,
        (plot) =>
            isSownOrCut(plot.get(PlotTrait)?.state) &&
            PlotMachine.read(plot).context.crop !== FarmCrop.Wheat,
    );
    if (isLive || isOnVillage(world)) return isLive;
    return (readKeptVillage(world)?.plots ?? []).some(
        ({ state, crop }) => isSownOrCut(state) && crop !== FarmCrop.Wheat,
    );
}

/** Whether a plot in `state` holds its crop, or its stubble, which keeps
 *  the crop's name until the next tilling. */
const isSownOrCut = (state: PlotState | undefined) =>
    state !== undefined && (isPlantedState(state) || state === "stubble");

/** The plot a sowing comes soonest at: tilled, then cut, then fallow. */
function findSowablePlot(world: World) {
    for (const state of ["tilled", "stubble", "fallow"] as const) {
        const plot = findEntity(world, plots, (entity) =>
            entity.has(PlotMachine.is[state]),
        );
        if (plot) return plot;
    }
    return undefined;
}

const cropSigns = createQuery(CropSignTrait);

/** The sign at the stake of `plot`, where its crop is set, or the plot
 *  where it has none. */
const findCropSignOf = (world: World, plot: Entity | undefined) =>
    (plot &&
        findEntity(
            world,
            cropSigns,
            (sign) => sign.get(CropSignTrait)?.plot === plot,
        )) ||
    plot;

/** The overgrown patch nearest the home plot, the woodlot aside. */
function findNearestPatch(world: World) {
    const home = findHomePlot(world)?.get(TransformTrait)?.position;
    let nearest: Entity | undefined;
    let nearestDistance = Infinity;
    for (const patch of world.query(patches)) {
        const at = patch.get(TransformTrait)?.position;
        if (
            !home ||
            !at ||
            patch.get(PatchTrait)?.open ||
            isWoodlotPatch(patch)
        )
            continue;
        const distance = at.distanceToSquared(home);
        if (distance >= nearestDistance) continue;
        nearest = patch;
        nearestDistance = distance;
    }
    return nearest;
}

/** The locked plots of the map the player stands on, none of a scene
 *  being left. */
const standingPatches = createQuery(
    PatchTrait,
    TransformTrait,
    Not(LeftMapTrait),
);

/** The cheapest of the village's locked plots, the woodlot aside, where
 *  the village stands, or none. */
function findNextVillagePlot(world: World) {
    if (!isOnVillage(world)) return undefined;
    let next: Entity | undefined;
    let nextPrice = Infinity;
    for (const patch of world.query(standingPatches)) {
        const record = patch.get(PatchTrait);
        if (!record || record.open || isWoodlotPatch(patch)) continue;
        if (record.price >= nextPrice) continue;
        next = patch;
        nextPrice = record.price;
    }
    return next;
}

/** The village's land as the world keeps it while the player is away. */
const readKeptVillage = (world: World) => readKeptMap(world, FarmMap.Village);

const lotTreeContext = readGatherableContext(GatherableKind.Tree, woodlotTree);

//  Written in place by each read below.
const keptLot = { isGrown: false, isGrowing: false };
const keptSpot = {
    state: "empty" as GatherableState,
    waitedSeconds: null as number | null,
};

/** Whether a woodlot spot's tree stands grown, or one grows, as the
 *  village's kept land holds them, each run on by the time away as the
 *  village's arrival runs it: its woodlot's spots, not its stand's oaks
 *  and boulders. Written into scratch the next read overwrites. */
function readKeptLot(world: World) {
    const away = readAwaySeconds(world, FarmMap.Village) ?? 0;
    const spotKeys = readJobLayout(FarmMap.Village)?.spotKeys;
    keptLot.isGrown = false;
    keptLot.isGrowing = false;
    for (const { at, state, waitedSeconds } of readKeptVillage(world)
        ?.gatherables ?? []) {
        if (!spotKeys?.has(at)) continue;
        keptSpot.state = state;
        keptSpot.waitedSeconds =
            waitedSeconds === null ? null : waitedSeconds + away;
        const carried = readCarriedState(lotTreeContext, keptSpot);
        if (carried === "whole") keptLot.isGrown = true;
        else if (carried !== "empty") keptLot.isGrowing = true;
    }
    return keptLot;
}

/** Where the guide leads to buy `patch` at its sign, a short wallet to
 *  the coins first. */
const findPatchWaypoint = (
    world: World,
    character: Entity,
    patch: Entity | undefined,
) =>
    findPricedWaypoint(world, character, {
        place: findPatchSign(world, patch),
        price: patch?.get(PatchTrait)?.price ?? 0,
    });

/** Whether Rowan's house, the village's first, stands repaired, where
 *  the village stands or in its kept land. */
const isRowanRepaired = (world: World) =>
    isRepaired(world, VillageHouse.Farmhand);

/** Whether the house the guide's `step` repairs lacks wood the bag does
 *  not hold, on the village, whose woodlot is its one wood. */
function isHouseShortOfWood({ world, step, character }: MomentRead) {
    if (!isOnVillage(world) || !isHouseStep(step)) return false;
    const house = houseSteps[step];
    const left = readCostLeft(
        houseRules[house],
        readHouseStageAnywhere(world, house),
    );
    return (
        (left.items.get(FarmItem.Wood) ?? 0) >
        countItem(character, FarmItem.Wood)
    );
}

//  The barn's feed goes in before its night, so its lesson comes in the
//  afternoon before the first dusk the player meets on the village.
/** Hours before the barn's dusk its lesson falls due. */
const barnLessonLeadHours = 3;

/** Whether the hour stands from the barn's lesson's afternoon to
 *  midnight. */
function isBarnLessonHour(world: World) {
    const hour = findTimeOfDay(world);
    return (
        hour !== undefined && hour >= barnRules.duskHour - barnLessonLeadHours
    );
}

/** Whether the farmhand holds his standing job, which a handshake gives. */
const isFieldsWorked = (world: World) =>
    !!findEntity(
        world,
        hands,
        (hand) =>
            hand.get(VillagerJobTrait)?.job === VillagerJob.Fields &&
            hand.has(JobTrait),
    );

/** Whether `spot` is a woodlot spot whose tree stands in `state`. */
const isLotTreeIn = (spot: Entity, state: GatherableState) =>
    isLotSpot(spot) && GatherableMachine.read(spot).value === state;

const isLotSpot = (entity: Entity) => !!entity.get(GatherableTrait)?.isPlanted;

const isRaining = (world: World) => {
    const hour = findTimeOfDay(world);
    return (
        hour !== undefined && readFarmWeather(world, hour) === FarmWeather.Rain
    );
};

/** Whether the player stands on the village. */
const isOnVillage = (world: World) =>
    world.get(FarmMapTrait)?.map === FarmMap.Village;

/** The first special request the harbour's board pins while the player
 *  stands on the harbour, or undefined. */
export function findSpecialRequest(world: World) {
    if (world.get(FarmMapTrait)?.map !== FarmMap.Harbour) return undefined;
    const slots = findEntity(world, boards)?.get(RequestBoardTrait)?.slots;
    for (const { request } of slots ?? []) {
        const pinned = farmRequestsByName.get(request ?? "");
        if (pinned && isHarbourRequest(pinned)) return pinned;
    }
    return undefined;
}

/** Whether the player stands on the harbour and its board pins a special
 *  request. */
const isSpecialRequestPinned = (world: World) => !!findSpecialRequest(world);

const berths = createQuery(BerthTrait);

/** Whether the player stands on the harbour. */
const isOnHarbour = (world: World) =>
    world.get(FarmMapTrait)?.map === FarmMap.Harbour;

/** Whether the player stands on the harbour with a ship at its quay. */
const isShipDocked = (world: World) =>
    isOnHarbour(world) && isShipBerthed(world, findQuay(world));

/** Whether the hour is bedtime, when a door offers a sleep. */
export function isBedtimeNow(world: World) {
    const hour = findTimeOfDay(world);
    return hour !== undefined && isBedtime(hour);
}

/** What `findSleepDoor` looks for: a door with a price or none, and,
 *  where `isBedtime`, one that offers a sleep now. */
interface SleepDoorSearch {
    isPriced: boolean;
    isBedtime?: boolean;
}

/** The map's door to sleep at that `search` names, or none. */
const findSleepDoor = (
    world: World,
    { isPriced, isBedtime }: SleepDoorSearch,
) =>
    findEntity(world, doors, (door) => {
        const record = door.get(SleepDoorTrait);
        return (
            !!record &&
            record.price > 0 === isPriced &&
            (!isBedtime || record.isBedtime)
        );
    });

/** The map's door to sleep at tonight, where the guide leads: on the
 *  village, the player's house's free door once it stands, or else the
 *  inn's; off it, the farmhouse's. */
export function findTonightsDoor(world: World) {
    if (!isOnVillage(world)) return findSleepDoor(world, { isPriced: false });
    return (
        findSleepDoor(world, { isPriced: false }) ??
        findSleepDoor(world, { isPriced: true })
    );
}

/** The player's house as it stands where the village stands, or as the
 *  village's kept land holds it from another map: for sale before the
 *  player has left the village with it bought. */
function readHomeRecord(world: World, home: Entity | undefined) {
    if (home)
        return {
            isBought: !!home.get(HomeTrait)?.isBought,
            stage: home.get(BuildStageTrait)?.stage ?? 0,
        };
    return (
        world.get(SavedLandTrait)?.maps[FarmMap.Village]?.home ?? {
            isBought: false,
            stage: 0,
        }
    );
}

/** Whether the house's lesson leads to tonight's bed now: from bedtime
 *  on the village, the farm keeping its own evening. */
const isHomeBedtime = (world: World) =>
    isOnVillage(world) && isBedtimeNow(world);

/** Where the house's lesson points now. From bedtime on the village,
 *  tonight's bed, as the inn's lesson leads: the inn, a short wallet to
 *  the coins first. Else the sign for its price, which ends the lesson,
 *  and from the farm the stall where the coins fall short, then the
 *  road. */
function findHomeWaypoint({ world, character }: MomentRead) {
    if (isHomeBedtime(world)) {
        const door = findTonightsDoor(world);
        return findPricedWaypoint(world, character, {
            place: door,
            price: door?.get(SleepDoorTrait)?.price ?? 0,
        });
    }
    if (!isOnVillage(world))
        return findOffMapWaypoint(world, character, {
            to: FarmMap.Village,
            price: homeRules.price,
        });
    return findPricedWaypoint(world, character, {
        place: findEntity(world, homeSigns),
        price: homeRules.price,
    });
}

/** Where the woodlot's lesson leads: its sign while shut, priced, or the
 *  road to it from the farm; then a grown tree to fell; nothing while a
 *  tree grows; else an empty spot with a seed held, or the seed bin at
 *  the farm's stall, or the road to it from the village. */
function findWoodlotWaypoint({
    world,
    character,
}: MomentRead): GuideWaypoint | undefined {
    if (!isWoodlotOpen(world))
        return isOnVillage(world)
            ? findPatchWaypoint(world, character, findWoodlotPatch(world))
            : findOffMapWaypoint(world, character, {
                  to: FarmMap.Village,
                  price: readMomentPrice(world, GuideMoment.Woodlot),
              });
    //  From the farm, a grown tree to fell or a seed to plant waits on
    //  the village, and a growing tree waits for its seconds, as on the
    //  village, while other goals lead.
    if (!isOnVillage(world)) {
        const lot = readKeptLot(world);
        if (
            lot.isGrown ||
            (!lot.isGrowing && isHoldingItem(character, FarmItem.TreeSeed))
        )
            return toPlace(findRoad(world, FarmMap.Village));
        if (lot.isGrowing) return undefined;
    }
    const grown = findEntity(world, gatherables, (spot) =>
        isLotTreeIn(spot, "whole"),
    );
    if (grown) return toPlace(grown);
    if (
        findEntity(
            world,
            gatherables,
            (spot) => isLotSpot(spot) && !isLotTreeIn(spot, "empty"),
        )
    )
        return undefined;
    if (isHoldingItem(character, FarmItem.TreeSeed))
        return toPlace(
            findEntity(world, gatherables, (spot) =>
                isLotTreeIn(spot, "empty"),
            ),
        );
    return findPricedWaypoint(world, character, {
        place: findEntity(world, bins) ?? findRoad(world, FarmMap.Farm),
        price: treeSeedPrice,
    });
}

const axeStumps = createQuery(AxeStumpTrait, TransformTrait);

/** Whether `character` stands within `nearAxeReach` of the axe's stump. */
function isNearAxe(world: World, character: Entity) {
    const at = character.get(TransformTrait)?.position;
    const stump = findEntity(world, axeStumps)?.get(TransformTrait)?.position;
    return (
        !!at &&
        !!stump &&
        measureLength(at.x - stump.x, at.z - stump.z) < nearAxeReach
    );
}

/** Whether a glade thought stands, or `step`'s own thought has yet to
 *  speak: one voice at a time on the glade, so a tip or a ring there
 *  waits its turn behind the thought. */
export function isGladeThoughtOwed(world: World, step: GuideStep) {
    if (!isOnGlade(world) || isReplayRunning(world)) return false;
    return gladeThoughtMoments.some(
        (moment) =>
            isMomentWaiting(world, moment) ||
            (gladeThoughtSteps[moment] === step &&
                !isMomentDone(world, moment)),
    );
}

/** A glade thought's rule: a tip, due on the glade while its step stands
 *  and `isDueToo` holds, and done once that step has passed, so a save
 *  past it says no earlier line. A replay of the lessons says none. */
function createThoughtRule(
    moment: GladeThoughtMoment,
    isDueToo: (read: MomentRead) => boolean = () => true,
): MomentRule {
    const step = gladeThoughtSteps[moment];
    return {
        isDue: (read) =>
            !isReplayRunning(read.world) &&
            isOnGlade(read.world) &&
            read.step === step &&
            isDueToo(read),
        isDone: (read) => isPastStep(read.step, step),
        isTip: true,
    };
}

/** Each moment's rules. */
const momentRules: Record<GuideMoment, MomentRule> = {
    //  The farmhouse's own lesson: its free door, done at a night slept
    //  on the farm, so the inn's priced door is the inn's lesson alone.
    //  The first evening comes about a minute into a new farm, before
    //  any goal waits, so that evening it is tonight's bed. A later one
    //  marks the door on an evening whose chain's goal waits.
    [GuideMoment.Sleep]: {
        isDue: ({ world }) =>
            !isOnVillage(world) &&
            !!findSleepDoor(world, { isPriced: false, isBedtime: true }),
        isDone: ({ world, wasNightSlept }) =>
            wasNightSlept && !isOnVillage(world),
        findTarget: ({ world }) =>
            toPlace(findSleepDoor(world, { isPriced: false })),
        isPassing: true,
        isTonightsBed: ({ world }) =>
            (world.get(FarmCalendarTrait)?.day ?? 0) === 0,
    },
    //  A player who sleeps on the farm still meets the village's evening
    //  with no bed in sight, so the inn is taught at the first bedtime on
    //  the village. It leads to tonight's bed until a night is slept
    //  anywhere once it has marked the inn: the inn on the village, its
    //  price leading a short wallet to the coins first, or the player's
    //  house where it stands whole, and the free farmhouse off it, so a
    //  walk to the farm's stall for the coins ends at a bed, not back down
    //  the road.
    [GuideMoment.Inn]: {
        isDue: ({ world }) =>
            isOnVillage(world) &&
            !!findSleepDoor(world, { isPriced: true, isBedtime: true }),
        //  A night off the village ends it once the marker has stood over
        //  the inn's door, not where a short wallet saw only the coins.
        isDone: ({ world, wasNightSlept }, wasDue) =>
            wasDue &&
            wasNightSlept &&
            (isOnVillage(world) || !!world.get(MomentsTrait)?.isInnMarked),
        findTarget: ({ world, character }) => {
            if (!isBedtimeNow(world)) return undefined;
            const door = findTonightsDoor(world);
            return findPricedWaypoint(world, character, {
                place: door,
                price: door?.get(SleepDoorTrait)?.price ?? 0,
            });
        },
        //  Its marker stands at bedtime alone.
        isTonightsBed: () => true,
    },
    //  Graveyard Keeper and most role-playing games set a paid inn night
    //  beside a free bed at a home the player owns. The house is offered
    //  as the cheaper bed, a milestone, at the first bedtime on the
    //  village, whether or not the player pays the inn, so a player who
    //  walks home to the farm's free bed still meets it. Its lesson ends
    //  at the first night in the house.
    //  A cue: bought, from the village or its kept land, it has taught
    //  what it offers.
    [GuideMoment.Home]: {
        isDue: ({ world }) => isHomeBedtime(world),
        isDone: ({ world }) =>
            readHomeRecord(
                world,
                isOnVillage(world) ? findHome(world) : undefined,
            ).isBought,
        findTarget: findHomeWaypoint,
        isCue: true,
    },
    [GuideMoment.Rain]: {
        isDue: ({ world }) => isRaining(world),
        //  The farm's first rain falls on its second day, so a farm past
        //  it has seen one.
        isDone: ({ world }, wasDue) =>
            (wasDue && !isRaining(world)) ||
            (world.get(FarmCalendarTrait)?.day ?? 0) > 2,
        isReplayDone: ({ world }) => !isRaining(world),
    },
    //  The board's villager names what its requests bring at the reveal,
    //  until the player comes to the board after hearing it, so a line the
    //  rain spoke over, or one that began with the player at the board,
    //  still shows.
    [GuideMoment.Neighbour]: {
        isDue: ({ world }) => isRevealed(world, GuideReveal.Board),
        isDone: ({ world }, wasDue) => {
            const board = findEntity(world, boards);
            return (
                (wasDue &&
                    !!world.get(MomentsTrait)?.isBoardLineHeard &&
                    !!board &&
                    isPressedNow(world, board)) ||
                (board?.get(RequestBoardTrait)?.reputation ?? 0) > 0 ||
                isMovedIn(world)
            );
        },
        isReplayDone: ({ world }) => {
            const board = findEntity(world, boards);
            return !!board && isPressedNow(world, board);
        },
    },
    //  The lesson asks for carrots, and ends once any crop but wheat is
    //  sown. A farm that sowed carrots or corn before the lesson knows
    //  the picker already. Rowan
    //  sows the village's plots to their stakes' crops, so the lesson
    //  falls due at his hire and leads to a village plot's stake, and
    //  from another map the marker points down the road.
    [GuideMoment.AnotherCrop]: {
        isDue: ({ step }) => isPastStep(step, GuideStep.HireFarmhand),
        //  Any crop but wheat sown ends it, carrots or another: the
        //  picker is what it teaches.
        isDone: ({ world, character }) =>
            isOtherCropSown(world) ||
            isHoldingItem(character, FarmItem.Carrot) ||
            isHoldingItem(character, FarmItem.Corn),
        findTarget: ({ world }) =>
            toPlace(
                isOnVillage(world)
                    ? findCropSignOf(world, findSowablePlot(world))
                    : findRoad(world, FarmMap.Village),
            ),
    },
    [GuideMoment.NewPlot]: {
        //  A patch's clearing takes no coins or tools here, so the moment
        //  waits until a second plot pays: once the mill takes wheat.
        isDue: ({ world }) => isWorkshopBuilt(world, mill.name),
        //  The woodlot opens into spots, not a plot.
        isDone: ({ world }) =>
            !!findEntity(
                world,
                patches,
                (patch) =>
                    !!patch.get(PatchTrait)?.open && !isWoodlotPatch(patch),
            ),
        //  A locked plot opens for its price, so a short wallet is led to
        //  the coins first.
        findTarget: ({ world, character }) =>
            findPatchWaypoint(world, character, findNearestPatch(world)),
    },
    //  The village's patches are more land for the farmhand's fields, so
    //  they matter once he works them, at the handshake.
    [GuideMoment.VillagePlot]: {
        isDue: ({ world }) => isOnVillage(world) && isFieldsWorked(world),
        isDone: ({ world }) =>
            isOnVillage(world) &&
            !!findEntity(
                world,
                standingPatches,
                (patch) =>
                    !!patch.get(PatchTrait)?.open && !isWoodlotPatch(patch),
            ),
        //  From the farm, down the road, past the stall where the bag can
        //  pay the plot's price short.
        findTarget: ({ world, character }) =>
            isOnVillage(world)
                ? findPatchWaypoint(
                      world,
                      character,
                      findNextVillagePlot(world),
                  )
                : findOffMapWaypoint(world, character, {
                      to: FarmMap.Village,
                      price: readMomentPrice(world, GuideMoment.VillagePlot),
                  }),
    },
    //  The woodlot is the village's one wood, so it matters at a house
    //  whose repair lacks wood, or once the player opens it. Its seeds and
    //  its price would take the coins the first repair needs, so it waits
    //  until Rowan's house stands repaired, a save's lesson already due
    //  too. It ends at the first tree felled, so it leads through the
    //  growth too.
    [GuideMoment.Woodlot]: {
        isDue: (read) =>
            isRowanRepaired(read.world) &&
            (isWoodlotOpen(read.world) || isHouseShortOfWood(read)),
        isDone: ({ world }) =>
            isOnVillage(world) &&
            !!findEntity(world, gatherables, (spot) =>
                isLotTreeIn(spot, "felled"),
            ),
        findTarget: (read) =>
            isRowanRepaired(read.world) ? findWoodlotWaypoint(read) : undefined,
    },
    [GuideMoment.Barn]: {
        isDue: ({ world }) => isOnVillage(world) && isBarnLessonHour(world),
        //  It ends at the morning's gather, so it leads through the night
        //  too: to the wheat while the bag is short of the feed, at rest
        //  over wheat growing, to a bed once fed, and nowhere while the fed
        //  barn waits with no bed open.
        isDone: ({ character }) =>
            isHoldingItem(character, FarmItem.Egg) ||
            isHoldingItem(character, FarmItem.Milk),
        findTarget: ({ world, character }) => {
            const lead = findBarnWaypoint(world, character);
            if (!lead?.isWaiting) return lead;
            return lead.entity.has(BarnTrait)
                ? undefined
                : { entity: lead.entity, need: lead.need, isResting: true };
        },
    },
    //  The chain's own step builds the village bakery before Elsie's
    //  house, so its lesson never falls due again. Its id stays, so a
    //  save that holds it loads.
    [GuideMoment.VillageBakery]: {
        isDue: () => false,
        isDone: ({ world }) => isWorkshopBuilt(world, villageBakery.name),
    },
    //  The larder is the one input her job takes from the player, so its
    //  moment comes as she takes the job, and ends at its first filling.
    [GuideMoment.Larder]: {
        isDue: ({ world }) => isBakerWorking(world),
        isDone: ({ world }) => {
            const larder = findLarder(world);
            return !!larder && countLarderGoods(larder) > 0;
        },
        findTarget: ({ world }) => toPlace(findLarder(world)),
    },
    //  The chain's own steps open the hill and repair its houses, so
    //  their lessons never fall due again. Their ids stay, so a save that
    //  holds them loads.
    [GuideMoment.Hill]: {
        isDue: () => false,
        isDone: ({ world }) => readHillStage(world) >= hillRules.buildStages,
    },
    [GuideMoment.HillHouse]: {
        isDue: () => false,
        isDone: ({ world }) =>
            readHillStage(world) >= hillRules.buildStages &&
            !findNextHillRepair(world),
    },
    //  Hay Day's and Township's first truck and train are taught at the
    //  first delivery: Tobin until he is hired, then the cart's post, so
    //  the player reads its load and its hour, until the first loaves
    //  reach the larder.
    [GuideMoment.Cart]: {
        isDue: ({ world }) => isHouseOccupied(world, VillageHouse.CartDriver),
        isDone: ({ world }) => (world.get(CartTrait)?.delivered ?? 0) > 0,
        findTarget: ({ world }) =>
            world.get(CartTrait)?.isHired
                ? toPlace(findEntity(world, cartPosts))
                : toPlace(findEntity(world, carters)),
    },
    //  The harbour's board pays over the stall beside it, which a card
    //  shows better than the stall can, so its lesson comes at the first
    //  special request the player meets there and ends at the first
    //  filled.
    [GuideMoment.SpecialRequest]: {
        isDue: ({ world }) => isSpecialRequestPinned(world),
        isDone: ({ wasSpecialRequestFilled }) => wasSpecialRequestFilled,
        findTarget: ({ world }) =>
            isSpecialRequestPinned(world)
                ? toPlace(findEntity(world, boards))
                : undefined,
    },
    //  Hay Day's hand points at the boat as its dock opens. The first
    //  ship's order shows over its berth, so its lesson marks the berth
    //  while a ship stands there and ends at the first crate loaded.
    //  While the bag holds none of its goods, it leads to them first.
    [GuideMoment.Ship]: {
        isDue: ({ world }) => isShipDocked(world),
        //  A crate loaded while the guide's goal or another lesson held
        //  the marker teaches nothing, so the lesson waits until it has
        //  marked the berth, at this ship or the next.
        isDone: ({ world, wasShipLoaded }, wasDue) =>
            wasDue && wasShipLoaded && !!world.get(MomentsTrait)?.isShipMarked,
        findTarget: ({ world, character }) => {
            if (!isShipDocked(world)) return undefined;
            const lead = findShipWaypoint(world, character);
            return lead && !lead.isResting && !lead.isWaiting
                ? lead
                : toPlace(findEntity(world, berths));
        },
    },
    //  Satisfactory's onboarding points once at its HUD's milestone. A new
    //  farm learns the plate from its first step, so its cue falls due
    //  only on the welcome card's tour or in a replay, and ends at its
    //  close or at the road ahead opened from it.
    [GuideMoment.Plate]: {
        isDue: ({ world }) => isReplayRunning(world),
        isDone: () => false,
        isCue: true,
        //  A replay stopped before its close takes it down.
        isPassing: true,
    },
    //  Factorio's tips and Stardew Valley's first letters point at a
    //  screen once the thing it shows first matters. The book's cue comes
    //  at the first sale, so bread's price shows before the guide asks
    //  for a mill; a farm past its mill has met that reason.
    //  A replay shows it wherever the farm stands, as the welcome card's
    //  tour promises; a replay stopped before its close takes it down.
    [GuideMoment.Book]: {
        isDue: ({ world, step }) =>
            isPastStep(step, GuideStep.Sell) || isReplayRunning(world),
        //  A guide past the mill's step is no proof: a lasting goal after
        //  it closes it too.
        isDone: ({ world }) => isWorkshopStanding(world, mill.name),
        isCue: true,
        isPassing: true,
    },
    //  Wood held is what the bag first shows a player, as row 3b says,
    //  and a standing mill took wood from the bag to build. An empty bag
    //  has no button to point at, so the cue waits for a good in it.
    [GuideMoment.Bag]: {
        isDue: ({ world, character }) =>
            (isMomentDone(world, GuideMoment.Book) || isReplayRunning(world)) &&
            farmItems.some((item) => isHoldingItem(character, item)),
        isDone: ({ world, character }) =>
            isHoldingItem(character, FarmItem.Wood) ||
            isWorkshopStanding(world, mill.name),
        isCue: true,
        isPassing: true,
    },
    //  The save keeps each customer's last settled visit.
    [GuideMoment.Customers]: {
        isDue: ({ world }) => hasAny(world.get(BakeryCustomersTrait)?.setOut),
        isDone: ({ world }) =>
            hasAny(world.get(BakeryCustomersTrait)?.lastVisits),
        isCue: true,
        isBrief: true,
    },
    [GuideMoment.Arrival]: {
        isDue: ({ world }) => isArrivalRunShown(world),
        isDone: ({ world }, wasDue) =>
            wasDue && !world.get(ArrivalReportTrait)?.map,
    },
    //  Snow leaves nothing the save keeps, so only a close ends it. A
    //  spell that ends before the cue is closed passes, so a snowfall the
    //  chain's goal kept it from still leaves the next one to teach it.
    [GuideMoment.Snow]: {
        isDue: ({ world }) => readWeatherNow(world) === FarmWeather.Snow,
        isDone: () => false,
        isCue: true,
        isPassing: true,
    },
    //  The store's goods, where the harbour stands or in its kept land.
    [GuideMoment.Store]: {
        isDue: ({ world }) => isQuayBuiltAnywhere(world),
        isDone: ({ world }) => isStoreStocked(world),
        isCue: true,
    },
    //  The save keeps each upgrade bought.
    [GuideMoment.Shops]: {
        isDue: ({ world }) => isCraftStreetBuiltAnywhere(world),
        isDone: ({ world }) =>
            Object.values(world.get(UpgradesTrait)?.steps ?? {}).some(
                (bought) => bought > 0,
            ),
        isCue: true,
    },
    //  The forge waits for ore from the mine, which no save holds yet.
    [GuideMoment.Smith]: {
        isDue: ({ world, character }) => isAtForge(world, character),
        isDone: () => false,
        isCue: true,
    },
    //  The game's name as a new farm's glade opens, at its first step
    //  alone, so a save past it shows none. A replay starts no tip.
    [GuideMoment.Title]: {
        isDue: (read) =>
            !isReplayRunning(read.world) &&
            isOnGlade(read.world) &&
            read.step === gladeTitle.step,
        isDone: ({ step, character }, wasDue) =>
            isPastStep(step, gladeTitle.step) ||
            (wasDue && isSteered(character)),
        isTip: true,
    },
    //  A new player is taught to move as the
    //  glade starts. A replay of the lessons starts no tip.
    [GuideMoment.Run]: {
        isDue: ({ world }) =>
            !isReplayRunning(world) &&
            world.get(FarmMapTrait)?.map === FarmMap.Glade,
        isDone: ({ character }, wasDue) =>
            wasDue && moveLesson.isDone(character),
        isTip: true,
    },
    //  Minecraft's tutorial asks the player to open the inventory once
    //  the first log is in it (from memory). The glade's wood is the
    //  first good a new farm holds, so the bag is taught there, once the
    //  second oak is felled, so it never cuts into the felling. It waits
    //  for the guide to reach the bench, whose thought then speaks first,
    //  and any later thought waits for it in turn. A replay starts no
    //  tip, and a save past the glade never shows it.
    [GuideMoment.FirstWood]: {
        isDue: ({ world, character, step }) =>
            !isReplayRunning(world) &&
            isOnGlade(world) &&
            readFelledOaks(world) >= gladeOaksToFell &&
            !isPastStep(GuideStep.CraftWeapon, step) &&
            isHoldingItem(character, FarmItem.Wood) &&
            !isGladeThoughtOwed(world, step),
        isDone: ({ step }) => isPastStep(step, GuideStep.TravelFarm),
        isTip: true,
    },
    //  The dash on the farm, as the first enemy notices the player
    //  with the sword made, never over another tip. A dash before then
    //  ends it unseen. A replay starts no tip.
    [GuideMoment.Dodge]: {
        isDue: ({ world }) =>
            !isReplayRunning(world) &&
            isDodgeOn(world) &&
            !guideMoments.some(
                (moment) =>
                    moment !== GuideMoment.Dodge &&
                    !!momentRules[moment].isTip &&
                    isMomentWaiting(world, moment),
            ) &&
            isNoticedByEnemy(world),
        isDone: ({ character }) => hasDashed(character),
        isTip: true,
    },
    //  The multi slash on the farm, as the next enemy notices the player
    //  once the dodge is learned, never over another tip. A slash before
    //  then ends it unseen. A replay starts no tip.
    [GuideMoment.Skills]: {
        isDue: ({ world }) => {
            //  Read first, on every step, so it sees each notice begin.
            const isFresh = isNoticedAfresh(
                world,
                isMomentDone(world, GuideMoment.Dodge),
            );
            return (
                isFresh &&
                !isReplayRunning(world) &&
                isSlashOn(world) &&
                !guideMoments.some(
                    (moment) =>
                        moment !== GuideMoment.Skills &&
                        !!momentRules[moment].isTip &&
                        isMomentWaiting(world, moment),
                )
            );
        },
        isDone: ({ character }) => hasSlashed(character),
        isTip: true,
    },
    [GuideMoment.ThoughtWake]: createThoughtRule(GuideMoment.ThoughtWake),
    [GuideMoment.ThoughtNearAxe]: createThoughtRule(
        GuideMoment.ThoughtNearAxe,
        ({ world, character }) => isNearAxe(world, character),
    ),
    [GuideMoment.ThoughtFellOaks]: createThoughtRule(
        GuideMoment.ThoughtFellOaks,
    ),
    [GuideMoment.ThoughtCraftWeapon]: createThoughtRule(
        GuideMoment.ThoughtCraftWeapon,
    ),
    [GuideMoment.ThoughtTrainPost]: createThoughtRule(
        GuideMoment.ThoughtTrainPost,
    ),
    [GuideMoment.ThoughtDodgeDummy]: createThoughtRule(
        GuideMoment.ThoughtDodgeDummy,
    ),
    [GuideMoment.ThoughtTravelFarm]: createThoughtRule(
        GuideMoment.ThoughtTravelFarm,
    ),
};

/** Whether `step` stands past `past` in the chain. */
/** Whether a replay of the lessons runs on `world`. */
const isReplayRunning = (world: World) => !!world.get(MomentsTrait)?.replay;

const isPastStep = (step: GuideStep, past: GuideStep) =>
    guideSteps.indexOf(step) > guideSteps.indexOf(past);

/** Whether `record` holds any key. */
const hasAny = (record: object | undefined) =>
    !!record && Object.keys(record).length > 0;

/** The weather at the hour now, or none before the clock runs. */
function readWeatherNow(world: World) {
    const hour = findTimeOfDay(world);
    return hour === undefined ? undefined : readFarmWeather(world, hour);
}

/** Whether the quay stands built, where the harbour stands or in its
 *  kept land. */
const isQuayBuiltAnywhere = (world: World) =>
    isOnHarbour(world)
        ? isQuayBuilt(findQuay(world))
        : (readKeptMap(world, FarmMap.Harbour)?.quay?.stage ?? 0) >=
          quayRules.buildStages;

/** Whether the harbour's store holds a good, where the harbour stands or
 *  in its kept land, whose one larder is the store. */
function isStoreStocked(world: World) {
    if (isOnHarbour(world)) {
        const store = findLarder(world, LarderKind.Store);
        return !!store && countLarderGoods(store) > 0;
    }
    return (readKeptMap(world, FarmMap.Harbour)?.larders ?? []).some(
        ({ goods }) => Object.values(goods).some((count) => count > 0),
    );
}

/** Whether the craft street stands built, where the harbour stands or in
 *  its kept land. */
const isCraftStreetBuiltAnywhere = (world: World) =>
    isOnHarbour(world)
        ? isCraftStreetBuilt(world)
        : (readKeptMap(world, FarmMap.Harbour)?.craftStreet?.stage ?? 0) >=
          craftStreetRules.buildStages;

/** Whether `character` stands where the lit forge shows its offers. */
function isAtForge(world: World, character: Entity) {
    if (!isOnHarbour(world) || !isCraftStreetBuilt(world)) return false;
    const at = character.get(TransformTrait)?.position;
    const [x, , z] = harbourPlaces.forge;
    return !!at && measureLength(at.x - x, at.z - z) < forgeReach;
}

//  The guide's chain first: at a goal a press or two away, such as the
//  first sowing, its marker stays. At a goal that waits on a stretch of
//  farming, saving for a site, filling the board, a night for the barn,
//  or a woodlot tree's growth, a moment the farming meets takes the
//  marker while the goal waits on nothing the player can do now, as
//  `isLessonOverChain` says. The harbour road's wait for the cart's
//  first trip yields too.
/** The steps whose marker a moment may take. */
const yieldingSteps = new Set([
    GuideStep.BuildMill,
    GuideStep.BuildBakery,
    GuideStep.FillRequests,
    GuideStep.RepairFarmhand,
    GuideStep.RepairWoodcutter,
    GuideStep.RepairBaker,
    GuideStep.RepairCartDriver,
    GuideStep.BuildVillageBakery,
    //  The cart's first trip waits on the clock. The order, the road's
    //  last step, yields only while Elsie's crate waits on her bake.
    GuideStep.CartRun,
    //  The harbour's sites wait on saving as the village's houses do, a
    //  ship on its hours, and the quay hand's own load on the clock.
    GuideStep.BuildQuay,
    GuideStep.LoadShip,
    GuideStep.OpenHill,
    GuideStep.RepairStallkeeper,
    GuideStep.RepairQuayHand,
    GuideStep.RepairCarter,
    GuideStep.BuildCraftStreet,
    GuideStep.ShipOnItsOwn,
    //  Past the last chapter the order is a side activity, so a lesson
    //  takes the marker from it while it waits.
    GuideStep.BestOrder,
    GuideStep.Done,
]);

//  The step's read, made once and written in place after.
let momentRead: MomentRead | null = null;

/** The read of `world` now, or null with no player's character. */
function readMoments(
    world: World,
    {
        wasNightSlept,
        wasSpecialRequestFilled,
        wasShipLoaded,
    }: MomentEvents = noMomentEvents,
): MomentRead | null {
    const character = findPlayersCharacter(world);
    if (!character) return null;
    const coins =
        character.get(ControlledTrait)?.controller?.get(WalletTrait)?.coins ??
        0;
    momentRead ??= {
        world,
        step: GuideStep.Sow,
        character,
        coins,
        wasNightSlept,
        wasSpecialRequestFilled,
        wasShipLoaded,
        crop: FarmCrop.Carrot,
    };
    momentRead.world = world;
    momentRead.step = readGuideStep(world);
    momentRead.character = character;
    momentRead.coins = coins;
    momentRead.wasNightSlept = wasNightSlept;
    momentRead.wasSpecialRequestFilled = wasSpecialRequestFilled;
    momentRead.wasShipLoaded = wasShipLoaded;
    momentRead.crop = readMomentCrop(world);
    return momentRead;
}

/** Whether the night's report card stands over the morning's dark. */
const isReportUp = (world: World) =>
    world.get(SleepTrait)?.phase === SleepPhase.Report;

/** The lessons the chain's own steps took over, which never fall due
 *  again, so a replay ends without them. */
const retiredMoments: ReadonlySet<GuideMoment> = new Set([
    GuideMoment.VillageBakery,
    GuideMoment.Hill,
    GuideMoment.HillHouse,
]);

/** The cues the welcome card's tour shows, in turn, as the objective
 *  page names them. Any replay shows them first, where the player
 *  stands. */
export const tourMoments: readonly GuideMoment[] = [
    GuideMoment.Plate,
    GuideMoment.Bag,
    GuideMoment.Book,
];

/** What a lessons' record holds that a replay reads. */
type ReplayRecord = DeepReadonly<
    Pick<TraitRecord<typeof MomentsTrait>, "due" | "done" | "replay">
>;

/** Whether `moment` shows again in the replay `state` runs: finished
 *  before, and not shown since the replay began. */
const isReplaying = (state: ReplayRecord, moment: GuideMoment) =>
    !!state.replay &&
    state.done.includes(moment) &&
    !state.replay.includes(moment);

/** Whether `moment` waits in `state`: due, and not done, or done and
 *  shown again by a replay. */
const isWaitingIn = (state: ReplayRecord, moment: GuideMoment) =>
    state.due.includes(moment) &&
    (!state.done.includes(moment) || isReplaying(state, moment));

/** Whether a replay has shown every lesson that still falls due. */
const isReplayWhole = (replay: readonly GuideMoment[]) =>
    guideMoments.every(
        (moment) =>
            retiredMoments.has(moment) ||
            !!momentRules[moment].isTip ||
            replay.includes(moment),
    );

/** The lessons' record with no replay running: no lesson finished
 *  before left showing. */
const readStoppedReplay = ({ due, done }: ReplayRecord) => ({
    due: due.filter((moment) => !done.includes(moment)),
    replay: null,
    replaySeen: [],
});

/** Marks each moment due as it triggers and done as its thing is done,
 *  one write a step at most. In a replay, a lesson finished before falls
 *  due again at its trigger and joins the replay's list once it ends:
 *  at its done test turning true after the player saw it, or its event.
 *  A lesson that ends unseen behind another joins no list. `shown` is
 *  what the player saw before this step's commands, as
 *  `readShownMoments` reads it. */
export function advanceMoments(
    step: AuthoritativeStep,
    shown: ShownMoments | null,
) {
    const { world } = step;
    const state = world.get(MomentsTrait);
    if (!state || (!state.replay && state.done.length === guideMoments.length))
        return;
    //  In a replay only a lesson the player saw counts as shown again.
    const isShownNow = (moment: GuideMoment) =>
        !!shown &&
        (moment === shown.plate ||
            moment === shown.marking ||
            moment === shown.speaking ||
            (moment === GuideMoment.Arrival && shown.isArrivalShown));
    const read = readMoments(world, {
        wasNightSlept: readEvents(step, NightSleptEvent).length > 0,
        wasSpecialRequestFilled: readEvents(step, RequestFilledEvent).some(
            ({ record }) => {
                const filled = farmRequestsByName.get(record.request);
                return !!filled && isHarbourRequest(filled);
            },
        ),
        wasShipLoaded: readEvents(step, ShipLoadedEvent).length > 0,
    });
    if (!read) return;
    let due: GuideMoment[] | null = null;
    let done: GuideMoment[] | null = null;
    let replay: GuideMoment[] | null = null;
    let seen: GuideMoment[] | null = null;
    let crop = state.crop;
    const dropDue = (moment: GuideMoment) => {
        due = (due ?? state.due).filter((dueMoment) => dueMoment !== moment);
    };
    const joinReplay = (moment: GuideMoment) => {
        if (state.replay && !(replay ?? state.replay).includes(moment))
            replay = [...(replay ?? state.replay), moment];
    };
    const see = (moment: GuideMoment) => {
        seen = [...(seen ?? state.replaySeen), moment];
    };
    for (const moment of guideMoments) {
        const rule = momentRules[moment];
        const wasDue = state.due.includes(moment);
        const isSeen = state.replaySeen.includes(moment);
        if (state.done.includes(moment)) {
            if (!isReplaying(state, moment)) continue;
            if (!wasDue) {
                if (isReportUp(world) && !rule.isDueInTheDark) continue;
                if (rule.isDue(read)) due = [...(due ?? state.due), moment];
                continue;
            }
            const isEnded = rule.isReplayDone
                ? rule.isReplayDone(read)
                : rule.isDone(read, true);
            if (isEnded && isSeen) {
                dropDue(moment);
                joinReplay(moment);
            } else if (rule.isPassing && !rule.isDue(read)) dropDue(moment);
            else if (!isEnded && !isSeen && isShownNow(moment)) see(moment);
            continue;
        }
        if (rule.isDone(read, wasDue)) {
            done = [...(done ?? state.done), moment];
            if (wasDue) {
                dropDue(moment);
                //  Done unseen behind another lesson, it falls due again
                //  in the replay, where the player meets it.
                if (isSeen || isShownNow(moment)) joinReplay(moment);
            }
            continue;
        }
        if (state.replay && wasDue && !isSeen && isShownNow(moment))
            see(moment);
        //  A moment triggers under the night's report card only where its
        //  trigger is the night itself, so a save during the card keeps
        //  it; the rest fire once the morning shows, if their thing still
        //  waits. No marker shows under the card either way.
        if (isReportUp(world) && !rule.isDueInTheDark) continue;
        const isDue = rule.isDue(read);
        if (isDue && !wasDue) {
            due = [...(due ?? state.due), moment];
            if (moment === GuideMoment.AnotherCrop) crop = FarmCrop.Carrot;
        } else if (!isDue && wasDue && rule.isPassing) dropDue(moment);
    }
    const board = findEntity(world, boards);
    //  The marker's moment decides only the crop lesson's line, so the
    //  board's needs no search.
    const isBoardLineHeard =
        state.isBoardLineHeard ||
        (readSpeakingMoment(world, null) === GuideMoment.Neighbour &&
            !!board &&
            !isPressedNow(world, board));
    //  Searched only while the inn's or the ship's lesson waits
    //  unmarked, since the marking search reads the guide's goal.
    const nextDue: readonly GuideMoment[] = due ?? state.due;
    const nextDone: readonly GuideMoment[] = done ?? state.done;
    const nextReplay: readonly GuideMoment[] | null = replay ?? state.replay;
    //  A lesson shown again in a replay marks its door or berth too.
    const isWaiting = (moment: GuideMoment) =>
        nextDue.includes(moment) &&
        (!nextDone.includes(moment) ||
            (!!nextReplay && !nextReplay.includes(moment)));
    const isInnWaiting = !state.isInnMarked && isWaiting(GuideMoment.Inn);
    const isShipWaiting = !state.isShipMarked && isWaiting(GuideMoment.Ship);
    //  A tracked good or a pressed Route step holds the marker in the HUD,
    //  so a lesson it hides is not marked.
    //  ponytail: the track's lock read makes a small set a step while a
    //  track and the inn's or the ship's lesson wait together; a lock
    //  read without sets would lift it.
    const isAsking = isAskMarking(world);
    const marking =
        (isInnWaiting || isShipWaiting) && !isAsking
            ? findMarkingMoment(world)
            : null;
    const isInnMarked =
        state.isInnMarked ||
        (marking?.moment === GuideMoment.Inn &&
            (marking.target.get(SleepDoorTrait)?.price ?? 0) > 0);
    //  A docked ship counts marked while the player's own ask holds the
    //  marker, such as the Route tab's "Load the first ship" pressed, so
    //  the crate they load on it ends the lesson.
    const isShipMarked =
        state.isShipMarked ||
        (isShipWaiting && isAsking && isShipDocked(world)) ||
        (marking?.moment === GuideMoment.Ship &&
            marking.target.has(BerthTrait));
    //  The replay ends once every lesson has shown.
    const passed = replay ?? state.replay;
    const isReplayEnding = !!passed && isReplayWhole(passed);
    if (
        !due &&
        !done &&
        !replay &&
        !seen &&
        !isReplayEnding &&
        isBoardLineHeard === state.isBoardLineHeard &&
        isInnMarked === state.isInnMarked &&
        isShipMarked === state.isShipMarked
    )
        return;
    const record = {
        due: due ?? [...state.due],
        done: done ?? [...state.done],
        replay: passed && [...passed],
        replaySeen: seen ?? [...state.replaySeen],
    };
    setTrait(step, world, MomentsTrait, {
        ...record,
        ...(isReplayEnding && readStoppedReplay(record)),
        crop,
        isBoardLineHeard,
        isInnMarked,
        isShipMarked,
    });
}

/** The coins a patch `moment` asks at its sign now: the village's next
 *  plot's, or the woodlot's while it stands shut on the village, or none
 *  for a moment with no sign to buy at. */
export function readMomentPrice(
    world: World,
    moment: GuideMoment,
): number | undefined {
    if (moment === GuideMoment.Woodlot) return readWoodlotPrice(world);
    if (moment !== GuideMoment.VillagePlot) return undefined;
    if (isOnVillage(world))
        return findNextVillagePlot(world)?.get(PatchTrait)?.price;
    return (
        findNextVillagePrice(readKeptVillage(world)?.open ?? []) ?? undefined
    );
}

/** Whether `moment` is a milestone, drawn in the chain's milestone look:
 *  the player's own house. The harbour's hill is the chain's own now. */
export const isMilestoneMoment = (moment: GuideMoment) =>
    moment === GuideMoment.Home;

/** Whether `moment` is done on `world`. */
export const isMomentDone = (world: World, moment: GuideMoment) =>
    world.get(MomentsTrait)?.done.includes(moment) ?? false;

/** Whether `moment` waits: due, and not done. */
export const isMomentWaiting = (world: World, moment: GuideMoment) => {
    const state = world.get(MomentsTrait);
    return !!state && isWaitingIn(state, moment);
};

/** The moments due and not done, in their order. */
function* readWaiting(world: World) {
    const state = world.get(MomentsTrait);
    if (!state) return;
    for (const moment of guideMoments)
        if (isWaitingIn(state, moment)) yield moment;
}

/** A moment that holds the guide's marker: the entity the marker stands
 *  over, and what the player lacks that it gives, where it is a source. */
export interface MarkingMoment {
    moment: GuideMoment;
    target: Entity;
    need?: GuideNeed;
    /** Whether the marker stands at rest, as `GuideWaypoint` says. */
    isResting?: boolean;
}

/** Where the chain's goal stands for the player now. */
export enum ChainGoal {
    /** It marks nothing. */
    None = "none",
    /** It marks a place the player can act at now: a press, a walk, a
     *  good to gather or sell. */
    Now = "now",
    /** Its marker rests over where the goal's next good comes from, such
     *  as a growing crop the coins wait on. */
    Resting = "resting",
    /** It waits on the clock: a source that gives only later, such as a
     *  mill grinding the step's own batch. */
    Waiting = "waiting",
}

/** What `isLessonOverChain` reads of the chain. */
export interface ChainFacts {
    /** Whether the chain's step waits on a stretch of farming, saving or
     *  the clock, so a lesson may come in while it waits. */
    isYielding: boolean;
    goal: ChainGoal;
}

//  A lesson takes the plate and its marker only while the chain's goal
//  waits on nothing the player can do now, so the plate never names a
//  side goal while the chain's own lies in reach. A lesson that waits
//  shows when the goal next waits.
/** Whether a lesson may take the plate and its marker from the chain's
 *  goal: while it marks nothing or waits on the clock, or while a
 *  yielding step's marker rests. */
export const isLessonOverChain = ({ isYielding, goal }: ChainFacts) =>
    goal === ChainGoal.None ||
    goal === ChainGoal.Waiting ||
    (isYielding && goal === ChainGoal.Resting);

/** Where the chain's goal stands now, as `ChainGoal` says. */
function readChainGoal(world: World) {
    const waypoint = findGuideWaypoint(world);
    if (!waypoint) return ChainGoal.None;
    if (waypoint.isWaiting) return ChainGoal.Waiting;
    return waypoint.isResting ? ChainGoal.Resting : ChainGoal.Now;
}

/** Whether the chain's goal keeps the plate and the marker from every
 *  lesson now. */
function isChainKeeping(world: World) {
    const step = readShownGuideStep(world);
    //  The farm's fights come before its farming, so a fight keeps the
    //  marker and the plate until its area is cleared, whatever the
    //  hour.
    if (isAreaStep(step)) return true;
    //  A mine mouth is a build while the player saves for its next stage,
    //  as the harbour's sites are. The goal a greeter's line asked for
    //  keeps the marker as a goal a press away does, until the player
    //  first reaches it.
    const isYielding =
        (yieldingSteps.has(step) || isSavingForMouth(world, step)) &&
        !isLeadingFromGreeting(world);
    return !isLessonOverChain({ isYielding, goal: readChainGoal(world) });
}

/** The moment that holds the guide's one marker now, or null while the
 *  chain keeps it or no moment waits with a target. */
export function findMarkingMoment(world: World): MarkingMoment | null {
    if (isReportUp(world)) return null;
    const step = readShownGuideStep(world);
    if (isAreaStep(step)) return null;
    const isKept = isChainKeeping(world);
    //  A new map's first walk to its greeter is a few seconds long, so it
    //  keeps the marker even from tonight's bed at bedtime, and so does
    //  the goal its line asked for in its first seconds.
    if (isKept && (isGreetingStep(step) || isLeadShowing(world))) return null;
    const read = readMoments(world);
    if (!read) return null;
    for (const moment of readWaiting(world)) {
        const rule = momentRules[moment];
        //  A lesson the chain's step ends on is that step's own goal.
        if (
            isKept &&
            stepLessons[read.step] !== moment &&
            !rule.isTonightsBed?.(read)
        )
            continue;
        const waypoint = rule.findTarget?.(read);
        if (!waypoint) continue;
        const { entity: target, ...rest } = waypoint;
        return { moment, target, ...rest };
    }
    return null;
}

/** What the HUD shows of the lessons now, from one search: the marker's
 *  moment and what it stands over, the plate's moment and the moment
 *  whose line a villager says. Values alone, so a view's read compares
 *  it by value. */
export interface HudMoments {
    marking: MarkingMoment | null;
    plate: GuideMoment | null;
    speaking: GuideMoment | null;
}

/** `HudMoments` now, the marker searched once for all three. */
export function readHudMoments(world: World): HudMoments {
    const found = findMarkingMoment(world);
    const moment = found?.moment ?? null;
    return {
        marking: found && {
            moment: found.moment,
            target: found.target,
            need: found.need,
            isResting: !!found.isResting,
        },
        plate: readPlateMoment(world, moment),
        speaking: readSpeakingMoment(world, moment),
    };
}

/** The lessons the player sees now while a replay runs: the plate's,
 *  the marker's, the line a villager in play says, and whether the
 *  arrival card says its lesson. */
export interface ShownMoments {
    plate: GuideMoment | null;
    marking: GuideMoment | null;
    speaking: GuideMoment | null;
    isArrivalShown: boolean;
}

/** What the player sees of the lessons now, or null while no replay
 *  runs, read before a step's commands change it. */
export function readShownMoments(world: World): ShownMoments | null {
    if (!isReplayRunning(world)) return null;
    const marking = readMarkingMoment(world);
    const speaking = readSpeakingMoment(world, marking);
    //  The player's own ask holds the marker and the plate in the HUD, so
    //  a lesson it hides is not seen.
    return {
        plate: isAskOnPlate(world) ? null : readPlateMoment(world, marking),
        marking: isAskMarking(world) ? null : marking,
        //  A line a map holds no villager to say goes unheard.
        speaking:
            speaking && findMomentSpeaker(world, speaking) ? speaking : null,
        isArrivalShown: isArrivalRunShown(world),
    };
}

/** The moment that takes the plate's step row now, or null for the
 *  chain's own step: in a replay the tour's cues first, in order, then a
 *  brief cue while its event lasts, the one holding the marker, the
 *  first waiting cue with no target while the chain's goal waits, and
 *  last a lesson the replay shows again with nothing to mark. */
export function readPlateMoment(
    world: World,
    knownMarking?: GuideMoment | null,
): GuideMoment | null {
    if (isReportUp(world)) return null;
    //  A replay, the welcome card's tour among them, shows the screens'
    //  cues first, in the tour's order, since the player just asked.
    if (isReplayRunning(world))
        for (const moment of tourMoments)
            if (isMomentWaiting(world, moment)) return moment;
    for (const moment of readWaiting(world))
        if (momentRules[moment].isBrief) return moment;
    const marking =
        knownMarking === undefined ? readMarkingMoment(world) : knownMarking;
    if (marking) return marking;
    if (!isChainKeeping(world))
        for (const moment of readWaiting(world)) {
            const rule = momentRules[moment];
            if (rule.isCue && !rule.findTarget) return moment;
        }
    //  A lesson shown again with nothing left to mark, such as the
    //  village's plots all bought, or with only a villager's line, takes
    //  the plate with its close, so a replay can always end.
    //  The arrival card says its own lesson while it stands.
    const state = world.get(MomentsTrait);
    if (state)
        for (const moment of readWaiting(world))
            if (
                isReplaying(state, moment) &&
                !(moment === GuideMoment.Arrival && isArrivalRunShown(world))
            )
                return moment;
    return null;
}

/** Whether `moment` is a cue the player may close. */
export const isCueMoment = (moment: GuideMoment) => !!momentRules[moment].isCue;

/** Whether `moment`'s card on the plate carries a close button now: a
 *  cue's always, and a lesson's a replay shows again. A lesson met for
 *  the first time keeps its own end, since the chain reads some, such as
 *  the first ship's. */
export const isMomentClosable = (world: World, moment: GuideMoment) => {
    const state = world.get(MomentsTrait);
    return (
        isCueMoment(moment) ||
        !!momentRules[moment].isTip ||
        (!!state && isReplaying(state, moment))
    );
};

/** Why a cue's end was refused. */
export enum CueEndRefusal {
    NoCue = "no-cue",
    NotShowing = "not-showing",
}

/** Ends `moment`'s cue, closed or its screen opened, while it shows on
 *  the plate, a tip at its seconds' close while it waits, or a lesson a
 *  replay shows again, closed there: it joins
 *  the finished lessons, as its done test would put it there, and the
 *  replay's list. Returns why not, or null. */
export function endCue(
    step: AuthoritativeStep,
    moment: GuideMoment,
): CueEndRefusal | null {
    const { world } = step;
    const state = world.get(MomentsTrait);
    if (!isMomentClosable(world, moment)) return CueEndRefusal.NoCue;
    const isShowing = momentRules[moment].isTip
        ? isMomentWaiting(world, moment)
        : readPlateMoment(world) === moment;
    if (!state || !isShowing) return CueEndRefusal.NotShowing;
    setTrait(step, world, MomentsTrait, {
        due: state.due.filter((due) => due !== moment),
        done: state.done.includes(moment)
            ? [...state.done]
            : [...state.done, moment],
        replay:
            state.replay &&
            (state.replay.includes(moment)
                ? [...state.replay]
                : [...state.replay, moment]),
        replaySeen: state.replaySeen.filter((seen) => seen !== moment),
    });
    return null;
}

/** Why a choice on the welcome card or a replay's row was refused. */
export enum LessonsRefusal {
    NoWelcome = "no-welcome",
    Replaying = "replaying",
    NotReplaying = "not-replaying",
}

/** The welcome card's two choices. */
export enum WelcomeChoice {
    /** "Show me around": the plate's, the book's and the bag's cues in
     *  turn. */
    Tour = "tour",
    /** Skip, or Escape: those three cues counted taught. */
    Skip = "skip",
}

/** Closes the welcome card with `choice`: the tour runs as a replay of
 *  its three cues alone, so each shows once where the player stands, and
 *  a skip counts them done. Returns why not, or null. */
export function endWelcome(
    step: AuthoritativeStep,
    choice: WelcomeChoice,
): LessonsRefusal | null {
    const { world } = step;
    const state = world.get(MomentsTrait);
    if (!state?.isWelcomeDue) return LessonsRefusal.NoWelcome;
    if (choice === WelcomeChoice.Tour)
        setTrait(step, world, MomentsTrait, {
            isWelcomeDue: false,
            replay: guideMoments.filter(
                (moment) => !tourMoments.includes(moment),
            ),
            replaySeen: [],
        });
    else
        setTrait(step, world, MomentsTrait, {
            isWelcomeDue: false,
            due: state.due.filter((moment) => !tourMoments.includes(moment)),
            done: [
                ...state.done,
                ...tourMoments.filter((moment) => !state.done.includes(moment)),
            ],
        });
    return null;
}

/** Starts a replay of every lesson, or stops the one running, as the
 *  menu's row asks. A replay clears nothing: the finished list stays
 *  whole. Returns why not, or null. */
export function setLessonReplay(
    step: AuthoritativeStep,
    isReplayOn: boolean,
): LessonsRefusal | null {
    const { world } = step;
    const state = world.get(MomentsTrait);
    if (!state) return LessonsRefusal.NotReplaying;
    if (isReplayOn === !!state.replay)
        return isReplayOn
            ? LessonsRefusal.Replaying
            : LessonsRefusal.NotReplaying;
    setTrait(
        step,
        world,
        MomentsTrait,
        isReplayOn ? { replay: [], replaySeen: [] } : readStoppedReplay(state),
    );
    return null;
}

/** The moment whose marker shows now, or null. */
export const readMarkingMoment = (world: World) =>
    findMarkingMoment(world)?.moment ?? null;

/** Whether the board holds a request pinned: its line asks for help
 *  only while there is something on it to fill. */
export const isBoardPinned = (world: World) =>
    !!findEntity(world, boards)
        ?.get(RequestBoardTrait)
        ?.slots.some(({ request }) => request !== null);

//  A keeper indoors or away by the road says nothing.
const keepers = createQuery(StallKeeperTrait, Not(InactiveTrait));

/** Who says each moment's line. */
const momentSpeakers: Partial<
    Record<GuideMoment, typeof keepers | typeof boards>
> = {
    [GuideMoment.AnotherCrop]: keepers,
    [GuideMoment.Rain]: keepers,
    [GuideMoment.Neighbour]: boards,
};

/** Who says `moment`'s line, in play, or undefined for none. The village
 *  has no stall, so its elder says the keeper's lines there. */
export function findMomentSpeaker(world: World, moment: GuideMoment) {
    const speaker = momentSpeakers[moment];
    //  His greeting is said alone, and a lesson's line waits for it.
    if (speaker === keepers && world.get(FarmMapTrait)?.map === FarmMap.Village)
        return isGreeting(world)
            ? undefined
            : findGreeter(world, FarmMap.Village);
    return speaker ? findEntity(world, speaker) : undefined;
}

/** The moments with a line of their own, in the order one speaks over
 *  another: the rain's first, so it is said for the whole of the rain,
 *  then the board's while a request is pinned. The chain's own lines
 *  speak only where none does. */
const speakingOrder = [GuideMoment.Rain, GuideMoment.Neighbour] as const;

/** The moment whose line a villager says now, or null for the chain's:
 *  a waiting rain line, the board's while a request is pinned, else the
 *  crop lesson's while it holds the marker, `knownMarking` where already
 *  read. */
export function readSpeakingMoment(
    world: World,
    knownMarking?: GuideMoment | null,
): GuideMoment | null {
    const state = world.get(MomentsTrait);
    if (!state || isReportUp(world)) return null;
    for (const moment of speakingOrder)
        if (
            isWaitingIn(state, moment) &&
            (moment !== GuideMoment.Neighbour || isBoardPinned(world))
        )
            return moment;
    const marking =
        knownMarking === undefined ? readMarkingMoment(world) : knownMarking;
    return marking === GuideMoment.AnotherCrop ? GuideMoment.AnotherCrop : null;
}

/** Whether Hazel's ghost stands at the shuttered cottage with the
 *  reputation over it: from the board's reveal until she moves in. */
export const isNeighbourGhostShown = (world: World) =>
    isRevealed(world, GuideReveal.Board) && !isMovedIn(world);
