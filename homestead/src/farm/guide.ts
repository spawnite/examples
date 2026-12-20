import {
    ControlledTrait,
    createQuery,
    DownedTrait,
    InactiveTrait,
    defineTrait,
    Not,
    findEntity,
    hasTrait,
    InteractChoiceTrait,
    readGameSeconds,
    readSecondsSince,
    readSecondsUntil,
    setTrait,
    TransformTrait,
    WalletTrait,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type Query,
    type World,
} from "@spawnite/engine/core";
import { EnemyTrait } from "../combat/enemyGroups";
import { clearArea, FarmArea, farmAreas, isAreaCleared } from "./areas";
import type { Position } from "@spawnite/engine";
import type { MarkerOffset } from "./prompt";
import { countItem } from "@spawnite/engine/inventory";
import {
    BuildStageTrait,
    DebrisKind,
    DebrisTrait,
    GatherableMachine,
    GatherableTrait,
    RequestBoardTrait,
    ResidenceTrait,
    WorkshopMachine,
    WorkshopTrait,
    countBatchUnits,
    findRequestShortfall,
    readScheduledStop,
    VillagerTrait,
    findWorkshopGood,
    pickWorkshopGood,
    readStageCost,
    type VillagerRequest,
    type WorkshopRecipe,
} from "../kits/diorama-village";
import { findSchedule } from "../kits/diorama-village/schedule";
import { cropsOnMap, FarmCrop, farmCrops } from "./crops";
import { readAutoCrop, readPlotCrop, readSignCrop } from "./fieldsJob";
import { readKeptLand } from "./jobLand";
import { isFarmHandHired } from "./farmJob";
import {
    findGreeter,
    greetingLeadSeconds,
    greetingRadius,
    greetingSeconds,
    type GreeterMap,
} from "./greeters";
import {
    countCrateGoods,
    JobCrateTrait,
    findJobCrate,
    isVillageJobHeld,
    VillagerJob,
    VillagerJobTrait,
} from "./jobs";
import {
    findHarbourOrderPoint,
    harbourOrder,
    isBakeryStaffed,
    isFirstCartRunComplete,
    isHarbourOrderOffered,
    readHarbourOrderShort,
} from "./harbourRoad";
import {
    CartTrait,
    findCartGoal,
    isHazelWorking,
    readLarderBreadRoom,
} from "./cart";
import { FarmItem, isFarmItem } from "./items";
import {
    isPlanted,
    isPlantedState,
    isThirsty,
    isTended,
    isTillable,
    PatchSignTrait,
    patchPrices,
    PatchTrait,
    PlotMachine,
    PlotPartTrait,
    PlotTrait,
    findSale,
    findKeeper,
    StallTrait,
    WateredTrait,
} from "./plot";
import { HoeStandTrait, isHoeKept, isHoeTaken } from "./hoe";
import { farmRequestsByName, workshopPlaces } from "./requests";
import {
    bakery,
    findWorkshop,
    isWorkshopBuilt,
    mill,
    villageBakery,
} from "./workshops";
import {
    houseRules,
    HouseRepairTrait,
    readHouseStage,
    VillageHouse,
} from "./houses";
import { isLandRestoring, readKeptMap } from "./keptLand";
import { findShownOrder, holdBestOrder, OrderKind } from "./bestOrder";
import {
    findGoodLock,
    isJobHeld,
    readGoodSources,
    type GoodSource,
} from "./book";
import { craftStreetRules, findCraftStreet, forgeOffers } from "./craftStreet";
import { findCheapestForging, findForge } from "./forge";
import {
    isDriftCrossed,
    isMinerHired,
    isMouthSeamMined,
    isVeinCut,
    isWorkingsMined,
} from "./mine";
import {
    isHillHouseLivedIn,
    readCraftStreetStage,
    readHillHouseStage,
    readHillStage,
    readQuayStage,
} from "./harbourSites";
import { findLarder, LarderKind, LarderTrait } from "./larder";
import {
    findHillHouse,
    findHillSite,
    HillHouse,
    hillHouseRules,
    hillRules,
} from "./hill";
import { GuideMoment, MomentsTrait } from "./momentState";
import {
    BerthTrait,
    findQuay,
    QuayTrait,
    quayRules,
    readNextDockHours,
    readQuayClockAt,
    readQuayWants,
    readShipWants,
} from "./quay";
import { readFarmHours } from "./farmHours";
import { FarmCalendarTrait } from "./weather";
import {
    FarmMap,
    FarmMapTrait,
    findNextMap,
    isGladeLessonDone,
    isMapOpen,
    LeftMapTrait,
    RoadTrait,
} from "./maps";
import {
    findEntityRoom,
    findNodeRoom,
    findNodeSpot,
    isGlowcapPicked,
    isSeamSpot,
    DriftBridgeEndTrait,
    MineGlowcapsTrait,
    listStandingCells,
} from "./mineInside";
import { MineDoor, MineRoom, roomDoors } from "./mineRooms";
import {
    driftBridge,
    driftStream,
    gallerySpots,
} from "../maps/mineInsidePlaces";
import { readPlaceKey } from "./villagePatches";
import { harbourPlaces } from "../maps/harbourPlaces";
import { villagePlaces } from "../maps/villagePlaces";
import { SeedBinTrait, woodlotPosition } from "./woodlot";
import {
    BarnLead,
    barnRules,
    BarnTrait,
    isBarnWaiting,
    readBarnLead,
    WheatSource,
    type BarnLeadOptions,
} from "./barn";
import { SleepDoorTrait } from "./sleep";
import { OrchardTrait } from "./orchard";
import { isAnyForged } from "./forged";
import {
    findMouth,
    isMouthOpen,
    mouthRules,
    readMouthStage,
} from "./mineDoors";
import {
    AxePulledTrait,
    AxeStumpTrait,
    gladeOaksToFell,
    isOnGlade,
    readFelledOaks,
} from "./gladeGoals";
import {
    BenchWeaponTrait,
    isSwordCrafted,
    swordWoodCost,
} from "./benchWeapons";
import { combatSwitches } from "./combat";
import { DummyTrainingTrait, isDummyTrained } from "./dummyTraining";
import { isPostTrained } from "./postTraining";
import { TrainingPostTrait } from "../combat/swordplay";
import { HayknotTrait, HayknotVariant } from "../combat/hayknots";

//  Hay Day points one hand at the next thing to tap, and Stardew Valley
//  holds one quest marker over the next place; neither lists the farm's
//  features. The farm's first session is a chain of goals, one at a time,
//  each the next the last one opens: sow, harvest and sell the home plot,
//  then gather, build the mill, grind, build the bakery, bake, fill the
//  board's requests until a villager moves in, and give her the farm's
//  standing job, which opens the road to the village. Past the road a
//  walk to the village's greeter, the elder at the well, whose one line
//  names what the village needs, and then its four houses' repairs, and
//  the guide stands down. What else the village holds, its orchard, its
//  barn, its locked plots and its woodlot, is each a moment, taught when
//  it first matters.

/** A goal of the first session, in the order the farm reveals them. */
export enum GuideStep {
    /** The glade's opening: pull the axe out of its stump, fell its oaks,
     *  craft a weapon at its workbench, land the sword's string on the
     *  breaking dummy, step out of the hayknot dummy's lash and cut its
     *  opening, and walk the road north to the farm. */
    PullAxe = "pull-axe",
    FellOaks = "fell-oaks",
    CraftWeapon = "craft-weapon",
    TrainPost = "train-post",
    DodgeDummy = "dodge-dummy",
    TravelFarm = "travel-farm",
    /** Fell the enemies that hold each of the farm's areas, in any order
     *  the player likes, the guide asking for each still held in turn:
     *  the lane the road comes in by, the yard, the stall and the meadow
     *  before the mill's site. The hoe by the home plot can be taken once
     *  all four are clear. */
    ClearLane = "clear-lane",
    ClearYard = "clear-yard",
    ClearStall = "clear-stall",
    ClearMeadow = "clear-meadow",
    /** The farming lesson: take the hoe from beside the home plot, which
     *  opens the farm's plots and stall, then one turn of the plot, each
     *  step the dog names: dig, plant, water, wait, harvest, then sell. */
    TakeHoe = "take-hoe",
    Till = "till",
    Sow = "sow",
    Water = "water",
    Grow = "grow",
    Harvest = "harvest",
    Sell = "sell",
    Gather = "gather",
    BuildMill = "build-mill",
    Grind = "grind",
    BuildBakery = "build-bakery",
    Bake = "bake",
    FillRequests = "fill-requests",
    Hire = "hire",
    /** Walk the road to the village, open once Hazel took the job. */
    Travel = "travel",
    /** Walk to the village's elder at the well and hear their line. */
    MeetElder = "meet-elder",
    /** Each village house repaired, for its villager to move in, then
     *  the villager given their job, with the village bakery built before
     *  Elsie's house, since her job needs it. */
    RepairFarmhand = "repair-farmhand",
    HireFarmhand = "hire-farmhand",
    RepairWoodcutter = "repair-woodcutter",
    HireWoodcutter = "hire-woodcutter",
    BuildVillageBakery = "build-village-bakery",
    RepairBaker = "repair-baker",
    /** Elsie's job, Tobin's cart run once on its own and the harbour
     *  merchant's large order are the three steps that open the road to
     *  the harbour, as the gate's card names them. */
    HireBaker = "hire-baker",
    RepairCartDriver = "repair-cart-driver",
    HireCartDriver = "hire-cart-driver",
    CartRun = "cart-run",
    FillOrder = "fill-order",
    /** Walk the road to the harbour, open once the order is filled. */
    TravelHarbour = "travel-harbour",
    /** Walk to the harbourmaster on the square and hear his line. */
    MeetHarbour = "meet-harbour",
    BuildQuay = "build-quay",
    /** Load a ship at the berth, which the ship's lesson marks done. */
    LoadShip = "load-ship",
    OpenHill = "open-hill",
    /** Each hill house repaired, then its villager hired: Isla's house
     *  ends with her moving in, and the mine's chapter hires her. */
    RepairStallkeeper = "repair-stallkeeper",
    HireStallkeeper = "hire-stallkeeper",
    RepairQuayHand = "repair-quay-hand",
    HireQuayHand = "hire-quay-hand",
    RepairCarter = "repair-carter",
    BuildCraftStreet = "build-craft-street",
    /** Corin loads a docked ship from the store with no press of the
     *  player's, the last of the three steps that open the mine, done as
     *  the road to it opens. */
    ShipOnItsOwn = "ship-on-its-own",
    /** Walk the road up to the mine, open once its three steps are met. */
    TravelMine = "travel-mine",
    /** The mine's chapter, once its road stands open, shown as the
     *  best-paying order while it is shut: spend a seam at a cave mouth,
     *  or hold a forged tool. */
    MineCopper = "mine-copper",
    /** Open the main door and spend a seam in the workings behind it. */
    MineWorkings = "mine-workings",
    /** Forge a tool at the harbour's smith. */
    ForgeTool = "forge-tool",
    /** Open the west door and cross the drift's bridge. */
    CrossDrift = "cross-drift",
    /** Shake Isla's hand by her cart in the workings, as the miner. */
    HireMiner = "hire-miner",
    /** Open the ledge's door and cut the gallery's vein out. */
    CutVein = "cut-vein",
    /** Past the last chapter built: the best-paying order the land can
     *  fill now, never done. */
    BestOrder = "best-order",
    /** The chain's end before the harbour's chapter, which no step leads
     *  to now, and which the land save's chapters' version leads into the
     *  harbour's chapter. */
    // ponytail: kept as the step tests stand a still guide at; dropping
    // it moves about 30 of them to another step and the save's schema
    // then refuses it.
    Done = "done",
}

/** Every step, in order. */
export const guideSteps: readonly GuideStep[] = Object.values(GuideStep);

/** A way forward a step has beside its own lead, which the guide tries
 *  before it reports a wait. */
export enum StepWay {
    /** Another input Elsie lacks for the pastry the lead waits on: one
     *  the bag holds for the larder, or one a source gives now. */
    PastryInput = "pastry-input",
    /** The larder's bread shelf full, which the player clears by taking
     *  goods out, so the cart can unload. */
    LarderRoom = "larder-room",
}

//  ponytail: two ways cover the cases played so far. A step whose lead
//  waits while the player can still act gets one more way and one more
//  row here, not a change to pickLead.
/** Each step's ways forward beside its own lead. The guide reports a wait
 *  only while its lead and every one of these wait, so a step whose lead
 *  can wait while the player could still act for it names that act here.
 *  An empty list says the step's own lead is its only way forward. A way
 *  stands on a step only where a test drives the step's real lead
 *  through it. */
export const stepWays: Record<GuideStep, readonly StepWay[]> = {
    [GuideStep.PullAxe]: [],
    [GuideStep.FellOaks]: [],
    [GuideStep.CraftWeapon]: [],
    [GuideStep.TrainPost]: [],
    [GuideStep.DodgeDummy]: [],
    [GuideStep.TravelFarm]: [],
    [GuideStep.ClearLane]: [],
    [GuideStep.ClearYard]: [],
    [GuideStep.ClearStall]: [],
    [GuideStep.ClearMeadow]: [],
    [GuideStep.TakeHoe]: [],
    [GuideStep.Till]: [],
    [GuideStep.Sow]: [],
    [GuideStep.Water]: [],
    [GuideStep.Grow]: [],
    [GuideStep.Harvest]: [],
    [GuideStep.Sell]: [],
    [GuideStep.Gather]: [],
    [GuideStep.BuildMill]: [],
    [GuideStep.Grind]: [],
    [GuideStep.BuildBakery]: [],
    [GuideStep.Bake]: [],
    [GuideStep.FillRequests]: [],
    [GuideStep.Hire]: [],
    [GuideStep.Travel]: [],
    [GuideStep.MeetElder]: [],
    [GuideStep.RepairFarmhand]: [],
    [GuideStep.HireFarmhand]: [],
    [GuideStep.RepairWoodcutter]: [],
    [GuideStep.HireWoodcutter]: [],
    [GuideStep.BuildVillageBakery]: [],
    [GuideStep.RepairBaker]: [],
    [GuideStep.HireBaker]: [],
    [GuideStep.RepairCartDriver]: [],
    [GuideStep.HireCartDriver]: [],
    [GuideStep.CartRun]: [StepWay.LarderRoom],
    [GuideStep.FillOrder]: [StepWay.PastryInput],
    [GuideStep.TravelHarbour]: [],
    [GuideStep.MeetHarbour]: [],
    [GuideStep.BuildQuay]: [],
    [GuideStep.LoadShip]: [],
    [GuideStep.OpenHill]: [],
    [GuideStep.RepairStallkeeper]: [],
    [GuideStep.HireStallkeeper]: [],
    [GuideStep.RepairQuayHand]: [],
    [GuideStep.HireQuayHand]: [],
    [GuideStep.RepairCarter]: [],
    [GuideStep.BuildCraftStreet]: [],
    [GuideStep.ShipOnItsOwn]: [],
    [GuideStep.TravelMine]: [],
    [GuideStep.MineCopper]: [],
    [GuideStep.MineWorkings]: [],
    [GuideStep.ForgeTool]: [],
    [GuideStep.CrossDrift]: [],
    [GuideStep.HireMiner]: [],
    [GuideStep.CutVein]: [],
    [GuideStep.BestOrder]: [],
    [GuideStep.Done]: [],
};

//  World of Warcraft, Genshin Impact and most quest games draw the main
//  story's marker in a colour the side quests never use, and Stardew
//  Valley marks a story quest with its own icon. The goals that change
//  the farm, a building raised, a villager moving in or taking a job and
//  a new map's first walk, take that look here.
/** The goals that change the farm, drawn apart from the everyday ones. */
const milestoneSteps: ReadonlySet<GuideStep> = new Set([
    GuideStep.BuildMill,
    GuideStep.BuildBakery,
    GuideStep.FillRequests,
    GuideStep.Hire,
    GuideStep.Travel,
    //  A house's repair ends as its villager moves in.
    GuideStep.RepairFarmhand,
    GuideStep.RepairWoodcutter,
    GuideStep.RepairBaker,
    GuideStep.RepairCartDriver,
    GuideStep.HireFarmhand,
    GuideStep.HireWoodcutter,
    GuideStep.BuildVillageBakery,
    GuideStep.HireBaker,
    GuideStep.HireCartDriver,
    GuideStep.CartRun,
    GuideStep.FillOrder,
    GuideStep.TravelHarbour,
    GuideStep.BuildQuay,
    GuideStep.LoadShip,
    GuideStep.OpenHill,
    GuideStep.RepairStallkeeper,
    GuideStep.HireStallkeeper,
    GuideStep.RepairQuayHand,
    GuideStep.HireQuayHand,
    GuideStep.RepairCarter,
    GuideStep.BuildCraftStreet,
    GuideStep.ShipOnItsOwn,
    GuideStep.TravelMine,
    GuideStep.HireMiner,
]);

/** Whether `step` is a milestone, which its marker and its
 *  card draw in their second look: a goal that changes the farm, or a new
 *  map's first walk, to its greeter. */
export const isMilestone = (step: GuideStep) =>
    milestoneSteps.has(step) || isGreetingStep(step);

/** The villagers' cheer as the road to the village opens: the seconds
 *  its moment lasts at least, the seconds it holds past the last villager
 *  it calls reaching the crowd and its cap, and the name the farm's sign
 *  reads. */
export const villageCheer = {
    momentSeconds: 12,
    //  The miller walks about 14.5 s from the mill at 1 m/s, so the moment
    //  waits for its crowd rather than a number tuned to today's map: two
    //  of the cheer's loops for the last to arrive, and a cap for one held
    //  or with no path, past which it runs with whoever stands there.
    cheerSeconds: 4,
    waitSeconds: 24,
    //  A sale's coins fly to the corner over about two seconds after the
    //  wallet counts them, so the moment starts as the last one lands.
    leadSeconds: 2.2,
    name: "Homestead",
};

/** On the world: the goal the guide marks now, which only moves on, the
 *  map whose road this session's cheer opened, and the game seconds it
 *  starts at, or null where no road opened this session, those
 *  every villager the cheer called stood in its crowd at, or null
 *  before, those a map's greeter began their line at, or null before
 *  the player reaches them, those the goal the line asked for began to
 *  lead at, or null once the player first stands at its place, and
 *  whether the guide has read the land since the world was made, which
 *  a load's catch-up needs before the plate draws a goal. */
export const GuideTrait = defineTrait("guide", {
    step: GuideStep.PullAxe,
    cheerTo: null as FarmMap | null,
    cheerStartsAtSeconds: null as number | null,
    gatheredAtSeconds: null as number | null,
    greetingStartsAtSeconds: null as number | null,
    leadStartsAtSeconds: null as number | null,
    isLandRead: false,
});

//  WoW's quest log tracks a quest at one press and clears it at the next,
//  and Tears of the Kingdom's sensor leads to the nearest of the one
//  thing its Compendium page tracks. A track is the player's own ask, so
//  it lasts the play session alone, and a load starts with none.
/** On the world: the good the player tracks, whose nearest source the
 *  guide leads to in place of its goal until the bag holds `until` of it,
 *  or null for none. */
export const TrackedGoodTrait = defineTrait("trackedGood", {
    item: null as FarmItem | null,
    until: 0,
});

