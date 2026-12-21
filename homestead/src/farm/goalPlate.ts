import type { GoalChapter, VillagerRequest } from "../kits/diorama-village";
import { handName } from "./farmJob";
import { greeters } from "./greeters";
import {
    findSpanStep,
    guideSteps,
    GuideStep,
    readChapterStep,
    type StepSpan,
} from "./guide";
import type { World } from "@spawnite/engine/core";
import { bakery, isWorkshopBuilt, mill } from "./workshops";
import {
    harbourOrderCoins,
    isBakeryStaffed,
    isFirstCartRunComplete,
} from "./harbourRoad";
import { HillHouse, hillHouseRules, hillLandmark } from "./hill";
import { houseRules, VillageHouse, type HouseRules } from "./houses";
import { FarmItem, itemNames, itemPrices } from "./items";
import { FarmMap, isMapOpen } from "./maps";
import {
    isDriftCrossed,
    isMinerHired,
    isMouthSeamMined,
    isVeinCut,
    isWorkingsMined,
} from "./mine";
import { isAnyForged } from "./forged";
import { isShipLoadedByHand, isTownRunning } from "./mineRoad";
import { gladeOaksToFell } from "./gladeGoals";

//  The goal plate's words, as the objective page's step table names each
//  step.
//  A step added to the chain adds its row here, and the checker asks for
//  it.

/** A step's words on the plate: the step, what it gives, and what fills
 *  its counts where the plate says so. */
export interface GoalWords {
    title: string;
    gain: string;
    /** Whether `gain` says what to do or what the step waits on, as
     *  `GoalPlate` takes it. */
    isGainKept?: boolean;
    note?: string;
}

/** What the plate says of a pressed Route step: its name once each of
 *  its steps is done, and while it leads to a step before the one its name
 *  says, its then, such as "Then hire Alder" under "Repair Alder's
 *  house". */
export interface PressedWords {
    name: string;
    isDone: boolean;
    isLedElsewhere: boolean;
}

/** `name` as the plate's then: "Hire Alder" as "Then hire Alder". */
const readThen = (name: string) =>
    `Then ${name.charAt(0).toLowerCase()}${name.slice(1)}`;

/** The plate's second line: "Done", a pressed step's then, what the
 *  goal's lead waits on, or the step's own gain; and whether it says what
 *  to do or what the step waits on, which a phone keeps on the screen. */
export function readPlateGain(
    pressed: PressedWords | null,
    goalWait: string | null,
    gain: string,
): Pick<GoalWords, "gain" | "isGainKept"> {
    if (pressed?.isDone) return { gain: "Done", isGainKept: false };
    if (pressed?.isLedElsewhere)
        return { gain: readThen(pressed.name), isGainKept: true };
    if (goalWait !== null) return { gain: goalWait, isGainKept: true };
    return { gain, isGainKept: false };
}

/** A soft hyphen: where a word too long for the plate's line breaks,
 *  drawn as a hyphen there and as nothing where the word fits. */
export const softHyphen = "\u00AD";

/** `words` without their soft hyphens, for a reader's label. */
export const stripSoftHyphens = (words: string) =>
    words.replaceAll(softHyphen, "");

/** A step the plate draws: every one but the chain's end. */
export type PlateStep = Exclude<GuideStep, GuideStep.Done>;

const loaf = itemPrices[FarmItem.Bread];

/** The words of a house's repair: the house by what stands beside it,
 *  and who moves in by their work, since the player has not met them.
 *  The hill's three houses are alike from the bridge, so each is "a
 *  house" there, and the marker says which. */
const repairWords = (
    { landmark }: Pick<HouseRules, "landmark">,
    role: string,
): GoalWords => ({
    title: `Repair ${landmark === hillLandmark ? "a" : "the"} house ${landmark}`,
    gain: `A ${role} moves in`,
});

/** What `readGoalWords` reads beside the step: whether it is Alder's
 *  hire while the woodlot it waits on stands shut, and the clock time the
 *  villager a hire waits on is back, such as "6:30", while they are away,
 *  and the clock time the next ship docks while none stands berthed. */
