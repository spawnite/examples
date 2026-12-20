import {
    Hud,
    readTrait,
    Text,
    useWallet,
    useWorld,
    useWorldRead,
    Views,
    WorldMarker,
    type Position,
} from "@spawnite/engine";
import { useDogLine } from "./DogLine";
import type { DogLineName } from "./dogLines";
import { GuideDog } from "./guideDog";
import { findDogRest } from "./dogRest";
import { GoalLead } from "./GoalLead";
import { useEffect, useRef, useState } from "react";
import { GoalColumnPanel } from "./GoalColumnPanel";
import { chainPlateRef } from "./oakGoalRing";
import { useIsUnderPlate } from "./plateBox";
import {
    createQuery,
    findEntity,
    InactiveTrait,
    Not,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countItem, useItemCount } from "@spawnite/engine/inventory";
import { findWeapon, WeaponName, WeaponTrait } from "../combat/weapons";
import { isEnemyAwake } from "./areas";
import {
    BuildStageTrait,
    DebrisKind,
    DebrisTrait,
    GatherableKind,
    GatherableTrait,
    GoalMarker,
    GoalPlate,
    RequestBoardTrait,
    Saying,
    WorkshopTrait,
    WorldTag,
    type GoalPiece,
    type WorkshopRecipe,
} from "../kits/diorama-village";
import { openRoute, routeLabel } from "./bookStore";
import { placePiece, readCount, readPiece } from "./countLooks";
import { goalPictures } from "./goalPictures";
import { forgeOffers } from "./craftStreet";
import { findCheapestForging } from "./forge";
import { forgePictures } from "./ForgePanel";
import {
    findPip,
    findPipNamedStep,
    readGoalWords,
    readPipName,
    readRequestWords,
    readShipOrderWords,
    type GoalWords,
    type PlateStep,
    type PressedWords,
} from "./goalPlate";
import { FarmCrop, farmCrops } from "./crops";
import { dodgeCues, isDodgeResting, readMarkerWords } from "./dodgeCue";
import { DodgeShowingTrait, ShowingAct } from "./dodgeShowing";
import { readPlotCrop } from "./fieldsJob";
import {
    coinsNeed,
    findDummy,
    findGuideTarget,
    findPictureWaypoint,
    readRoadOffset,
    isPressedNow,
    isTrackedStepDone,
    findHomePlot,
    findPlayersCharacter,
    findRestingRequest,
    readCostLeft,
    readHouseStageAnywhere,
    readVillageBakeryStage,
    type GuideNeed,
    GuideStep,
    GuideTrait,
    greetingSteps,
    readFoot,
    readMarkFoot,
    guideSteps,
    readLedStep,
    TrackedGoodTrait,
    TrackedStepTrait,
    houseSteps,
    isGreeting,
    isGreetingStep,
    isHouseStep,
    isWorkshopBusy,
    hillHireSteps,
    hillHouseSteps,
    readHarbourBuild,
    readMouthBuild,
    readGuideStep,
    isBuyingWoodlot,
    readHireBackHour,
    readShipDockHour,
} from "./guide";
import { isHoeKept } from "./hoe";
import { formatHour, isShipCardShown } from "./HarbourQuay";
import { findShownOrder, OrderKind } from "./bestOrder";
import { HillHouse, hillHouseRules } from "./hill";
import { quayRules } from "./quay";
import { findGreeter, greeters } from "./greeters";
import { houseRules, VillageHouse } from "./houses";
import { BagCoach } from "./BagCoach";
import { FightLessonCoach } from "./FightLessonCoach";
import { GladeThought, GoalBandWatch } from "./GladeThought";
import { MomentLine, MomentMarker, MomentPlate } from "./GuideMoments";
import { MoveCoach } from "./MoveCoach";
import { useIsWelcomeShown } from "./WelcomeCard";
import { MilestoneStar, MissionIcon, readGuideTone } from "./guideTones";
import { isFarmHand, jobRules } from "./farmJob";
import { VillagerJobTrait } from "./jobs";
import { FarmItem, isFarmItem } from "./items";
import { isBoardPinned, readHudMoments } from "./moments";
import { coinName, reputationName } from "./Pickups";
import { PlotMachine, PlotTrait, StallKeeperTrait, StallTrait } from "./plot";
import {
    farmPromptClass,
    isMarkerOverCharacter,
    kitPressReach,
    readFarmPromptHeight,
} from "./prompt";
import { readGateSteps } from "./RoadGate";
import { isAskMarking, isAskOnPlate, readTrackWaitWords } from "./track";
import { VillageCheer } from "./VillageCheer";
import { RoadCheer } from "./RoadCheer";
import { FarmMap, FarmMapTrait, mapNames } from "./maps";
import { harbourOrder } from "./harbourRoad";
import { farmRequestsByName, readReputation } from "./requests";
import { bakery, findWorkshop, mill, villageBakery } from "./workshops";
import { HudPiece, useIsHudPieceShown } from "./hudPieces";
import { gladeOaksToFell, readFelledOaks } from "./gladeGoals";
import { PostPips, PostPrompt, postPicture, useLessonReward } from "./PostGoal";

//  One goal at a time, shown, never listed: a marker over the one thing
//  to do next, a plate in the corner that says the goal in words with
//  what it gives and takes, and a villager's line where one is needed.
//  The guide's step is the farm's rule, in guide.ts; this file only
//  draws it.

const workshops = createQuery(WorkshopTrait);

/** The stage `recipe`'s site stands raised by. */
const readSiteStage = (world: World, recipe: WorkshopRecipe) =>
    findEntity(
        world,
        workshops,
        (entity) => entity.get(WorkshopTrait)?.recipe === recipe.name,
    )?.get(BuildStageTrait)?.stage ?? 0;

/** What the player has of what `recipe`'s site still takes, as pieces:
 *  the coins, then each good, each filling toward its need. */
export function useCostPieces(recipe: WorkshopRecipe): GoalPiece[] {
    const world = useWorld();
    const stage = useWorldRead(() => readSiteStage(world, recipe));
    return useStageCostPieces(recipe, stage);
}

/** What the player has of what a staged build raised by `stage` still
 *  takes, as pieces: the coins, then each good, each filling toward its
 *  need. */
export function useStageCostPieces(
    build: Pick<WorkshopRecipe, "cost" | "buildStages">,
    stage: number,
): GoalPiece[] {
    const coins = useWallet().coins;
    const wood = useItemCount(FarmItem.Wood);
    const stone = useItemCount(FarmItem.Stone);
    const held: Partial<Record<FarmItem, number>> = {
        [FarmItem.Wood]: wood,
        [FarmItem.Stone]: stone,
    };
    const left = readCostLeft(build, stage);
    const pieces = [readPiece(coinName, coins, left.coins)];
    for (const [item, need] of left.items)
        if (isFarmItem(item)) pieces.push(readPiece(item, held[item], need));
    return pieces;
}

/** What a part of the guide draws from: the step, and the first loop's
 *  harvest, the item the chosen or sown crop gives. */
interface GuideViewProps {
    step: GuideStep;
    harvest: FarmItem;
}

/** The steps before the home plot's first sowing. */
const sowingSteps: ReadonlySet<GuideStep> = new Set([
    GuideStep.TakeHoe,
    GuideStep.Till,
    GuideStep.Sow,
]);

/** The first loop's crop: the one the home plot's next sowing plants
 *  while it waits to be sown, then the one it was sown with. */
function useFirstCrop(step: GuideStep) {
    const world = useWorld();
    return useWorldRead(() => {
        const plot = findHomePlot(world);
        if (!plot) return FarmCrop.Wheat;
        return sowingSteps.has(step)
            ? readPlotCrop(world, plot)
            : PlotMachine.read(plot).context.crop;
    });
}