//  WoW's quest log and Genshin Impact's track a quest from the log at a
//  press, and the world's marker leads to its next place. A Route step
//  pressed here leads the same way, in place of the chain's goal, and
//  lasts the play session alone, as a tracked good does.
/** On the world: the Route step the player pressed, by the chain's steps
 *  it spans, `from` through `end`, or null for each where none is, and
 *  the game seconds its last step was done at, which the plate marks
 *  done for `trackedStepDoneSeconds` before the chain's goal comes back,
 *  or null while it is not done. */
export const TrackedStepTrait = defineTrait("trackedStep", {
    from: null as GuideStep | null,
    end: null as GuideStep | null,
    doneAtSeconds: null as number | null,
});

/** The seconds the plate marks a pressed step done before the chain's
 *  goal takes the marker back, so the dog never turns with no word. */
export const trackedStepDoneSeconds = 2.5;

//  A goal of what happened, which a save past it never reads, since it
//  keeps the step after.
/** Whether a greeter's line has stood its seconds. */
function isGreetingHeard(world: World) {
    const at = world.get(GuideTrait)?.greetingStartsAtSeconds ?? null;
    return at !== null && readSecondsSince(world, at) >= greetingSeconds;
}

//  Elsie's job can end after it was met while the guide only moves on,
//  so a harbour road step shows the first of the road's steps not met
//  now: its marker, its card and whether a lesson takes its marker. The
//  mine's road does the same for the harbour's last step: Posy's and
//  Corin's jobs, Isla's house and the craft street.
/** The goal the guide shows now: its step, or the first of the harbour
 *  road's or the mine road's steps before it that is not met now. */
export function readShownGuideStep(world: World) {
    const step = readGuideStep(world);
    const unmet = findUnmetGladeStep(world);
    if (unmet && isStepReached(step, unmet)) return unmet;
    //  A load's villagers take their jobs back a step or more after it,
    //  so a hire read before then would show met work again.
    if (isLandRestoring(world)) return step;
    if (isMineChapterStep(step) && isMapOpen(world, FarmMap.Mine))
        return readMineChapterStep(world);
    //  The hill's jobs are the mine road's rule once the chain reaches the
    //  craft street, so a job ended then leads back to its hire, as the
    //  book's "Fill the hill houses" empties with it. A press on the
    //  street's own Route step still leads to its build.
    if (step === GuideStep.BuildCraftStreet) {
        const hire = readShownMineStep(world);
        if (guideSteps.indexOf(hire) < guideSteps.indexOf(step))
            return readReadyStep(world, hire);
    }
    return readReadyStep(world, step);
}

/** The glade's lesson, the steps before the walk north. */
const gladeLessonSteps = guideSteps.slice(
    0,
    guideSteps.indexOf(GuideStep.TravelFarm),
);

//  The guide's step only moves on, and a save from before the glade kept
//  its own lesson stands on the glade past it with the axe in its stump,
//  while the gate reads what stands. So the first unmet step leads.
/** The glade's first lesson step whose goal is unmet, while the player
 *  stands on the glade with its road shut, or none. */
function findUnmetGladeStep(world: World) {
    if (!isOnGlade(world) || isGladeLessonDone(world)) return undefined;
    const character = findPlayersCharacter(world);
    if (!character) return undefined;
    const coins = readCoins(character);
    goalRead ??= { world, character, coins };
    goalRead.world = world;
    goalRead.character = character;
    goalRead.coins = coins;
    const read = goalRead;
    return gladeLessonSteps.find((step) => !goals[step](read));
}

/** A fact an action's own gate reads, which a step waits on. */
export enum ReadyFact {
    FarmhandHouse = "farmhand-house",
    WoodcutterHouse = "woodcutter-house",
    BakerHouse = "baker-house",
    CartDriverHouse = "cart-driver-house",
    StallkeeperHouse = "stallkeeper-house",
    QuayHandHouse = "quay-hand-house",
    MillBuilt = "mill-built",
    BakeryBuilt = "bakery-built",
    VillageBakeryBuilt = "village-bakery-built",
    BakerHired = "baker-hired",
    HazelWorking = "hazel-working",
    CartHired = "cart-hired",
    CartRan = "cart-ran",
    HillOpen = "hill-open",
    MainMouthOpen = "main-mouth-open",
    WestMouthOpen = "west-mouth-open",
}

/** One thing a step waits on: the fact, and the step that makes it. */
export interface StepWait {
    fact: ReadyFact;
    step: GuideStep;
}

//  The chain's order is the village's and the harbour's story, not their
//  rules: Elsie's hire waits on her house and the bakery whatever Rowan
//  has done. So each step names what its own action's gate reads, in the
//  order a player meets them, and nothing more.
/** What each step's action waits on, first to last. */
export const stepWaits: Partial<Record<GuideStep, readonly StepWait[]>> = {
    //  Hazel can move in before either workshop stands, and her
    //  handshake waits on both.
    [GuideStep.Hire]: [
        { fact: ReadyFact.MillBuilt, step: GuideStep.BuildMill },
        { fact: ReadyFact.BakeryBuilt, step: GuideStep.BuildBakery },
    ],
    //  A pressed Route step can lead to a batch whose workshop stands
    //  unbuilt, as "Build the bakery" leads to the first flour.
    [GuideStep.Grind]: [
        { fact: ReadyFact.MillBuilt, step: GuideStep.BuildMill },
    ],
    [GuideStep.Bake]: [
        { fact: ReadyFact.BakeryBuilt, step: GuideStep.BuildBakery },
    ],
    [GuideStep.HireFarmhand]: [
        { fact: ReadyFact.FarmhandHouse, step: GuideStep.RepairFarmhand },
    ],
    [GuideStep.HireWoodcutter]: [
        { fact: ReadyFact.WoodcutterHouse, step: GuideStep.RepairWoodcutter },
    ],
    [GuideStep.HireBaker]: [
        {
            fact: ReadyFact.VillageBakeryBuilt,
            step: GuideStep.BuildVillageBakery,
        },
        { fact: ReadyFact.BakerHouse, step: GuideStep.RepairBaker },
    ],
    //  The cart carries Hazel's bread, so its hire waits on her job too,
    //  as its post's card says.
    [GuideStep.HireCartDriver]: [
        { fact: ReadyFact.CartDriverHouse, step: GuideStep.RepairCartDriver },
        { fact: ReadyFact.HazelWorking, step: GuideStep.Hire },
    ],
    [GuideStep.CartRun]: [
        { fact: ReadyFact.BakerHired, step: GuideStep.HireBaker },
        { fact: ReadyFact.CartHired, step: GuideStep.HireCartDriver },
    ],
    [GuideStep.FillOrder]: [
        { fact: ReadyFact.BakerHired, step: GuideStep.HireBaker },
        { fact: ReadyFact.CartRan, step: GuideStep.CartRun },
    ],
    //  The hill's houses stand behind its gate's fence.
    [GuideStep.RepairStallkeeper]: [
        { fact: ReadyFact.HillOpen, step: GuideStep.OpenHill },
    ],
    [GuideStep.RepairQuayHand]: [
        { fact: ReadyFact.HillOpen, step: GuideStep.OpenHill },
    ],
    [GuideStep.RepairCarter]: [
        { fact: ReadyFact.HillOpen, step: GuideStep.OpenHill },
    ],
    [GuideStep.HireStallkeeper]: [
        {
            fact: ReadyFact.StallkeeperHouse,
            step: GuideStep.RepairStallkeeper,
        },
    ],
    [GuideStep.HireQuayHand]: [
        { fact: ReadyFact.QuayHandHouse, step: GuideStep.RepairQuayHand },
    ],
    [GuideStep.HireMiner]: [
        { fact: ReadyFact.MainMouthOpen, step: GuideStep.MineWorkings },
        { fact: ReadyFact.WestMouthOpen, step: GuideStep.CrossDrift },
    ],
};

/** The most hops one step waits through, such as the order, the cart's
 *  run, Tobin's hire and his house. */
const mostWaitHops = 6;

/** `step`, or the first step down what it waits on whose own waits are
 *  met, by `isMet`: the order on Elsie's hire on her house, or the cart's
 *  run on Tobin's hire on his house. A pure read of `stepWaits`. */
export function findReadyStep(
    step: GuideStep,
    isMet: (fact: ReadyFact) => boolean,
): GuideStep {
    let ready = step;
    for (let hop = 0; hop < mostWaitHops; hop += 1) {
        const wait = stepWaits[ready]?.find(({ fact }) => !isMet(fact));
        if (!wait) return ready;
        ready = wait.step;
    }
    return ready;
}

/** Whether `fact` holds on `world`, as the action it gates reads it. */
function isReadyFactMet(world: World, fact: ReadyFact): boolean {
    switch (fact) {
        case ReadyFact.FarmhandHouse:
            return isVillageHouseWhole(world, VillageHouse.Farmhand);
        case ReadyFact.WoodcutterHouse:
            return isVillageHouseWhole(world, VillageHouse.Woodcutter);
        case ReadyFact.BakerHouse:
            return isVillageHouseWhole(world, VillageHouse.Baker);
        case ReadyFact.CartDriverHouse:
            return isVillageHouseWhole(world, VillageHouse.CartDriver);
        case ReadyFact.StallkeeperHouse:
            return isHillHouseWhole(world, HillHouse.Stallkeeper);
        case ReadyFact.QuayHandHouse:
            return isHillHouseWhole(world, HillHouse.QuayHand);
        case ReadyFact.MillBuilt:
            return isWorkshopBuilt(world, mill.name);
        case ReadyFact.BakeryBuilt:
            return isWorkshopBuilt(world, bakery.name);
        case ReadyFact.VillageBakeryBuilt:
            return isWorkshopBuilt(world, villageBakery.name);
        case ReadyFact.BakerHired:
            return isBakeryStaffed(world);
        case ReadyFact.HazelWorking:
            return isHazelWorking(world);
        case ReadyFact.CartHired:
            return (
                !!world.get(CartTrait)?.isHired || isFirstCartRunComplete(world)
            );
        case ReadyFact.CartRan:
            return isFirstCartRunComplete(world);
        case ReadyFact.HillOpen:
            return readHillStage(world) >= hillRules.buildStages;
        case ReadyFact.MainMouthOpen:
            return isMouthOpen(world, MineDoor.Main);
        case ReadyFact.WestMouthOpen:
            return isMouthOpen(world, MineDoor.West);
    }
}

/** Whether the village's `house` stands whole, on any map. */
const isVillageHouseWhole = (world: World, house: VillageHouse) =>
    readHouseStageAnywhere(world, house) >= houseRules[house].buildStages;

/** `step`, or the step it waits on that a press can do now: at Corin's
 *  own load, the mine road's first unmet step, or the first ready step
 *  down `stepWaits`, such as Posy's house before her hire. */
function readReadyStep(world: World, step: GuideStep): GuideStep {
    const shown =
        step === GuideStep.ShipOnItsOwn ? readShownMineStep(world) : step;
    return findReadyStep(shown, (fact) => isReadyFactMet(world, fact));
}

/** The first of the mine road's steps before the harbour's last that is
 *  not met now, or that last step, Corin's own load. */
function readShownMineStep(world: World) {
    if (!isJobHeld(world, hillHireJobs[GuideStep.HireStallkeeper]))
        return GuideStep.HireStallkeeper;
    if (!isJobHeld(world, hillHireJobs[GuideStep.HireQuayHand]))
        return GuideStep.HireQuayHand;
    if (!isHillHouseLivedIn(world, HillHouse.Carter))
        return GuideStep.RepairCarter;
    if (readCraftStreetStage(world) < craftStreetRules.buildStages)
        return GuideStep.BuildCraftStreet;
    return GuideStep.ShipOnItsOwn;
}

/** The first pip's goal: a cave mouth's seam spent, or a tool forged. */
const isMineCopperMet = (world: World) =>
    isMouthSeamMined(world) || isAnyForged(world);

/** The room each of the mine's chapter's room steps opens the door of
 *  and does its thing in. */
const mineRoomSteps = {
    [GuideStep.MineWorkings]: MineRoom.Workings,
    [GuideStep.CrossDrift]: MineRoom.Drift,
    [GuideStep.CutVein]: MineRoom.Gallery,
} as const satisfies Partial<Record<GuideStep, MineRoom>>;

/** A step that opens a room of the mine and does a thing in it. */
type MineRoomStep = keyof typeof mineRoomSteps;

/** Whether `step` opens a room of the mine. */
const isMineRoomStep = (step: GuideStep): step is MineRoomStep =>
    step in mineRoomSteps;

//  The mine inside's design asks the plate for the first available unmet
//  pip in order, a pip met out of order staying done. Each of the chapter's steps reads a milestone the save
//  keeps, so the chain never steps back; the step shown is the first
//  unmet of them, which a save made before a step existed, standing past
//  it, still meets.
/** The mine's chapter's steps the guide leads to, in its pips' order,
 *  each with what fills it. */
const mineChapterGoals: readonly (readonly [
    GuideStep,
    (world: World) => boolean,
])[] = [
    [GuideStep.MineCopper, isMineCopperMet],
    [GuideStep.MineWorkings, isWorkingsMined],
    [GuideStep.ForgeTool, isAnyForged],
    [GuideStep.CrossDrift, isDriftCrossed],
    [GuideStep.HireMiner, isMinerHired],
    [GuideStep.CutVein, isVeinCut],
];

/** Whether `step` is the mine's chapter's, or the best-paying order past
 *  it. */
const isMineChapterStep = (step: GuideStep) =>
    isStepReached(step, GuideStep.MineCopper) &&
    !isStepReached(step, GuideStep.Done);

/** The first of the mine's chapter's steps that is unmet and whose room
 *  is built, or the best-paying order once each is met. */
function readMineChapterStep(world: World) {
    for (const [step, isMet] of mineChapterGoals) {
        if (isMineRoomStep(step) && !mouthRules[roomDoors[mineRoomSteps[step]]])
            continue;
        if (!isMet(world)) return step;
    }
    return GuideStep.BestOrder;
}

/** The step whose chapter and pips the plate draws: the chain's own,
 *  so a goal shown again, such as a hire whose job stands vacant, never
 *  empties a pip already earned. */
export const readChapterStep = (world: World) => readGuideStep(world);

/** Whether `step` stands at or past `reached`. */
export const isStepReached = (step: GuideStep, reached: GuideStep) =>
    guideSteps.indexOf(step) >= guideSteps.indexOf(reached);

/** The farm's area each clearing step opens. */
const areaSteps = {
    [GuideStep.ClearLane]: FarmArea.Lane,
    [GuideStep.ClearYard]: FarmArea.Yard,
    [GuideStep.ClearStall]: FarmArea.Stall,
    [GuideStep.ClearMeadow]: FarmArea.Meadow,
} as const satisfies Partial<Record<GuideStep, FarmArea>>;

/** Whether `step` clears one of the farm's areas. */
export const isAreaStep = (step: GuideStep): step is keyof typeof areaSteps =>
    step in areaSteps;

//  A farm saved before an area was held stands past that area's step, with
//  its enemies never met.
/** Clears each area whose step the chain has passed at `step`, as a load
 *  does before the farm's scene stands. */
export function clearPassedAreas(
    writer: Authority,
    world: World,
    step: GuideStep,
) {
    for (const [areaStep, area] of Object.entries(areaSteps) as [
        GuideStep,
        FarmArea,
    ][])
        if (step !== areaStep && isStepReached(step, areaStep))
            clearArea(writer, world, area);
}

/** The guide's step on `world`. */
export const readGuideStep = (world: World) =>
    world.get(GuideTrait)?.step ?? GuideStep.PullAxe;

/** Whether `world`'s road to the village opened within its moment,
 *  while its villagers cheer and its card shows: its seconds, held until
 *  the last villager it called has cheered in the crowd, up to its cap. */
export function isCelebrating(world: World) {
    const guide = world.get(GuideTrait);
    const at = guide?.cheerStartsAtSeconds ?? null;
    if (at === null || readSecondsUntil(world, at) > 0) return false;
    const since = readSecondsSince(world, at);
    if (since >= villageCheer.waitSeconds) return false;
    const gathered = guide?.gatheredAtSeconds ?? null;
    return (
        gathered === null ||
        since < villageCheer.momentSeconds ||
        readSecondsSince(world, gathered) < villageCheer.cheerSeconds
    );
}

/** Whether `world`'s road to the village stands open, its cheer begun or
 *  a save having brought it back open, so the farm's sign stands. */
export function isVillageOpened(world: World) {
    const guide = world.get(GuideTrait);
    const at =
        guide?.cheerTo === FarmMap.Village ? guide.cheerStartsAtSeconds : null;
    return (
        !!world.get(FarmMapTrait)?.opened.includes(FarmMap.Village) &&
        (at === null || readSecondsUntil(world, at) === 0)
    );
}

/** What a goal reads: the world, and the player's character and their
 *  wallet's coins, written in place each step. */
export interface GoalRead {
    world: World;
    character: Entity;
    coins: number;
}

//  A lesson whose id every save keeps can end a step, so a harbour
//  veteran who loaded a ship is never asked for a "first" one again. At
//  that step the lesson is the step's own goal, never a side one, so the
//  lessons' rule lets it take the plate there.
/** The lesson each step ends on, where one does. */
export const stepLessons: Partial<Record<GuideStep, GuideMoment>> = {
    [GuideStep.LoadShip]: GuideMoment.Ship,
};

/** Whether the lesson `step` ends on is done. */
function isStepLessonDone(world: World, step: GuideStep) {
    const lesson = stepLessons[step];
    return !!lesson && !!world.get(MomentsTrait)?.done.includes(lesson);
}

//  The step's read, made once and written in place after, so a step makes
//  no object.
let goalRead: GoalRead | null = null;

//  The wallet is the controlling player's, read off the trait rather
//  than through findWalletHolder, whose reverse lookup makes an array.
/** The coins `character`'s player holds. */
const readCoins = (character: Entity) =>
    character.get(ControlledTrait)?.controller?.get(WalletTrait)?.coins ?? 0;

//  A road names its map before the scene stands, and a save read between
//  keeps the player on the map they left, so the walk waits for the scene.
/** Whether the player stands on the harbour, or on the mine past it. */
function isHarbourReached(world: World) {
    const at = world.get(FarmMapTrait);
    return (
        !!at &&
        at.requested === null &&
        (at.map === FarmMap.Harbour || at.map === FarmMap.Mine)
    );
}

/** Whether the player stands on the mine, its scene up. */
function isMineReached(world: World) {
    const at = world.get(FarmMapTrait);
    return !!at && at.requested === null && at.map === FarmMap.Mine;
}

const plots = createQuery(PlotTrait);
const hayknots = createQuery(HayknotTrait);
const homes = createQuery(ResidenceTrait);

/** Whether a villager has moved into a home on `world`: on the farm,
 *  Hazel into the cottage. */
export const isMovedIn = (world: World) =>
    !!findEntity(world, homes, (home) => !!home.get(ResidenceTrait)?.occupied);
const villageHouses = createQuery(HouseRepairTrait);