export interface GoalWordsOptions {
    buyingWoodlot?: boolean;
    hireBackAt?: string;
    shipDocksAt?: string;
}

/** A hire's title: the villager's name, and while they are away the
 *  time they are back, which the plate says in place of a second line. */
const readHireTitle = (villager: string, backAt: string | undefined) =>
    backAt ? `Hire ${villager} at ${backAt}` : `Hire ${villager}`;

/** `step`'s words on the plate, the first loop's crop `crop` named in
 *  its first three. */
export function readGoalWords(
    step: PlateStep,
    crop: FarmItem,
    { buyingWoodlot = false, hireBackAt, shipDocksAt }: GoalWordsOptions = {},
): GoalWords {
    const harvest = itemNames[crop].many.toLowerCase();
    switch (step) {
        case GuideStep.PullAxe:
            return { title: "Pull out the axe", gain: "An axe, for the oaks" };
        case GuideStep.FellOaks:
            return {
                title: `Chop ${gladeOaksToFell} oaks`,
                gain: "Wood, for a weapon",
            };
        case GuideStep.CraftWeapon:
            return {
                title: "Craft a weapon",
                gain: "A sword, for the training dummy",
            };
        case GuideStep.TrainPost:
            return {
                title: "Strike the training dummy",
                gain: "A full combo, for the woods",
            };
        case GuideStep.DodgeDummy:
            return {
                title: "Dodge the dummy's swing",
                gain: "Footwork, for the woods",
            };
        case GuideStep.TravelFarm:
            return { title: "Walk to the farm", gain: "Your farm" };
        case GuideStep.ClearLane:
            return {
                title: "Clear the path",
                gain: "The way into your farm",
            };
        case GuideStep.ClearYard:
            return { title: "Clear the yard", gain: "Your wheat plot" };
        case GuideStep.TakeHoe:
            return { title: "Pull out the hoe", gain: "A hoe, for the plot" };
        case GuideStep.Till:
            return { title: "Dig the plot", gain: "Soil to plant in" };
        case GuideStep.Water:
            return {
                title: `Water the ${harvest}`,
                gain: "Watered crops grow faster",
            };
        case GuideStep.Grow:
            return {
                title: `Let the ${harvest} grow`,
                gain: `${itemNames[crop].many} to harvest`,
            };
        case GuideStep.Sow:
            return {
                title: `Plant ${harvest}`,
                gain: `${itemNames[crop].many} sells at the stall`,
            };
        case GuideStep.Harvest:
            return {
                title: `Harvest the ${harvest}`,
                gain: `${itemNames[crop].many} sells at the stall`,
            };
        case GuideStep.ClearStall:
            return {
                title: "Clear the stall",
                gain: `A buyer for your ${harvest}`,
            };
        case GuideStep.Sell:
            return {
                title: `Sell your ${harvest}`,
                gain: "Coins pay for the mill",
            };
        case GuideStep.Gather:
            return {
                title: "Gather wood and stone",
                gain: "Wood and stone, for the mill",
            };
        case GuideStep.ClearMeadow:
            return { title: "Clear the meadow", gain: "The mill's site" };
        case GuideStep.BuildMill:
            return {
                title: "Build the mill",
                gain: `Flour, for bread at ${loaf} a loaf`,
            };
        case GuideStep.Grind:
            return { title: "Grind flour", gain: "Flour bakes into bread" };
        case GuideStep.BuildBakery:
            return {
                title: "Build the bakery",
                gain: `Bread, at ${loaf} a loaf`,
            };
        case GuideStep.Bake:
            return {
                title: "Bake bread",
                gain: `Bread sells for ${loaf} a loaf`,
            };
        case GuideStep.FillRequests:
            return {
                title: "Win the neighbours' trust",
                gain: `${handName} moves in and runs the farm`,
                note: "Fill the board's requests",
            };
        case GuideStep.Hire:
            return {
                title: readHireTitle(handName, hireBackAt),
                gain: `${handName} runs the farm, and the road opens`,
            };
        case GuideStep.Travel:
            return {
                title: "Take the road",
                gain: "To the village and its empty houses",
            };
        case GuideStep.MeetElder:
            return {
                title: "Meet the elder",
                gain: `${greeters[FarmMap.Village].name} says what the village needs`,
            };
        case GuideStep.RepairFarmhand:
            return repairWords(houseRules[VillageHouse.Farmhand], "farmhand");
        case GuideStep.HireFarmhand:
            return {
                title: readHireTitle(
                    houseRules[VillageHouse.Farmhand].villager,
                    hireBackAt,
                ),
                gain: "Crops, stacked in a crate for you",
            };
        case GuideStep.RepairWoodcutter:
            return repairWords(
                houseRules[VillageHouse.Woodcutter],
                "woodcutter",
            );
        case GuideStep.HireWoodcutter:
            if (buyingWoodlot)
                return {
                    title: "Buy the woodlot",
                    gain: "Wood, stacked in a crate for you",
                };
            return {
                title: readHireTitle(
                    houseRules[VillageHouse.Woodcutter].villager,
                    hireBackAt,
                ),
                gain: "Wood, stacked in a crate for you",
            };
        case GuideStep.BuildVillageBakery:
            return {
                title: "Build the village bakery",
                gain: "Puddings, muffins, cakes and pies",
            };
        case GuideStep.RepairBaker:
            return repairWords(houseRules[VillageHouse.Baker], "baker");
        case GuideStep.HireBaker:
            return {
                title: readHireTitle(
                    houseRules[VillageHouse.Baker].villager,
                    hireBackAt,
                ),
                gain: "Pastries, baked from the larder",
            };
        case GuideStep.RepairCartDriver:
            return repairWords(
                houseRules[VillageHouse.CartDriver],
                "cart driver",
            );
        case GuideStep.HireCartDriver:
            return {
                title: readHireTitle(
                    houseRules[VillageHouse.CartDriver].villager,
                    hireBackAt,
                ),
                gain: "The farm's bread, carted to the larder",
            };
        case GuideStep.CartRun:
            return {
                title: "Let the cart run",
                gain: "Bread reaches the larder with no press of yours",
            };
        case GuideStep.FillOrder:
            return {
                title: "Fill the pastry order",
                gain: `${harbourOrderCoins} coins, and the road to the harbour`,
            };
        case GuideStep.TravelHarbour:
            return {
                title: "Take the road to the harbour",
                gain: "A market town of ships and trade",
            };
        case GuideStep.MeetHarbour:
            return {
                //  On a narrow phone the word is wider than the plate's
                //  line, so it breaks there as "harbour-" over "master".
                title: `Meet the harbour${softHyphen}master`,
                gain: `${greeters[FarmMap.Harbour].name} says what the harbour needs`,
            };
        case GuideStep.BuildQuay:
            return {
                title: "Build the quay",
                gain: "A full ship pays double the stall",
            };
        case GuideStep.LoadShip:
            return {
                title: "Load the first ship",
                gain: "Coins for each crate, more for a full ship",
            };
        case GuideStep.OpenHill:
            return {
                title: "Open the hill",
                gain: "Three houses for the harbour's villagers",
            };
        case GuideStep.RepairStallkeeper:
            return repairWords(
                hillHouseRules[HillHouse.Stallkeeper],
                "stallkeeper",
            );
        case GuideStep.HireStallkeeper:
            return {
                title: readHireTitle(
                    hillHouseRules[HillHouse.Stallkeeper].villager,
                    hireBackAt,
                ),
                gain: "The store's goods, sold at her stall",
            };
        case GuideStep.RepairQuayHand:
            return repairWords(hillHouseRules[HillHouse.QuayHand], "quay hand");
        case GuideStep.HireQuayHand:
            return {
                title: readHireTitle(
                    hillHouseRules[HillHouse.QuayHand].villager,
                    hireBackAt,
                ),
                gain: "Ships loaded from the store",
            };
        case GuideStep.RepairCarter:
            return repairWords(hillHouseRules[HillHouse.Carter], "miner");
        case GuideStep.BuildCraftStreet:
            return {
                title: "Build the craft street",
                gain: "Three shops of upgrades, and the forge",
            };
        case GuideStep.ShipOnItsOwn:
            return {
                title: `Let ${hillHouseRules[HillHouse.QuayHand].villager} load a ship${shipDocksAt ? ` at ${shipDocksAt}` : ""}`,
                gain: "A ship paid with no press of yours",
            };
        case GuideStep.TravelMine:
            return {
                title: "Take the road to the mine",
                gain: "A mountain of ore for the smith",
            };
        case GuideStep.MineCopper:
            return {
                title: "Mine copper at a mouth",
                gain: "Copper ore, for the smith's tools",
                note: "Swing at a seam by a cave mouth",
            };
        case GuideStep.MineWorkings:
            return {
                title: "Open the workings and mine there",
                gain: "Copper ore and coal",
            };
        case GuideStep.ForgeTool:
            return {
                title: "Forge a tool at the smith",
                gain: "A tool for every map",
                note: "At the smith's forge in the harbour",
            };
        case GuideStep.CrossDrift:
            return {
                title: "Open the drift and cross its bridge",
                gain: "Iron ore, glowcaps and rubies",
            };
        case GuideStep.HireMiner:
            return {
                title: hireBackAt
                    ? readHireTitle(
                          hillHouseRules[HillHouse.Carter].villager,
                          hireBackAt,
                      )
                    : `Hire ${hillHouseRules[HillHouse.Carter].villager} as the miner`,
                gain: "Copper ore, coal and stone in her crate",
            };
        case GuideStep.CutVein:
            return {
                title: "Open the gallery and mine the vein",
                gain: "Amethyst, and copper ore each day",
            };
        //  The plate shows the order itself while one counts.
        case GuideStep.BestOrder:
            return {
                title: "Visit the market",
                gain: "The stall buys your goods for coins",
            };
    }
}