/** Whether `entity` gives wood: a stump or an oak, where a rock or a
 *  boulder gives stone. */
const isWoodSource = (entity: Entity | undefined) =>
    entity?.get(DebrisTrait)?.kind === DebrisKind.Stump ||
    entity?.get(GatherableTrait)?.kind === GatherableKind.Tree;

/** Whether `entity` gives stone: a rock or a boulder. */
const isStoneSource = (entity: Entity | undefined) =>
    entity?.get(DebrisTrait)?.kind === DebrisKind.Rock ||
    entity?.get(GatherableTrait)?.kind === GatherableKind.Boulder;

/** What the plate draws beside its words: where the step is done and
 *  what it gives, then what it still takes held against its need. */
interface PlateParts {
    pictures?: readonly [GoalPiece, GoalPiece];
    counts: readonly GoalPiece[];
}

/** The picture and the label of what each area's clearing opens. */
const areaPictures = {
    [GuideStep.ClearLane]: ["plot", "Farm"],
    [GuideStep.ClearYard]: ["plot", "Farm"],
    [GuideStep.ClearStall]: ["stall", "Stall"],
    [GuideStep.ClearMeadow]: ["mill", "Mill"],
} as const;

/** The plate's pictures and counts at `step`, its first loop's harvest
 *  `harvest`. */
function usePlateParts(step: PlateStep, harvest: FarmItem): PlateParts {
    const world = useWorld();
    const buyingWoodlot = useWorldRead(() => isBuyingWoodlot(world, step));
    const wheat = useItemCount(FarmItem.Wheat);
    const flour = useItemCount(FarmItem.Flour);
    const reputation = useWorldRead(() => readReputation(world));
    const ordered = useItemCount(harbourOrder.item);
    const millCost = useCostPieces(mill);
    const bakeryCost = useCostPieces(bakery);
    //  The source the guide leads to, read before the marker hides at its
    //  prompt, so the plate pictures what the press there gives.
    const isStone = useWorldRead(() => isStoneSource(findGuideTarget(world)));
    //  A batch under way took its goods already, so none are asked for.
    const isMillBusy = useWorldRead(() => isWorkshopBusy(world, mill.name));
    const isBakeryBusy = useWorldRead(() => isWorkshopBusy(world, bakery.name));
    const house = isHouseStep(step)
        ? houseSteps[step]
        : (hireSteps[step] ?? VillageHouse.Farmhand);
    //  From the farm, the stages the village's kept land holds.
    const houseStage = useWorldRead(() => readHouseStageAnywhere(world, house));
    const houseCost = useStageCostPieces(houseRules[house], houseStage);
    const bakeryStage = useWorldRead(() => readVillageBakeryStage(world));
    const villageBakeryCost = useStageCostPieces(villageBakery, bakeryStage);
    //  A harbour site's or a mine mouth's, from any map as the plate reads
    //  its kept land.
    const siteBuild = useWorldRead(() => {
        const read =
            readHarbourBuild(world, step) ?? readMouthBuild(world, step);
        return read && { build: read.build, stage: read.stage };
    });
    const siteCost = useStageCostPieces(
        siteBuild?.build ?? quayRules,
        siteBuild?.stage ?? 0,
    );
    const place = (image: keyof typeof goalPictures, label: string) =>
        placePiece(goalPictures[image], label);
    //  The forge's step counts the cheapest tool not yet forged.
    const tool = useWorldRead(() => findCheapestForging(world));
    const offer = tool && forgeOffers[tool];
    const ore = useItemCount(FarmItem.CopperOre);
    const coins = useWallet().coins;
    const pastry = readPiece(FarmItem.BreadPudding);
    switch (step) {
        //  The glade hides the plate, so these show only where a map
        //  shows it, such as a jump past the glade.
        case GuideStep.PullAxe:
            return {
                pictures: [place("axe", "Stump"), place("axe", "Axe")],
                counts: [],
            };
        case GuideStep.FellOaks:
            return {
                pictures: [place("tree", "Oak"), readPiece(FarmItem.Wood)],
                counts: [],
            };
        case GuideStep.CraftWeapon:
            return {
                pictures: [
                    place("forge", "Workbench"),
                    readPiece(FarmItem.Wood),
                ],
                counts: [],
            };
        case GuideStep.TrainPost:
            return {
                pictures: [
                    placePiece(postPicture, "Training dummy"),
                    placePiece(
                        `${import.meta.env.BASE_URL}skills/sword.png`,
                        "Sword",
                    ),
                ],
                counts: [],
            };
        //  The glade hides the plate; a map that shows it shows the sword
        //  and the road the lesson opens.
        case GuideStep.DodgeDummy:
            return {
                pictures: [
                    placePiece(
                        `${import.meta.env.BASE_URL}skills/sword.png`,
                        "Sword",
                    ),
                    place("road", "Road"),
                ],
                counts: [],
            };
        case GuideStep.TravelFarm:
            return {
                pictures: [place("road", "Road"), place("plot", "Farm")],
                counts: [],
            };
        case GuideStep.ClearLane:
        case GuideStep.ClearYard:
        case GuideStep.ClearStall:
        case GuideStep.ClearMeadow: {
            const [image, label] = areaPictures[step];
            return {
                pictures: [
                    placePiece(
                        `${import.meta.env.BASE_URL}skills/sword.png`,
                        "Sword",
                    ),
                    place(image, label),
                ],
                counts: [],
            };
        }
        case GuideStep.TakeHoe:
            return {
                pictures: [place("hoe", "Hoe"), place("plot", "Plot")],
                counts: [],
            };
        case GuideStep.Till:
        case GuideStep.Sow:
        case GuideStep.Grow:
        case GuideStep.Harvest:
            return {
                pictures: [place("plot", "Plot"), readPiece(harvest)],
                counts: [],
            };
        case GuideStep.Water:
            return {
                pictures: [place("wateringCan", "Water"), readPiece(harvest)],
                counts: [],
            };
        case GuideStep.Sell:
            return {
                pictures: [place("stall", "Stall"), readPiece(coinName)],
                counts: [],
            };
        case GuideStep.Gather:
            return {
                pictures: isStone
                    ? [place("pickaxe", "Rock"), readPiece(FarmItem.Stone)]
                    : [place("tree", "Tree"), readPiece(FarmItem.Wood)],
                counts: millCost,
            };
        case GuideStep.BuildMill:
            return {
                pictures: [place("mill", "Mill"), readPiece(FarmItem.Flour)],
                counts: millCost,
            };
        case GuideStep.Grind:
            return {
                pictures: [place("mill", "Mill"), readPiece(FarmItem.Flour)],
                counts: isMillBusy
                    ? []
                    : [readPiece(FarmItem.Wheat, wheat, mill.input.count)],
            };
        case GuideStep.BuildBakery:
            return {
                pictures: [
                    place("bakery", "Bakery"),
                    readPiece(FarmItem.Bread),
                ],
                counts: bakeryCost,
            };
        case GuideStep.Bake:
            return {
                pictures: [
                    place("bakery", "Bakery"),
                    readPiece(FarmItem.Bread),
                ],
                counts: isBakeryBusy
                    ? []
                    : [readPiece(FarmItem.Flour, flour, bakery.input.count)],
            };
        case GuideStep.FillRequests:
            return {
                pictures: [
                    readPiece(reputationName),
                    place("cottage", "Cottage"),
                ],
                counts: [
                    readPiece(
                        reputationName,
                        reputation,
                        jobRules.reputationMark,
                    ),
                ],
            };
        case GuideStep.Hire:
            return {
                pictures: [place("cottage", "Cottage"), place("road", "Road")],
                counts: [],
            };
        case GuideStep.Travel:
            return {
                pictures: [place("road", "Road"), place("cottage", "Village")],
                counts: [],
            };
        //  The well's greeter, then the house their line asks for.
        case GuideStep.MeetElder:
            return {
                pictures: [
                    place("greeting", "Elder"),
                    place("cottage", "House"),
                ],
                counts: [],
            };
        case GuideStep.RepairFarmhand:
        case GuideStep.RepairWoodcutter:
        case GuideStep.RepairBaker:
        case GuideStep.RepairCartDriver:
            return {
                pictures: [place("cottage", "House"), houseWorks[house]()],
                counts: houseCost,
            };
        //  A hire: the villager's house, or the woodlot Alder's waits on,
        //  then what their job gives.
        case GuideStep.HireFarmhand:
        case GuideStep.HireWoodcutter:
        case GuideStep.HireCartDriver:
            return {
                pictures: [
                    buyingWoodlot
                        ? place("tree", "Woodlot")
                        : place("cottage", houseRules[house].villager),
                    houseWorks[house](),
                ],
                counts: [],
            };
        case GuideStep.BuildVillageBakery:
            return {
                pictures: [place("bakery", "Bakery"), pastry],
                counts: villageBakeryCost,
            };
        //  The harbour road's three steps, each its place, as the gate's
        //  card shows them, and then the road.
        case GuideStep.HireBaker:
            return {
                pictures: [
                    place("bakery", houseRules[VillageHouse.Baker].villager),
                    pastry,
                ],
                counts: [],
            };
        case GuideStep.CartRun:
            return {
                pictures: [place("cart", "Cart"), place("larder", "Larder")],
                counts: [],
            };
        case GuideStep.FillOrder:
            return {
                pictures: [pastry, place("road", "Road")],
                counts: [
                    readPiece(harbourOrder.item, ordered, harbourOrder.count),
                ],
            };
        case GuideStep.TravelHarbour:
            return {
                pictures: [place("road", "Road"), place("stall", "Harbour")],
                counts: [],
            };
        //  The harbourmaster on the road in, then the quay he asks for.
        case GuideStep.MeetHarbour:
            return {
                pictures: [
                    place("greeting", "Harbourmaster"),
                    place("ship", "Quay"),
                ],
                counts: [],
            };
        case GuideStep.BuildQuay:
            return {
                pictures: [place("ship", "Quay"), readPiece(coinName)],
                counts: siteCost,
            };
        case GuideStep.LoadShip:
            return {
                pictures: [place("ship", "Ship"), readPiece(coinName)],
                counts: [],
            };
        case GuideStep.OpenHill:
            return {
                pictures: [place("road", "Bridge"), place("cottage", "Houses")],
                counts: siteCost,
            };
        case GuideStep.RepairStallkeeper:
        case GuideStep.RepairQuayHand:
        case GuideStep.RepairCarter: {
            const hillHouse = hillHouseSteps[step];
            return {
                pictures: [place("cottage", "House"), hillWorks[hillHouse]()],
                counts: siteCost,
            };
        }
        case GuideStep.HireStallkeeper:
        case GuideStep.HireQuayHand: {
            const hillHouse = hillHireSteps[step];
            return {
                pictures: [
                    place("cottage", hillHouseRules[hillHouse].villager),
                    hillWorks[hillHouse](),
                ],
                counts: [],
            };
        }
        case GuideStep.BuildCraftStreet:
            return {
                pictures: [place("crate", "Shops"), place("pickaxe", "Forge")],
                counts: siteCost,
            };
        case GuideStep.ShipOnItsOwn:
            return {
                pictures: [place("larder", "Store"), place("ship", "Ship")],
                counts: [],
            };
        case GuideStep.TravelMine:
            return {
                pictures: [place("road", "Road"), place("pickaxe", "Mine")],
                counts: [],
            };
        case GuideStep.MineCopper:
            return {
                pictures: [
                    place("pickaxe", "Seam"),
                    readPiece(FarmItem.CopperOre),
                ],
                counts: [],
            };
        case GuideStep.ForgeTool:
            return {
                pictures: [
                    place("forge", "Forge"),
                    tool
                        ? placePiece(
                              forgePictures[tool],
                              forgeOffers[tool].name,
                          )
                        : place("pickaxe", "Tool"),
                ],
                counts: offer
                    ? [
                          readPiece(FarmItem.CopperOre, ore, offer.copperOre),
                          readPiece(coinName, coins, offer.coins),
                      ]
                    : [],
            };
        //  A room's door while boarded, then what its room gives.
        case GuideStep.MineWorkings:
            return {
                pictures: [
                    place("pickaxe", "Workings"),
                    readPiece(FarmItem.Coal),
                ],
                counts: siteBuild ? siteCost : [],
            };
        case GuideStep.CrossDrift:
            return {
                pictures: [
                    place("road", "Bridge"),
                    readPiece(FarmItem.IronOre),
                ],
                counts: siteBuild ? siteCost : [],
            };
        case GuideStep.HireMiner:
            return {
                pictures: [
                    place("cottage", hillHouseRules[HillHouse.Carter].villager),
                    readPiece(FarmItem.CopperOre),
                ],
                counts: [],
            };
        case GuideStep.CutVein:
            return {
                pictures: [
                    place("pickaxe", "Vein"),
                    readPiece(FarmItem.Amethyst),
                ],
                counts: siteBuild ? siteCost : [],
            };
        //  With no order that counts: the market's stall, and its coins.
        case GuideStep.BestOrder:
            return {
                pictures: [place("stall", "Market"), readPiece(coinName)],
                counts: [],
            };
    }
}