//  Animal Crossing brings its first neighbours in one after another, each
//  house a goal; the guide leads through the village's houses in the
//  order their jobs feed the village: the fields, the woodlot, then the
//  bakery and the cart that the next layers set to work.
/** The house each repair step repairs, in the guide's order. */
export const houseSteps = {
    [GuideStep.RepairFarmhand]: VillageHouse.Farmhand,
    [GuideStep.RepairWoodcutter]: VillageHouse.Woodcutter,
    [GuideStep.RepairBaker]: VillageHouse.Baker,
    [GuideStep.RepairCartDriver]: VillageHouse.CartDriver,
} as const;

/** A step that repairs a village house. */
export type HouseStep = keyof typeof houseSteps;

/** Whether `step` repairs a village house. */
export const isHouseStep = (step: GuideStep): step is HouseStep =>
    step in houseSteps;

/** The hill house each harbour repair step repairs, in the guide's
 *  order: the stall's keeper, the quay's hand, then the carter. */
export const hillHouseSteps = {
    [GuideStep.RepairStallkeeper]: HillHouse.Stallkeeper,
    [GuideStep.RepairQuayHand]: HillHouse.QuayHand,
    [GuideStep.RepairCarter]: HillHouse.Carter,
} as const;

/** A step that repairs a hill house. */
export type HillHouseStep = keyof typeof hillHouseSteps;

/** Whether `step` repairs a hill house. */
export const isHillHouseStep = (step: GuideStep): step is HillHouseStep =>
    step in hillHouseSteps;

/** The hill house each harbour hire step hires the villager of. */
export const hillHireSteps = {
    [GuideStep.HireStallkeeper]: HillHouse.Stallkeeper,
    [GuideStep.HireQuayHand]: HillHouse.QuayHand,
} as const;

/** A step that hires a hill house's villager. */
type HillHireStep = keyof typeof hillHireSteps;

/** The job each harbour hire step gives: Isla's house has none, since
 *  the mine's chapter hires her. */
const hillHireJobs = {
    [GuideStep.HireStallkeeper]: VillagerJob.Stall,
    [GuideStep.HireQuayHand]: VillagerJob.Quay,
} as const satisfies Record<HillHireStep, VillagerJob>;

/** The map each greeting step walks the player to the greeter of. */
export const greetingSteps = {
    [GuideStep.MeetElder]: FarmMap.Village,
    [GuideStep.MeetHarbour]: FarmMap.Harbour,
} as const satisfies Partial<Record<GuideStep, GreeterMap>>;

/** A step that walks the player to a map's greeter. */
export type GreetingStep = keyof typeof greetingSteps;

/** Whether `step` walks the player to a map's greeter. */
export const isGreetingStep = (step: GuideStep): step is GreetingStep =>
    step in greetingSteps;

/** Whether the greeter of the guide's step is saying their line now:
 *  from the player reaching them until the guide moves on. */
export function isGreeting(world: World) {
    const guide = world.get(GuideTrait);
    return (
        !!guide &&
        isGreetingStep(guide.step) &&
        guide.greetingStartsAtSeconds !== null
    );
}

/** The greeter the guide's greeting `step` walks the player to, where
 *  their map stands. */
const findStepGreeter = (world: World, step: GreetingStep) =>
    findGreeter(world, greetingSteps[step]);

/** The village's `house`, where its map stands. */
export const findVillageHouse = (world: World, house: VillageHouse) =>
    findEntity(
        world,
        villageHouses,
        (home) => home.get(HouseRepairTrait)?.house === house,
    );

/** Whether `house` stands repaired on the map that stands. */
//  Read from the kept land too, so a load on another map meets a house
//  already whole.
export const isRepaired = (world: World, house: VillageHouse) =>
    readHouseStageAnywhere(world, house) >= houseRules[house].buildStages;
const hands = createQuery(VillagerJobTrait);
const stalls = createQuery(StallTrait);
const boards = createQuery(RequestBoardTrait);
const pieces = createQuery(DebrisTrait);

/** The home plot, the one the farming lesson digs. */
export const findHomePlot = (world: World) =>
    findEntity(
        world,
        plots,
        (plot) => PlotMachine.read(plot).context.name === "home",
    );

/** The workshop named `name`'s state, or undefined where none stands. */
function readWorkshopState(world: World, name: string) {
    const workshop = findWorkshop(world, name);
    return workshop ? WorkshopMachine.read(workshop).value : undefined;
}

const cropItems = Object.values(farmCrops).map(({ item }) => item);

const patchesQuery = createQuery(PatchTrait, Not(LeftMapTrait));
const gatherables = createQuery(GatherableTrait);

/** The cheapest locked plot on the map the player stands on, the one the
 *  guide asks for next, or none. */
export function findNextPatch(world: World) {
    let next: Entity | undefined;
    let nextPrice = Infinity;
    for (const patch of world.query(patchesQuery)) {
        const record = patch.get(PatchTrait);
        if (!record || record.open || record.price >= nextPrice) continue;
        next = patch;
        nextPrice = record.price;
    }
    return next;
}

/** The home plot's state, or undefined where none stands. */
function readHomePlotState(world: World) {
    const plot = findHomePlot(world);
    return plot && PlotMachine.read(plot).value;
}

/** Whether the home plot's crop has taken a watering since it was sown. */
function isHomePlotWatered(world: World) {
    const plot = findHomePlot(world);
    return (plot?.get(WateredTrait)?.state ?? null) !== null;
}

/** Whether `character`'s bag holds any crop's harvest. */
function isHoldingHarvest(character: Entity) {
    for (const item of cropItems)
        if (countItem(character, item) > 0) return true;
    return false;
}

/** Whether each step's goal is done now. A goal reads what stands, not
 *  what happened, so a save from before the guide finds its place. */
const goals: Record<GuideStep, (read: GoalRead) => boolean> = {
    [GuideStep.PullAxe]: ({ world }) => !!world.get(AxePulledTrait)?.isPulled,
    [GuideStep.FellOaks]: ({ world }) =>
        readFelledOaks(world) >= gladeOaksToFell,
    [GuideStep.CraftWeapon]: ({ world }) => isSwordCrafted(world),
    [GuideStep.TrainPost]: ({ world }) =>
        !combatSwitches.trainingPost || isPostTrained(world),
    [GuideStep.DodgeDummy]: ({ world }) =>
        !combatSwitches.trainingPost || isDummyTrained(world),
    //  Any map but the glade, its scene claimed, so a farm from before
    //  the glade passes the glade's goals on its first step.
    [GuideStep.TravelFarm]: ({ world }) =>
        !isOnGlade(world) && world.get(FarmMapTrait)?.requested === null,
    [GuideStep.ClearLane]: ({ world }) => isAreaCleared(world, FarmArea.Lane),
    [GuideStep.ClearYard]: ({ world }) => isAreaCleared(world, FarmArea.Yard),
    [GuideStep.TakeHoe]: ({ world }) => isHoeTaken(world),
    [GuideStep.Till]: (read) =>
        isHoeKept(read.world) || readHomePlotState(read.world) !== "fallow",
    [GuideStep.Sow]: ({ world }) => {
        const state = readHomePlotState(world);
        return state !== undefined && state !== "tilled" && state !== "fallow";
    },
    //  A crop that grew on unwatered, or a cut, passes the watering: the
    //  lesson never sends a player back.
    [GuideStep.Water]: (read) =>
        isHoeKept(read.world) ||
        isHomePlotWatered(read.world) ||
        goals[GuideStep.Grow](read),
    //  A farmer who kept the hoe still waits on a growing crop.
    [GuideStep.Grow]: (read) =>
        readHomePlotState(read.world) === "ripe" ||
        goals[GuideStep.Harvest](read),
    [GuideStep.Harvest]: ({ world, character }) =>
        readHomePlotState(world) === "stubble" || isHoldingHarvest(character),
    [GuideStep.ClearStall]: ({ world }) => isAreaCleared(world, FarmArea.Stall),
    [GuideStep.Sell]: ({ coins }) => coins > 0,
    //  Both, as its words say and the mill takes.
    [GuideStep.Gather]: ({ character }) =>
        countItem(character, FarmItem.Wood) > 0 &&
        countItem(character, FarmItem.Stone) > 0,
    [GuideStep.ClearMeadow]: ({ world }) =>
        isAreaCleared(world, FarmArea.Meadow),
    [GuideStep.BuildMill]: ({ world }) => isWorkshopBuilt(world, mill.name),
    //  The flour and the bread pass as they come into the bag, not while
    //  they wait at the door. A lasting step after them, such as Hazel's
    //  hire, passes them for a batch she carries off.
    [GuideStep.Grind]: ({ character }) =>
        countItem(character, FarmItem.Flour) > 0,
    [GuideStep.BuildBakery]: ({ world }) => isWorkshopBuilt(world, bakery.name),
    [GuideStep.FillRequests]: ({ world }) => isMovedIn(world),
    [GuideStep.Bake]: ({ character }) =>
        countItem(character, FarmItem.Bread) > 0,
    [GuideStep.Hire]: ({ world }) => isFarmHandHired(world),
    [GuideStep.Travel]: ({ world }) =>
        world.get(FarmMapTrait)?.map === FarmMap.Village,
    [GuideStep.MeetElder]: ({ world }) =>
        isGreetingHeard(world) || isAnyHouseRepaired(world),
    [GuideStep.RepairFarmhand]: ({ world }) =>
        isRepaired(world, VillageHouse.Farmhand),
    [GuideStep.HireFarmhand]: ({ world }) =>
        isVillageJobHeld(world, VillagerJob.Fields),
    [GuideStep.RepairWoodcutter]: ({ world }) =>
        isRepaired(world, VillageHouse.Woodcutter),
    [GuideStep.HireWoodcutter]: ({ world }) =>
        isVillageJobHeld(world, VillagerJob.Woodlot),
    [GuideStep.BuildVillageBakery]: ({ world }) =>
        readVillageBakeryStage(world) >= (villageBakery.buildStages ?? 1),
    [GuideStep.RepairBaker]: ({ world }) =>
        isRepaired(world, VillageHouse.Baker),
    [GuideStep.HireBaker]: ({ world }) => isBakeryStaffed(world),
    [GuideStep.RepairCartDriver]: ({ world }) =>
        isRepaired(world, VillageHouse.CartDriver),
    //  A delivery proves Tobin was hired, so a job ended since leaves
    //  the hire met.
    [GuideStep.HireCartDriver]: ({ world }) =>
        !!world.get(CartTrait)?.isHired || isFirstCartRunComplete(world),
    [GuideStep.CartRun]: ({ world }) => isFirstCartRunComplete(world),
    [GuideStep.FillOrder]: ({ world }) => isMapOpen(world, FarmMap.Harbour),
    [GuideStep.TravelHarbour]: ({ world }) => isHarbourReached(world),
    [GuideStep.MeetHarbour]: ({ world }) =>
        isGreetingHeard(world) || readQuayStage(world) > 0,
    [GuideStep.BuildQuay]: ({ world }) =>
        readQuayStage(world) >= quayRules.buildStages,
    [GuideStep.LoadShip]: ({ world }) =>
        isStepLessonDone(world, GuideStep.LoadShip),
    [GuideStep.OpenHill]: ({ world }) =>
        readHillStage(world) >= hillRules.buildStages,
    [GuideStep.RepairStallkeeper]: ({ world }) =>
        isHillHouseWhole(world, HillHouse.Stallkeeper),
    [GuideStep.HireStallkeeper]: ({ world }) =>
        isJobHeld(world, hillHireJobs[GuideStep.HireStallkeeper]),
    [GuideStep.RepairQuayHand]: ({ world }) =>
        isHillHouseWhole(world, HillHouse.QuayHand),
    [GuideStep.HireQuayHand]: ({ world }) =>
        isJobHeld(world, hillHireJobs[GuideStep.HireQuayHand]),
    //  Her house counts once she lives in it: the mine's chapter hires
    //  her.
    [GuideStep.RepairCarter]: ({ world }) =>
        isHillHouseWhole(world, HillHouse.Carter) &&
        isHillHouseLivedIn(world, HillHouse.Carter),
    [GuideStep.BuildCraftStreet]: ({ world }) =>
        readCraftStreetStage(world) >= craftStreetRules.buildStages,
    [GuideStep.ShipOnItsOwn]: ({ world }) => isMapOpen(world, FarmMap.Mine),
    [GuideStep.TravelMine]: ({ world }) => isMineReached(world),
    [GuideStep.MineCopper]: ({ world }) => isMineCopperMet(world),
    [GuideStep.MineWorkings]: ({ world }) => isWorkingsMined(world),
    [GuideStep.ForgeTool]: ({ world }) => isAnyForged(world),
    [GuideStep.CrossDrift]: ({ world }) => isDriftCrossed(world),
    [GuideStep.HireMiner]: ({ world }) => isMinerHired(world),
    [GuideStep.CutVein]: ({ world }) => isVeinCut(world),
    [GuideStep.BestOrder]: () => false,
    [GuideStep.Done]: () => false,
};

/** Whether `house`'s repair stands finished, on any map. */
const isHillHouseWhole = (world: World, house: HillHouse) =>
    readHillHouseStage(world, house) >= hillHouseRules[house].buildStages;

//  A goal whose mark stays, such as a building standing, also closes each
//  goal before it, so a save from before the guide that built the mill
//  starts past the first harvest. A goal whose mark goes, such as wood
//  held, closes only itself, so a player who clears land before the
//  first sale is still shown the plot. The walk to the harbour and the
//  harbour's steps close only themselves too: the order before them
//  closes what leads there, and a harbour opened by its address leaves
//  the farm's goals standing. The road to the mine, once open, closes the
//  harbour's chapter as the order closes the village's, so a road Corin
//  opened through the time away, before a lesson the guide waits on,
//  leads up the road.
/** The goals whose mark stays once done. */
const lastingSteps = new Set([
    GuideStep.TravelFarm,
    GuideStep.Sell,
    GuideStep.BuildMill,
    GuideStep.BuildBakery,
    GuideStep.FillRequests,
    GuideStep.Hire,
    GuideStep.Travel,
    GuideStep.FillOrder,
    GuideStep.ShipOnItsOwn,
]);

//  Coins held close every goal before the first sale, and an area's goal
//  they closed would send the player on past enemies that still hold it.
/** Whether `step`'s own goal holds on `read`, lasting ones after it
 *  aside. */
export const isStepGoalMet = (step: GuideStep, read: GoalRead) =>
    goals[step](read);

/** Whether `step` is done: its own goal, or a lasting one after it. An
 *  area's is done by its clear alone. */
function isStepDone(step: GuideStep, read: GoalRead) {
    if (goals[step](read)) return true;
    if (isAreaStep(step)) return false;
    for (
        let index = guideSteps.indexOf(step) + 1;
        index < guideSteps.length;
        index += 1
    ) {
        const later = guideSteps[index];
        if (later && lastingSteps.has(later) && goals[later](read)) return true;
    }
    return false;
}

const controlled = createQuery(ControlledTrait);

/** Whether a player controls `entity` now: an NPC holds the trait with
 *  no controller. */
const isPlayers = (entity: Entity) => !!entity.get(ControlledTrait)?.controller;

/** The player's character: the game is played alone, so the first one a
 *  player controls. */
export const findPlayersCharacter = (world: World) =>
    findEntity(world, controlled, isPlayers);

/** The stages `house`'s repair stands raised by: the house's own where
 *  its map stands, else the village's kept land's. */
export function readHouseStageAnywhere(world: World, house: VillageHouse) {
    const home = findVillageHouse(world, house);
    if (home) return readHouseStage(home);
    const [x, , z] = houseRules[house].position;
    const place = readPlaceKey(x, z);
    return (
        readKeptMap(world, FarmMap.Village)?.houses.find(
            ({ at }) => at === place,
        )?.stage ?? 0
    );
}

/** The place the village bakery's site keeps in the village's land. */
const villageBakeryPlace = readPlaceKey(
    villagePlaces.bakery[0],
    villagePlaces.bakery[2],
);

/** The stages the village bakery's site stands raised by: its own where
 *  the village stands, else the village's kept land's. */
export function readVillageBakeryStage(world: World) {
    const site = findWorkshop(world, villageBakery.name);
    if (site) return site.get(BuildStageTrait)?.stage ?? 0;
    return (
        readKeptMap(world, FarmMap.Village)?.workshops.find(
            ({ at }) => at === villageBakeryPlace,
        )?.stage ?? 0
    );
}

/** A step's site, raised in stages: its cost and stages, the stage it
 *  stands at on any map, and its entity where its map stands. */
interface SiteBuild extends MissingCostOptions {
    place: Entity | undefined;
}

/** The mouth a room step of the mine opens, while it stands boarded, or
 *  none once open, for another step, or while its room is not built. */
export function readMouthBuild(
    world: World,
    step: GuideStep,
): SiteBuild | undefined {
    if (!isMineRoomStep(step)) return undefined;
    const door = roomDoors[mineRoomSteps[step]];
    const build = mouthRules[door];
    if (!build || isMouthOpen(world, door)) return undefined;
    return {
        place: findMouth(world, door),
        build,
        stage: readMouthStage(world, door),
    };
}

/** Whether `step` is a mine room's whose boarded mouth's next stage
 *  waits on what the player saves for, when a lesson may take its
 *  marker. */
export function isSavingForMouth(world: World, step: GuideStep) {
    const mouth = readMouthBuild(world, step);
    const character = findPlayersCharacter(world);
    if (!mouth || !character) return false;
    const coins = readCoins(character);
    return !!findMissingCost(readNextStage(mouth), {
        world,
        character,
        coins,
    });
}

/** A staged build's next stage alone, as a one-stage build: a mouth's
 *  press pays one board, so the guide asks for that board's cost. */
const readNextStage = ({ build, stage }: MissingCostOptions) => ({
    build: { cost: readStageCost(build, stage), buildStages: 1 },
    stage: 0,
});

/** The site `step` raises on the harbour, or none for a step that
 *  raises none. */
export function readHarbourBuild(
    world: World,
    step: GuideStep,
): SiteBuild | undefined {
    if (isHillHouseStep(step)) {
        const house = hillHouseSteps[step];
        return {
            place: findHillHouse(world, house),
            build: hillHouseRules[house],
            stage: readHillHouseStage(world, house),
        };
    }
    switch (step) {
        case GuideStep.BuildQuay:
            return {
                place: findQuay(world),
                build: quayRules,
                stage: readQuayStage(world),
            };
        case GuideStep.OpenHill:
            return {
                place: findHillSite(world),
                build: hillRules,
                stage: readHillStage(world),
            };
        case GuideStep.BuildCraftStreet:
            return {
                place: findCraftStreet(world),
                build: craftStreetRules,
                stage: readCraftStreetStage(world),
            };
        default:
            return undefined;
    }
}

/** The village site `step` raises, a house's repair or the bakery, read
 *  from its kept land off the village, or none for a step that raises
 *  none. */
function readVillageBuild(world: World, step: GuideStep) {
    if (isHouseStep(step)) {
        const house = houseSteps[step];
        return {
            place: findVillageHouse(world, house),
            build: houseRules[house],
            stage: readHouseStageAnywhere(world, house),
        };
    }
    return step === GuideStep.BuildVillageBakery
        ? {
              place: findWorkshop(world, villageBakery.name),
              build: villageBakery,
              stage: readVillageBakeryStage(world),
          }
        : undefined;
}

//  The village may hold too little wood or stone for a site's stages,
//  so a village site short of either leads to a source on the map, or
//  down the road to the farm's stand, in one trip as a harbour site does.
/** Where a village site's next stage short of wood or stone leads, or
 *  none while it lacks neither. */