/** What the chapter reads beside the step: whether the farm's mill and
 *  bakery stand. */
export interface ChapterFacts {
    isMillBuilt: boolean;
    isBakeryBuilt: boolean;
    /** Whether Elsie holds the village bakery's job, which she can end
     *  after the guide moved past her hire, where a reader knows it: the
     *  plate shows her hire again then, so it leaves this out. */
    isBakeryStaffed?: boolean;
    /** Whether Hazel holds the farm's job, where a reader knows it: the
     *  Route tab reads it while the village's road stays shut. */
    isFarmHandHired?: boolean;
    /** Whether Tobin's cart has unloaded once, a saved fact no ended job
     *  takes back. */
    isCartRunComplete?: boolean;
    /** Whether Posy and Corin hold their jobs and Isla lives in her
     *  house, where a reader knows it: the plate shows a vacant hire again
     *  at the harbour's last step, so the hill houses' pip empties with
     *  it. */
    isTownRunning?: boolean;
    /** Whether Corin has loaded a ship on his own, a saved fact no ended
     *  job takes back. */
    isShipLoadedByHand?: boolean;
    /** Whether the mine's road stands open, which shows its chapter. */
    isMineOpen?: boolean;
    /** Whether the player has spent a cave mouth's seam, a saved fact. */
    isMouthSeamMined?: boolean;
    /** Whether the main door stands open and the player has spent a seam
     *  in the workings, saved facts. */
    isWorkingsMined?: boolean;
    /** Whether the west door stands open and the player has crossed the
     *  drift's bridge, saved facts. */
    isDriftCrossed?: boolean;
    /** Whether the ledge's door stands open and the player has cut the
     *  gallery's vein out, saved facts. */
    isVeinCut?: boolean;
    /** Whether the smith has forged a tool, a saved fact. */
    isAnyForged?: boolean;
    /** Whether the player has hired Isla as the miner, a saved fact no
     *  ended job takes back. */
    isMinerHired?: boolean;
    /** Whether each of the chain's steps the pip ending at `end` spans is
     *  done now, met out of order at a pressed Route step's lead, which
     *  fills its pip before the chain reaches it. */
    isSpanDone?: (end: GuideStep) => boolean;
}