/** The picture of what each hill house's villager works at. */
const hillWorks: Record<HillHouse, () => GoalPiece> = {
    [HillHouse.Stallkeeper]: () => placePiece(goalPictures.stall, "Stall"),
    [HillHouse.QuayHand]: () => placePiece(goalPictures.ship, "Ship"),
    [HillHouse.Carter]: () => placePiece(goalPictures.cart, "Cart"),
};

/** The house whose villager each hire step hires, but Elsie's, whose
 *  step pictures the bakery she works. */
const hireSteps: Partial<Record<PlateStep, VillageHouse>> = {
    [GuideStep.HireFarmhand]: VillageHouse.Farmhand,
    [GuideStep.HireWoodcutter]: VillageHouse.Woodcutter,
    [GuideStep.HireCartDriver]: VillageHouse.CartDriver,
};

/** The picture of what each village house's villager works at. */
const houseWorks: Record<VillageHouse, () => GoalPiece> = {
    [VillageHouse.Farmhand]: () => placePiece(goalPictures.plot, "Plots"),
    [VillageHouse.Woodcutter]: () => readPiece(FarmItem.Wood),
    [VillageHouse.Baker]: () => readPiece(FarmItem.BreadPudding),
    [VillageHouse.CartDriver]: () => placePiece(goalPictures.cart, "Cart"),
};

/** What the plate draws while the trust's goal rests on a request: its
 *  words, its first lack then the trust it pays, and its goods held
 *  against asked. */
interface RequestParts extends PlateParts {
    words: GoalWords;
}

/** The request the trust's goal rests on, by name, and what the bag
 *  holds of each good it asks, in its order. */
interface RestingRequest {
    name: string;
    held: readonly number[];
}

/** The pinned request the trust's goal rests on now, or null. */
function readRestingRequest(world: World): RestingRequest | null {
    const request = findRestingRequest(world);
    const character = findPlayersCharacter(world);
    if (!request || !character) return null;
    return {
        name: request.name,
        held: Object.keys(request.items).map((item) =>
            countItem(character, item),
        ),
    };
}