function findVillageMaterialWaypoint(
    world: World,
    character: Entity,
    step: GuideStep,
): GuideWaypoint | undefined {
    const site = readVillageBuild(world, step);
    if (!site || site.stage >= (site.build.buildStages ?? 1)) return undefined;
    const need = findMissingCost(site, {
        world,
        character,
        coins: readCoins(character),
    });
    if (need !== FarmItem.Wood && need !== FarmItem.Stone) return undefined;
    const map = world.get(FarmMapTrait)?.map;
    //  Off the village a short stage's coins lead to the stall first while
    //  the bag holds a sale, as the road's price does.
    if (
        map !== FarmMap.Village &&
        readCoins(character) < readStageCost(site.build, site.stage).coins &&
        findSale(world, character)
    )
        return undefined;
    const isOnFarm = map === FarmMap.Farm;
    return findBuildWaypoint(world, character, {
        ...site,
        materialsFrom: isOnFarm ? undefined : FarmMap.Farm,
    });
}

/** The coins the next stage of a staged build raised by `stage` pays, or
 *  none once it stands finished. */
const readNextStageCoins = ({ build, stage }: MissingCostOptions) =>
    stage < (build.buildStages ?? 1)
        ? readStageCost(build, stage).coins
        : undefined;

/** The coins the next press of a goal off the farm pays: its house's, the
 *  village bakery's or a harbour site's next stage's coins, or the
 *  woodlot's price, read where its map stands from what stands and from
 *  another map from its kept land, or none for a goal with no price. */
export function readStepPrice(world: World, step: GuideStep) {
    if (step === GuideStep.ForgeTool) {
        const tool = findCheapestForging(world);
        return tool ? forgeOffers[tool].coins : undefined;
    }
    const site = readHarbourBuild(world, step) ?? readMouthBuild(world, step);
    if (site) return readNextStageCoins(site);
    if (step === GuideStep.HireWoodcutter) return readWoodlotPrice(world);
    if (step === GuideStep.BuildVillageBakery) {
        const stage = readVillageBakeryStage(world);
        return stage < (villageBakery.buildStages ?? 1)
            ? readStageCost(villageBakery, stage).coins
            : undefined;
    }
    if (!isHouseStep(step)) return undefined;
    const house = houseSteps[step];
    const rules = houseRules[house];
    const stage = readHouseStageAnywhere(world, house);
    return stage < rules.buildStages
        ? readStageCost(rules, stage).coins
        : undefined;
}

/** Whether any village house stands whole, on the village or in its kept
 *  land: the elder's line asks for what such a player has begun. */
const isAnyHouseRepaired = (world: World) =>
    Object.values(VillageHouse).some(
        (house) =>
            readHouseStageAnywhere(world, house) >=
            houseRules[house].buildStages,
    );

/** The chain's steps a pressed Route step spans, `from` through `end`. */
export interface StepSpan {
    from: GuideStep;
    end: GuideStep;
}

//  A pressed step's read, made once and written in place after, as the
//  chain's own is.
let spanRead: GoalRead | null = null;

/** Whether `step` stands done for a pressed Route step. A goal whose
 *  mark stays, such as a building standing, reads its own mark alone, so
 *  the chain moved past it, as Hazel's move-in moves it past an unbuilt
 *  mill, never counts it built. Any other counts done behind both the
 *  chain's own step and the one it shows, outside the mine's chapter,
 *  whose steps are met in any order, or once its goal is met now. */
function isSpanStepDone(step: GuideStep, read: GoalRead) {
    if (lastingSteps.has(step)) return goals[step](read);
    const at = guideSteps.indexOf(step);
    const isBehind =
        !isMineChapterStep(step) &&
        at < guideSteps.indexOf(readGuideStep(read.world)) &&
        at < guideSteps.indexOf(readShownGuideStep(read.world));
    return isBehind || isStepDone(step, read);
}

/** The first of `span`'s steps not done, such as a house's repair before
 *  its villager's hire, or none once each is. Before the player's
 *  character stands, whose bag and coins the goals read, only the chain's
 *  own step counts one done. */
export function findSpanStep(
    world: World,
    { from, end }: StepSpan,
): GuideStep | undefined {
    const character = findPlayersCharacter(world);
    if (!character) return findSpanStepUnread(world, { from, end });
    spanRead ??= { world, character, coins: 0 };
    spanRead.world = world;
    spanRead.character = character;
    spanRead.coins = readCoins(character);
    const last = guideSteps.indexOf(end);
    for (let index = guideSteps.indexOf(from); index <= last; index += 1) {
        const step = guideSteps[index];
        if (step && !isSpanStepDone(step, spanRead)) return step;
    }
    return undefined;
}

/** The first of `span`'s steps the chain has not passed, the mine's
 *  chapter's each, or none once it passed each. */
function findSpanStepUnread(world: World, { from, end }: StepSpan) {
    const at = guideSteps.indexOf(readGuideStep(world));
    const last = guideSteps.indexOf(end);
    for (let index = guideSteps.indexOf(from); index <= last; index += 1) {
        const step = guideSteps[index];
        if (step && (index >= at || isMineChapterStep(step))) return step;
    }
    return undefined;
}

/** The span of the Route step the player pressed, while it leads: none
 *  while none is pressed, or while the plate marks it done. */
export function readTrackedSpan(world: World): StepSpan | undefined {
    const tracked = world.get(TrackedStepTrait);
    if (!tracked?.from || !tracked.end || tracked.doneAtSeconds !== null)
        return undefined;
    return { from: tracked.from, end: tracked.end };
}

/** The step a press on `span`'s Route step leads to: its first step not
 *  done, or the step that one waits on, such as Elsie's hire before the
 *  order; or the chain's own goal while that step stands past a reveal the
 *  chain has not reached, such as the mill's site before its ghost shows,
 *  or on a map whose road is shut. None once each of its steps is done. */
export function findSpanLead(world: World, span: StepSpan) {
    const first = findSpanStep(world, span);
    if (!first) return undefined;
    const step = readReadyStep(world, first);
    const map = readStepMap(step);
    const isMapShut =
        map !== world.get(FarmMapTrait)?.map && !isMapOpen(world, map);
    return isPastHiddenReveal(world, step) || isMapShut
        ? readShownGuideStep(world)
        : step;
}

/** The step the guide leads to now: the pressed Route step's lead, or the
 *  chain's own goal while none is pressed or the plate marks it done. */
export function readLedStep(world: World): GuideStep {
    const span = readTrackedSpan(world);
    return (span && findSpanLead(world, span)) ?? readShownGuideStep(world);
}

/** Whether the plate marks the pressed Route step done now, before the
 *  chain's goal takes the marker back. */
export const isTrackedStepDone = (world: World) =>
    (world.get(TrackedStepTrait)?.doneAtSeconds ?? null) !== null;

/** Whether a pressed Route step holds the one marker from a moment, as
 *  the player's own ask, as a tracked good does: while it leads, and
 *  while the plate marks it done, when no marker shows. */
export const isStepHoldingMarker = (world: World) =>
    isTrackedStepDone(world) || !!readTrackedSpan(world);

/** Moves the guide past each goal the farm has done, one a step. */
export function advanceGuide(step: AuthoritativeStep) {
    const world = step.world;
    const current = readGuideStep(world);
    //  The game is played alone, so the first character a player controls.
    const character = findEntity(world, controlled, isPlayers);
    if (!character) return;
    //  The steps below pass in this same step, before the plate draws.
    if (!world.get(GuideTrait)?.isLandRead)
        setTrait(step, world, GuideTrait, { isLandRead: true });
    if (current === GuideStep.Done) return;
    if (current === GuideStep.BestOrder) {
        holdBestOrder(step, character);
        return;
    }
    const coins = readCoins(character);
    goalRead ??= { world, character, coins };
    goalRead.world = world;
    goalRead.character = character;
    goalRead.coins = coins;
    const isDone = isStepDone(current, goalRead);
    if (
        !isDone &&
        isGreetingStep(current) &&
        startGreeting(step, current, character)
    )
        return;
    if (endLeadFromGreeting(step, current, character)) return;
    if (!isDone) return;
    //  A load whose land meets many steps at once, such as a save the
    //  land step led back to the village's first repair, passes them all
    //  in this step, so the plate never shows one already met.
    let passed: GuideStep = current;
    let next = guideSteps[guideSteps.indexOf(passed) + 1];
    while (next) {
        const isLineHeard = isGreetingStep(passed) && isGreetingHeard(world);
        setTrait(step, world, GuideTrait, {
            step: next,
            greetingStartsAtSeconds: null,
            //  The line asked for what comes next, so that goal shows
            //  first; a walk a repaired house closed said no line.
            leadStartsAtSeconds: isLineHeard ? readGameSeconds(step) : null,
        });
        //  The goal a heard line asked for leads first, so it waits.
        if (isLineHeard || !isStepDone(next, goalRead)) return;
        passed = next;
        next = guideSteps[guideSteps.indexOf(passed) + 1];
    }
}

//  Stardew Valley's and Animal Crossing's openings walk the player to the
//  first thing their greeter names before any side lesson speaks, so the
//  goal the line asked for holds the marker until the player reaches it.
/** Ends the lead from a greeting as the player first stands at the
 *  goal's place, its press going to it: true where it ends now. */
function endLeadFromGreeting(
    step: AuthoritativeStep,
    current: GuideStep,
    character: Entity,
) {
    const { world } = step;
    if (!isLeadingFromGreeting(world)) return false;
    const place = findGoalPlace(world, character, current);
    if (!place || !isPressedNow(world, place)) return false;
    setTrait(step, world, GuideTrait, { leadStartsAtSeconds: null });
    return true;
}

/** Whether the guide still leads to what a greeter's line asked for, as
 *  a goal a press away does. */
export const isLeadingFromGreeting = (world: World) =>
    (world.get(GuideTrait)?.leadStartsAtSeconds ?? null) !== null;

/** Whether the goal a greeter's line asked for is in its first seconds,
 *  when it keeps the marker even from tonight's bed. */
export function isLeadShowing(world: World) {
    const at = world.get(GuideTrait)?.leadStartsAtSeconds ?? null;
    return at !== null && readSecondsSince(world, at) < greetingLeadSeconds;
}

/** Starts the line of `greetingStep`'s greeter as `character` comes within
 *  reach of them, once: true where it starts now. */
function startGreeting(
    step: AuthoritativeStep,
    greetingStep: GreetingStep,
    character: Entity,
) {
    const { world } = step;
    if (world.get(GuideTrait)?.greetingStartsAtSeconds !== null) return false;
    const at = findStepGreeter(world, greetingStep)?.get(
        TransformTrait,
    )?.position;
    const from = character.get(TransformTrait)?.position;
    if (!at || !from || at.distanceTo(from) > greetingRadius) return false;
    setTrait(step, world, GuideTrait, {
        greetingStartsAtSeconds: readGameSeconds(step),
    });
    return true;
}

/** What the guide shows the farm once it reaches a step, beside its
 *  marker: each a change in the world, not a message. */
export enum GuideReveal {
    /** The board's cards and its prompt. */
    Board = "board",
    /** The mill's ghost over its site, with its cost. */
    MillGhost = "mill-ghost",
    /** The bakery's ghost over its site, with its cost. */
    BakeryGhost = "bakery-ghost",
}

/** The step each reveal shows from: the board after the first sale, the
 *  mill's ghost once the player has held wood and stone and the meadow is
 *  cleared, and the bakery's once flour exists. */
const revealSteps: Record<GuideReveal, GuideStep> = {
    [GuideReveal.Board]: GuideStep.Gather,
    [GuideReveal.MillGhost]: GuideStep.BuildMill,
    [GuideReveal.BakeryGhost]: GuideStep.BuildBakery,
};

/** The steps a reveal shows from, in no order. */
const revealStepList: readonly GuideStep[] = Object.values(revealSteps);

/** Whether `step` stands at or past a reveal the chain has not reached,
 *  so what it marks shows no ghost and takes no press yet. */
function isPastHiddenReveal(world: World, step: GuideStep) {
    const chain = guideSteps.indexOf(readGuideStep(world));
    const at = guideSteps.indexOf(step);
    return revealStepList.some((reveal) => {
        const shownAt = guideSteps.indexOf(reveal);
        return chain < shownAt && shownAt <= at;
    });
}

/** Whether `world`'s guide has shown `reveal`. */
export const isRevealed = (world: World, reveal: GuideReveal) =>
    isStepReached(readGuideStep(world), revealSteps[reveal]);

/** What a goal can lack before its place takes a press: an item for
 *  the bag, or the coins. */
export type GuideNeed = FarmItem | typeof coinsNeed;

/** The coins as a goal's need. */
export const coinsNeed = "coins";

/** Where the guide points now: the entity, and what the player lacks that
 *  it gives, or no need where it is the goal's own place. A resting
 *  waypoint is a place that holds nothing to do yet, such as a board whose
 *  slots all wait for their next request, which the marker shows still
 *  and faint. */
export interface GuideWaypoint {
    entity: Entity;
    need?: GuideNeed;
    isResting?: boolean;
    /** A tracked good's source that gives only later, such as a fed barn
     *  before dawn, which takes no press now: no marker and no dog
     *  lead to it, and the plate says what it waits on. */
    isWaiting?: boolean;
    /** The pastry of Elsie's that a waiting lead fetches an input for,
     *  so the guide can try the pastry's other inputs first. */
    pastry?: FarmItem;
}

/** What a site still takes: each stage's share from `stage` on. */
export function readCostLeft(
    recipe: Pick<WorkshopRecipe, "cost" | "buildStages">,
    stage: number,
) {
    let coins = 0;
    const items = new Map<string, number>();
    for (let next = stage; next < (recipe.buildStages ?? 1); next += 1) {
        const share = readStageCost(recipe, next);
        coins += share.coins;
        for (const [item, count] of Object.entries(share.items))
            items.set(item, (items.get(item) ?? 0) + count);
    }
    return { coins, items };
}

/** What `findMissingCost` takes: a staged build's cost and stages, and
 *  the stages it stands raised by. */
interface MissingCostOptions {
    build: Pick<WorkshopRecipe, "cost" | "buildStages">;
    stage: number;
}

/** The first of a staged build's cost left the player lacks, or none. */
function findMissingCost(
    { build, stage }: MissingCostOptions,
    { character, coins }: GoalRead,
): GuideNeed | undefined {
    const left = readCostLeft(build, stage);
    for (const [item, count] of left.items)
        if (isFarmItem(item) && countItem(character, item) < count) return item;
    return coins < left.coins ? coinsNeed : undefined;
}

/** The first of a staged build's next stage the player lacks, or none
 *  once it stands whole. */
const findMissingStageCost = (options: MissingCostOptions, read: GoalRead) =>
    options.stage < (options.build.buildStages ?? 1)
        ? findMissingCost(readNextStage(options), read)
        : undefined;

/** Whether the workshop named `name` has a batch going or done, which
 *  wants no more goods before its press. */
export function isWorkshopBusy(world: World, name: string) {
    const state = readWorkshopState(world, name);
    return state === "working" || state === "ready";
}

/** Whether the bag holds a batch's goods for `recipe`, whether or not the
 *  workshop stands or is free. */
const isHoldingBatchInputs = (character: Entity, recipe: WorkshopRecipe) =>
    countBatchUnits(character, pickWorkshopGood(character, recipe)) > 0;

/** Flour, where the mill grinds or the bag holds its wheat, or else the
 *  wheat the mill takes first: a press at an idle mill with no wheat
 *  starts nothing. */
function findFlourNeed(world: World, character: Entity): GuideNeed {
    return isWorkshopBusy(world, mill.name) ||
        isHoldingBatchInputs(character, mill)
        ? FarmItem.Flour
        : FarmItem.Wheat;
}

/** What the player lacks before `step`'s place takes a press, the first
 *  the guide fetches, or none. */
function findMissing(step: GuideStep, read: GoalRead): GuideNeed | undefined {
    const { world, character } = read;
    switch (step) {
        case GuideStep.BuildMill:
        case GuideStep.BuildBakery: {
            const recipe = step === GuideStep.BuildMill ? mill : bakery;
            const stage =
                findWorkshop(world, recipe.name)?.get(BuildStageTrait)?.stage ??
                0;
            return findMissingCost({ build: recipe, stage }, read);
        }
        //  A village press pays one stage, and the farm's road asks that
        //  stage's coins, so both maps ask the same and never send a
        //  wallet back and forth between them.
        case GuideStep.RepairFarmhand:
        case GuideStep.RepairWoodcutter:
        case GuideStep.RepairBaker:
        case GuideStep.RepairCartDriver: {
            const house = houseSteps[step];
            const stage = readHouseStage(findVillageHouse(world, house));
            return findMissingStageCost(
                { build: houseRules[house], stage },
                read,
            );
        }
        case GuideStep.BuildVillageBakery:
            return findMissingStageCost(
                { build: villageBakery, stage: readVillageBakeryStage(world) },
                read,
            );
        //  Alder's job waits on the woodlot, bought for its price.
        case GuideStep.HireWoodcutter: {
            const price = readWoodlotPrice(world);
            return price !== undefined && read.coins < price
                ? coinsNeed
                : undefined;
        }
        case GuideStep.Grind:
            return isWorkshopBusy(world, mill.name) ||
                isHoldingBatchInputs(character, mill)
                ? undefined
                : FarmItem.Wheat;
        case GuideStep.Bake:
            return isWorkshopBusy(world, bakery.name) ||
                isHoldingBatchInputs(character, bakery)
                ? undefined
                : findFlourNeed(world, character);
        //  The sword's wood, which the glade's oaks give.
        case GuideStep.CraftWeapon:
            return isSwordCrafted(world) ||
                countItem(character, FarmItem.Wood) >= swordWoodCost
                ? undefined
                : FarmItem.Wood;
        //  The order's puddings once it is offered: before, the step leads
        //  back to Elsie or the cart.
        case GuideStep.FillOrder:
            return isHarbourOrderOffered(world) &&
                readHarbourOrderShort(character) > 0
                ? FarmItem.BreadPudding
                : undefined;
        default:
            return undefined;
    }
}

/** The kind of the meadow's debris that gives each good. */
const debrisKinds = new Map<FarmItem, DebrisKind>([
    [FarmItem.Stone, DebrisKind.Rock],
    [FarmItem.Wood, DebrisKind.Stump],
]);

/** Whether `entity` gives `item` now: a rock or a stump standing in a
 *  patch, or a whole boulder or oak at the stand or the woodlot. */
function isSourceOf(entity: Entity, item: FarmItem) {
    const debris = entity.get(DebrisTrait);
    if (debris) return !debris.cleared && debris.kind === debrisKinds.get(item);
    //  By what it gives: a mine's seam is a boulder that gives copper ore.
    const gatherable = entity.get(GatherableTrait);
    return (
        !!gatherable &&
        GatherableMachine.read(entity).value === "whole" &&
        gatherable.item === item
    );
}

/** What the mine's step leads to: a whole seam. */
const mineGoods = [FarmItem.CopperOre] as const;

/** Whether `character`'s bag holds less copper ore than the cheapest tool
 *  not yet forged takes. */
function isShortOfForgeCopper(world: World, character: Entity) {
    const tool = findCheapestForging(world);
    return (
        !!tool &&
        countItem(character, FarmItem.CopperOre) < forgeOffers[tool].copperOre
    );
}