/** One pip: its name on the route where the plate's own words for its
 *  last step do not give it, the last step of its group, and what
 *  must also stand for it to fill, since Hazel can move in before either
 *  workshop stands and the guide then moves on past both. */
export interface PipRule {
    /** Where the plate's words for `end` do not name the group, such as
     *  the first sale's pip, "Sell a harvest". */
    name?: string;
    end: PlateStep;
    isMet?: (facts: ChapterFacts) => boolean;
    /** A saved fact that fills the pip wherever the guide stands, as the
     *  plate's step rewinds to a hire the player undid. */
    isReached?: (facts: ChapterFacts) => boolean;
    /** Not built yet: the route marks it as coming in an update.
     *  @defaultValue `false` */
    isComing?: boolean;
}

/** A map's chapter: its map, its name, the steps its row first and last
 *  shows at, and its pips, in order. */
export interface ChapterRule {
    map: FarmMap;
    title: string;
    from: GuideStep;
    through: GuideStep;
    pips: readonly PipRule[];
    /** Whether the plate shows it at all, such as the mine's once its road
     *  opens; a chapter it hides leaves its steps to the one before.
     *  @defaultValue shown */
    isShown?: (facts: ChapterFacts) => boolean;
}

/** A pip of the mine's chapter: filled by the milestone its step reads
 *  alone, whatever step the chain stands at, so a step met out of order
 *  stays met and one a save stood past before it existed stays unmet. */