//  Hay Day's order board shows each order's goods held against asked
//  while its crops grow, so the step row waits on a request in kind.
/** The plate's parts for `resting`: its words, its first good then the
 *  trust it pays, and its goods held against asked; or null. */
function readRequestParts(resting: RestingRequest | null): RequestParts | null {
    const request = resting && farmRequestsByName.get(resting.name);
    if (!resting || !request) return null;
    const items = Object.entries(request.items);
    const counts = items.flatMap(([item, need], index) =>
        isFarmItem(item)
            ? [readPiece(item, resting.held[index] ?? 0, need)]
            : [],
    );
    const [first] = items.flatMap(([item]) => (isFarmItem(item) ? [item] : []));
    return {
        words: readRequestWords(request),
        pictures: first && [readPiece(first), readPiece(reputationName)],
        counts,
    };
}

/** The order the best-paying order's plate shows: which, what it still
 *  pays, and each good it asks, given and held against asked. */
interface ShownOrder {
    kind: OrderKind;
    name: string;
    coins: number;
    counts: readonly (readonly [FarmItem, number, number])[];
    /** A ship's order while the ship's own card shows beside the plate,
     *  which then counts the crates and the pay alone. */
    isBesideCard: boolean;
    /** The name of the map it is filled on, where the player stands on
     *  another, so it does not read as this map's. */
    elsewhere?: string;
}

/** The best-paying order the plate shows now, or null for none. */
export function readShownOrder(world: World): ShownOrder | null {
    const character = findPlayersCharacter(world);
    const order = character && findShownOrder(world, character);
    if (!character || !order) return null;
    const counts = Object.entries(order.asked).flatMap(([item, need]) =>
        isFarmItem(item) && need
            ? [
                  [
                      item,
                      Math.min(
                          need,
                          (order.given[item] ?? 0) + countItem(character, item),
                      ),
                      need,
                  ] as const,
              ]
            : [],
    );
    return {
        kind: order.kind,
        name: order.name,
        coins: order.coins,
        counts,
        isBesideCard: order.kind === OrderKind.Ship && isShipCardShown(world),
        elsewhere:
            order.map === world.get(FarmMapTrait)?.map
                ? undefined
                : mapNames[order.map],
    };
}

/** The plate's parts for the best-paying order `shown`: its words, its
 *  first good then the coins, and its goods held against asked; or null
 *  with none. */
export function readOrderParts(shown: ShownOrder | null): RequestParts | null {
    if (!shown) return null;
    const request =
        shown.kind === OrderKind.Request
            ? farmRequestsByName.get(shown.name)
            : undefined;
    //  Beside the ship's card, its words alone: one pair of numbers per
    //  crate on screen, the card's.
    if (shown.isBesideCard) return { words: readShipOrderWords(), counts: [] };
    const words =
        shown.kind === OrderKind.Ship
            ? readShipOrderWords(shown.coins, shown.elsewhere)
            : request && readRequestWords(request, shown.elsewhere);
    if (!words) return null;
    const [first] = shown.counts;
    return {
        words,
        pictures: first && [readPiece(first[0]), readPiece(coinName)],
        counts: shown.counts.map(([item, held, need]) =>
            readPiece(item, held, need),
        ),
    };
}

/** What `GoalCard` takes: a step the chain draws, and the first loop's
 *  harvest. */
interface GoalCardProps extends Pick<GuideViewProps, "harvest"> {
    step: PlateStep;
}

/** The pressed Route step's words on `world`, or null for none. */
function readPressedWords(world: World): PressedWords | null {
    const end = world.get(TrackedStepTrait)?.end;
    const pip = end && findPip(end);
    if (!end || !pip) return null;
    const led = guideSteps.indexOf(readLedStep(world));
    return {
        name: readPipName(pip),
        isDone: isTrackedStepDone(world),
        isLedElsewhere: led < guideSteps.indexOf(findPipNamedStep(end)),
    };
}

/** The tick the plate draws before a pressed step done, as a gate's card
 *  ticks a step met. */
function DoneTick() {
    return (
        <Text size="base" className="font-bold text-[#b9f08a]">
            ✓
        </Text>
    );
}

/** The goal in the corner: the next mission alone, as its title and
 *  the picture of where it is done, and a press on it opens the route,
 *  where every step stands with its progress. A pressed Route step done
 *  shows its name ticked, before the chain's goal comes back. */
function GoalCard({ step, harvest }: GoalCardProps) {
    const world = useWorld();
    const parts = usePlateParts(step, harvest);
    const buyingWoodlot = useWorldRead(() => isBuyingWoodlot(world, step));
    const hireBackHour = useWorldRead(() => readHireBackHour(world, step));
    const shipDockHour = useWorldRead(() => readShipDockHour(world, step));
    const words = readGoalWords(step, harvest, {
        buyingWoodlot,
        hireBackAt:
            hireBackHour === undefined ? undefined : formatHour(hireBackHour),
        shipDocksAt:
            shipDockHour === undefined ? undefined : formatHour(shipDockHour),
    });
    const pressed = useWorldRead(() => readPressedWords(world));
    const trackWait = useWorldRead(() => readTrackWaitWords(world));
    const resting = readRequestParts(
        useWorldRead(() => readRestingRequest(world)),
    );
    const order = readOrderParts(
        useWorldRead(() =>
            step === GuideStep.BestOrder ? readShownOrder(world) : null,
        ),
    );
    const shown = resting ?? order;
    const isDone = pressed?.isDone === true;
    const { pictures } = isDone || trackWait ? {} : (shown ?? parts);
    const plateWords = trackWait ?? shown?.words ?? words;
    const title = isDone && pressed ? pressed.name : plateWords.title;
    const tone = readGuideTone(step);
    return (
        <Hud>
            <GoalColumnPanel
                className={tone.cardClass}
                plateRef={chainPlateRef}
            >
                <GoalPlate
                    title={title}
                    badge={
                        isDone ? (
                            <DoneTick />
                        ) : (
                            <>
                                {tone.isStarred && !trackWait && (
                                    <MilestoneStar />
                                )}
                                <MissionIcon piece={pictures?.[0]} />
                            </>
                        )
                    }
                    //  Satisfactory's HUD milestone opens its tier's list:
                    //  the plate opens the far goal.
                    onPress={openRoute}
                    pressLabel={routeLabel}
                />
            </GoalColumnPanel>
        </Hud>
    );
}

/** What `readMarkerPicture` reads beside the step: the first crop's
 *  harvest, whether a source gives wood, the weapon in hand, and whether
 *  the step buys the woodlot. */
interface MarkerPictureOptions {
    harvest: FarmItem;
    isWood: boolean;
    weapon: WeaponName;
    buyingWoodlot: boolean;
}

/** What the marker draws over each step's target: the result the goal
 *  gives, the place it builds, or at the training dummy the weapon trained
 *  with, by the weapon bar's own picture of it. */
