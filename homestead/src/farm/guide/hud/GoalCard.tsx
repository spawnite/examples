import { Hud, Text, useWallet, useWorld, useWorldRead } from "@spawnite/engine";
import { GoalColumnPanel } from "../../GoalColumnPanel";
import { chainPlateRef } from "../../oakGoalRing";
import {
    createQuery,
    findEntity,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countItem, useItemCount } from "@spawnite/engine/inventory";
import {
    BuildStageTrait,
    DebrisKind,
    DebrisTrait,
    GatherableKind,
    GatherableTrait,
    GoalPlate,
    WorkshopTrait,
    type GoalPiece,
    type WorkshopRecipe,
} from "../../../kits/diorama-village";
import { openRoute, routeLabel } from "../../bookStore";
import { placePiece, readPiece } from "../../countLooks";
import { goalPictures } from "../../goalPictures";
import { forgeOffers } from "../../craftStreet";
import { findCheapestForging } from "../../forge";
import { forgePictures } from "../../ForgePanel";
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
} from "../../goalPlate";
import { FarmCrop } from "../../crops";
import { readPlotCrop } from "../../fieldsJob";
import {
    findGuideTarget,
    isTrackedStepDone,
    findHomePlot,
    findPlayersCharacter,
    findRestingRequest,
    readHouseStageAnywhere,
    readVillageBakeryStage,
    GuideStep,
    guideSteps,
    readLedStep,
    TrackedStepTrait,
    houseSteps,
    isHouseStep,
    isWorkshopBusy,
    hillHireSteps,
    hillHouseSteps,
    readHarbourBuild,
    readMouthBuild,
    isBuyingWoodlot,
    readHireBackHour,
    readShipDockHour,
} from "../../guide";
import { readCostLeft } from "../buildCosts";
import { formatHour, isShipCardShown } from "../../HarbourQuay";
import { findShownOrder, OrderKind } from "../../bestOrder";
import { HillHouse, hillHouseRules } from "../../hill";
import { quayRules } from "../../quay";
import { houseRules, VillageHouse } from "../../houses";
import { MilestoneStar, MissionIcon, readGuideTone } from "../../guideTones";
import { jobRules } from "../../farmJob";
import { FarmItem, isFarmItem } from "../../items";
import { coinName, reputationName } from "../../Pickups";
import { PlotMachine } from "../../plot";
import { readTrackWaitWords } from "../../track";
import { FarmMapTrait, mapNames } from "../../maps";
import { harbourOrder } from "../../harbourRoad";
import { farmRequestsByName, readReputation } from "../../requests";
import { bakery, mill, villageBakery } from "../../workshops";
import { postPicture } from "../../PostGoal";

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
export interface GuideViewProps {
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
export function useFirstCrop(step: GuideStep) {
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
export const isWoodSource = (entity: Entity | undefined) =>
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
export function GoalCard({ step, harvest }: GoalCardProps) {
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