const minePip = (
    end: PlateStep,
    isReached: (facts: ChapterFacts) => boolean,
): PipRule => ({ end, isMet: () => false, isReached });

/** The mine's chapter's six pips, in the design's order. */
const minePips: readonly PipRule[] = [
    minePip(
        GuideStep.MineCopper,
        (facts) =>
            facts.isMouthSeamMined === true || facts.isAnyForged === true,
    ),
    minePip(GuideStep.MineWorkings, (facts) => facts.isWorkingsMined === true),
    minePip(GuideStep.ForgeTool, (facts) => facts.isAnyForged === true),
    minePip(GuideStep.CrossDrift, (facts) => facts.isDriftCrossed === true),
    minePip(GuideStep.HireMiner, (facts) => facts.isMinerHired === true),
    minePip(GuideStep.CutVein, (facts) => facts.isVeinCut === true),
];

/** Whether each of the mine's chapter's pips is met. */
const isMineChapterDone = (facts: ChapterFacts) =>
    minePips.every((pip) => pip.isReached?.(facts) === true);

//  Satisfactory's Space Elevator names its far goal and breaks it into
//  phases; each map's chapter here is the decided conditions that open
//  the next map.
/** Each map's chapter. The farm's shows from the first sale, so a new
 *  player meets one goal at a time: sell a harvest, build the mill,
 *  build the bakery, win the neighbours' trust, hire Hazel. The
 *  village's shows from the elder's walk: Rowan at work, Alder at work,
 *  the bakery built, Elsie baking, Tobin's cart running, the pastry
 *  order filled. The harbour's shows from the harbourmaster's walk: the
 *  quay built, the first ship loaded, the hill open, the hill houses
 *  filled, the craft street built, a ship loaded on its own. */