function readMarkerPicture(
    step: GuideStep,
    { harvest, isWood, weapon, buyingWoodlot }: MarkerPictureOptions,
) {
    switch (step) {
        case GuideStep.PullAxe:
            return { image: goalPictures.axe, label: "The axe" };
        case GuideStep.FellOaks:
            return { image: goalPictures.tree, label: "Oak" };
        case GuideStep.CraftWeapon:
            return { image: goalPictures.forge, label: "Craft" };
        //  The breaking dummy's goal pictures the
        //  weapon made, not the dummy; an enemy's, the weapon to strike it.
        case GuideStep.TrainPost:
        case GuideStep.DodgeDummy:
        case GuideStep.ClearLane:
        case GuideStep.ClearYard:
        case GuideStep.ClearStall:
        case GuideStep.ClearMeadow: {
            const { icon, label } = findWeapon(weapon);
            return {
                image: `${import.meta.env.BASE_URL}${icon}`,
                label,
            };
        }
        case GuideStep.TravelFarm:
            return { image: goalPictures.road, label: "Road" };
        case GuideStep.TakeHoe:
            return { image: goalPictures.hoe, label: "The hoe" };
        case GuideStep.Till:
            return { image: goalPictures.plot, label: "Plot" };
        case GuideStep.Water:
            return { image: goalPictures.wateringCan, label: "Water" };
        case GuideStep.Sow:
        case GuideStep.Grow:
        case GuideStep.Harvest:
            return readCount(harvest);
        case GuideStep.Sell:
            return readCount(coinName);
        case GuideStep.Travel:
            return { image: goalPictures.road, label: "Road" };
        case GuideStep.Hire:
        case GuideStep.Bake:
            return readCount(FarmItem.Bread);
        case GuideStep.MeetElder:
            return { image: goalPictures.greeting, label: "Elder" };
        case GuideStep.Gather:
            return readCount(isWood ? FarmItem.Wood : FarmItem.Stone);
        case GuideStep.BuildMill:
            return { image: goalPictures.mill, label: "Mill" };
        case GuideStep.Grind:
            return readCount(FarmItem.Flour);
        case GuideStep.BuildBakery:
            return { image: goalPictures.bakery, label: "Bakery" };
        case GuideStep.RepairFarmhand:
        case GuideStep.RepairWoodcutter:
        case GuideStep.RepairBaker:
        case GuideStep.RepairCartDriver:
            return { image: goalPictures.cottage, label: "House" };
        case GuideStep.HireFarmhand:
        case GuideStep.HireWoodcutter:
            return buyingWoodlot
                ? { image: goalPictures.tree, label: "Woodlot" }
                : { image: goalPictures.cottage, label: "Hire" };
        case GuideStep.BuildVillageBakery:
        case GuideStep.HireBaker:
            return { image: goalPictures.bakery, label: "Bakery" };
        case GuideStep.HireCartDriver:
        case GuideStep.CartRun:
            return { image: goalPictures.cart, label: "Cart" };
        case GuideStep.FillOrder:
            return readCount(harbourOrder.item);
        case GuideStep.TravelHarbour:
            return { image: goalPictures.road, label: "Road" };
        case GuideStep.MeetHarbour:
            return { image: goalPictures.greeting, label: "Harbourmaster" };
        case GuideStep.BuildQuay:
            return { image: goalPictures.ship, label: "Quay" };
        case GuideStep.LoadShip:
            return { image: goalPictures.ship, label: "Ship" };
        case GuideStep.OpenHill:
            return { image: goalPictures.cottage, label: "Hill" };
        case GuideStep.RepairStallkeeper:
        case GuideStep.RepairQuayHand:
        case GuideStep.RepairCarter:
            return { image: goalPictures.cottage, label: "House" };
        case GuideStep.HireStallkeeper:
        case GuideStep.HireQuayHand:
        case GuideStep.HireMiner:
            return { image: goalPictures.cottage, label: "Hire" };
        case GuideStep.BuildCraftStreet:
            return { image: goalPictures.crate, label: "Shops" };
        case GuideStep.ShipOnItsOwn:
            return { image: goalPictures.larder, label: "Store" };
        case GuideStep.TravelMine:
            return { image: goalPictures.road, label: "Road" };
        case GuideStep.MineCopper:
            return readCount(FarmItem.CopperOre);
        case GuideStep.ForgeTool:
            return { image: goalPictures.forge, label: "Forge" };
        case GuideStep.MineWorkings:
            return readCount(FarmItem.Coal);
        case GuideStep.CrossDrift:
            return readCount(FarmItem.IronOre);
        case GuideStep.CutVein:
            return readCount(FarmItem.Amethyst);
        case GuideStep.BestOrder:
            return readCount(coinName);
        case GuideStep.FillRequests:
        case GuideStep.Done:
            return readCount(reputationName);
    }
}

/** Metres over its target's foot the marker's picture floats, clear of
 *  what it marks, and the metres across its ring: a plot is wide. */
const markerShapes: Partial<
    Record<GuideStep, { height: number; size: number }>
> = {
    //  Over the stump's handle and the bench's top. An oak's ring is as
    //  wide as the grass parted round its roots, so it shows past the
    //  crown from the glade's high camera.
    [GuideStep.PullAxe]: { height: 2.2, size: 1.6 },
    [GuideStep.FellOaks]: { height: 4.2, size: 3.2 },
    [GuideStep.CraftWeapon]: { height: 2, size: 2.4 },
    //  Just over the dummy's hat, so the picture reads as the dummy's,
    //  its ring hugging the dummy's foot.
    [GuideStep.TrainPost]: { height: 2.2, size: 1 },
    //  Over the dummy's raised arm, its ring hugging its foot.
    [GuideStep.DodgeDummy]: { height: 2.6, size: 1.2 },
    [GuideStep.TravelFarm]: { height: 2.2, size: 2.4 },
    //  Over an enemy's head, its ring round its foot.
    [GuideStep.ClearLane]: { height: 2.6, size: 1.6 },
    [GuideStep.ClearYard]: { height: 2.6, size: 1.6 },
    //  Over the hoe's handle, as over the stump's.
    [GuideStep.TakeHoe]: { height: 2, size: 1.4 },
    [GuideStep.Till]: { height: 2, size: 10 },
    [GuideStep.Sow]: { height: 2, size: 10 },
    [GuideStep.Water]: { height: 2, size: 10 },
    [GuideStep.Grow]: { height: 2.4, size: 10 },
    [GuideStep.Harvest]: { height: 2.4, size: 10 },
    [GuideStep.ClearStall]: { height: 2.6, size: 1.6 },
    [GuideStep.Sell]: { height: 3.2, size: 2 },
    //  A stump or a rock is knee-high; a marker at a building's height
    //  floated a metre and a half over it.
    [GuideStep.Gather]: { height: 1.3, size: 1.6 },
    [GuideStep.ClearMeadow]: { height: 2.6, size: 1.6 },
    [GuideStep.BuildMill]: { height: 3.4, size: 2 },
    [GuideStep.Grind]: { height: 3.4, size: 2 },
    [GuideStep.BuildBakery]: { height: 3.4, size: 2 },
    //  Over the board's line, which stands on the board's top.
    [GuideStep.FillRequests]: { height: 4.6, size: 2.2 },
    [GuideStep.Bake]: { height: 3.4, size: 2 },
    [GuideStep.BuildVillageBakery]: { height: 3.4, size: 2 },
    //  Over the greeter's head, as the keeper's line stands.
    [GuideStep.MeetElder]: { height: 2.6, size: 1.6 },
    //  Over a village house's roof, as wide as its front.
    [GuideStep.RepairFarmhand]: { height: 4.6, size: 3 },
    [GuideStep.RepairWoodcutter]: { height: 4.6, size: 3 },
    [GuideStep.RepairBaker]: { height: 4.6, size: 3 },
    [GuideStep.RepairCartDriver]: { height: 4.6, size: 3 },
    //  Over the road's end, as wide as the path.
    [GuideStep.Travel]: { height: 2.2, size: 2.4 },
    [GuideStep.MeetHarbour]: { height: 2.6, size: 1.6 },
    //  Over a site's gate or fence, as wide as the lane it shuts.
    [GuideStep.BuildQuay]: { height: 3.2, size: 2.4 },
    [GuideStep.OpenHill]: { height: 3.2, size: 2.4 },
    [GuideStep.BuildCraftStreet]: { height: 3.2, size: 2.4 },
    //  Over the pier's head where the ship moors.
    [GuideStep.LoadShip]: { height: 2.6, size: 2 },
    [GuideStep.RepairStallkeeper]: { height: 4.6, size: 3 },
    [GuideStep.RepairQuayHand]: { height: 4.6, size: 3 },
    [GuideStep.RepairCarter]: { height: 4.6, size: 3 },
    [GuideStep.ShipOnItsOwn]: { height: 2.4, size: 1.6 },
    //  Over a seam's crown of rock, and over the anvil.
    [GuideStep.MineCopper]: { height: 2.6, size: 2 },
    [GuideStep.ForgeTool]: { height: 3, size: 2 },
};
const markerShape = { height: 2.6, size: 1.8 };