/** The rock, stump, boulder, oak or seam nearest `character` that gives
 *  one of `items`: inside the mine, one in the room the player stands
 *  in, since the inside stands every room's nodes and the rock between
 *  them parts each room from the others. */
function findNearestSource(
    world: World,
    character: Entity,
    items: readonly FarmItem[],
) {
    const from = character.get(TransformTrait)?.position;
    const room = findEntityRoom(world, character);
    let nearest: Entity | undefined;
    let nearestDistance = Infinity;
    const weigh = (entity: Entity) => {
        const at = entity.get(TransformTrait)?.position;
        if (!from || !at) return;
        if (!items.some((item) => isSourceOf(entity, item))) return;
        if (room && findEntityRoom(world, entity) !== room) return;
        const distance = at.distanceToSquared(from);
        if (distance >= nearestDistance) return;
        nearest = entity;
        nearestDistance = distance;
    };
    for (const entity of world.query(pieces)) weigh(entity);
    for (const entity of world.query(gatherables)) weigh(entity);
    return nearest;
}

const enemies = createQuery(EnemyTrait, TransformTrait);

/** `area`'s enemy still standing nearest the character, which the area's
 *  goal points at, and its last one once no other stands. */
function findNearestAreaEnemy(world: World, character: Entity, area: FarmArea) {
    const from = character.get(TransformTrait)?.position;
    let nearest: Entity | undefined;
    let nearestDistance = Infinity;
    let last: Entity | undefined;
    for (const entity of world.query(enemies)) {
        const at = entity.get(TransformTrait)?.position;
        if (!from || !at || entity.has(DownedTrait)) continue;
        const enemy = entity.get(EnemyTrait);
        if (enemy?.group !== area) continue;
        if (enemy.id === farmAreas[area].last) {
            last = entity;
            continue;
        }
        const distance = at.distanceToSquared(from);
        if (distance >= nearestDistance) continue;
        nearest = entity;
        nearestDistance = distance;
    }
    return nearest ?? last;
}

const stoneOrWood = [FarmItem.Stone, FarmItem.Wood];
const stoneGoods = [FarmItem.Stone] as const;

/** The goods the gathering goal still lacks: the one the bag holds none
 *  of, or either while it holds neither. */
function readGatherLack(character: Entity): readonly FarmItem[] {
    if (countItem(character, FarmItem.Wood) > 0) return stoneGoods;
    if (countItem(character, FarmItem.Stone) > 0) return oakGoods;
    return stoneOrWood;
}
/** What the glade's oaks give, which the felling goal leads to. */
const oakGoods = [FarmItem.Wood] as const;

const standingPlots = createQuery(PlotTrait, Not(LeftMapTrait));
const crates = createQuery(JobCrateTrait, Not(LeftMapTrait));

/** The plot on the map the player stands on nearest `character` that
 *  `isReady` takes, the player's own: a plot Hazel tends is hers. */
const findNearestPlot = (
    world: World,
    character: Entity,
    isReady: (plot: Entity) => boolean,
) =>
    findNearestOf(
        world,
        character,
        standingPlots,
        (plot) => isReady(plot) && !isTended(world, plot),
    );

/** What a plot's work is weighed by: the crop sought, or any harvest for
 *  null, and the world whose plots' signs say what each sows next. */
interface PlotWorkRead {
    crop: FarmCrop | null;
    world: World;
}

/** Each plot's work that gives a harvest, the soonest first: a crop to
 *  cut, one to water, soil to sow and ground to till. A plot growing a
 *  crop counts for that crop alone, and tilled soil or ground to till
 *  where its sign's next sowing plants it. */
const plotWork: readonly ((plot: Entity, read: PlotWorkRead) => boolean)[] = [
    (plot, { crop }) => plot.has(PlotMachine.is.ripe) && isGrowing(plot, crop),
    (plot, { crop }) => isThirsty(plot) && isGrowing(plot, crop),
    (plot, { crop, world }) =>
        plot.has(PlotMachine.is.tilled) && isSowingCrop(plot, { crop, world }),
    (plot, read) => isTillable(plot) && isSowingCrop(plot, read),
];

/** Whether `plot`'s sign sows `crop` next, or any for null. */
const isSowingCrop = (plot: Entity, { crop, world }: PlotWorkRead) =>
    crop === null || crop === readPlotCrop(world, plot);

/** Whether `plot`'s crop in the ground is `crop`, or any for null. */
const isGrowing = (plot: Entity, crop: FarmCrop | null) =>
    crop === null || PlotMachine.read(plot).context.crop === crop;

/** The nearest plot whose work gives `crop`, or any harvest for null, by
 *  `plotWork`'s order, where the map the player stands on takes it. */
function findPlotWork(world: World, character: Entity, crop: FarmCrop | null) {
    const map = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
    if (crop && !cropsOnMap[map].includes(crop)) return undefined;
    const read: PlotWorkRead = { crop, world };
    for (const isReady of plotWork) {
        const plot = findNearestPlot(world, character, (each) =>
            isReady(each, read),
        );
        if (plot) return plot;
    }
    return undefined;
}

//  Stardew Valley leaves a short player to find the coins, where Hay
//  Day's and Township's goal cards count the coins held against the
//  price and tap through to where the missing good is made; the guide
//  already points at a source, so a short price points at the nearest
//  thing that turns into coins now.
/** Where the coins come from now: the stall while the bag holds goods it
 *  buys, or the road to it from the village, a villager's crate while it holds goods, such as Hazel's
 *  loaves, then a plot by `plotWork`'s order. With none, it rests over
 *  the nearest of the player's plots still growing, where the next coins
 *  come from, or gives none. */
function findCoinWaypoint(
    world: World,
    character: Entity,
): GuideWaypoint | undefined {
    const source = findCoinSource(world, character);
    if (source) return { entity: source, need: coinsNeed };
    const growing = findNearestPlot(world, character, isPlanted);
    return growing && { entity: growing, need: coinsNeed, isResting: true };
}

/** The nearest thing that turns into coins now, as `findCoinWaypoint`
 *  orders them, or none. */
function findCoinSource(world: World, character: Entity) {
    if (findSale(world, character))
        return findEntity(world, stalls) ?? findRoad(world, FarmMap.Farm);
    const crate = findEntity(
        world,
        crates,
        (entity) => countCrateGoods(entity) > 0,
    );
    return crate ?? findPlotWork(world, character, null);
}

/** The crop each crop item comes from. */
const cropsByItem = new Map<GuideNeed, FarmCrop>(
    Object.values(FarmCrop).map((crop) => [farmCrops[crop].item, crop]),
);

//  Stardew Valley's chests and Hay Day's barn hold what was made until
//  the player takes it, and a press here takes a villager's crate whole.
/** The goods a villager's crate holding them is the first source of,
 *  ahead of the work that makes them. */
const crateLedGoods: ReadonlySet<GuideNeed> = new Set([FarmItem.Wheat]);

/** The villager's crate nearest `character` that holds `item`, or none. */
const findCrateHolding = (world: World, character: Entity, item: FarmItem) =>
    findNearestOf(
        world,
        character,
        crates,
        (crate) => (crate.get(JobCrateTrait)?.goods[item] ?? 0) > 0,
    );

/** Where `need` comes from now, nearest `character`: a villager's crate
 *  holding it for the goods `crateLedGoods` names, a rock or a boulder
 *  for stone, a stump or an oak for wood, a plot by `plotWork`'s order for
 *  a crop, the mill for flour and the bakery for bread, or none where no
 *  work gives it now. Coins come from `findCoinWaypoint`. */
function findSource(world: World, character: Entity, need: GuideNeed) {
    const crate =
        isFarmItem(need) &&
        crateLedGoods.has(need) &&
        findCrateHolding(world, character, need);
    if (crate) return crate;
    const crop = cropsByItem.get(need);
    if (crop) return findPlotWork(world, character, crop);
    switch (need) {
        case FarmItem.Stone:
        case FarmItem.Wood:
            return findNearestSource(world, character, [need]);
        case FarmItem.Flour:
            return findWorkshop(world, mill.name);
        case FarmItem.Bread:
            return findWorkshop(world, bakery.name);
        case FarmItem.BreadPudding:
        case FarmItem.CornMuffin:
        case FarmItem.CarrotCake:
        case FarmItem.ApplePie:
            return findPastrySource(world, character, need);
        default:
            return undefined;
    }
}

/** Whether the village bakery's `oven` gives `pastry` now, as a press there would: a batch
 *  of it under way or ready, or, idle, the batch the oven picks from
 *  `character`'s bag being a batch of it. */
function isOvenGiving(oven: Entity, { character, pastry }: OvenRead) {
    const { value, context } = WorkshopMachine.read(oven);
    if (value === "working" || value === "ready")
        return isBatchOf({ state: value, good: context.good }, pastry);
    const picked = pickWorkshopGood(character, villageBakery);
    return (
        value === "idle" &&
        picked.output.item === pastry &&
        countBatchUnits(character, picked) > 0
    );
}

/** A workshop's batch as the oven and its kept record both hold it: its
 *  state, and the good it makes, empty for its recipe's own. */
interface OvenBatch {
    state: string;
    good: string;
}

/** Whether `batch` is the village bakery's oven making or holding
 *  `pastry`, which gives it ahead of the larder's lack. One rule for the
 *  standing oven and the kept one. */
const isBatchOf = ({ state, good }: OvenBatch, pastry: FarmItem) =>
    (state === "working" || state === "ready") &&
    findWorkshopGood(villageBakery, good).output.item === pastry;

/** What `isOvenGiving` reads: the bag and the pastry sought. */
interface OvenRead {
    character: Entity;
    pastry: FarmItem;
}

/** Where `pastry` comes from on the map that stands: Elsie's crate
 *  while it holds one; else the village bakery's oven while it gives one
 *  as a press there would; else Elsie's crate while she bakes into it;
 *  else the oven, or none. */
export function findPastrySource(
    world: World,
    character: Entity,
    pastry: FarmItem,
) {
    const crate = findJobCrate(world, VillagerJob.Bakery);
    if ((crate?.get(JobCrateTrait)?.goods[pastry] ?? 0) > 0) return crate;
    const oven = findWorkshop(world, villageBakery.name);
    if (oven && isOvenGiving(oven, { character, pastry })) return oven;
    if (crate && isBakeryStaffed(world)) return crate;
    return oven;
}

/** What `findPricedWaypoint` takes: the place a press pays at, and the
 *  coins it pays. */
export interface PricedPlace {
    place: Entity | undefined;
    price: number;
}

/** Where the guide points for a place a press there pays a price for:
 *  while the wallet is short of it, the nearest source of coins, or the
 *  place at rest where nothing gives coins now; else the place. */
export function findPricedWaypoint(
    world: World,
    character: Entity,
    { place, price }: PricedPlace,
): GuideWaypoint | undefined {
    if (readCoins(character) >= price) return place && { entity: place };
    return (
        findCoinWaypoint(world, character) ??
        (place && { entity: place, isResting: true })
    );
}

/** What `findNeedWaypoint` takes: what the player lacks, if anything,
 *  the place a press takes once it is held, and where the lack is
 *  fetched where no source gives it now, if anywhere. */
interface NeedWaypointOptions {
    need: GuideNeed | undefined;
    place: Entity | undefined;
    findFallback?: () => Entity | undefined;
}

/** Where the guide points for `place` while the player lacks `need`: the
 *  nearest source of coins, or the place at rest where nothing gives them
 *  now; the nearest source of an item, or else `findFallback`'s; or the place,
 *  where nothing is lacking or nothing gives it. */
function findNeedWaypoint(
    world: World,
    character: Entity,
    { need, place, findFallback }: NeedWaypointOptions,
): GuideWaypoint | undefined {
    if (need === coinsNeed)
        return (
            findCoinWaypoint(world, character) ??
            (place && { entity: place, isResting: true })
        );
    const source =
        need && (findSource(world, character, need) ?? findFallback?.());
    if (need && source)
        return toSourceWaypoint(world, { source, item: need, character });
    //  Every source here regrowing, the player waits by the nearest rather
    //  than walking to a site the bag cannot raise.
    const regrowing =
        (need === FarmItem.Wood || need === FarmItem.Stone) &&
        findNearestOf(
            world,
            character,
            gatherables,
            (entity) => entity.get(GatherableTrait)?.item === need,
        );
    if (regrowing) return { entity: regrowing, need, isWaiting: true };
    return toPlaceNow(place);
}

/** What `findBuildWaypoint` takes: the site a press raises, and its
 *  build's cost, stages and the stage it stands at. */
export interface BuildWaypointOptions extends MissingCostOptions {
    place: Entity | undefined;
    /** The map whose road a lack of wood or stone leads down where no
     *  source here gives it now: the harbour's lack of stone, which it
     *  has no boulder for, or of wood while none of its meadow oaks
     *  stands whole, leads to the farm's stand. Absent, the site itself. */
    materialsFrom?: FarmMap;
}

/** Where the guide points for a site raised in stages: toward the first
 *  thing its cost left lacks, as `findNeedWaypoint` says, else the site. */
export function findBuildWaypoint(
    world: World,
    character: Entity,
    { place, build, stage, materialsFrom }: BuildWaypointOptions,
): GuideWaypoint | undefined {
    const coins = readCoins(character);
    const need = findMissingCost({ build, stage }, { world, character, coins });
    const findFallback = () =>
        materialsFrom && (need === FarmItem.Wood || need === FarmItem.Stone)
            ? findRoad(world, materialsFrom)
            : undefined;
    return findNeedWaypoint(world, character, { need, place, findFallback });
}

/** What `findOffMapWaypoint` takes: the map the goal stands on, and the
 *  coins its next press pays, or none. */
export interface OffMapWaypointOptions {
    to: FarmMap;
    price: number | undefined;
}

/** Where the guide points toward a goal on the map `to` from another
 *  map: the stall first where the coins held fall short of `price`, the
 *  goal's next press's coins, and the bag holds goods to sell, since the
 *  village has no stall; else the road to `to`. */
export function findOffMapWaypoint(
    world: World,
    character: Entity,
    { to, price }: OffMapWaypointOptions,
): GuideWaypoint | undefined {
    const stall = findEntity(world, stalls);
    if (
        price !== undefined &&
        readCoins(character) < price &&
        stall &&
        findSale(world, character)
    )
        return { entity: stall, need: coinsNeed };
    return toPlace(findRoad(world, to));
}

const signs = createQuery(PatchSignTrait);

/** The sign a press at buys `patch`, where its press is, or none before
 *  it mounts. */
export const findPatchSign = (world: World, patch: Entity | undefined) =>
    patch &&
    findEntity(
        world,
        signs,
        (sign) => sign.get(PatchSignTrait)?.patch === patch,
    );

/** What a request's lack is fetched as first: bread from the bakery, or
 *  the flour it bakes from where the bakery waits on it; flour from the
 *  mill, or its wheat; and any other item as it is. */
function findItemNeed(world: World, character: Entity, item: string) {
    if (item === FarmItem.Bread)
        return isWorkshopBusy(world, bakery.name) ||
            isHoldingBatchInputs(character, bakery)
            ? FarmItem.Bread
            : findFlourNeed(world, character);
    if (item === FarmItem.Flour) return findFlourNeed(world, character);
    return isFarmItem(item) ? item : undefined;
}

/** Whether `entity` is a workshop whose batch is under way, which gives
 *  nothing until it is ready. */
const isWorking = (entity: Entity) =>
    entity.has(WorkshopTrait) &&
    WorkshopMachine.read(entity).value === "working";

/** The requests pinned on `board`, in slot order. */
const readPinnedRequests = (board: Entity) =>
    (board.get(RequestBoardTrait)?.slots ?? []).flatMap(({ request }) => {
        const found = request ? farmRequestsByName.get(request) : undefined;
        return found ? [found] : [];
    });

/** The share of what `request` asks that `character`'s bag holds, 0 to 1. */
function readHeldShare(
    character: Entity,
    { items }: Pick<VillagerRequest, "items">,
) {
    let held = 0;
    let asked = 0;
    for (const [item, count] of Object.entries(items)) {
        held += Math.min(countItem(character, item), count);
        asked += count;
    }
    return asked > 0 ? held / asked : 1;
}

/** The request of `pinned` closest to filled by `character`'s bag, the
 *  first in slot order on a tie, or none. */
function findClosestRequest(
    character: Entity,
    pinned: readonly VillagerRequest[],
) {
    let closest: VillagerRequest | undefined;
    let closestShare = -1;
    for (const request of pinned) {
        const share = readHeldShare(character, request);
        if (share <= closestShare) continue;
        closest = request;
        closestShare = share;
    }
    return closest;
}

/** Where `request`'s first lack is made while nothing gives it now: the
 *  player's nearest plot growing its crop, the mill for flour or the
 *  bakery for bread, or none. */
function findWaitingSource(
    world: World,
    character: Entity,
    request: VillagerRequest,
) {
    const [item] = Object.keys(findRequestShortfall(character, request) ?? {});
    const need = item && findItemNeed(world, character, item);
    if (!need) return undefined;
    const crop = cropsByItem.get(need);
    if (crop)
        return findNearestPlot(
            world,
            character,
            (plot) => isPlanted(plot) && isGrowing(plot, crop),
        );
    if (need === FarmItem.Flour) return findWorkshop(world, mill.name);
    if (need === FarmItem.Bread) return findWorkshop(world, bakery.name);
    return undefined;
}

//  Stardew Valley's help-wanted board shows its mark only on a day a
//  request is posted, Hay Day's order board draws no eye to a waiting
//  slot, and Animal Crossing's board bird sits only over an unread
//  notice: a board with nothing to fill now does not call. Hay Day's
//  order board still shows each order's goods held against asked while
//  the crops grow, so the wait for trust shows the request closest to
//  filled and rests over where its first lack grows.
/** Where the board's goal points: the board while the bag covers a
 *  pinned request, else the source of the first lack a pinned request
 *  has that the map gives, in slot order. Where nothing gives one now,
 *  it rests over where the closest request's first lack is made, or the
 *  board where none is pinned or nothing makes it. */
function findBoardWaypoint(
    world: World,
    character: Entity,
): GuideWaypoint | undefined {
    const board = findEntity(world, boards);
    if (!board) return undefined;
    const pinned = readPinnedRequests(board);
    for (const request of pinned)
        if (!findRequestShortfall(character, request)) return { entity: board };
    for (const request of pinned)
        for (const item of Object.keys(
            findRequestShortfall(character, request) ?? {},
        )) {
            const need = findItemNeed(world, character, item);
            const source = need && findSource(world, character, need);
            if (need && source && !isWorking(source))
                return { entity: source, need };
        }
    const closest = findClosestRequest(character, pinned);
    const waiting = closest && findWaitingSource(world, character, closest);
    return { entity: waiting ?? board, isResting: true };
}

/** The pinned request the trust's goal rests on: while the guide waits
 *  on the board's requests and nothing on the map gives what one lacks
 *  now, the one closest to filled, or none. */
export function findRestingRequest(world: World) {
    if (readShownGuideStep(world) !== GuideStep.FillRequests) return undefined;
    if (!findGuideWaypoint(world)?.isResting) return undefined;
    const character = findPlayersCharacter(world);
    const board = findEntity(world, boards);
    return character && board
        ? findClosestRequest(character, readPinnedRequests(board))
        : undefined;
}