export const goalChapters: readonly ChapterRule[] = [
    {
        map: FarmMap.Farm,
        title: "Get the farm running",
        from: GuideStep.Gather,
        through: GuideStep.Travel,
        pips: [
            { name: "Sell a harvest", end: GuideStep.Sell },
            //  Each building's step ends as it stands, so the first flour
            //  and loaf count toward the step after, the step each one's
            //  words name.
            {
                end: GuideStep.BuildMill,
                isMet: (facts) => facts.isMillBuilt,
            },
            {
                end: GuideStep.BuildBakery,
                isMet: (facts) => facts.isBakeryBuilt,
            },
            { end: GuideStep.FillRequests },
            {
                name: `Hire ${handName}`,
                end: GuideStep.Travel,
                isMet: (facts) => facts.isFarmHandHired !== false,
            },
        ],
    },
    {
        map: FarmMap.Village,
        title: "Get the village running",
        from: GuideStep.MeetElder,
        //  The order opens the road, so the walk there shows every pip
        //  full, until the harbour's chapter takes the walk's place.
        through: GuideStep.TravelHarbour,
        pips: [
            { end: GuideStep.HireFarmhand },
            { end: GuideStep.HireWoodcutter },
            { end: GuideStep.BuildVillageBakery },
            {
                end: GuideStep.HireBaker,
                isMet: (facts) => facts.isBakeryStaffed !== false,
            },
            {
                end: GuideStep.CartRun,
                isReached: (facts) => facts.isCartRunComplete === true,
            },
            { end: GuideStep.FillOrder },
        ],
    },
    {
        map: FarmMap.Harbour,
        title: "Get the harbour running",
        from: GuideStep.MeetHarbour,
        //  The road to the mine closes it, and the mine's chapter takes
        //  the steps after.
        through: GuideStep.TravelMine,
        pips: [
            { end: GuideStep.BuildQuay },
            { end: GuideStep.LoadShip },
            { end: GuideStep.OpenHill },
            {
                name: "Fill the hill houses",
                end: GuideStep.RepairCarter,
                isMet: (facts) => facts.isTownRunning !== false,
            },
            { end: GuideStep.BuildCraftStreet },
            //  The mine road's card reads the same saved fact.
            {
                end: GuideStep.ShipOnItsOwn,
                isReached: (facts) => facts.isShipLoadedByHand === true,
            },
        ],
    },
    //  The mine inside's design names six steps, each read from a saved milestone.
    {
        map: FarmMap.Mine,
        title: "Bring ore to the smith",
        from: GuideStep.MineCopper,
        //  A step whose room is not built leaves the guide at the
        //  best-paying order, which shows over the pips.
        through: GuideStep.BestOrder,
        //  It ends once all six are met, not at the sixth.
        isShown: (facts) =>
            facts.isMineOpen === true && !isMineChapterDone(facts),
        pips: minePips,
    },
];

const readIndex = (step: GuideStep) => guideSteps.indexOf(step);

/** The chapter the plate draws at `step`, from its first step to its
 *  last, each pip filled once its group's last step is past and
 *  what it builds stands, or null. */
export function readGoalChapter(
    step: GuideStep,
    facts: ChapterFacts,
): GoalChapter | null {
    const at = readIndex(step);
    //  The latest chapter shown whose steps hold `step`, so the mine's
    //  takes the best-paying order from the harbour's once its road opens.
    let chapter: ChapterRule | undefined;
    for (let index = goalChapters.length - 1; index >= 0 && !chapter; index--) {
        const { from, through, isShown } = goalChapters[index];
        if (
            at >= readIndex(from) &&
            at <= readIndex(through) &&
            (isShown?.(facts) ?? true)
        )
            chapter = goalChapters[index];
    }
    if (!chapter) return null;
    return {
        title: chapter.title,
        pips: readChapterPips(chapter, step, facts),
    };
}

/** The chain's steps the pip ending at `end` spans: from the step after
 *  the pip before it, or for a chapter's first pip the step after the
 *  chapter before it, or the chain's first; none where no pip ends at
 *  `end`. "Hire Alder" spans his house's repair and his hire. */
export function findPipSpan(end: GuideStep): StepSpan | undefined {
    for (const [chapterIndex, chapter] of goalChapters.entries()) {
        const index = chapter.pips.findIndex((pip) => pip.end === end);
        if (index < 0) continue;
        const before =
            chapter.pips[index - 1]?.end ??
            goalChapters[chapterIndex - 1]?.through;
        const from = before ? guideSteps[readIndex(before) + 1] : guideSteps[0];
        return from && { from, end };
    }
    return undefined;
}

/** The step of the pip ending at `end` whose words name the pip, such as
 *  Hazel's hire for "Hire Hazel", which ends at the road to the village,
 *  or the pip's last step where none does. A press leads to a step before
 *  it with "Then" and the pip's name. */
export function findPipNamedStep(end: GuideStep) {
    const span = findPipSpan(end);
    const pip = findPip(end);
    if (!span || !pip) return end;
    const name = readPipName(pip);
    const last = readIndex(end);
    for (let index = readIndex(span.from); index <= last; index += 1) {
        const step = guideSteps[index];
        if (
            step &&
            step !== GuideStep.Done &&
            readGoalWords(step, FarmItem.Wheat).title === name
        )
            return step;
    }
    return end;
}