//  A press prompt sits just over its thing, and the goal's picture
//  stands above where the prompt would stand, never between the two,
//  while the player walks up, before the picture steps back for the
//  prompt.
//  ponytail: a floor in metres from the common reach's prompt and a 960
//  by 540 shot's plate heights, since the prompt's plate keeps its pixels
//  while the world scales; a world tag the engine stacks over another
//  would make it exact.
/** Metres over the ground the marker's picture stands at least: over the
 *  foot of a press prompt at the kit's reach, its plate and a gap. */
const overPromptHeight = readFarmPromptHeight(kitPressReach) + 1.3;

/** Metres over its target's foot the guide's picture floats at `step`'s
 *  shape. The post's call stands beside the dummy, not over it, so its
 *  picture needs no floor over a prompt. */
export function readGuideMarkerHeight(step: GuideStep) {
    const { height } = markerShapes[step] ?? markerShape;
    return step === GuideStep.TrainPost
        ? height
        : Math.max(height, overPromptHeight);
}

/** Metres over the ground the felling's count stands on its ring's near
 *  edge, clear of the grass parted round the roots. */
const countLift = 0.2;

/** The step whose own place a source of `need` is, whose marker shape it
 *  takes: a rock or a stump the gather's, the plot the sowing's, the mill
 *  the grind's and the stall the sale's. */
function readSourceStep(need: GuideNeed, isPlot: boolean) {
    if (isPlot) return GuideStep.Sow;
    if (need === FarmItem.Flour) return GuideStep.Grind;
    if (need === coinsNeed) return GuideStep.Sell;
    return GuideStep.Gather;
}

//  The picture floats at a goal's height, far over a pea, so in a fight
//  it lands on the player's own head; the enemy's bar marks it then.
/** Whether the guide's goal is an enemy that is awake now: one that has
 *  noticed the player, as its health bar shows. */
export const isGoalEnemyAwake = (world: World) =>
    isEnemyAwake(findPictureWaypoint(world)?.entity);

/** What `Marker` takes: the chain's step and the first loop's harvest,
 *  and the line the dog says now. */
interface GuideMarkerProps extends GuideViewProps {
    dogLine: DogLineName | null;
    /** Whether the dog says the goal's line again while it waits undone. */
    isDogRepeating?: boolean;
}

/** The one marker over the guide's target, and the dog that leads to it
 *  from afar. */
export function GuideMarker({
    step: ledStep,
    harvest,
    dogLine,
    isDogRepeating,
}: GuideMarkerProps) {
    const world = useWorld();
    const isDodged = useWorldRead(() => isDodgeResting(world, ledStep));
    //  The target is the road already, so its marker takes the road's look.
    const step = isDodged ? GuideStep.TravelFarm : ledStep;
    const markerWords = useWorldRead(() => readMarkerWords(world, ledStep));
    //  The dog's line stands alone over its showing.
    const isShowing = useWorldRead(
        () =>
            (world.get(DodgeShowingTrait)?.act ?? ShowingAct.None) !==
            ShowingAct.None,
    );
    const target = useWorldRead(() => {
        const waypoint = findPictureWaypoint(world);
        const entity = waypoint?.entity;
        return {
            at: readMarkFoot(world, entity),
            //  A stump and an oak give wood; a rock and a boulder stone.
            isWood: isWoodSource(entity),
            need: waypoint?.need,
            isResting: !!waypoint?.isResting,
            isPlot: !!entity?.has(PlotTrait),
            isEnemyAwake: isGoalEnemyAwake(world),
            roadOffset: readRoadOffset(world, entity),
            //  Its own prompt names the thing, so the picture steps back.
            isPressed: !!entity && isPressedNow(world, entity),
        };
    });
    const felled = useWorldRead(() => readFelledOaks(world));
    const buyingWoodlot = useWorldRead(() => isBuyingWoodlot(world, step));
    //  The bench hands the made weapon over into the hand.
    const held = useWorldRead(() => {
        const character = findPlayersCharacter(world);
        return (
            (character && readTrait(character, WeaponTrait)?.held) ??
            WeaponName.Sword
        );
    });
    const lead = useWorldRead(() => readGuideLead(world));
    const tone = readGuideTone(step);
    const shaped = target.need
        ? readSourceStep(target.need, target.isPlot)
        : step;
    const { size } = markerShapes[shaped] ?? markerShape;
    const height = readGuideMarkerHeight(shaped);
    const isUnderPlate = useIsUnderPlate(target.at, height);
    const rest = useWorldRead(() => findDogRest(world));
    //  Keyed, so the dog that led to a goal is the one that rests by it.
    if (!target.at)
        return (
            rest && (
                <>
                    <GuideDog key="dog" target={rest} line={null} isResting />
                </>
            )
        );
    //  At a source the marker shows what it gives, as a picture of the
    //  goal's lack, and stands at a source's height, not the goal's.
    const { image, label } = target.need
        ? readCount(target.need === coinsNeed ? coinName : target.need)
        : readMarkerPicture(step, {
              harvest,
              isWood: target.isWood,
              weapon: held,
              buyingWoodlot,
          });
    //  The felling's count stands small at
    //  the ring by the trunk, never as a tile over the crown, so the ring
    //  shows alone and the count sits on its near edge.
    const isCounting = step === GuideStep.FellOaks;
    //  A source a tracked good leads to keeps its own picture alone.
    const words = target.need ? null : markerWords;
    //  The dodge lesson asks for no strike, so no sword stands over the
    //  dummy: its line alone, or the ring while it says nothing.
    const isDodgeLesson = step === GuideStep.DodgeDummy && !target.need;
    const isWordsAlone = isDodgeLesson && words !== null;
    const isRoadOut = step === GuideStep.TravelFarm && words !== null;
    return (
        <>
            <GoalMarker
                position={target.at}
                image={isCounting || isDodgeLesson ? undefined : image}
                label={label}
                height={height}
                size={size}
                colour={tone.colour}
                resting={target.isResting}
                hidden={target.isPressed || isUnderPlate}
                className={
                    isCounting ||
                    (isDodgeLesson && !isWordsAlone) ||
                    isRoadOut ||
                    isShowing ||
                    target.isEnemyAwake ||
                    (!!target.roadOffset &&
                        isMarkerOverCharacter(target.roadOffset, height))
                        ? "hidden"
                        : `${farmPromptClass} ${tone.cardClass} flex-row items-center gap-1 px-1 py-1`
                }
            >
                {tone.isStarred && !target.isResting && <MilestoneStar />}
                {isWordsAlone && (
                    <Text className="px-1 text-sm font-bold whitespace-nowrap text-inherit">
                        {words}
                    </Text>
                )}
            </GoalMarker>
            {isDodged && <DodgedTag />}
            {isRoadOut && dogLine !== "road" && (
                <RoadOutMark
                    position={[
                        target.at[0],
                        target.at[1] + height,
                        target.at[2],
                    ]}
                    image={image}
                    words={words}
                />
            )}
            {isCounting && (
                <WorldTag
                    position={[
                        target.at[0],
                        target.at[1] + countLift,
                        target.at[2] + size / 2,
                    ]}
                    className={`${farmPromptClass} ${tone.cardClass} px-1.5 py-0`}
                >
                    <Text tabular className="text-sm font-bold text-inherit">
                        {`${felled} / ${gladeOaksToFell}`}
                    </Text>
                </WorldTag>
            )}
            {step === GuideStep.TrainPost && !target.need && (
                <>
                    <PostPrompt position={target.at} />
                    <PostPips position={target.at} className={tone.cardClass} />
                </>
            )}
            {lead && <GoalLead target={lead} near={size / 2 + 2} />}
            <GuideDog
                key="dog"
                target={lead ?? target.at}
                line={dogLine}
                repeatsLine={isDogRepeating}
                isPostLesson={
                    step === GuideStep.TrainPost &&
                    !target.need &&
                    //  The dog leads to the post itself, its lead the
                    //  post's own foot where it has one.
                    (!lead ||
                        Math.hypot(
                            lead[0] - target.at[0],
                            lead[2] - target.at[2],
                        ) < 0.5)
                }
            />
        </>
    );
}