/** The glade's training dummy. */
export const findDummy = (world: World) =>
    findEntity(
        world,
        hayknots,
        (entity) => entity.get(HayknotTrait)?.variant === HayknotVariant.Dummy,
    );

/** The one place each step's goal is done at, where its map stands. */
export function findGoalPlace(
    world: World,
    character: Entity,
    step: GuideStep,
) {
    switch (step) {
        case GuideStep.PullAxe:
            return world.queryFirst(AxeStumpTrait);
        case GuideStep.FellOaks:
            return findNearestSource(world, character, oakGoods);
        //  The sword on the bench, the one weapon made today.
        case GuideStep.CraftWeapon:
            return world.queryFirst(BenchWeaponTrait);
        case GuideStep.TrainPost:
            return world.queryFirst(TrainingPostTrait);
        //  The road, the moment the dodge lands: a marker left on the
        //  beaten dummy asked for another strike.
        case GuideStep.DodgeDummy:
            return world.get(DummyTrainingTrait)?.isDodgeLanded
                ? findRoad(world, FarmMap.Farm)
                : findDummy(world);
        case GuideStep.TravelFarm:
            return findRoad(world, FarmMap.Farm);
        case GuideStep.ClearLane:
        case GuideStep.ClearYard:
        case GuideStep.ClearStall:
        case GuideStep.ClearMeadow:
            return findNearestAreaEnemy(world, character, areaSteps[step]);
        case GuideStep.TakeHoe:
            return world.queryFirst(HoeStandTrait);
        case GuideStep.Till:
        case GuideStep.Sow:
        case GuideStep.Water:
        case GuideStep.Grow:
        case GuideStep.Harvest:
            return findHomePlot(world);
        //  The stall while it offers a sale, as a coin trip leads: a bag
        //  holding only the wheat the stall keeps leads to the next crop.
        case GuideStep.Sell:
            return findCoinWaypoint(world, character)?.entity;
        case GuideStep.Gather:
            return findNearestSource(
                world,
                character,
                readGatherLack(character),
            );
        case GuideStep.BuildMill:
        case GuideStep.Grind:
            return findWorkshop(world, mill.name);
        case GuideStep.BuildBakery:
            return findWorkshop(world, bakery.name);
        case GuideStep.FillRequests:
            return findEntity(world, boards);
        case GuideStep.Hire:
            return findEntity(world, hands);
        case GuideStep.Travel:
            return findRoad(world, FarmMap.Village);
        case GuideStep.Bake:
            return findWorkshop(world, bakery.name);
        case GuideStep.MeetElder:
            return findStepGreeter(world, step);
        case GuideStep.RepairFarmhand:
        case GuideStep.RepairWoodcutter:
        case GuideStep.RepairBaker:
        case GuideStep.RepairCartDriver:
            return findVillageHouse(world, houseSteps[step]);
        case GuideStep.HireFarmhand:
            return findVillager(world, VillagerJob.Fields);
        case GuideStep.HireWoodcutter: {
            const woodlot = findShutWoodlot(world);
            return woodlot
                ? findPatchSign(world, woodlot)
                : findVillager(world, VillagerJob.Woodlot);
        }
        case GuideStep.BuildVillageBakery:
            return findWorkshop(world, villageBakery.name);
        case GuideStep.HireBaker:
        case GuideStep.HireCartDriver:
        case GuideStep.CartRun:
        case GuideStep.FillOrder:
            return findHarbourRoadPlace(world, step);
        case GuideStep.TravelHarbour:
            return findRoad(world, FarmMap.Harbour);
        case GuideStep.TravelMine:
            return findRoad(world, FarmMap.Mine);
        case GuideStep.MeetHarbour:
            return findStepGreeter(world, step);
        case GuideStep.BuildQuay:
        case GuideStep.OpenHill:
        case GuideStep.RepairStallkeeper:
        case GuideStep.RepairQuayHand:
        case GuideStep.RepairCarter:
        case GuideStep.BuildCraftStreet:
            return readHarbourBuild(world, step)?.place;
        case GuideStep.HireStallkeeper:
        case GuideStep.HireQuayHand:
            return findVillager(world, hillHireJobs[step]);
        case GuideStep.HireMiner:
            return findMinerPlace(world, character);
        case GuideStep.LoadShip:
            return findEntity(world, berths);
        case GuideStep.ShipOnItsOwn:
            return findLarder(world, LarderKind.Store);
        case GuideStep.MineCopper:
            return findNearestSource(world, character, mineGoods);
        case GuideStep.ForgeTool:
            return findForge(world);
        case GuideStep.MineWorkings:
        case GuideStep.CrossDrift:
        case GuideStep.CutVein:
            return findMineRoomWaypoint(world, character, step)?.entity;
        case GuideStep.BestOrder:
        case GuideStep.Done:
            return undefined;
    }
}

const berths = createQuery(BerthTrait);

const handsInPlay = createQuery(VillagerJobTrait, Not(InactiveTrait));

/** The villager whose job is `job`, in play where their map stands: one
 *  indoors or away by the road cannot be pressed. */
const findVillager = (world: World, job: VillagerJob) =>
    findEntity(
        world,
        handsInPlay,
        (hand) => hand.get(VillagerJobTrait)?.job === job,
    );

/** The place the woodlot keeps in the village's land. */
const woodlotPlace = readPlaceKey(woodlotPosition[0], woodlotPosition[2]);

/** Whether `patch` is the woodlot's, which opens into spots, not a plot. */
export const isWoodlotPatch = (patch: Entity) => {
    const at = patch.get(TransformTrait)?.position;
    return at?.x === woodlotPosition[0] && at.z === woodlotPosition[2];
};

/** The woodlot's locked plot where the village stands, or none. */
export const findWoodlotPatch = (world: World) =>
    world.get(FarmMapTrait)?.map === FarmMap.Village
        ? findEntity(world, patchesQuery, isWoodlotPatch)
        : undefined;

/** Whether the woodlot stands bought: where the village stands, by its
 *  patch, and from another map, by the village's kept land. */
export const isWoodlotOpen = (world: World) =>
    world.get(FarmMapTrait)?.map === FarmMap.Village
        ? !!findWoodlotPatch(world)?.get(PatchTrait)?.open
        : !!readKeptMap(world, FarmMap.Village)?.open.includes(woodlotPlace);

/** The coins the woodlot's sign asks while it stands shut, which Alder's
 *  hire waits on too, since his job has no trees to fell until it is
 *  bought, or none once it is open. */
export const readWoodlotPrice = (world: World) =>
    isWoodlotOpen(world) ? undefined : patchPrices.woodlot;

/** The job each hire step gives, whose villager it waits on while they
 *  are away. Tobin's hire leads to the cart's post while he is away. */
const hireJobs: Partial<Record<GuideStep, VillagerJob>> = {
    [GuideStep.Hire]: VillagerJob.Farm,
    [GuideStep.HireFarmhand]: VillagerJob.Fields,
    [GuideStep.HireWoodcutter]: VillagerJob.Woodlot,
    [GuideStep.HireBaker]: VillagerJob.Bakery,
    ...hillHireJobs,
    [GuideStep.HireMiner]: VillagerJob.Mine,
};

/** The villager `step` hires where they live on this map but stand out of
 *  play, home for the night or away at noon, or undefined. */
function findAwayHire(world: World, step: GuideStep) {
    const job = hireJobs[step];
    return job === undefined
        ? undefined
        : findEntity(
              world,
              hands,
              (hand) =>
                  hand.get(VillagerJobTrait)?.job === job &&
                  hasTrait(hand, InactiveTrait) &&
                  !hand.has(LeftMapTrait),
          );
}

/** Game hours a villager takes from their stop's start to stand out of
 *  their door, measured at about 1.1 minutes. */
// ponytail: a door a player blocks holds them longer; read the door's crossing if that is met.
const doorOutHours = 2 / 60;

/** The hour, on the five minutes, by which the villager `step` hires is
 *  back at work while they are away, read from their day, or undefined
 *  while they are in play. */
export function readHireBackHour(
    world: World,
    step: GuideStep,
): number | undefined {
    const record = findAwayHire(world, step)?.get(VillagerTrait);
    const schedule = record && findSchedule(record.schedule);
    if (!record || !schedule) return undefined;
    const work = schedule.stops[0]?.place;
    //  Each stop ahead from the next, its lateness included, as the day
    //  that brings them back into play reads it.
    let hour = record.nextStopAtHour;
    for (let ahead = 1; ahead <= schedule.stops.length; ahead += 1) {
        const stop = readScheduledStop(schedule, hour, {
            villager: record.key,
        });
        if (stop.place === work)
            return Math.ceil((stop.startHour + doorOutHours) * 12) / 12;
        hour = stop.nextHour;
    }
    return undefined;
}

/** The hour the next ship docks while Corin's own load waits on one,
 *  or undefined while a ship stands berthed or the step is another. */
export function readShipDockHour(
    world: World,
    step: GuideStep,
): number | undefined {
    if (step !== GuideStep.ShipOnItsOwn || readBerthedShipWants(world))
        return undefined;
    const quay =
        world.get(FarmMapTrait)?.map === FarmMap.Harbour
            ? findQuay(world)?.get(QuayTrait)
            : readKeptMap(world, FarmMap.Harbour)?.quay;
    return quay
        ? readNextDockHours(quay, {
              day: world.get(FarmCalendarTrait)?.day ?? 0,
              nowHours: readFarmHours(world),
          })
        : undefined;
}

/** Whether `step` is Alder's hire while the woodlot it waits on stands
 *  shut, so the plate, the marker and the dog name the woodlot to buy. */
export const isBuyingWoodlot = (world: World, step: GuideStep) =>
    step === GuideStep.HireWoodcutter && readWoodlotPrice(world) !== undefined;

/** The woodlot's patch where the village stands, while it stands shut. */
const findShutWoodlot = (world: World) =>
    isWoodlotOpen(world) ? undefined : findWoodlotPatch(world);

/** The place of one of the harbour road's steps: Elsie, or the village
 *  bakery's site while it is unbuilt; Tobin until hired, then the cart's
 *  post; Merrow's order. */
function findHarbourRoadPlace(world: World, step: GuideStep) {
    if (step === GuideStep.HireCartDriver || step === GuideStep.CartRun)
        return findCartGoal(world);
    if (step === GuideStep.FillOrder) return findHarbourOrderPoint(world);
    return isWorkshopBuilt(world, villageBakery.name)
        ? findVillager(world, VillagerJob.Bakery)
        : findWorkshop(world, villageBakery.name);
}

/** The first goal on the village and on the harbour: each greeting. */
const firstVillageStep = GuideStep.MeetElder satisfies GreetingStep;
const firstHarbourStep = GuideStep.MeetHarbour satisfies GreetingStep;

/** The map each step's goal is done on: the glade's opening on the
 *  glade, each greeting and every goal after it on that greeter's map,
 *  and every goal before the elder's on the farm. The walk to the harbour
 *  starts on the village. */
const readStepMap = (step: GuideStep): FarmMap => {
    if (!isStepReached(step, GuideStep.ClearLane)) return FarmMap.Glade;
    if (isGreetingStep(step)) return greetingSteps[step];
    if (step === GuideStep.MineCopper) return FarmMap.Mine;
    if (step === GuideStep.HireMiner) return FarmMap.MineInside;
    if (isStepReached(step, firstHarbourStep)) return FarmMap.Harbour;
    return isStepReached(step, firstVillageStep)
        ? FarmMap.Village
        : FarmMap.Farm;
};

const standingRoads = createQuery(RoadTrait, Not(LeftMapTrait));

/** The road on the map the player stands on that leads toward `to`: the
 *  first leg of the fewest roads there, as the village's road from the
 *  harbour to the farm. Between the mine and its inside it is the way out
 *  of the room the player stands in, or from outside the door of `room`,
 *  the workings' by default. */
export function findRoad(
    world: World,
    to: FarmMap,
    room: MineRoom = MineRoom.Workings,
) {
    const character = findEntity(world, controlled, isPlayers);
    const standing = character && findEntityRoom(world, character);
    const door = roomDoors[standing ?? room];
    return findEntity(world, standingRoads, (road) => {
        const leads = road.get(RoadTrait);
        return (
            !!leads &&
            leads.to === findNextMap(leads.from, to) &&
            (leads.door === null || leads.door === door)
        );
    });
}

const barns = createQuery(BarnTrait, Not(LeftMapTrait));
const orchardTrees = createQuery(OrchardTrait, Not(LeftMapTrait));
const seedBins = createQuery(SeedBinTrait, Not(LeftMapTrait));
const glowcaps = createQuery(MineGlowcapsTrait, Not(LeftMapTrait));

/** The entity of `query` nearest `character` that `isTaken` takes, inside
 *  the mine one in the room the player stands in, or none. */
function findNearestOf(
    world: World,
    character: Entity,
    query: Query,
    isTaken: (entity: Entity) => boolean,
) {
    const from = character.get(TransformTrait)?.position;
    const room = findEntityRoom(world, character);
    let nearest: Entity | undefined;
    let nearestDistance = Infinity;
    for (const entity of world.query(query)) {
        const at = entity.get(TransformTrait)?.position;
        if (!from || !at || !isTaken(entity)) continue;
        if (room && findEntityRoom(world, entity) !== room) continue;
        const distance = at.distanceToSquared(from);
        if (distance >= nearestDistance) continue;
        nearest = entity;
        nearestDistance = distance;
    }
    return nearest;
}

/** A tracked good's source, and whether it gives only later, such as a
 *  fed barn before dawn or an oak growing back, which takes no press now. */
interface TrackedSource {
    entity: Entity;
    isWaiting: boolean;
    /** The input's own lead, where the source waits on an input its
     *  larder lacks, such as the wheat a pudding's milk waits on. */
    input?: GuideWaypoint;
}

/** What `findNearestGiving` takes: the query of a good's sources, which of
 *  them give the good at all, and which give it now. */
interface GivingOptions {
    query: Query;
    isOf: (entity: Entity) => boolean;
    isGiving: (entity: Entity) => boolean;
}

/** The nearest of a good's sources that gives it now, else the nearest
 *  that gives it later, waiting. */
function findNearestGiving(
    world: World,
    character: Entity,
    { query, isOf, isGiving }: GivingOptions,
): TrackedSource | undefined {
    const giving = findNearestOf(
        world,
        character,
        query,
        (entity) => isOf(entity) && isGiving(entity),
    );
    if (giving) return { entity: giving, isWaiting: false };
    const later = findNearestOf(world, character, query, isOf);
    return later && { entity: later, isWaiting: true };
}

/** Whether `place` is a workshop whose batch is still under way, which
 *  takes no press until it is ready. */
const isWorkshopWorking = (place: Entity) =>
    place.has(WorkshopTrait) && WorkshopMachine.read(place).value === "working";

/** `place` as a waypoint, waiting while it takes no press now, such as a
 *  mill grinding the goal's own batch. */
const toPlaceNow = (place: Entity | undefined): GuideWaypoint | undefined =>
    place && {
        entity: place,
        ...(isWorkshopWorking(place) && { isWaiting: true }),
    };

/** The village bakery's pastries, its own first. */
const villagePastries = [villageBakery, ...villageBakery.alsoMakes];

/** The first input of `pastry` that Elsie's larder and the farmhand's
 *  crate, which she bakes from, hold less of than one batch unit takes,
 *  or none where she can bake one. */
function findPastryInputLack(world: World, pastry: FarmItem) {
    return findPastryInputLacks(world, pastry)[0];
}

/** Every input of `pastry` that Elsie's larder and the farmhand's crate
 *  hold less of than one batch unit takes. */
function findPastryInputLacks(world: World, pastry: FarmItem) {
    const larder = findLarder(world, LarderKind.Bakery)?.get(LarderTrait);
    const fields = findJobCrate(world, VillagerJob.Fields)?.get(JobCrateTrait);
    return readPastryInputLacks(pastry, [larder?.goods, fields?.goods]);
}

/** Whether `lead` asks for a press now, rather than waiting or resting. */
const isLeadOpen = (lead: Pick<GuideWaypoint, "isWaiting" | "isResting">) =>
    !lead.isWaiting && !lead.isResting;

/** `lead` while it asks for a press now, else the first of `ways`, each
 *  read only once those before it gave nothing open, that does, else
 *  `lead`: so a step waits only while every way forward waits. */
export function pickLead<
    Lead extends Pick<GuideWaypoint, "isWaiting" | "isResting">,
>(
    lead: Lead | undefined,
    ways: readonly (() => Lead | undefined)[],
): Lead | undefined {
    if (!lead || isLeadOpen(lead)) return lead;
    for (const way of ways) {
        const open = way();
        if (open && isLeadOpen(open)) return open;
    }
    return lead;
}

/** A lead for another input Elsie lacks for the pastry `lead` waits on:
 *  the larder while the bag holds one, else a source that gives one
 *  now. */
function findOpenPastryInput(
    world: World,
    character: Entity,
    { pastry }: GuideWaypoint,
): GuideWaypoint | undefined {
    if (!pastry) return undefined;
    const larder = findLarder(world, LarderKind.Bakery);
    for (const item of findPastryInputLacks(world, pastry)) {
        if (larder && countItem(character, item) > 0)
            return { entity: larder, need: item };
        const source = findGoodWaypoint(world, character, item);
        if (source && isLeadOpen(source)) return source;
    }
    return undefined;
}

/** The larder, while its bread shelf has no room for the cart's load. */
function findFullLarder(world: World): GuideWaypoint | undefined {
    const larder = findLarder(world, LarderKind.Bakery);
    return larder && readLarderBreadRoom(world) === 0
        ? { entity: larder }
        : undefined;
}

/** How each way forward finds its lead, given the lead that waits. */
const findWayLeads: Record<
    StepWay,
    (
        world: World,
        character: Entity,
        lead: GuideWaypoint,
    ) => GuideWaypoint | undefined
> = {
    [StepWay.PastryInput]: findOpenPastryInput,
    [StepWay.LarderRoom]: findFullLarder,
};

/** `lead`, unless it waits or rests while one of `step`'s ways forward
 *  is open now, which then leads instead. Every wait the guide reports
 *  for a step passes through here. */
function chooseLead(
    world: World,
    character: Entity,
    step: GuideStep,
    lead: GuideWaypoint | undefined,
) {
    const ways = stepWays[step];
    //  Most leads ask for a press, and most steps have no other way, so
    //  the ways' reads are built only for a wait that has some.
    if (!lead || isLeadOpen(lead) || ways.length === 0) return lead;
    return pickLead(
        lead,
        ways.map((way) => () => findWayLeads[way](world, character, lead)),
    );
}

/** Goods by item, as a larder, a crate or their kept records hold them. */
type GoodCounts = Partial<Record<FarmItem, number>>;

/** The first input of `pastry` that `stocks` together hold less of than
 *  one batch unit takes, or none. */
function readPastryInputLack(
    pastry: FarmItem,
    stocks: readonly (GoodCounts | undefined)[],
) {
    return readPastryInputLacks(pastry, stocks)[0];
}

/** Every input of `pastry` that `stocks` together hold less of than one
 *  batch unit takes, in the recipe's order. */