/** The pip ending at `end`, or none. */
export const findPip = (end: GuideStep) =>
    goalChapters
        .flatMap((chapter) => chapter.pips)
        .find((pip) => pip.end === end);

/** `pip`'s name on the route: a step to do, in the plate's words. */
export const readPipName = (pip: PipRule) =>
    pip.name ?? readGoalWords(pip.end, FarmItem.Wheat).title;

/** Whether each of `chapter`'s pips stands filled at `step`: its group's
 *  last step past and what it builds standing. */
export const readChapterPips = (
    chapter: ChapterRule,
    step: GuideStep,
    facts: ChapterFacts,
) =>
    chapter.pips.map(
        ({ end, isMet, isReached }) =>
            isReached?.(facts) === true ||
            ((readIndex(end) < readIndex(step) ||
                facts.isSpanDone?.(end) === true) &&
                (isMet?.(facts) ?? true)),
    );

/** The chapter the plate draws on `world`: the chain's own step's, so a
 *  goal shown again, such as a hire whose job stands vacant, never
 *  empties a pip already earned but that hire's own, with the facts read
 *  where they stand. */
export const readWorldChapter = (world: World) =>
    readGoalChapter(readChapterStep(world), {
        isMillBuilt: isWorkshopBuilt(world, mill.name),
        isBakeryBuilt: isWorkshopBuilt(world, bakery.name),
        //  Elsie's pip stays once her steps opened the harbour's road.
        isBakeryStaffed:
            isMapOpen(world, FarmMap.Harbour) || isBakeryStaffed(world),
        isCartRunComplete: isFirstCartRunComplete(world),
        ...readMineFacts(world),
        isSpanDone: (end) => isPipSpanDone(world, end),
    });

/** Whether each of the chain's steps the pip ending at `end` spans is
 *  done on `world`. */
export function isPipSpanDone(world: World, end: GuideStep) {
    const span = findPipSpan(end);
    return !!span && !findSpanStep(world, span);
}

/** What the mine's chapter and the road to it read, where they stand. */
export const readMineFacts = (world: World) => ({
    //  The hill houses' pip stays once its steps opened the mine's road,
    //  as Elsie's does once hers opened the harbour's.
    isTownRunning: isMapOpen(world, FarmMap.Mine) || isTownRunning(world),
    isShipLoadedByHand: isShipLoadedByHand(world),
    isMineOpen: isMapOpen(world, FarmMap.Mine),
    isMouthSeamMined: isMouthSeamMined(world),
    isWorkingsMined: isWorkingsMined(world),
    isDriftCrossed: isDriftCrossed(world),
    isVeinCut: isVeinCut(world),
    isAnyForged: isAnyForged(world),
    isMinerHired: isMinerHired(world),
});

/** The words of a pinned request while the trust's goal rests on it: who
 *  asks, on the board of which map where it is not the one the player
 *  stands on, and what it pays. */
export const readRequestWords = (
    {
        giver,
        coins,
        reputation,
    }: Pick<VillagerRequest, "giver" | "coins" | "reputation">,
    elsewhere?: string,
): GoalWords => ({
    title: elsewhere
        ? `Fill ${giver}'s ${elsewhere} request`
        : `Fill ${giver}'s request`,
    //  The harbour's special requests pay no trust.
    gain:
        reputation > 0
            ? `${coins} coins and ${reputation} trust`
            : `${coins} coins`,
});

/** The words of the docked ship's order as the best-paying order: what
 *  its loading still pays, or, with no coins given, beside the ship's
 *  card, which shows the pay, the words alone. Away from the ship's map it
 *  names that map. */
export const readShipOrderWords = (
    coins?: number,
    elsewhere?: string,
): GoalWords => ({
    title: elsewhere ? `Load the ${elsewhere}'s ship` : "Load the ship's order",
    gain:
        coins === undefined
            ? "Coins for each crate, more for a full ship"
            : `${coins} coins, with a full ship's bonus`,
});