/** The dodge's praise over the dummy while it rests beaten. */
function DodgedTag() {
    const world = useWorld();
    const at = useWorldRead(() => readFoot(findDummy(world)));
    if (!at) return null;
    const { height } = markerShapes[GuideStep.DodgeDummy] ?? markerShape;
    return (
        <WorldTag
            position={[at[0], at[1] + height, at[2]]}
            className={farmPromptClass}
        >
            <Text className="text-sm font-bold whitespace-nowrap text-inherit">
                {dodgeCues.dodged}
            </Text>
        </WorldTag>
    );
}

/** What `RoadOutMark` takes: the marker's point, picture and words. */
interface RoadOutMarkProps {
    position: Position;
    image: string | undefined;
    words: string;
}

/** Across, in HUD units, the road out's picture on its plate. */
const roadOutSize = 40;

//  A `WorldTag` leaves the screen with its point, so from the glade's
//  south half nothing named the way out.
/** The road out's picture and words over it, held at the screen's edge and
 *  pointing to it while the road is off the screen. */
const RoadOutMark = ({ position, image, words }: RoadOutMarkProps) => (
    <WorldMarker
        x={position[0]}
        y={position[1]}
        z={position[2]}
        size={roadOutSize}
        label={words}
        textSize={18}
        showDistance={false}
        className="text-[#fff1cf]"
    >
        {/*  The plate of `farmPromptClass`, as every marker's picture has. */}
        <rect
            x={1}
            y={1}
            width={roadOutSize - 2}
            height={roadOutSize - 2}
            rx={5}
            strokeWidth={2}
            className="fill-[#2a1a10]/85 stroke-[#c99a4a]"
        />
        <image
            href={image}
            x={4}
            y={4}
            width={roadOutSize - 8}
            height={roadOutSize - 8}
            className="[image-rendering:pixelated]"
        />
    </WorldMarker>
);

/** Where the wind leads and the dog runs on to, or none, where the dog
 *  sits by the goal: a place at rest calls nobody across the map, and one
 *  the player stands at needs no lead. */
function readGuideLead(world: World) {
    const waypoint = findPictureWaypoint(world);
    const at = readFoot(waypoint?.entity);
    if (!waypoint || !at) return undefined;
    if (waypoint.isResting || isPressedNow(world, waypoint.entity))
        return undefined;
    return at;
}

//  Harvest Moon's villagers say a few words, once, where a picture
//  cannot: the keeper names what she buys, and the board asks for help.
//  A villager indoors or away by the road says nothing: its body stands
//  out of play behind the door or the exit.
const keepers = createQuery(StallKeeperTrait, Not(InactiveTrait));
const hands = createQuery(VillagerJobTrait, Not(InactiveTrait));
/** Every speaker but the villagers, whose line is Hazel's alone. */
const isAnyone = () => true;

/** Each villager's line: the step it explains, who says it, and how far
 *  over their foot it stands. Past the hire, Hazel points the player at
 *  the farm's land and Marigold at the stall's trade. */
const lines = [
    {
        step: GuideStep.Sell,
        text: "Wheat? I'll buy it!",
        speaker: keepers,
        height: 2.2,
    },
    {
        step: GuideStep.FillRequests,
        text: "Neighbours need a hand!",
        speaker: createQuery(RequestBoardTrait),
        height: 2.4,
    },
    {
        step: GuideStep.Bake,
        text: "Bread sells best!",
        speaker: keepers,
        height: 2.2,
    },
    {
        step: GuideStep.Travel,
        text: "The road's open!",
        speaker: hands,
        height: 2.2,
    },
];

/** Who says `step`'s line, in play, or undefined for none. */
export function findGuideSpeaker(world: World, step: GuideStep) {
    const line = lines.find((row) => row.step === step);
    return line
        ? findEntity(
              world,
              line.speaker,
              line.speaker === hands ? isFarmHand : isAnyone,
          )
        : undefined;
}

/** Seconds the board's line stands once requests pin. */
const boardLineSeconds = 6;

//  Stardew Valley's board marks a day a request is posted and says
//  nothing between: the board's line is said once, as the first requests
//  pin, for a few seconds, never over a board with nothing on it.
/** Whether the board's line shows at `step`: from the first time this
 *  page sees a request pinned at the board's goal, for its seconds of
 *  being seen, once. The guide mounts it, so a moment or the rain that
 *  hides the line a while pauses its seconds rather than spending them. */
function useBoardLine(step: GuideStep, isHidden: boolean) {
    const world = useWorld();
    const isPinned = useWorldRead(
        () => step === GuideStep.FillRequests && isBoardPinned(world),
    );
    const [isSpent, setIsSpent] = useState(false);
    const millisecondsLeftRef = useRef(boardLineSeconds * 1000);
    const isShowing = isPinned && !isHidden && !isSpent;
    useEffect(() => {
        if (!isShowing) return;
        const start = performance.now();
        const timer = setTimeout(
            () => setIsSpent(true),
            millisecondsLeftRef.current,
        );
        return () => {
            clearTimeout(timer);
            millisecondsLeftRef.current -= performance.now() - start;
        };
    }, [isShowing]);
    return isShowing;
}

/** What `Line` takes: the step, and whether the board's line is being
 *  said now. */
interface LineProps {
    step: GuideStep;
    isBoardSaid: boolean;
    isDogSpeaking: boolean;
}

/** Metres over a greeter's foot their line stands, over the head. */
const greetingLineHeight = 2.2;

/** The line a greeting step's greeter says over them, from the player
 *  reaching them until the guide moves on. */
function GreeterLine({ step }: Pick<GuideViewProps, "step">) {
    const world = useWorld();
    const map = isGreetingStep(step) ? greetingSteps[step] : null;
    const at = useWorldRead(() =>
        map && isGreeting(world) ? readFoot(findGreeter(world, map)) : null,
    );
    if (!map || !at) return null;
    return (
        <Saying
            text={greeters[map].line}
            position={at}
            height={greetingLineHeight}
        />
    );
}

/** The line the step's villager says, over them; the board's only as
 *  requests first pin. */
function Line({ step, isBoardSaid, isDogSpeaking }: LineProps) {
    const world = useWorld();
    const line = lines.find((row) => row.step === step);
    const at = useWorldRead(() =>
        line ? readFoot(findGuideSpeaker(world, step)) : null,
    );
    //  One voice at a time: the villager waits out the dog's line.
    if (!line || !at || isDogSpeaking) return null;
    if (step === GuideStep.FillRequests && !isBoardSaid) return null;
    return <Saying text={line.text} position={at} height={line.height} />;
}