function readPastryInputLacks(
    pastry: FarmItem,
    stocks: readonly (GoodCounts | undefined)[],
): FarmItem[] {
    const recipe = villagePastries.find(({ output }) => output.item === pastry);
    return (recipe?.inputs ?? [])
        .filter(
            ({ item, count }) =>
                stocks.reduce((sum, goods) => sum + (goods?.[item] ?? 0), 0) <
                count,
        )
        .map(({ item }) => item);
}

/** The village larder's place, by which its kept land files it. */
const villageLarderPlace = readPlaceKey(
    villagePlaces.larder[0],
    villagePlaces.larder[2],
);

/** What `pastry` first lacks from off the village, by its kept land:
 *  none while Elsie's crate holds one or the oven makes or holds a batch
 *  of it, else the first input her larder and the farmhand's crate hold
 *  too few of. */
function readKeptPastryLack(world: World, pastry: FarmItem) {
    const kept = readKeptMap(world, FarmMap.Village);
    if (!kept) return undefined;
    if ((kept.jobs[VillagerJob.Bakery]?.crate[pastry] ?? 0) > 0)
        return undefined;
    const oven = kept.workshops.find(({ at }) => at === villageBakeryPlace);
    if (oven && isBatchOf(oven, pastry)) return undefined;
    const larder = kept.larders.find(({ at }) => at === villageLarderPlace);
    return readPastryInputLack(pastry, [
        larder?.goods,
        kept.jobs[VillagerJob.Fields]?.crate,
    ]);
}

/** Whether `map`'s kept land shows wheat the player can take or work
 *  there: a crate holding some, wheat in a plot, or a plot no villager's
 *  job holds whose sign may sow it. A map not kept yet is the land it
 *  first opens with, whose free plots sow its crops. */
function isKeptWheatOn(world: World, map: FarmMap) {
    const kept = readKeptMap(world, map);
    if (!kept) return cropsOnMap[map].includes(FarmCrop.Wheat);
    const jobs = Object.values(kept.jobs);
    if (jobs.some((job) => (job?.crate[FarmItem.Wheat] ?? 0) > 0)) return true;
    const readAuto = () => readAutoCrop(readKeptLand(world, map));
    return kept.plots.some((plot) =>
        isPlantedState(plot.state)
            ? plot.crop === FarmCrop.Wheat
            : !jobs.some((job) => job?.held.includes(plot.at)) &&
              readSignCrop(map, plot.choice, readAuto) === FarmCrop.Wheat,
    );
}

/** What `toSourceWaypoint` takes: the source, the good it gives, and the
 *  player's character, whose bag a lack is fetched into. */
interface SourceLeadOptions {
    source: Entity;
    item: FarmItem;
    character: Entity;
}

//  One read for every lead, a tracked good's and a goal's alike, so no
//  marker stands where no press is offered.
/** `source` of `item` as the guide leads to it: waiting while it takes no
 *  press now, as a workshop with a batch under way, or Elsie's crate
 *  holding none of a pastry her larder holds the inputs of. Where the
 *  larder lacks one, the lead is that input: the larder while the bag
 *  holds it, else where it comes from. */
function toSourceWaypoint(
    world: World,
    { source, item, character }: SourceLeadOptions,
): GuideWaypoint {
    const crate = source.get(JobCrateTrait);
    if (crate && (crate.goods[item] ?? 0) === 0) {
        const lack = findPastryInputLack(world, item);
        if (!lack) return { entity: source, need: item, isWaiting: true };
        const barn =
            isBarnGood(lack) &&
            findBarnWaypoint(world, character, {
                item: lack,
                isForLarder: true,
            });
        //  A lead that waits names the pastry, so the step's other ways
        //  can try its other inputs.
        const forPastry = (lead: GuideWaypoint): GuideWaypoint =>
            isLeadOpen(lead) ? lead : { ...lead, pastry: item };
        if (barn) return forPastry(barn);
        const larder = findLarder(world, LarderKind.Bakery);
        if (larder && countItem(character, lack) > 0)
            return { entity: larder, need: lack };
        //  Fetched first as a tracked good is: the barn, a tree, a stall's
        //  seeds, the road to another map, each waiting where it gives
        //  only later.
        return forPastry(
            findGoodWaypoint(world, character, lack) ??
                (larder
                    ? { entity: larder, need: lack, isWaiting: true }
                    : { entity: source, need: item, isWaiting: true }),
        );
    }
    return {
        entity: source,
        need: item,
        ...(isWorkshopWorking(source) && { isWaiting: true }),
    };
}

/** Whether `entity` is a boulder, an oak or a seam that gives `item`, whole
 *  or growing back. */
const isGatherableOf = (entity: Entity, item: FarmItem) =>
    entity.get(GatherableTrait)?.item === item;

const sleepDoors = createQuery(SleepDoorTrait, Not(LeftMapTrait));

/** The door nearest `character` that offers a sleep now at a price the
 *  wallet covers, a free one first, or none. */
function findOpenBed(world: World, character: Entity) {
    const coins = readCoins(character);
    const isOpen = (door: Entity, isFree: boolean) => {
        const record = door.get(SleepDoorTrait);
        return (
            !!record?.isBedtime &&
            record.price <= coins &&
            (!isFree || record.price === 0)
        );
    };
    return (
        findNearestOf(world, character, sleepDoors, (door) =>
            isOpen(door, true),
        ) ??
        findNearestOf(world, character, sleepDoors, (door) =>
            isOpen(door, false),
        )
    );
}

/** The village barn's record from any map: the standing barn's, else
 *  the village's kept land's, a fed one laid once a dawn has passed
 *  since the player left. None before the village is kept. */
function readBarnAnywhere(world: World): BarnLeadOptions["barn"] | undefined {
    const standing = findEntity(world, barns)?.get(BarnTrait);
    if (standing) return standing;
    const kept = readKeptMap(world, FarmMap.Village);
    const barn = kept?.barns[0];
    if (!kept || !barn) return undefined;
    const day = world.get(FarmCalendarTrait)?.day ?? 0;
    return barn.fed && day > kept.leftOnDay
        ? { fed: false, eggs: barnRules.eggs, milk: barnRules.milk }
        : barn;
}

//  Hay Day's and Township's goal cards wait on a crop growing rather
//  than send the player off for it, so a crop growing here is waited on
//  before the road to another map whose plots may be growing too.
/** Where `need` is fetched as a tracked good is, but a crop growing here
 *  waited on before a road to another map. */
function findCropWaitingWaypoint(
    world: World,
    character: Entity,
    need: FarmItem,
): GuideWaypoint | undefined {
    const lead = findGoodWaypoint(world, character, need);
    const crop = cropsByItem.get(need);
    const growing =
        lead?.entity.has(RoadTrait) &&
        crop &&
        findNearestPlot(
            world,
            character,
            (plot) => isPlanted(plot) && isGrowing(plot, crop),
        );
    return growing ? { entity: growing, need, isWaiting: true } : lead;
}

/** What `findBarnWaypoint` takes: the barn's good sought, if any, and
 *  whether the larder lacks it, which the bag's own then goes to. */
export interface BarnWaypointOptions {
    item?: FarmItem;
    isForLarder?: boolean;
}

const isBarnGood = (item: FarmItem) =>
    item === FarmItem.Egg || item === FarmItem.Milk;

/** Where the guide leads for the barn's eggs and milk, from any map, as
 *  `readBarnLead` decides from what this map and the bag hold. None
 *  before the village stands or is kept, or where the lead has no place
 *  here, such as the barn at rest off its map. */
export function findBarnWaypoint(
    world: World,
    character: Entity,
    { item, isForLarder = false }: BarnWaypointOptions = {},
): GuideWaypoint | undefined {
    const record = readBarnAnywhere(world);
    if (!record) return undefined;
    const barn = findEntity(world, barns);
    const crate = findCrateHolding(world, character, FarmItem.Wheat);
    const work = findPlotWork(world, character, FarmCrop.Wheat);
    const growing = findNearestPlot(
        world,
        character,
        (plot) => isPlanted(plot) && isGrowing(plot, FarmCrop.Wheat),
    );
    const away = readGoodSources(FarmItem.Wheat).find((each) => {
        const reach = readSourceReach(world, character, each);
        return reach.isOpen && !reach.isHere && isKeptWheatOn(world, each.map);
    });
    const bed = findOpenBed(world, character);
    const need = item && { need: item };
    const wheat = { need: FarmItem.Wheat };
    const lead = readBarnLead({
        barn: record,
        wheat: countItem(character, FarmItem.Wheat),
        isLackHeld: isForLarder && !!item && countItem(character, item) > 0,
        wheatHere: crate
            ? WheatSource.Crate
            : work
              ? WheatSource.Work
              : growing
                ? WheatSource.Growing
                : WheatSource.None,
        isWheatAway: !!away,
        isOnBarnMap: !!barn,
        isBedOpen: !!bed,
    });
    const at = (entity: Entity | undefined, rest?: Partial<GuideWaypoint>) =>
        entity && { entity, ...need, ...rest };
    switch (lead) {
        case BarnLead.Larder:
            return at(findLarder(world, LarderKind.Bakery));
        case BarnLead.Trough:
            return at(barn);
        case BarnLead.BarnMap:
            return at(findRoadToward(world, FarmMap.Village));
        case BarnLead.WheatSource:
            return at(crate || work, wheat);
        case BarnLead.WheatGrowing:
            return at(growing, { ...wheat, isWaiting: true });
        case BarnLead.WheatAway:
            return at(
                away && findRoadToward(world, away.map, away.door),
                wheat,
            );
        case BarnLead.Rest:
            return at(barn, { isResting: true });
        case BarnLead.Stay:
            return at(character, { ...wheat, isWaiting: true });
        case BarnLead.Bed:
            return at(bed);
        case BarnLead.Dawn:
            return at(barn, { isWaiting: true });
    }
}

/** Where the harbour order leads off the village while its puddings
 *  first lack milk or eggs, as `findAwayPastryWaypoint` says. */
function findAwayOrderBarnWaypoint(world: World, character: Entity) {
    if (!isHarbourOrderOffered(world) || readHarbourOrderShort(character) === 0)
        return undefined;
    return findAwayPastryWaypoint(world, character, harbourOrder.item);
}

/** Where `pastry` leads off the village while its kept larder first
 *  lacks milk or eggs and the barn's lead is something to do here, such
 *  as the wheat its feed takes or tonight's bed; else none, and the road
 *  back leads. */
function findAwayPastryWaypoint(
    world: World,
    character: Entity,
    pastry: FarmItem,
) {
    if (world.get(FarmMapTrait)?.map === FarmMap.Village) return undefined;
    const lack = readKeptPastryLack(world, pastry);
    if (!lack || !isBarnGood(lack)) return undefined;
    const lead = findBarnWaypoint(world, character, {
        item: lack,
        isForLarder: true,
    });
    return lead && !lead.entity.has(RoadTrait) ? lead : undefined;
}

//  Stardew Valley's animals give overnight and its trees regrow, and a
//  pointer there would send the player to a place that takes no press.
//  So the guide leads to a source that gives now, and over one that gives
//  only later it hides the marker and the dog sleeps beside it, while the
//  plate and the source's own prompt say what it waits on.
/** Where `item` comes from on the map that stands, nearest `character`:
 *  the barn for eggs and milk, the nearest tree bearing the fruit, the
 *  seed bin, a glowcap patch not picked today, or as `findSource` finds
 *  it, else the nearest rock, oak or seam that gives it. Where none gives
 *  it now, the nearest that gives it later, waiting: the fed barn before
 *  dawn, a bare tree, a picked patch, or an oak, a boulder or a seam
 *  growing back. */
function findTrackedSource(
    world: World,
    character: Entity,
    item: FarmItem,
): TrackedSource | undefined {
    switch (item) {
        case FarmItem.Egg:
        case FarmItem.Milk: {
            const barn = findEntity(world, barns);
            return barn && { entity: barn, isWaiting: isBarnWaiting(barn) };
        }
        case FarmItem.Apple:
        case FarmItem.Pear:
            return findNearestGiving(world, character, {
                query: orchardTrees,
                isOf: (tree) => tree.get(OrchardTrait)?.item === item,
                isGiving: (tree) => (tree.get(OrchardTrait)?.fruit ?? 0) > 0,
            });
        case FarmItem.TreeSeed: {
            //  Short of its price, the bin's prompt says the coins to go.
            const bin = findEntity(world, seedBins);
            return bin && { entity: bin, isWaiting: false };
        }
        case FarmItem.Glowcaps:
            return findNearestGiving(world, character, {
                query: glowcaps,
                isOf: (patch) => !!patch.get(MineGlowcapsTrait)?.spot,
                isGiving: (patch) => {
                    const spot = patch.get(MineGlowcapsTrait)?.spot;
                    return !!spot && !isGlowcapPicked(world, spot);
                },
            });
        default: {
            const source =
                findSource(world, character, item) ??
                findNearestSource(world, character, [item]);
            if (source) {
                const lead = toSourceWaypoint(world, {
                    source,
                    item,
                    character,
                });
                return {
                    entity: lead.entity,
                    isWaiting: !!lead.isWaiting,
                    ...(lead.need !== item && { input: lead }),
                };
            }
            const later = findNearestOf(world, character, gatherables, (each) =>
                isGatherableOf(each, item),
            );
            return later && { entity: later, isWaiting: true };
        }
    }
}

/** The mine's room behind `door`. */
const findDoorRoom = (door: MineDoor) =>
    Object.values(MineRoom).find((room) => roomDoors[room] === door);

/** The road toward `map`, into the room behind `door` where the map is
 *  the mine's inside: out of the room the player stands in first, where
 *  it is another, as the mine's chapter leads, and for a find of any
 *  room through the first mouth open. */
function findRoadToward(world: World, map: FarmMap, door?: MineDoor) {
    const here = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
    //  A find of any room, such as a geode's, goes in at a mouth that
    //  stands open.
    const entrance =
        door ??
        (map === FarmMap.MineInside
            ? Object.values(MineDoor).find((each) => isMouthOpen(world, each))
            : undefined);
    const room = entrance && findDoorRoom(entrance);
    const character = findPlayersCharacter(world);
    const standing = character && findEntityRoom(world, character);
    if (here === FarmMap.MineInside && room && standing && standing !== room)
        return findRoad(world, FarmMap.Mine);
    return findRoad(world, map, room);
}

/** Whether `source` can give now, its map and its mine's door open and
 *  the road off this map toward it open, and whether it stands where the
 *  player does: on this map, in this room. */
function readSourceReach(world: World, character: Entity, source: GoodSource) {
    const here = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
    //  A road to a map not open yet is shut with it, so the glade's gate
    //  is the one road out that stands shut toward an open map.
    const isRoadOutOpen =
        source.map === here ||
        here !== FarmMap.Glade ||
        isGladeLessonDone(world);
    const isOpen =
        isRoadOutOpen &&
        isMapOpen(world, source.map) &&
        (!source.door || isMouthOpen(world, source.door));
    const standing = findEntityRoom(world, character);
    const isHere =
        source.map === here &&
        (!source.door || !standing || roomDoors[standing] === source.door);
    return { isOpen, isHere };
}

//  Tears of the Kingdom's sensor leads to the nearest of what its page
//  tracks, and a locked entry's page names what opens it. A track here
//  leads the same way, and to what opens a locked good: its workshop's
//  site, its mine mouth, or, for a map not open yet, the guide's own goal,
//  the chapter's step that opens it, as the book's lock line says.
/** Where the guide leads for the good the player tracks, or none where
 *  nothing is tracked or the bag holds enough: its nearest source here,
 *  or the road toward the first open place that gives it. A good a
 *  workshop not built yet waits on leads to its site, or the road to its
 *  map, and one a shut mine mouth waits on to the mouth. */
function findTrackedWaypoint(
    world: World,
    character: Entity,
): GuideWaypoint | undefined {
    const tracked = world.get(TrackedGoodTrait);
    const item = tracked?.item;
    if (!item || countItem(character, item) >= tracked.until) return undefined;
    return findGoodWaypoint(world, character, item);
}

/** Where the guide leads for `item`, as a tracked good's lead does: its
 *  nearest source here, the road toward the first open place that gives
 *  it, the site or the mouth that opens it, or none. */
function findGoodWaypoint(
    world: World,
    character: Entity,
    item: FarmItem,
): GuideWaypoint | undefined {
    const lead = (entity: Entity | undefined) =>
        entity && { entity, need: item };
    const lock = findGoodLock(world, item);
    if (lock?.workshop !== undefined) {
        const map = workshopPlaces[lock.workshop]?.map;
        return lead(
            findWorkshop(world, lock.workshop) ??
                (map && findRoadToward(world, map)),
        );
    }
    //  Before the first mouth opens, the inside's lock is its map's, and
    //  the good's first source names the mouth to open: its own door, or
    //  the main mouth the chapter opens first for a find of any room.
    const door =
        lock?.door ??
        (lock?.map === FarmMap.MineInside && isMapOpen(world, FarmMap.Mine)
            ? (readGoodSources(item)[0]?.door ?? MineDoor.Main)
            : undefined);
    if (door)
        return lead(
            findMouth(world, door) ?? findRoadToward(world, FarmMap.Mine),
        );
    if (lock) return undefined;
    const barn =
        isBarnGood(item) && findBarnWaypoint(world, character, { item });
    if (barn) return barn;
    const source = findTrackedSource(world, character, item);
    if (source?.input) return source.input;
    if (source && !source.isWaiting) return lead(source.entity);
    const pastry = findAwayPastryWaypoint(world, character, item);
    if (pastry) return pastry;
    const other = readGoodSources(item).find((each) => {
        const reach = readSourceReach(world, character, each);
        return reach.isOpen && !reach.isHere;
    });
    if (other) return lead(findRoadToward(world, other.map, other.door));
    return source && { entity: source.entity, need: item, isWaiting: true };
}

/** Whether the guide leads to a tracked good now, which takes the one
 *  marker from a moment as the player's own ask. */
export const isTrackLeading = (world: World) => {
    const character = findPlayersCharacter(world);
    return !!character && !!findTrackedWaypoint(world, character);
};

//  Stardew Valley's quests and Hay Day's orders say what they take, and
//  the player fetches it first; a pointer at a site the bag cannot pay
//  for sends the player there to learn it. So the guide points at the
//  nearest place that gives the first thing the goal lacks, and at the
//  goal's own place once the bag holds it all.
/** Where the guide points now, or undefined once it is done. */
export function findGuideWaypoint(world: World): GuideWaypoint | undefined {
    const step = readLedStep(world);
    const character = findEntity(world, controlled, isPlayers);
    if (!character) return undefined;
    const tracked = findTrackedWaypoint(world, character);
    if (tracked) return tracked;
    return chooseLead(
        world,
        character,
        step,
        findStepLead(world, character, step),
    );
}

/** Where `step`'s own lead points, before its other ways forward. */
function findStepLead(
    world: World,
    character: Entity,
    step: GuideStep,
): GuideWaypoint | undefined {
    if (step === GuideStep.Done) return undefined;
    if (step === GuideStep.BestOrder)
        return findOrderWaypoint(world, character);
    if (isMineRoomStep(step))
        return findMineRoomWaypoint(world, character, step);
    const coins = readCoins(character);
    //  A goal on another map sends the player down the road to it, past
    //  the stall first where the bag holds goods to sell for a village
    //  goal's price, a plot's or a house's stage, which the village has
    //  no stall to take.
    //  The forge's step leads to the seams first while the bag holds less
    //  copper than the cheapest tool not yet forged takes, as the
    //  guide leads to any goal's lack.
    //  Inside, a room with no copper leads out to the mouths' seams.
    if (step === GuideStep.ForgeTool && isShortOfForgeCopper(world, character))
        return isOnMine(world)
            ? toPlace(
                  findNearestSource(world, character, mineGoods) ??
                      findRoad(world, FarmMap.Mine),
              )
            : findOffMapWaypoint(world, character, {
                  to: FarmMap.Mine,
                  price: undefined,
              });
    const goalMap = readStepMap(step);
    const isGoalHere =
        goalMap === (world.get(FarmMapTrait)?.map ?? FarmMap.Farm);
    //  A harbour site leads to what its next stages lack from any map,
    //  then to it, or the road to it. The harbour has no boulder, so a
    //  site short of stone, or of wood while none of its oaks stands
    //  whole, leads down the road to the farm's stand.
    const harbourBuild = readHarbourBuild(world, step);
    if (harbourBuild && !(isGoalHere && isLeadingFromGreeting(world)))
        return findBuildWaypoint(world, character, {
            ...harbourBuild,
            place: isGoalHere
                ? harbourBuild.place
                : findRoad(world, FarmMap.Harbour),
            materialsFrom: FarmMap.Farm,
        });
    const villageMaterial =
        !(isGoalHere && isLeadingFromGreeting(world)) &&
        findVillageMaterialWaypoint(world, character, step);
    if (villageMaterial) return villageMaterial;
    //  Off the harbour the ship's goods lead on, so the road back waits
    //  until the bag holds one, and for Corin's own load while the store
    //  holds none.
    const shipGoods =
        (step === GuideStep.LoadShip ||
            (step === GuideStep.ShipOnItsOwn && isStoreShortForShip(world))) &&
        !isGoalHere &&
        findShipGoodsWaypoint(world, character);
    if (shipGoods) return shipGoods;
    //  Off the village the order's milk and eggs lead on as on it, so the
    //  road back waits for the barn's feed.
    const awayBarn =
        step === GuideStep.FillOrder &&
        !isGoalHere &&
        findAwayOrderBarnWaypoint(world, character);
    if (awayBarn) return awayBarn;
    if (!isGoalHere)
        return findOffMapWaypoint(world, character, {
            to: goalMap,
            price: readStepPrice(world, step),
        });
    if (step === GuideStep.FillRequests)
        return findBoardWaypoint(world, character);
    const place = findGoalPlace(world, character, step);
    //  The goal a greeter's line asked for is shown first, whatever its
    //  price lacks, and its sources follow once the player reaches it.
    if (isLeadingFromGreeting(world)) return toPlace(place);
    if (step === GuideStep.LoadShip) return findShipWaypoint(world, character);
    if (step === GuideStep.ShipOnItsOwn)
        return findStoreWaypoint(world, character);
    //  A seam regrowing leaves the marker waiting for the next one.
    if (step === GuideStep.MineCopper) return toPlace(place);
    if (step === GuideStep.ForgeTool)
        return findPricedWaypoint(world, character, {
            place,
            price: readStepPrice(world, step) ?? 0,
        });
    //  With Tobin and Elsie at work the first run comes on its hour, so
    //  the marker rests over the cart's post. A full bread shelf is the
    //  step's other way forward.
    const cart = world.get(CartTrait);
    if (
        step === GuideStep.CartRun &&
        place &&
        cart?.isHired &&
        cart.nextTripAtHours !== null &&
        isBakeryStaffed(world)
    )
        return { entity: place, isResting: true };
    //  A villager to hire who is home or away waits the step on them.
    const away = place ? undefined : findAwayHire(world, step);
    if (away) return { entity: away, isWaiting: true };
    const need = findMissing(step, { world, character, coins });
    //  Every plot still growing another crop: the home plot, or the
    //  village's first, where the next wheat goes.
    const findFallback = () =>
        need === FarmItem.Wheat
            ? (findHomePlot(world) ?? findEntity(world, plots))
            : undefined;
    return findNeedWaypoint(world, character, { need, place, findFallback });
}

/** Whether the player stands on the mountainside or inside the mine. */
function isOnMine(world: World) {
    const map = world.get(FarmMapTrait)?.map;
    return map === FarmMap.Mine || map === FarmMap.MineInside;
}

//  Stardew Valley's quest arrow points at the next exit on the way to a
//  quest's map, and its mine's ladder leads down one floor at a time; a
//  goal in another room of the mine leads out of the room the player
//  stands in first, then to the door of the room it stands in.
/** Where a room step of the mine points: its boarded mouth, or what its
 *  next stage lacks, or the road toward the mountainside to it; once the
 *  mouth is open, the road toward the mine, the room's door from the
 *  mountainside, the way out of another room, or the room's own place. */
function findMineRoomWaypoint(
    world: World,
    character: Entity,
    step: MineRoomStep,
): GuideWaypoint | undefined {
    const room = mineRoomSteps[step];
    const map = world.get(FarmMapTrait)?.map;
    const mouth = readMouthBuild(world, step);
    if (mouth)
        return findBuildWaypoint(world, character, {
            ...readNextStage(mouth),
            place:
                map === FarmMap.Mine
                    ? mouth.place
                    : findRoad(world, FarmMap.Mine),
            materialsFrom: FarmMap.Farm,
        });
    if (map !== FarmMap.MineInside)
        return toPlace(findRoad(world, FarmMap.MineInside, room));
    if (findEntityRoom(world, character) !== room)
        return toPlace(findRoad(world, FarmMap.Mine));
    //  The stream lies between the drift's door and its far shore, so the
    //  step leads to the bridge's near end, then from there along the
    //  bridge to its far end, where the pip fills.
    //  ponytail: the dog runs the navmesh's route now, so the near
    //  end can go once a playtest shows the route crossing the bridge.
    if (room === MineRoom.Drift)
        return toPlace(findBridgeEnd(world, isAtDriftBridge(world)));
    return findRoomGoal(world, character, room);
}

/** Where Isla's hire points inside the mine: the way out of another
 *  room, then Isla by her cart in the workings, whose day brings her in
 *  from the harbour each morning. */
const findMinerPlace = (world: World, character: Entity) =>
    findEntityRoom(world, character) === MineRoom.Workings
        ? findVillager(world, VillagerJob.Mine)
        : findRoad(world, FarmMap.Mine);

const bridgeEnds = createQuery(DriftBridgeEndTrait, Not(LeftMapTrait));

/** The drift's bridge's far end, or its near end. */
const findBridgeEnd = (world: World, isFar: boolean) =>
    findEntity(
        world,
        bridgeEnds,
        (end) => end.get(DriftBridgeEndTrait)?.isFar === isFar,
    );

/** Whether the player's character stands in the bridge's column from the
 *  near bank's last row on, where the far shore lies straight ahead. */
const isAtDriftBridge = (world: World) =>
    listStandingCells(world).some(
        ({ room, column, row }) =>
            room === MineRoom.Drift &&
            column === driftBridge.column &&
            row <= driftStream.rows[1] + 1,
    );

/** The node each room's step is done at, by its spot, where it is one
 *  node: the gallery's vein. */
const roomGoalSpots: Partial<Record<MineRoom, string>> = {
    [MineRoom.Gallery]: gallerySpots.vein.id,
};

/** Where `room`'s step is done inside it: the nearest whole seam of the
 *  workings, or the nearest at rest while every one regrows, or the
 *  room's one node. */
function findRoomGoal(
    world: World,
    character: Entity,
    room: MineRoom,
): GuideWaypoint | undefined {
    const from = character.get(TransformTrait)?.position;
    const spot = roomGoalSpots[room];
    let nearest: Entity | undefined;
    let nearestDistance = Infinity;
    let isNearestWhole = false;
    for (const entity of world.query(gatherables)) {
        const id = findNodeSpot(world, entity);
        if (!id || (spot ? id !== spot : !isRoomSeam(id, room))) continue;
        const at = entity.get(TransformTrait)?.position;
        if (!from || !at) continue;
        const isWhole = GatherableMachine.read(entity).value === "whole";
        const distance = at.distanceToSquared(from);
        if (isNearestWhole && !isWhole) continue;
        if (isWhole === isNearestWhole && distance >= nearestDistance) continue;
        nearest = entity;
        nearestDistance = distance;
        isNearestWhole = isWhole;
    }
    return (
        nearest && {
            entity: nearest,
            ...(!spot && !isNearestWhole && { isResting: true }),
        }
    );
}

/** Whether the spot `id` is a seam of `room`. */
const isRoomSeam = (id: string, room: MineRoom) =>
    isSeamSpot(id) && findNodeRoom(id) === room;

/** Where the first ship's goal points: the berth while the ship there
 *  takes something the bag holds, else the nearest source of the first
 *  good it asks, else the road toward a place that gives one, else the
 *  berth at rest, as it is while no ship stands there. */
export function findShipWaypoint(
    world: World,
    character: Entity,
): GuideWaypoint | undefined {
    const berth = findEntity(world, berths);
    const wants = readShipWants(world, findQuay(world));
    if (!berth) return undefined;
    if (!wants) return { entity: berth, isResting: true };
    const items = Object.keys(wants).filter(isFarmItem);
    if (items.some((item) => countItem(character, item) > 0))
        return { entity: berth };
    for (const item of items) {
        const need = findItemNeed(world, character, item);
        const source = need && findSource(world, character, need);
        if (need && source && !isWorking(source))
            return { entity: source, need };
    }
    return (
        findShipGoodsWaypoint(world, character) ?? {
            entity: berth,
            isResting: true,
        }
    );
}

/** What the ship berthed at the harbour's quay still takes before its
 *  hour, from any map: the standing quay's on the harbour, else the
 *  harbour's kept quay's, settled to now by the ships' timetable, or
 *  null. */
function readBerthedShipWants(world: World) {
    if (world.get(FarmMapTrait)?.map === FarmMap.Harbour)
        return readShipWants(world, findQuay(world));
    const quay = readKeptMap(world, FarmMap.Harbour)?.quay;
    return quay
        ? readQuayWants(quay, readQuayClockAt(world, readFarmHours(world)))
        : null;
}

/** Where the ship's `item` is fetched from: bread and flour as a
 *  request's lack is, through the flour and wheat they take; a pastry
 *  off its oven's map from the first input the bag holds too few of,
 *  since the road to the oven would only send the player back for it. */
function findShipGoodWaypoint(world: World, character: Entity, item: FarmItem) {
    const recipe = villagePastries.find(({ output }) => output.item === item);
    const lack =
        recipe &&
        !findWorkshop(world, villageBakery.name) &&
        recipe.inputs.find(
            (input) => countItem(character, input.item) < input.count,
        )?.item;
    const need = findItemNeed(world, character, lack || item);
    if (!need || need === coinsNeed) return undefined;
    return findCropWaitingWaypoint(world, character, need);
}

//  Hay Day's boat and Township's orders lead to where a missing good
//  is made, so a ship that asks for the bakeries' goods leads to them.
//  A source here that gives later is waited on before a road away, so
//  two maps whose goods each wait on the other never pass the player
//  back and forth.
/** Where the berthed ship's goods come from while the bag holds none
 *  of what it still takes: the first good's source here that gives now,
 *  else one that gives later, waiting, else the road toward a place
 *  that gives one; or none. */
function findShipGoodsWaypoint(
    world: World,
    character: Entity,
): GuideWaypoint | undefined {
    const wants = readBerthedShipWants(world);
    if (!wants) return undefined;
    const items = Object.keys(wants).filter(isFarmItem);
    if (items.some((item) => countItem(character, item) > 0)) return undefined;
    const leads = items.flatMap(
        (item) => findShipGoodWaypoint(world, character, item) ?? [],
    );
    const isRoad = (lead: GuideWaypoint) => lead.entity.has(RoadTrait);
    return (
        leads.find((lead) => !lead.isWaiting && !isRoad(lead)) ??
        leads.find((lead) => lead.isWaiting) ??
        leads[0]
    );
}

/** The harbour's store's place, by which its kept land files it. */
const storePlace = readPlaceKey(harbourPlaces.store[0], harbourPlaces.store[2]);

/** Whether the ship berthed at the harbour's quay takes a good the store
 *  holds none of, from any map: Corin's own load waits on the player. */
export function isStoreShortForShip(world: World) {
    const wants = readBerthedShipWants(world);
    if (!wants) return false;
    const goods =
        world.get(FarmMapTrait)?.map === FarmMap.Harbour
            ? findLarder(world, LarderKind.Store)?.get(LarderTrait)?.goods
            : readKeptMap(world, FarmMap.Harbour)?.larders.find(
                  ({ at }) => at === storePlace,
              )?.goods;
    return !Object.keys(wants).some(
        (item) => isFarmItem(item) && (goods?.[item] ?? 0) > 0,
    );
}

/** Where the quay hand's own load points: the store while the ship at
 *  the berth asks what it holds none of and the bag holds one, else the
 *  goods as the ship's own lead fetches them, and the store at rest while
 *  Corin has what he loads, no ship stands or nothing leads. */
function findStoreWaypoint(
    world: World,
    character: Entity,
): GuideWaypoint | undefined {
    const store = findLarder(world, LarderKind.Store);
    if (!store) return undefined;
    if (!isStoreShortForShip(world)) return { entity: store, isResting: true };
    return (
        findShipGoodsWaypoint(world, character) ?? {
            entity: store,
            isResting: !isHoldingShipGood(world, character),
        }
    );
}

/** Whether the bag holds a good the berthed ship still takes. */
function isHoldingShipGood(world: World, character: Entity) {
    const wants = readBerthedShipWants(world);
    return (
        !!wants &&
        Object.keys(wants).some(
            (item) => isFarmItem(item) && countItem(character, item) > 0,
        )
    );
}

//  Hay Day's order board and Township's orders keep the marker on the
//  order being worked, at the source of what it lacks first.
/** Where the best-paying order points: its board, or the berth, once
 *  the bag covers a request or holds something the ship takes; else the
 *  nearest source here of the first good it lacks; else its place at
 *  rest, or the road to its map. With no order, the market's stall, or
 *  the road toward the farm's from a map with none. */
function findOrderWaypoint(
    world: World,
    character: Entity,
): GuideWaypoint | undefined {
    const order = findShownOrder(world, character);
    if (!order)
        return toPlace(
            findEntity(world, stalls) ?? findRoad(world, FarmMap.Farm),
        );
    const isHere = order.map === (world.get(FarmMapTrait)?.map ?? FarmMap.Farm);
    const place = isHere
        ? findEntity(world, order.kind === OrderKind.Ship ? berths : boards)
        : findRoad(world, order.map);
    let isAnyHeld = false;
    let isAllHeld = true;
    let lack: FarmItem | undefined;
    for (const [item, count] of Object.entries(order.asked)) {
        if (!isFarmItem(item) || !count) continue;
        const left = count - (order.given[item] ?? 0);
        if (left <= 0) continue;
        const held = countItem(character, item);
        if (held > 0) isAnyHeld = true;
        if (held >= left) continue;
        isAllHeld = false;
        lack ??= item;
    }
    const isReady = order.kind === OrderKind.Ship ? isAnyHeld : isAllHeld;
    if (isReady || !lack) return toPlace(place);
    const need = findItemNeed(world, character, lack);
    const source = need && findSource(world, character, need);
    if (need && source && !isWorking(source)) return { entity: source, need };
    //  A good this map never makes, such as the village's muffins on the
    //  harbour, is fetched down the road to a map that does.
    const map = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
    const ways = readGoodSources(lack);
    const elsewhere = ways.some((way) => way.map === map)
        ? undefined
        : ways.find((way) => isMapOpen(world, way.map))?.map;
    const road = elsewhere && findRoad(world, elsewhere);
    if (road) return { entity: road, need: lack };
    return place && { entity: place, isResting: isHere };
}

/** `entity` as a waypoint with nothing lacking, or none. */
export const toPlace = (
    entity: Entity | undefined,
): GuideWaypoint | undefined => entity && { entity };

/** The one entity the guide marks now, or undefined once it is done. */
export const findGuideTarget = (world: World) =>
    findGuideWaypoint(world)?.entity;

//  Stardew Valley's and Hay Day's pointers leave once the player stands
//  at the thing, and its own prompt says what a press does.
/** The entity the guide's dog leads to: its target, or none while the
 *  player's press goes to it, while a greeter says their line, which
 *  stands where it would, while a tracked good's source gives only later,
 *  or while the plate marks a pressed Route step done. */
export const findMarkedTarget = (world: World): Entity | undefined =>
    findMarkedWaypoint(world)?.entity;

/** The guide's waypoint while its dog leads, as `findMarkedTarget`
 *  says, read once for its entity, its need and its rest. */
export function findMarkedWaypoint(world: World) {
    const waypoint = findPictureWaypoint(world);
    return waypoint && isPressedNow(world, waypoint.entity)
        ? undefined
        : waypoint;
}

//  While the player stands at the thing, its ring stays and the dog sits
//  by it, and the picture steps back for the thing's own prompt.
/** The guide's waypoint while its marker stands over it: as
 *  `findMarkedWaypoint`, and while the player's press goes to it too. */
export function findPictureWaypoint(world: World) {
    //  While the plate marks a pressed step done, the marker waits, so
    //  the dog never turns to the chain's goal with no word.
    if (isTrackedStepDone(world)) return undefined;
    const waypoint = findGuideWaypoint(world);
    return waypoint && (waypoint.isWaiting || isGreeting(world))
        ? undefined
        : waypoint;
}

/** Whether the player's press goes to `target` now. */
export function isPressedNow(world: World, target: Entity) {
    const choice = findPlayersCharacter(world)
        ?.get(ControlledTrait)
        ?.controller?.get(InteractChoiceTrait)?.interactable;
    //  A plot takes its press through its parts.
    return (choice?.get(PlotPartTrait)?.plot ?? choice) === target;
}

//  Each road's arrival stands 1.8 to 2.8 m north of its foot, so a marker
//  over a road the player just came in by can land on the character.
/** Where a road's foot stands from the player's character, which
 *  `isMarkerOverCharacter` weighs, or null where `target` is no road. */
export function readRoadOffset(
    world: World,
    target: Entity | undefined,
): MarkerOffset | null {
    if (!target?.has(RoadTrait)) return null;
    const road = target.get(TransformTrait)?.position;
    const feet = findPlayersCharacter(world)?.get(TransformTrait)?.position;
    return road && feet
        ? { east: road.x - feet.x, south: road.z - feet.z }
        : null;
}

/** Where `entity` stands, as a value a read compares. */
export function readFoot(entity: Entity | undefined): Position | null {
    const at = entity?.get(TransformTrait)?.position;
    return at ? [at.x, at.y, at.z] : null;
}

//  The farm's stall stands east of the path, so from the plots its
//  middle lies past the screen's right edge while its keeper's end shows.
/** Where the guide's marker stands for `entity`: a stall over its keeper
 *  while she serves it; anything else, or a stall she is away from, at
 *  its own foot. */
export function readMarkFoot(
    world: World,
    entity: Entity | undefined,
): Position | null {
    const keeper = entity?.has(StallTrait) && findKeeper(world, entity);
    return readFoot(keeper || entity);
}