//  A load's guide catches up on its first step, so no goal it has
//  already passed draws before then.
/** Whether the guide has read the land since the world was made. */
function useIsLandRead() {
    const world = useWorld();
    return useWorldRead(() => !!world.get(GuideTrait)?.isLandRead);
}

/** What `ChainMarker` takes: the chain's step and the first loop's
 *  harvest, whether a moment speaks, and whether the board's line has. */
interface ChainMarkerProps extends GuideViewProps {
    isMomentSpeaking: boolean;
    isBoardSaid: boolean;
}

/** The chain's marker and lines, once the guide has read the land. */
function ChainMarker({
    step,
    harvest,
    isMomentSpeaking,
    isBoardSaid,
}: ChainMarkerProps) {
    //  The dog names the road before the road's own words show, which
    //  stand where its bubble does.
    const dogLine = useDogLine();
    const world = useWorld();
    //  The dog says the goal's line again only while it is the one voice
    //  and leads to the chain's goal: no villager's line stands, and no
    //  good the player tracks takes the lead from the step it names.
    const isDogRepeating = useWorldRead(() => {
        const isVillagerSaying =
            lines.some((row) => row.step === step) &&
            !!readFoot(findGuideSpeaker(world, step)) &&
            (step !== GuideStep.FillRequests || isBoardSaid);
        return (
            !isMomentSpeaking &&
            !isVillagerSaying &&
            world.get(TrackedGoodTrait)?.item == null
        );
    });
    if (!useIsLandRead()) return null;
    return (
        <Views>
            <GuideMarker
                step={step}
                harvest={harvest}
                dogLine={dogLine}
                isDogRepeating={isDogRepeating}
            />
            {!isMomentSpeaking && (
                <Line
                    step={step}
                    isBoardSaid={isBoardSaid}
                    isDogSpeaking={dogLine !== null}
                />
            )}
            <GreeterLine step={step} />
        </Views>
    );
}

/** Once the guide is done, the mission is the first step not yet met
 *  of the shut gate on the player's map, until the gate opens. */
function GateMission({ step }: Pick<GuideViewProps, "step">) {
    const next = useWorldRead(readGateSteps)?.find(({ isDone }) => !isDone);
    if (!next) return null;
    return (
        <Hud>
            <GoalColumnPanel className={readGuideTone(step).cardClass}>
                <GoalPlate
                    title={next.title}
                    badge={<MissionIcon piece={next} />}
                    onPress={openRoute}
                    pressLabel={routeLabel}
                />
            </GoalColumnPanel>
        </Hud>
    );
}

/** The chain's goal card once the guide has read the land, and after the
 *  guide a shut gate's next step. */
export function ChainPlate({ step, harvest }: GuideViewProps) {
    if (!useIsLandRead()) return null;
    if (step === GuideStep.Done) return <GateMission step={step} />;
    return <GoalCard step={step} harvest={harvest} />;
}

/** The farming lesson's steps a player's own press ends: each passes
 *  with the glade's reward, at the home plot or at the stall. Growing ends
 *  on its own, and the hoe's pull is its own moment. */
const pressedLessonSteps: ReadonlySet<GuideStep> = new Set([
    GuideStep.Till,
    GuideStep.Sow,
    GuideStep.Water,
    GuideStep.Harvest,
    GuideStep.Sell,
]);

/** A workshop step the first batch taken ends: the workshop and the good
 *  its batch gives. */
interface CollectedLessonStep {
    workshop: string;
    item: FarmItem;
}

/** The workshop steps whose first batch taken passes them, each with the
 *  glade's reward at the workshop's door. */
const collectedLessonSteps: Partial<Record<GuideStep, CollectedLessonStep>> = {
    [GuideStep.Grind]: { workshop: mill.name, item: FarmItem.Flour },
    [GuideStep.Bake]: { workshop: bakery.name, item: FarmItem.Bread },
};

/** The glade's reward as a farming lesson step passes in play, never on
 *  the load that opens the farm past it. */
export function FarmLessonReward() {
    const world = useWorld();
    const step = useWorldRead(() => readGuideStep(world));
    const passed = useRef(step);
    const [reward, sounds] = useLessonReward();
    useEffect(() => {
        const from = passed.current;
        passed.current = step;
        const collected = collectedLessonSteps[from];
        if (collected) {
            //  A later goal that passed it, such as Hazel's hire, is no
            //  batch the player took.
            const character = findPlayersCharacter(world);
            if (
                guideSteps.indexOf(step) > guideSteps.indexOf(from) &&
                character &&
                countItem(character, collected.item) > 0
            )
                reward(findWorkshop(world, collected.workshop));
            return;
        }
        //  A kept hoe is a farmer's from before the lesson, and a crop
        //  that ripened unwatered passed the watering with no press.
        if (!pressedLessonSteps.has(from) || isHoeKept(world)) return;
        if (from === GuideStep.Water && step !== GuideStep.Grow) return;
        const index = guideSteps.indexOf(step);
        if (
            index <= guideSteps.indexOf(from) ||
            index > guideSteps.indexOf(GuideStep.Gather)
        )
            return;
        reward(
            from === GuideStep.Sell
                ? world.queryFirst(StallTrait)
                : findHomePlot(world),
        );
    }, [step]);
    return sounds;
}

/** The first session's guide: one marker, the goal card, a villager's
 *  line where one is needed. */
export function FirstGuide() {
    const world = useWorld();
    const step = useWorldRead(() => readLedStep(world));
    const harvest = farmCrops[useFirstCrop(step)].item;
    //  One marker at a time: a moment, where one holds it, in the
    //  chain's place. A cue takes the plate's step row alone, so the
    //  chain keeps its marker under it. One read searches for the marker
    //  and hands it to the plate, the line and the marker alike.
    const {
        marking,
        plate: plateMoment,
        speaking,
    } = useWorldRead(() => readHudMoments(world));
    const moment = marking?.moment ?? null;
    //  A good the player tracks is their own ask, so it keeps the marker
    //  and the dog; a moment keeps its plate and its line.
    //  A pressed step holds the marker through its done beat too, so no
    //  lesson's marker shows under its tick.
    const isTracking = useWorldRead(() => isAskMarking(world));
    //  A pressed Route step is the player's own ask too, so its words
    //  take the plate from a lesson's, as a tracked good's wait does.
    const isAskHolding = useWorldRead(() => isAskOnPlate(world));
    const isMomentSpeaking = speaking !== null;
    const isBoardSaid = useBoardLine(step, moment !== null || isMomentSpeaking);
    //  The welcome card names the next step, so the plate waits for it.
    const isWelcomeShown = useIsWelcomeShown();
    const isPlateShown = useIsHudPieceShown(HudPiece.GoalPlate);
    const [isGoalLow, setIsGoalLow] = useState(false);
    return (
        <>
            {marking && !isTracking ? (
                <MomentMarker marking={marking} />
            ) : (
                <ChainMarker
                    step={step}
                    harvest={harvest}
                    isMomentSpeaking={isMomentSpeaking}
                    isBoardSaid={isBoardSaid}
                />
            )}
            {isWelcomeShown || !isPlateShown ? null : plateMoment &&
              !isAskHolding ? (
                <MomentPlate moment={plateMoment} />
            ) : (
                <ChainPlate step={step} harvest={harvest} />
            )}
            <MomentLine moment={speaking} />
            <Views>
                <FarmLessonReward />
                <GoalBandWatch onChange={setIsGoalLow} />
            </Views>
            <MoveCoach />
            <GladeThought isGoalLow={isGoalLow} />
            <BagCoach />
            <FightLessonCoach />
            <VillageCheer />
            <RoadCheer from={FarmMap.Village} to={FarmMap.Harbour} />
            <RoadCheer from={FarmMap.Harbour} to={FarmMap.Mine} />
        </>
    );
}
