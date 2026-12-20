import {
    createQuery,
    measureLength,
    readEach,
    readLocalCharacter,
    readLocalPlayer,
    readPlayerId,
    readTrait,
    readUnixSeconds,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import {
    countItem,
    findItemInHand,
    HotbarTrait,
    inventory,
    InventoryTrait,
    readHotbarLayout,
    readItem,
} from "@spawnite/engine/inventory";
import { engineActions } from "@spawnite/engine";
import type { ActionHint } from "./ActionHints";
import type { StepCount, StepIcon, StepLine } from "./StepTracker";
import type { MapPoint } from "../map/mapMarks";
import { StepPlace } from "./stepPlace";
import { findFirstCamp, findGuardianFort } from "./stepSites";
import { hammerItem } from "../home/materials";
import { lanterns } from "../lantern/lanterns.plugin";
import { BenchItem } from "../lantern/bench";
import { readCraftQueue } from "../lantern/craftQueue";
import { firstBellBandages } from "../lantern/bell";
import {
    benchCosts,
    Material,
    materialNames,
    readRiseCost,
    Tool,
    type Materials,
} from "../gathering/resources";
import { hasToolInBag } from "../gathering/gather";
import { readBanked, readPurse } from "../gathering/purse";
import { hotbarSlotActions } from "../gathering/hotbarKeys";
import { findBestToolSlot } from "../gathering/swingPrompt";
import { findStash, stashChestPositions, StashTrait } from "../gathering/stash";
import { pinePosition } from "../lantern/claims";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { groups } from "../group/groups.plugin";
import { GroupViewTrait } from "../group/view";
import { kilnRecipes } from "../home/kiln";
import { readGuideStep } from "../home/buildGuide";
import { Facing, findFacingRow, HomePiece, pieceRows } from "../home/pieces";
import { KilnInput, KilnIronTrait, TableCraftsTrait } from "../home/traits";
import { TableShelterTrait } from "../home/tables";
import { isGroupPiece } from "../home/groupTable";
import { BuildTab, readPieceTab, tabNames } from "../home/palette";
import { homes } from "../home/home.plugin";
import { arms } from "../weapons/arms.plugin";
import { HammerMode, useHammer } from "../home/toolStore";
import { useBuildWheel } from "../home/wheel";
import { LanternTrait } from "../lantern/lantern";
import { findSparkFor, readSparkBand } from "../lantern/sparks";
import { SiegeStage, SiegeTrait } from "../night/siege";
import { sitePay } from "../landmarks/pay";
import { CampChestOffersTrait } from "../landmarks/chest";
import { readLandmarkSites, SiteKind } from "../landmarks/sites";
import { isInviteNoteShown } from "./inviteNote";
import { listFamily } from "../weapons/arms";
import { readToolCarry, ToolCarryAction } from "../woodsman/toolCarry";
import { GunFamily } from "../weapons/gunFamily";
import { interestRadius } from "../room";
import {
    placeReaderInRing,
    readCountedPuts,
    readHomeBill,
} from "../lantern/windowState";
import { NightBillTrait } from "../night/setup";
import { roundRecipe } from "../gathering/kinds";
import { nightName } from "../night/name";
import { readNextNightLine, readRiseWaitSeconds } from "../night/nextNight";
import { readNightRow } from "../night/table";
import { isEarlyNight } from "../night/ringing";
import { craftedRoundItems, RoundKind } from "../weapons/arms";
import { readRoundGainLine } from "../weapons/slotRounds";

//  The first hour as the tracker's cards: plant the home, cut a tree,
//  make 2 bandages, then ring the lantern's bell, which a group's first
//  night gates on the bandages, and hold the first night, in the first
//  card's three sections and its night; then one card to level 3, each
//  step saying what it is for: a chest and the kiln, charcoal burnt in it
//  and the first charcoal rounds, band 1's burnt camp, the level's
//  materials and the night; the rifle; then a card a rise through levels
//  4 to 6 (C-04), and last the Pine's stash, opened once (B-29).
//  Each step reads what the world already holds, the lanterns, the bag,
//  the pieces, the group's level and the stash: a group past a card's
//  level reads it done whatever its bag holds now. Its records are
//  the page's memory of the first build, `firstBuildsSeen`, and of the
//  plant, `plantedSeen`. No card's words or reads assume the night's rule.

/** A starter step, with the action whose key does it where a key does,
 *  so the step's line shows the key a rebind gives, the place it names
 *  where it names one, and where a site place stands. */
export interface StarterStep {
    /** Stays the same while the step's words or count change, and is
     *  unique among its card's steps. */
    key: string;
    /** What to do, the verb first, at most five words, such as "Make the
     *  rifle": an item reads by its own name. */
    label: string;
    /** How to do it, with the step's key drawn inside the words. */
    line?: StepLine;
    /** A quieter line under it that is no part of the step, such as where
     *  to look before doing it, with the key it names. */
    tip?: StepTip;
    /** An item id or a `thingPictures` key, which `readItemIcon` resolves
     *  to the Tab picture the tracker draws beside the step's label. */
    item?: string;
    icon?: StepIcon;
    /** How far the step stands, such as 8 of 24 wood. */
    progress?: StepCount;
    /** Whether it is done: a count can stand below its target on a step
     *  done another way. */
    isComplete: boolean;
    /** Whether it leads the step after it, such as a pick made before the
     *  sulfur it mines: the tracker draws the two as that step's section,
     *  with this one's line while it is not done. */
    isLead?: boolean;
    input?: ActionHint["input"];
    /** What the bench's hint at the lantern says while this step leads,
     *  for a step made at the bench, such as "Make the rifle". */
    benchHint?: string;
    /** The recipe a step made at the bench asks for, which the crafting
     *  list opens on while the step leads. */
    benchItem?: BenchItem;
    /** The piece the HUD walks the player to while the step leads, lighting
     *  each press on the way to it in hand. */
    guidedPiece?: HomePiece;
    place?: StepPlace;
    /** Where a camp's or a fort's place stands, in metres: its site's
     *  middle, which the step chose. */
    at?: MapPoint;
}

/** A step's quieter line and the key drawn inside it, where it names one. */
export interface StepTip {
    line: StepLine;
    input?: ActionHint["input"];
}

/** A line under a card's steps that is no step: no check mark, never
 *  leading, with the key it names drawn inside its words. */
export interface StarterNote {
    line: StepLine;
    input?: ActionHint["input"];
}

/** A run of a card's steps the tracker draws as one section, ticked
 *  when every step in it is done. */
export interface StarterSection {
    key: string;
    title: string;
    /** Its steps' keys, in order. */
    steps: readonly string[];
    /** Whether the night's own display carries it, so the tracker draws
     *  nothing while it leads. */
    isNight?: boolean;
}

/** One part of a multi-part card, shown on its own under its name so a
 *  player never reads a long list at once. Kept as data so swapping a
 *  part is a data change. */
export interface StarterPart {
    key: string;
    /** The part's name drawn over its sections, such as "Better rounds". */
    title: string;
    /** Optional short line under the part's name. */
    line?: string;
    /** The sections in this part, in order. */
    sections: readonly StarterSection[];
}

/** A starter objective, its steps done in order, which the tracker draws
 *  as a small group of sections shown together. */
export interface StarterObjective {
    key: string;
    /** What a screen reader names its group, such as "First night". */
    title: string;
    steps: readonly StarterStep[];
    /** Its sections, in order; each step a section of its own where left
     *  out. */
    sections?: readonly StarterSection[];
    /** Its parts, shown one at a time under the part's name where set. */
    parts?: readonly StarterPart[];
    note?: StarterNote;
    /** What the card works toward, over its sections, and what it gives. */
    goal?: StarterGoal;
}

/** A card's goal or active part's heading: its title, such as "Better
 *  rounds", and an optional short line under it. */
export interface StarterGoal {
    title: string;
    line?: string;
}

/** What a piece costs of a material, from its own row, which names its
 *  materials by the same item names. */
function readPieceCost(piece: HomePiece, material: Material) {
    const cost: Materials | undefined = findFacingRow(piece, Facing.Wood)?.cost;
    return cost?.[material] ?? 0;
}

/** One piece on the level 3 card's first build list, kept as data so swapping
 *  Part 1 for a shelter and crafting table is a data edit. */
export interface FirstBuildRow {
    piece: HomePiece;
    /** The picture key under `thingPictures` in `src/items/icons.ts`. */
    picture: string;
    label: string;
    /** The piece's noun phrase for the combined wood line, such as "a chest". */
    named: string;
    /** Whether its step walks the player to it press by press, as the
     *  first piece anyone builds does. */
    isGuided?: boolean;
}

/** The first build card's pieces (N1-06), in the order it asks for them. */
const firstBuild: readonly FirstBuildRow[] = [
    {
        piece: HomePiece.Chest,
        picture: "chest",
        label: "Build a chest",
        named: "a chest",
        isGuided: true,
    },
    {
        piece: HomePiece.Kiln,
        picture: "kiln",
        label: "Build a small kiln",
        named: "a small kiln",
        isGuided: true,
    },
];

/** The first build card's pieces, in its order. */
export const firstBuildPieces: readonly HomePiece[] = firstBuild.map(
    ({ piece }) => piece,
);

/** What a first-build list costs together, by material, from the pieces'
 *  own rows: 64 wood for the default chest and small kiln. */
const readFirstBuildCost = (
    material: Material,
    rows: readonly FirstBuildRow[] = firstBuild,
) => rows.reduce((sum, { piece }) => sum + readPieceCost(piece, material), 0);

/** The bench row the rifle's card makes: the level-3 long gun. */
const rifleItem = "single-shot-rifle";
const rifleCost: Materials = benchCosts[rifleItem];

/** The embers the first trip earns: the sure ones of a burnt camp's
 *  chest. */
const tripEmbers = sitePay.camp[1].sure.reduce(
    (sum, { item, count }) =>
        item === Material.Ember && typeof count === "number"
            ? sum + count
            : sum,
    0,
);

/** The first charcoal rounds: the revolver's, made of the kiln's charcoal
 *  and the sulfur the first held night gives, a batch of 6 for each
 *  recipe's sulfur. */
const hotRounds = craftedRoundItems[GunFamily.Revolver][RoundKind.Charcoal];
const roundBatches = Math.floor(
    (readNightRow(2).drop[Material.Sulfur] ?? 0) /
        roundRecipe.cost[Material.Sulfur],
);
const firstCharcoal = roundBatches * roundRecipe.cost[Material.Charcoal];
const firstRounds = roundBatches * roundRecipe.revolverRounds;
/** The wood the kiln burns into the first charcoal. */
const firstCharcoalWood =
    firstCharcoal * (kilnRecipes[KilnInput.Wood].cost[Material.Wood] ?? 0);

/** The level 3 card's steps besides the materials': the build's wood, the
 *  rounds, the camp, its chest and the section of the level's materials. */
const buildWoodStep = "build-wood";
const shelterStep = "shelter";
const tableStep = "table";
const shelterLabel = "Build a shelter";
const tableLabel = "Place a crafting table under your roof";
/** The pieces that roof a home. */
const roofPieces: readonly HomePiece[] = [HomePiece.GableRoof, HomePiece.Roof];
/** The pieces that wall a home in, any of which the shelter counts. */
const shelterWalls: readonly HomePiece[] = [
    HomePiece.Wall,
    HomePiece.Doorway,
    HomePiece.Window,
    HomePiece.Door,
];
const roundsStep = "rounds";
const campStep = "camp";
const campChestStep = "camp-chest";
const readyStep = "ready";

/** Joins `names` in a sentence subject, capitalized, e.g. "A chest and
 *  the kiln". */
function formatPieceSubject(names: readonly string[]): string {
    if (names.length === 0) return "";
    const joined =
        names.length === 1
            ? names[0]
            : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}`;
}

/** The wood the first night's tree step asks for: the bench's cost of
 *  its bandages, in the bag's units, 24 for 2. */
const bandageWood = benchCosts[BenchItem.Bandage][Material.Wood];
const firstWood = firstBellBandages * bandageWood;

/** `material` as the bag names it, "Wood" for the plain wood: in the
 *  plural for embers, which are counted one by one. */
const nameMaterial = (material: Material) =>
    material === Material.Ember
        ? `${materialNames[material].displayName}s`
        : materialNames[material].displayName;

/** The verb of each material a rise or the rifle can cost: every one, so a
 *  row the tables add never drops out of the steps. One verb a tool, so
 *  the axe's materials gather and the pick's mine. */
const materialVerbs: Readonly<Record<Material, string>> = {
    [Material.Wood]: "Gather",
    [Material.Ore]: "Mine",
    [Material.Ember]: "Earn",
    [Material.Blackwood]: "Gather",
    [Material.Heartwood]: "Gather",
    [Material.Sulfur]: "Mine",
    [Material.Charcoal]: "Make",
    [Material.HeartCharcoal]: "Make",
    [Material.Iron]: "Make",
};

/** A material's step's words, such as "Gather Wood". */
const labelMaterial = (material: Material) =>
    `${materialVerbs[material]} ${nameMaterial(material)}`;

/** Where a material is had, for one that is not had at the home's own
 *  trees and rocks. */
const materialPlaces: Readonly<Partial<Record<Material, string>>> = {
    [Material.Blackwood]: "In the burnt woods",
    [Material.Heartwood]: "Deep in the burnt woods",
    [Material.Sulfur]: "In the burnt woods",
    [Material.Charcoal]: "At your kiln",
    [Material.HeartCharcoal]: "At your kiln",
};

/** The key of every card's bell step, which the result card names as the
 *  next step on the first night's card alone: a later bell rings only in
 *  its hours. */
export const bellStep = "bell";

/** One part's data specification, naming its section keys in order. */
export interface StarterPartSpec {
    key: string;
    title: string;
    line?: string;
    sectionKeys: readonly string[];
}

/** The level 3 card's data configuration: swapping Part 1 for a shelter and
 *  crafting table replaces only these two lists. */
export interface LevelThreeConfig {
    firstBuild: readonly FirstBuildRow[];
    parts: readonly StarterPartSpec[];
}

/** The level 3 card's two parts as data: swapping part one for a shelter
 *  and crafting table edits `firstBuild` and this list alone. */
const levelThreePartSpecs: readonly StarterPartSpec[] = [
    {
        key: "first-shelter",
        title: "A roof of your own",
        sectionKeys: [
            ...firstBuildPieces,
            Material.Charcoal,
            shelterStep,
            tableStep,
            roundsStep,
        ],
    },
    {
        key: "burnt-camp",
        title: "The burnt camp",
        sectionKeys: [campStep, campChestStep, readyStep, bellStep],
    },
];

const defaultLevelThreeConfig: LevelThreeConfig = {
    firstBuild,
    parts: levelThreePartSpecs,
};

/** Selects the sections named by `specs` and the steps those sections use
 *  from `sectionCatalog` and `stepCatalog`, then validates and orders them
 *  through `buildObjectiveParts`. */
export function selectObjectiveParts(
    specs: readonly StarterPartSpec[],
    sectionCatalog: readonly StarterSection[],
    stepCatalog: readonly StarterStep[],
): { parts: readonly StarterPart[]; steps: readonly StarterStep[] } {
    const wantedSections = new Set(specs.flatMap((spec) => spec.sectionKeys));
    const sections = sectionCatalog.filter((section) =>
        wantedSections.has(section.key),
    );
    const wantedSteps = new Set(sections.flatMap((section) => section.steps));
    const steps = stepCatalog.filter((step) => wantedSteps.has(step.key));
    return buildObjectiveParts(specs, sections, steps);
}

/** Resolves `specs` into `parts` and the canonical ordered `steps` list so
 *  the tracker, `findCurrentStep` and map guidance share one membership and
 *  order. Throws on unknown or unplaced section or step keys instead of
 *  dropping them silently. */
export function buildObjectiveParts(
    specs: readonly StarterPartSpec[],
    allSections: readonly StarterSection[],
    allSteps: readonly StarterStep[],
): { parts: readonly StarterPart[]; steps: readonly StarterStep[] } {
    const sectionsByKey = new Map(
        allSections.map((section) => [section.key, section]),
    );
    const stepsByKey = new Map(allSteps.map((step) => [step.key, step]));
    const parts: StarterPart[] = [];
    const steps: StarterStep[] = [];
    const placedSections = new Set<string>();
    const included = new Set<string>();
    for (const { key, title, line, sectionKeys } of specs) {
        const sections: StarterSection[] = [];
        for (const sectionKey of sectionKeys) {
            const section = sectionsByKey.get(sectionKey);
            if (!section)
                throw new Error(
                    `Part "${key}" references unknown section "${sectionKey}".`,
                );
            placedSections.add(sectionKey);
            sections.push(section);
            for (const stepKey of section.steps) {
                if (included.has(stepKey)) continue;
                const step = stepsByKey.get(stepKey);
                if (!step)
                    throw new Error(
                        `Section "${sectionKey}" references unknown step "${stepKey}".`,
                    );
                included.add(stepKey);
                steps.push(step);
            }
        }
        parts.push({
            key,
            title,
            ...(line !== undefined && { line }),
            sections,
        });
    }
    for (const section of allSections) {
        if (!placedSections.has(section.key))
            throw new Error(
                `Section "${section.key}" is not placed in any part.`,
            );
    }
    for (const step of allSteps) {
        if (!included.has(step.key))
            throw new Error(`Step "${step.key}" is not placed in any part.`);
    }
    return { parts, steps };
}

/** The first night's objective, whose leading step the result card names
 *  as its next step, the bell again after a lost first night. */
export const firstNightObjective = "first-night";

/** The key of the first night's hold, which the result card never names
 *  as its next step: a night held raises the level as it settles. */
export const holdStep = "dawn";

/** The rises the tracker carries a card for past level 3, with a spark
 *  or without one. */
const trackedRiseLevels = [4, 5, 6] as const;

/** The siege stages in which a rung bell's stake stays staked. */
const stakedStages: readonly SiegeStage[] = [
    SiegeStage.Ready,
    SiegeStage.Wave,
    SiegeStage.Gap,
    SiegeStage.Held,
];

/** Whether `character` holds `tool`, or it is on its way to the hand. */
function isToolInHand(character: Entity, tool: Tool) {
    const carry = readToolCarry(character);
    return carry.tool === tool && carry.action !== ToolCarryAction.Unequip;
}

/** The key that takes `tool`'s best tier in `character`'s hand: the
 *  hotbar slot that holds it, or none where none is on the hotbar. */
function readToolInput(world: World, character: Entity, tool: Tool) {
    //  In hand or on its way there, no key: its slot's would put it away.
    if (isToolInHand(character, tool)) return undefined;
    const stacks = character.get(InventoryTrait)?.stacks;
    const slots = readHotbarLayout(world)?.slots;
    if (!stacks || !slots) return undefined;
    //  The best tier's key, as the node's own prompt names it.
    const position = findBestToolSlot(
        tool,
        slots.map((slot) => stacks[slot]),
    );
    return position < 0 ? undefined : hotbarSlotActions[position];
}

/** The key of the hotbar slot that holds the hammer, or none where none
 *  does or the hammer is that slot's in hand, whose key would put it away. */
function readHammerInput(world: World, character: Entity) {
    const stacks = character.get(InventoryTrait)?.stacks;
    const position = readHotbarLayout(world)?.slots.findIndex(
        (slot) => stacks?.[slot]?.item === hammerItem,
    );
    if (position === undefined || position < 0) return undefined;
    const selected = readTrait(character, HotbarTrait)?.selectedHotbarSlot;
    return selected === position ? undefined : hotbarSlotActions[position];
}

/** Where a character's hammer is, for the bare table's line. */
enum HammerPlace {
    Hand = "hand",
    Hotbar = "hotbar",
    Bag = "bag",
    None = "none",
}

/** Where `character`'s hammer is: in hand, on the hotbar but away (which
 *  `hammerInput` names), in the bag off the hotbar, or nowhere. */
function readHammerPlace(
    character: Entity,
    hammerInput: ActionHint["input"] | undefined,
): HammerPlace {
    if (findItemInHand(character)?.item === hammerItem) return HammerPlace.Hand;
    if (hammerInput) return HammerPlace.Hotbar;
    return countItem(character, hammerItem) > 0
        ? HammerPlace.Bag
        : HammerPlace.None;
}

/** The tool that gathers each material a step asks for, whose key the
 *  step names. */
const materialTools: Readonly<Partial<Record<Material, Tool>>> = {
    [Material.Wood]: Tool.Axe,
    [Material.Ore]: Tool.Pick,
    [Material.Blackwood]: Tool.Axe,
    [Material.Heartwood]: Tool.Axe,
    [Material.Sulfur]: Tool.Pick,
};

/** The bench's step for each gathering tool a bag can lack: the start kit
 *  holds the pick, so only a bag with none, one saved before the kit held
 *  it or whose pick is in the stash, is asked to make one. */
const madeTools: Readonly<
    Partial<
        Record<Tool, { label: string; benchHint: string; benchItem: BenchItem }>
    >
> = {
    [Tool.Pick]: {
        label: "Make a pick",
        benchHint: "Make a pick",
        benchItem: BenchItem.Pick,
    },
};

/** The line of a step made at the crafting table, the table's own key
 *  inside it, which opens its crafting, as the table's prompt names it. */
const benchLine: StepLine = {
    before: "At your crafting table, press ",
    after: " to craft.",
};

/** A made step's line while what it made waits at the group's table. */
const takeLine: StepLine = {
    before: "Ready at your crafting table: press ",
    after: " there to take it.",
};

/** The words after the click that takes a bare table down. */
const tableMoveThen = " your table to take it down. Place it under your roof.";

/** The table step's line and key while its table stands with no roof over
 *  it, by where the hammer is: on the hotbar but away, its key,
 *  `hammerInput`; in the bag, the drag onto the hotbar; in hand, the
 *  take-down's key, then the click; taking down already, the click alone,
 *  since the key would turn the take-down off. */
function readTableMove(
    place: HammerPlace,
    hammerInput: ActionHint["input"] | undefined,
): {
    line: StepLine;
    input?: ActionHint["input"];
} {
    if (place === HammerPlace.Bag)
        return {
            line: {
                before: "Drag the hammer from your bag onto the hotbar, then take your table down and place it under your roof.",
            },
        };
    if (place === HammerPlace.None)
        return {
            line: {
                before: "With the hammer in hand, take your table down and place it under your roof.",
            },
        };
    if (place === HammerPlace.Hotbar)
        return {
            line: {
                before: "Press ",
                after: " for the hammer, take your table down and place it under your roof.",
                touch: {
                    before: "Tap ",
                    input: homes.actions.hammer,
                    after: ", take your table down and place it under your roof.",
                },
            },
            input: hammerInput,
        };
    if (useHammer.getState().mode === HammerMode.Remove)
        return {
            line: {
                before: "",
                mouse: "LMB",
                then: tableMoveThen,
                touch: {
                    before: "Tap ",
                    input: homes.actions.place,
                    after: ` on${tableMoveThen}`,
                },
            },
        };
    return {
        line: {
            before: "Press ",
            after: ", then ",
            mouse: "LMB",
            then: tableMoveThen,
            touch: {
                before: "Tap ",
                input: homes.actions.takeDown,
                after: `, then tap Place on${tableMoveThen}`,
            },
        },
        input: homes.actions.takeDown,
    };
}

/** The table step's line while a roof and a table both stand but not one
 *  over the other: a roof over the table where the home reaches it, the
 *  move otherwise, since a home of several blocks covers a block a roof. */
function readRoofOrMove<Help extends { line: StepLine }>(move: Help): Help {
    const roof = "Roof your table, or move it inside. ";
    return {
        ...move,
        line: {
            ...move.line,
            before: `${roof}${move.line.before}`,
            ...(move.line.touch && {
                touch: {
                    ...move.line.touch,
                    before: `${roof}${move.line.touch.before}`,
                },
            }),
        },
    };
}

/** The line of the step that walks the player to `piece` in hand, by the
 *  press that comes next and where the hammer is: one press a line, then
 *  the click that places it. */
function readGuideLine(
    piece: HomePiece,
    place: HammerPlace,
    hammerInput: ActionHint["input"] | undefined,
): { line: StepLine; input?: ActionHint["input"] } {
    if (place === HammerPlace.Hotbar)
        return {
            line: {
                before: "Press ",
                after: " to take your hammer.",
                touch: {
                    before: "Tap ",
                    input: homes.actions.hammer,
                    after: " to take your hammer.",
                },
            },
            input: hammerInput,
        };
    if (place === HammerPlace.Bag)
        return {
            line: {
                before: "Drag the hammer from your bag onto the hotbar, then take it in hand.",
            },
        };
    if (place === HammerPlace.None)
        return {
            line: { before: "Take your hammer back from where you stored it." },
        };
    const { mode, piece: inHand } = useHammer.getState();
    const { isOpen, tab } = useBuildWheel.getState();
    const step = readGuideStep(piece, {
        isHolding: true,
        mode,
        inHand,
        isWheelOpen: isOpen,
        tab,
    });
    const name = pieceRows[piece].displayName.toLowerCase();
    const on = `on ${tabNames[readPieceTab(piece) ?? BuildTab.Build]}`;
    return step === null
        ? {
              line: {
                  before: "Aim at the ground in your lantern's light and click ",
                  mouse: "LMB",
                  then: ".",
                  touch: {
                      before: "Aim at the ground in your lantern's light and tap ",
                      input: homes.actions.place,
                      after: ".",
                  },
              },
          }
        : {
              line: {
                  before: "Hold ",
                  mouse: "RMB",
                  then: ` and pick the ${name} ${on}.`,
                  touch: {
                      before: "Tap ",
                      input: homes.actions.pieces,
                      after: ` and pick the ${name} ${on}.`,
                  },
              },
          };
}

/** The line of a step crafted anywhere, the item's name and the bag's key
 *  inside it. */
function readCraftLine(name: string): StepLine {
    return { before: "Press ", after: ` and craft ${name}.` };
}

/** The line of a gather step whose tool is not in hand, the tool's key
 *  inside it, after the place where the material is had. */
function readToolLine(tool: Tool, place?: string): StepLine {
    const where = place ? `${place}. ` : "";
    return tool === Tool.Axe
        ? { before: `${where}Press `, after: " for your axe, then chop." }
        : { before: `${where}Press `, after: " for your pick, then mine." };
}

/** Where embers are had. */
const emberLine: StepLine = { before: "From nights, camps and creatures." };

/** What one iron takes at a kiln. */
const ironCost = kilnRecipes[KilnInput.Ore].cost;
const ironOre = ironCost[Material.Ore] ?? 0;

/** How a kiln makes iron. */
const ironLine: StepLine = {
    before: `In your kiln, ${ironOre} ${nameMaterial(Material.Ore)} and ${ironCost[Material.Wood] ?? 0} ${nameMaterial(Material.Wood)} each.`,
};

/** The start's line on the card of the rise to `rise`, which names the
 *  pick while the home has Repeat picked: the lantern's window lists what
 *  it still needs. */
const readRiseNightLine = (rise: number, isRepeatPicked: boolean): StepLine =>
    isRepeatPicked
        ? {
              before: "Open your lantern ",
              after: ` and pick Rise to level ${rise}.`,
          }
        : { before: "Open your lantern ", after: " and hold Start." };

/** Every long gun, the rifle and its refits. */
const rifles = listFamily(GunFamily.Rifle);

/** Metres from the home within which a page holds every piece of its
 *  first build: the room's interest less the home's yard. */
const pieceReadRadius = interestRadius - 15;

//  The first build's pieces each world's page last saw stand near the
//  group's home, so the card keeps them once they leave its interest.
//  ponytail: per page and in memory, as the game keeps no persisted store;
//  a reload far from home reopens the card until the player comes back in
//  range or the group reaches level 3. A replicated fact on the home's
//  record would make it exact on every device.
const firstBuildsSeen = new WeakMap<
    World,
    { groupId: string; pieces: ReadonlySet<HomePiece> }
>();

//  Whether each world's page last saw a floor, walls, a crafting table and
//  a roof stand at the group's home, and whether it saw a covered table of
//  the group, which keeps the section done through a night that takes the
//  table away.
//  ponytail: per page and in memory, as the first build's pieces are.
const sheltersSeen = new WeakMap<
    World,
    {
        groupId: string;
        hasFloor: boolean;
        hasWalls: boolean;
        hasTable: boolean;
        hasRoof: boolean;
        isDone: boolean;
    }
>();

/** The orders that count toward the card: `character`'s own queue, and
 *  the local player's orders at the group's crafting tables. */
function readOrders(world: World, character: Entity) {
    const atTables =
        readLocalPlayer(world)?.get(TableCraftsTrait)?.orders ?? [];
    return [...readCraftQueue(character).orders, ...atTables];
}

/** How many units of `item` are currently queued, on `character`'s own
 *  queue or at the group's tables. */
function countQueuedCraft(
    world: World,
    character: Entity,
    item: BenchItem,
): number {
    let total = 0;
    for (const order of readOrders(world, character))
        if (order.item === item) total += order.made * order.count;
    return total;
}

/** How many of `item` stand ready on the local player's group's tables. */
function countReady(world: World, item: string): number {
    let total = 0;
    for (const stack of readLocalPlayer(world)?.get(TableCraftsTrait)?.ready ??
        [])
        if (stack.item === item) total += stack.count;
    return total;
}

/** The ore `player` holds toward an iron stake: in `character`'s bag, and
 *  as the iron it becomes in their group's kilns or became in the bag. */
const readOreHeld = (player: Entity, character: Entity) =>
    countItem(character, Material.Ore) +
    (countItem(character, Material.Iron) +
        (player.get(KilnIronTrait)?.count ?? 0)) *
        ironOre;

/** The group each world's page last saw with its home planted, by its id. */
const plantedSeen = new WeakMap<World, string>();

//  The level 3 card's charcoal and rounds each world's page last saw made,
//  and its camp cleared, so the steps hold as the rounds are fired at the
//  camp and the camp's embers are spent.
//  ponytail: per page and in memory, as with the first build's pieces; a
//  reload after the rounds are spent asks for them again until the camp
//  is cleared, which marks both done. A record on the player would hold
//  it on every device.
const madeSeen = new WeakMap<
    World,
    { groupId: string; steps: ReadonlySet<string> }
>();

const lanternQuery = createQuery(LanternTrait, TransformTrait);
const pieces = createQuery(PieceTrait);
const tables = createQuery(PieceTrait, TableShelterTrait);
const sieges = createQuery(SiegeTrait);

/** Where `group`'s home lantern stands, or null. */
function findHome(world: World, group: Entity): MapPoint | null {
    let found: MapPoint | null = null;
    readEach(world, lanternQuery, ([lantern, transform]) => {
        if (lantern.group === group)
            found = { x: transform.position.x, z: transform.position.z };
    });
    return found;
}

/** Each piece of `group`'s home among the world's pieces, whoever placed
 *  it, and each placed by `builders` before a home links it, by kind. */
function countPieces(
    world: World,
    group: Entity | null,
    builders: readonly string[],
) {
    const counts = new Map<string, number>();
    readEach(world, pieces, ([piece], entity) => {
        if (
            piece.isStored ||
            !(isGroupPiece(entity, group) || builders.includes(piece.placedBy))
        )
            return;
        counts.set(piece.piece, (counts.get(piece.piece) ?? 0) + 1);
    });
    return counts;
}

/** Each piece of `group`'s home among the world's pieces, by kind: the
 *  home owns its pieces, whoever placed them. */
function countHomePieces(world: World, group: Entity | null) {
    const counts = new Map<string, number>();
    readEach(world, pieces, ([piece], entity) => {
        if (piece.isStored || !isGroupPiece(entity, group)) return;
        counts.set(piece.piece, (counts.get(piece.piece) ?? 0) + 1);
    });
    return counts;
}

/** Whether a crafting table of `group`'s home stands under a roof of its
 *  home and has returned, as the room keeps its shelter for pages. */
function hasCoveredTable(world: World, group: Entity | null) {
    let isCovered = false;
    readEach(world, tables, ([piece, kept], entity) => {
        if (piece.isStored || kept.shelter !== "") return;
        if (isGroupPiece(entity, group)) isCovered = true;
    });
    return isCovered;
}

/** The first-night wood and bandage tutorial state for `character`. */
function readFirstWoodState(
    world: World,
    character: Entity,
    group: Entity | null,
) {
    const record = group?.get(GroupTrait);
    const level = record?.level ?? 1;
    const stakedLevel = readStakedLevel(world, group);
    const isNightStanding = stakedLevel > 0;
    const hasRung =
        level >= 2 || stakedLevel >= 2 || (record?.hasRung ?? false);
    const bandages = countItem(character, BenchItem.Bandage);
    const hasBandages =
        hasRung || isNightStanding || bandages >= firstBellBandages;
    //  The tree's wood counts the bandages made of it and any wood held in
    //  running bandage craft orders, so a step never falls back as crafting
    //  takes its cost.
    const count =
        countItem(character, Material.Wood) +
        countQueued(world, character, Material.Wood, BenchItem.Bandage) +
        bandages * bandageWood;
    return {
        isNightStanding,
        hasRung,
        bandages,
        hasBandages,
        count,
        isComplete: count >= firstWood || hasBandages,
    };
}

/** The highest level a bell of `group`'s has called a night to that still
 *  stands, or 0: its stake is staked while the night runs or is held. */
function readStakedLevel(world: World, group: Entity | null) {
    let level = 0;
    if (!group) return level;
    readEach(world, sieges, ([siege]) => {
        if (
            stakedStages.includes(siege.stage) &&
            siege.lantern?.get(LanternTrait)?.group === group
        )
            level = Math.max(level, siege.level);
    });
    return level;
}

/** What a cost's steps read besides the cost. */
interface CostReading {
    /** Whether the card's level is past, so every step is done. */
    isMet: boolean;
    player: Entity;
    /** What the home's lantern already holds toward the cost. */
    stocked?: Materials;
    /** The recipe the cost pays for, whose queued orders still count
     *  toward it. */
    crafting?: BenchItem;
}

/** How much of `material` the local player has: the bag's, the purse's
 *  embers beside the carried ones, so a step never falls back as they
 *  bank, and what the queue took for `crafting`. */
function countHeld(
    world: World,
    character: Entity,
    material: Material,
    crafting?: BenchItem,
) {
    const player = readLocalPlayer(world);
    return (
        countItem(character, material) +
        (material === Material.Ember && player ? readPurse(player) : 0) +
        (crafting === undefined
            ? 0
            : countQueued(world, character, material, crafting))
    );
}

/** What `character`'s queued orders of `crafting` took of `material` for
 *  the batches not made yet: that craft in progress still counts toward
 *  its own cost, so starting it never sends the card back a step. Another
 *  recipe's order spent its inputs. */
function countQueued(
    world: World,
    character: Entity,
    material: Material,
    crafting: BenchItem,
) {
    let queued = 0;
    for (const order of readOrders(world, character))
        if (order.item === crafting)
            queued += (order.cost[material] ?? 0) * order.count;
    return queued;
}

/** The steps that gather `cost` for `character`, one a material it names
 *  with its tool's key, each done once the player has it or `isMet` says
 *  so. Iron's ore folds into the iron's step, which points at the ore and
 *  names the pick while the ore, counted through the kiln, is short. A tool
 *  the bench makes leads the first material it gathers while one it
 *  gathers is short, only while the bag holds no tier of it. */
function readCostSteps(
    world: World,
    character: Entity,
    cost: Materials,
    { isMet, player, stocked = {}, crafting }: CostReading,
): StarterStep[] {
    const iron = cost[Material.Iron] ?? 0;
    const targets: Materials =
        iron > 0 ? { ...cost, [Material.Ore]: iron * ironOre } : cost;
    const needed = Object.values(Material).filter(
        (material) => (targets[material] ?? 0) > 0,
    );
    //  The ore right before the iron it becomes, wherever its name falls.
    if (iron > 0) {
        needed.splice(needed.indexOf(Material.Ore), 1);
        needed.splice(needed.indexOf(Material.Iron), 0, Material.Ore);
    }
    //  Iron in the lantern counts toward the ore it was made of.
    const ore =
        iron > 0
            ? readOreHeld(player, character) +
              (stocked[Material.Ore] ?? 0) +
              (stocked[Material.Iron] ?? 0) * ironOre
            : 0;
    const readCount = (material: Material) =>
        material === Material.Ore
            ? ore
            : countHeld(world, character, material, crafting) +
              (stocked[material] ?? 0);
    const isShort = (material: Material) =>
        !isMet && readCount(material) < (targets[material] ?? 0);
    const steps: StarterStep[] = [];
    const asked = new Set<Tool>();
    for (const material of needed) {
        const target = targets[material] ?? 0;
        const tool = materialTools[material];
        const made = tool && madeTools[tool];
        if (tool && made && !asked.has(tool)) {
            asked.add(tool);
            if (
                !hasToolInBag(character, tool) &&
                needed.some(
                    (each) => materialTools[each] === tool && isShort(each),
                )
            )
                steps.push({
                    key: tool,
                    label: made.label,
                    item: tool,
                    icon: "pickaxe",
                    //  The line its material's section shows while it leads.
                    line: readCraftLine(made.label.replace(/^Make /, "")),
                    input: inventory.actions.toggleInventory,
                    benchHint: made.benchHint,
                    benchItem: made.benchItem,
                    place: StepPlace.Home,
                    isComplete: false,
                    isLead: true,
                });
        }
        //  The ore is counted on the iron's step.
        if (material === Material.Ore && iron > 0) continue;
        const count = readCount(material);
        const input = tool && readToolInput(world, character, tool);
        const place = materialPlaces[material];
        const isOreShort = material === Material.Iron && isShort(Material.Ore);
        const pickInput =
            isOreShort && readToolInput(world, character, Tool.Pick);
        steps.push({
            key: material,
            label: labelMaterial(material),
            item: material,
            icon: materialNames[material].icon,
            ...(place && { line: { before: `${place}.` } }),
            ...(tool && input && { input, line: readToolLine(tool, place) }),
            ...(material === Material.Ember && { line: emberLine }),
            ...(material === Material.Ore && { place: StepPlace.Ore }),
            ...(material === Material.Iron &&
                (isOreShort
                    ? {
                          line: pickInput
                              ? readToolLine(Tool.Pick)
                              : {
                                    before: `Mine ${nameMaterial(Material.Ore)}.`,
                                },
                          ...(pickInput && { input: pickInput }),
                          place: StepPlace.Ore,
                      }
                    : { line: ironLine, place: StepPlace.Home })),
            progress: { count: Math.min(count, target), target },
            isComplete: count >= target || isMet,
        });
    }
    return steps;
}

/** How wood is cut: the axe's key, `axeInput`, while the hotbar holds it,
 *  and with the axe in hand the click that swings it, which nothing on the
 *  tree names. Elsewhere the tree's own prompt says what is needed. */
function readWoodLine(
    axeInput: ActionHint["input"] | undefined,
    isAxeInHand: boolean,
): StepLine {
    if (axeInput)
        return { before: "Press ", after: " for your axe, then chop a tree." };
    return isAxeInHand
        ? {
              before: "Press ",
              mouse: "LMB",
              then: " to chop a tree.",
              touch: {
                  before: "Tap ",
                  input: arms.actions.fire,
                  after: " to chop a tree.",
              },
          }
        : { before: "Chop a tree." };
}

/** The words of a site's name inside a step's line: "the lookout" for
 *  "The lookout", and "the near east fort" for "Near east fort". */
const inLine = (name: string) =>
    name.startsWith("The ")
        ? `the ${name.slice(4)}`
        : `the ${name.charAt(0).toLowerCase()}${name.slice(1)}`;

/** The local player's starter objectives in order, or null before the
 *  player and their character stand on this page. */
export function readStarterObjectives(
    world: World,
    levelThree: LevelThreeConfig = defaultLevelThreeConfig,
): StarterObjective[] | null {
    const player = readLocalPlayer(world);
    const character = readLocalCharacter(world);
    if (!player || !character) return null;
    const playerId = readPlayerId(player);
    const group = findPlayerGroup(world, playerId);
    const record = group?.get(GroupTrait);
    const level = record?.level ?? 1;

    const home = group ? findHome(world, group) : null;
    const from = home ?? { x: pinePosition.x, z: pinePosition.z };
    const sites = readLandmarkSites(world);
    const stakedLevel = readStakedLevel(world, group);
    //  What the home's lantern holds pays its next rise alone, as Start
    //  would count it once the player is back in the ring.
    const bill = record
        ? readHomeBill(player.get(NightBillTrait), record)
        : null;
    const stocked = bill
        ? readCountedPuts(placeReaderInRing(bill, playerId))
        : {};
    const readStocked = (rise: number) =>
        rise === level + 1 ? stocked : undefined;
    const readRiseLine = (rise: number) =>
        readRiseNightLine(rise, rise === level + 1 && bill?.isRise === false);
    //  While the day's rise is held, the next rise's start step says why
    //  it waits and for how long, as the lantern's window does, with no
    //  key to press.
    const riseWait = record
        ? readRiseWaitSeconds(record, readUnixSeconds(world))
        : 0;
    //  From the night to level 4 a home holds one night a day, so a rise
    //  that can start says when the bell answers after it.
    const readBellHelp = (rise: number): Partial<StarterStep> =>
        rise === level + 1 && riseWait > 0
            ? { line: { before: readNextNightLine() } }
            : {
                  line: readRiseLine(rise),
                  input: engineActions.interact,
                  ...(!isEarlyNight(rise) && {
                      tip: {
                          line: {
                              before: "After this night, the bell answers again at nightfall.",
                          },
                      },
                  }),
              };
    /** Whether the group stands at `at` or a bell has staked its rise. */
    const isPast = (at: number) => level >= at || stakedLevel >= at;

    //  The first night: its bell is done while the night it called
    //  stands, and leads again after a loss. A group that rang once is
    //  never asked for the steps before the bell again.
    const firstWoodState = readFirstWoodState(world, character, group);
    const {
        isNightStanding,
        hasRung,
        bandages,
        hasBandages,
        count: firstWoodCount,
    } = firstWoodState;
    const axeInput = readToolInput(world, character, Tool.Axe);
    const isAxeInHand = isToolInHand(character, Tool.Axe);
    const hammerInput = readHammerInput(world, character);

    //  The first build: the home's own pieces, whoever placed them, as a
    //  friend's kiln counts, and the bag's material with what those pieces
    //  already spent, so a step never falls back as a piece takes its cost.
    //  A page holds the pieces within its interest alone, so the first
    //  build's pieces are read live near home and remembered away from it.
    const builders = record?.members ?? [playerId];
    const built = countPieces(world, group, builders);
    const feet = character.get(TransformTrait)?.position;
    const isNearHome =
        home !== null &&
        feet !== undefined &&
        measureLength(feet.x - home.x, feet.z - home.z) <= pieceReadRadius;
    const buildRows = levelThree.firstBuild;
    const groupId = record?.id ?? "";
    if (isNearHome && groupId !== "")
        firstBuildsSeen.set(world, {
            groupId,
            pieces: new Set(
                buildRows
                    .map(({ piece }) => piece)
                    .filter((piece) => (built.get(piece) ?? 0) > 0),
            ),
        });
    const seen = firstBuildsSeen.get(world);
    const remembered =
        !isNearHome && seen?.groupId === groupId ? seen.pieces : null;
    const isBuilt = (piece: HomePiece) =>
        (built.get(piece) ?? 0) > 0 || (remembered?.has(piece) ?? false);
    const towardBuild = (material: Material) =>
        countItem(character, material) +
        buildRows.reduce(
            (sum, { piece }) =>
                sum + (isBuilt(piece) ? readPieceCost(piece, material) : 0),
            0,
        );
    const buildStep = (
        material: Material,
        label: string,
        input: ActionHint["input"] | undefined,
    ): StarterStep => {
        const target = readFirstBuildCost(material, buildRows);
        const count = towardBuild(material);
        return {
            key: material,
            label,
            item: material,
            icon: materialNames[material].icon,
            line: readWoodLine(input, isAxeInHand),
            ...(input && { input }),
            progress: { count: Math.min(count, target), target },
            isComplete: count >= target || isPast(3),
        };
    };
    const unbuilt = buildRows.filter(({ piece }) => !isBuilt(piece));
    const buildSubject = formatPieceSubject(
        buildRows.map(({ named }) => named),
    );
    const buildWoodCost = readFirstBuildCost(Material.Wood, buildRows);
    const hammerPlace = readHammerPlace(character, hammerInput);
    const buildSteps: StarterStep[] = [
        {
            ...buildStep(Material.Wood, labelMaterial(Material.Wood), axeInput),
            key: buildWoodStep,
            //  It leads the first piece not built while short.
            isLead: true,
            line: axeInput
                ? {
                      before: "Press ",
                      after: ` for your axe, then chop trees. ${buildSubject} take ${buildWoodCost} wood.`,
                  }
                : {
                      before: `Chop trees. ${buildSubject} take ${buildWoodCost} wood.`,
                  },
            place: StepPlace.Wood,
        },
        ...buildRows.map(({ piece, picture, label, isGuided }) => ({
            key: piece,
            label,
            item: picture,
            icon: "hammer" as const,
            ...(isGuided
                ? {
                      ...readGuideLine(piece, hammerPlace, hammerInput),
                      //  Lit only where the press helps: at home, with no
                      //  night of its own under way.
                      ...(isNearHome &&
                          !isNightStanding && { guidedPiece: piece }),
                  }
                : {
                      line: hammerInput
                          ? {
                                before: "Press ",
                                after: " and place it in your lantern's light.",
                                touch: {
                                    before: "Tap ",
                                    input: homes.actions.hammer,
                                    after: " and place it in your lantern's light.",
                                },
                            }
                          : {
                                before: "Place it with the hammer in your lantern's light.",
                            },
                      ...(hammerInput && { input: hammerInput }),
                  }),
            place: StepPlace.Home,
            isComplete: isBuilt(piece) || isPast(3),
        })),
    ];

    //  The first trip: band 1's camp nearest the home, cleared once its
    //  guards fall (opening a camp chest offer) or once its chest's embers
    //  are carried or banked, counted in hauls so no step falls back as
    //  they bank, and a pay into the purse is no trip.
    const camp = findFirstCamp(sites, from);
    const campAt = camp && { x: camp.middle.x, z: camp.middle.z };
    const earned = countItem(character, Material.Ember) + readBanked(player);
    //  Carried embers spend before they bank, so the page keeps the camp
    //  cleared once seen, as it keeps the rounds made.
    const made = madeSeen.get(world);
    const wasMade = made?.groupId === groupId ? made.steps : new Set<string>();
    const isCampDone =
        earned >= tripEmbers || isPast(3) || wasMade.has(campStep);
    const offeredIds = player.get(CampChestOffersTrait)?.sites ?? [];
    //  Prefer the nearest camp when offered, else any offered burnt camp so
    //  clearing a different camp also completes the clear step and guides to
    //  that camp's chest.
    const offeredCamp =
        (camp && offeredIds.includes(camp.id) ? camp : null) ??
        sites.find(
            (site) =>
                site.kind === SiteKind.BurntCamp &&
                offeredIds.includes(site.id),
        ) ??
        null;
    const isCampCleared = isCampDone || offeredCamp !== null;
    const chestCamp = offeredCamp ?? camp;
    const chestAt = chestCamp && {
        x: chestCamp.middle.x,
        z: chestCamp.middle.z,
    };

    //  The first charcoal rounds, from the charcoal in the bag and the first
    //  win's sulfur: both charcoal and sulfur count what running craft
    //  orders already took, and both steps hold once seen made or once the
    //  camp is cleared.
    const roundsHeld = countItem(character, hotRounds.item);
    const queuedRounds = countQueuedCraft(
        world,
        character,
        BenchItem.RevolverCharcoalRounds,
    );
    //  Rounds made at the table wait there until taken.
    const readyRounds = countReady(world, hotRounds.item);
    const bagSulfur = countItem(character, Material.Sulfur);
    const queuedSulfur = countQueued(
        world,
        character,
        Material.Sulfur,
        BenchItem.RevolverCharcoalRounds,
    );
    const charcoalMade =
        countItem(character, Material.Charcoal) +
        countQueued(
            world,
            character,
            Material.Charcoal,
            BenchItem.RevolverCharcoalRounds,
        ) +
        Math.ceil((roundsHeld + readyRounds) / roundRecipe.revolverRounds) *
            roundRecipe.cost[Material.Charcoal];
    const isRoundsMade =
        roundsHeld >= firstRounds || isCampCleared || wasMade.has(roundsStep);
    const isCharcoalMade =
        isRoundsMade ||
        charcoalMade >= firstCharcoal ||
        wasMade.has(Material.Charcoal);
    const madeSteps = new Set<string>([
        ...(isRoundsMade ? [roundsStep] : []),
        ...(isCharcoalMade ? [Material.Charcoal] : []),
        ...(isCampDone ? [campStep] : []),
    ]);
    if (groupId !== "") madeSeen.set(world, { groupId, steps: madeSteps });
    const isMade = (key: string) => madeSteps.has(key) || isPast(3);
    //  A full recipe batch in hand or already paid into a running order.
    const sulfurPerBatch = roundRecipe.cost[Material.Sulfur];
    const hasSulfur =
        bagSulfur >= sulfurPerBatch || queuedSulfur >= sulfurPerBatch;
    const isCraftingRoundsNow =
        queuedRounds > 0 &&
        (bagSulfur < sulfurPerBatch ||
            roundsHeld + queuedRounds >= firstRounds);
    //  Rounds that wait at the table are made but not in hand: the step
    //  asks for them to be taken.
    const isRoundsReady = readyRounds > 0 && !isMade(roundsStep);
    const charcoalGain = readRoundGainLine(RoundKind.Charcoal);
    const charcoalDamageLine = charcoalGain ? `Deals ${charcoalGain}.` : "";
    const makeSteps: StarterStep[] = [
        {
            key: Material.Charcoal,
            label: "Make charcoal",
            item: Material.Charcoal,
            icon: materialNames[Material.Charcoal].icon,
            //  What charcoal is for waits for the rounds' step.
            line: {
                before: "Open your kiln ",
                after: `, put in ${firstCharcoalWood} wood and take the charcoal.`,
            },
            input: engineActions.interact,
            place: StepPlace.Home,
            progress: {
                count: Math.min(charcoalMade, firstCharcoal),
                target: firstCharcoal,
            },
            isComplete: isMade(Material.Charcoal),
        },
        {
            key: roundsStep,
            label: "Make charcoal rounds",
            item: hotRounds.item,
            icon: "flame",
            //  What to do first, then what the rounds are for.
            line: isRoundsReady
                ? takeLine
                : hasSulfur
                  ? isCraftingRoundsNow
                      ? { before: "Crafting now." }
                      : {
                            before: benchLine.before,
                            after: `${benchLine.after} ${charcoalDamageLine}`.trimEnd(),
                        }
                  : {
                        before: `Mine sulfur at the burnt camp's vein first. ${charcoalDamageLine}`.trimEnd(),
                    },
            //  The guide stays at home while rounds wait at the table, or
            //  the bag or a running order holds enough sulfur for a batch.
            ...(isRoundsReady
                ? { input: engineActions.interact, place: StepPlace.Home }
                : hasSulfur
                  ? {
                        ...(!isCraftingRoundsNow && {
                            input: engineActions.interact,
                        }),
                        place: StepPlace.Home,
                    }
                  : campAt && { place: StepPlace.Camp, at: campAt }),
            benchHint: "Make charcoal rounds",
            benchItem: BenchItem.RevolverCharcoalRounds,
            progress: {
                count: Math.min(roundsHeld + readyRounds, firstRounds),
                target: firstRounds,
            },
            isComplete: isMade(roundsStep),
        },
        {
            key: campStep,
            label: "Clear the burnt camp in the Deep",
            icon: "flag",
            line: {
                before: "Beat its guards.",
            },
            ...(campAt && { place: StepPlace.Camp, at: campAt }),
            isComplete: isCampCleared,
        },
        {
            key: campChestStep,
            label: "Open its chest",
            icon: "gift",
            line: {
                before: "Open the camp's chest ",
                after: " for embers.",
            },
            input: engineActions.interact,
            ...(chestAt && { place: StepPlace.Camp, at: chestAt }),
            isComplete: isCampDone,
        },
    ];

    //  The first shelter: a roof over a crafting table of the group's home,
    //  whatever its size and shape, so the step asks for the outcome and
    //  counts no piece. Its line says what is still missing, read live near
    //  home and remembered away from it.
    const seenShelter = sheltersSeen.get(world);
    const keptShelter =
        seenShelter?.groupId === groupId ? seenShelter : undefined;
    const homeBuilt = countHomePieces(world, group);
    const hasTable = isNearHome
        ? (homeBuilt.get(HomePiece.CraftingTable) ?? 0) > 0
        : (keptShelter?.hasTable ?? false);
    const hasRoof = isNearHome
        ? roofPieces.some((piece) => (homeBuilt.get(piece) ?? 0) > 0)
        : (keptShelter?.hasRoof ?? false);
    const hasFloor = isNearHome
        ? (homeBuilt.get(HomePiece.Floor) ?? 0) > 0
        : (keptShelter?.hasFloor ?? false);
    const hasWalls = isNearHome
        ? shelterWalls.some((piece) => (homeBuilt.get(piece) ?? 0) > 0)
        : (keptShelter?.hasWalls ?? false);
    //  Only a covered table seen is kept: a rise under way passes the
    //  section for now, and a lost rise gives the section back.
    const isTableSeen =
        hasCoveredTable(world, group) || (keptShelter?.isDone ?? false);
    if (groupId !== "")
        sheltersSeen.set(world, {
            groupId,
            hasFloor,
            hasWalls,
            hasTable,
            hasRoof,
            isDone: isTableSeen,
        });
    /** A line on the wheel: the hammer's key where it is not in hand, then
     *  the right button that opens it, and what to do there. */
    const readWheelLine = (then: string) => {
        const touch = {
            before: hammerInput ? "Take the hammer, tap " : "Tap ",
            input: homes.actions.pieces,
            after: ` ${then}`,
        };
        return {
            line: hammerInput
                ? {
                      before: "Press ",
                      after: ", hold ",
                      mouse: "RMB" as const,
                      then: ` ${then}`,
                      touch,
                  }
                : {
                      before: "Hold ",
                      mouse: "RMB" as const,
                      then: ` ${then}`,
                      touch,
                  },
            ...(hammerInput && { input: hammerInput }),
        };
    };
    const shelterHelp: Pick<StarterStep, "line" | "input"> = !hasFloor
        ? readWheelLine("and pick Floor.")
        : !hasWalls
          ? readWheelLine("and pick Wall. Set it on a floor edge.")
          : readWheelLine("and pick Gable roof. Place it on the walls.");
    const tableHelp: Pick<StarterStep, "line" | "input"> = hasTable
        ? hasRoof
            ? readRoofOrMove(readTableMove(hammerPlace, hammerInput))
            : {
                  line: {
                      before: "Build a roof over your table.",
                  },
              }
        : readWheelLine(
              `and pick Crafting table on ${tabNames[BuildTab.Stations]}.`,
          );
    const isTableDone = isPast(3) || isTableSeen;
    const shelterSteps: StarterStep[] = [
        {
            key: shelterStep,
            label: shelterLabel,
            item: "homeFloor",
            icon: "hammer",
            ...shelterHelp,
            tip: {
                line: {
                    before: `Use the ${tabNames[BuildTab.Build]} tab for floors, walls and roofs.`,
                },
            },
            place: StepPlace.Home,
            isComplete: isTableDone || hasRoof,
        },
        {
            key: tableStep,
            label: tableLabel,
            item: "homeCraftingTable",
            icon: "hammer",
            ...tableHelp,
            place: StepPlace.Home,
            isComplete: isTableDone,
        },
    ];

    //  The level's materials, each line saying the level takes them, and
    //  the night, which names the day's wait while one stands.
    const riseCost = readRiseCost(3);
    const readySteps = readCostSteps(world, character, riseCost, {
        isMet: isPast(3),
        player,
        stocked: readStocked(3),
    }).map((step): StarterStep => {
        const need = riseCost[step.key as Material] ?? 0;
        const takes = `Level 3 takes ${need} ${nameMaterial(step.key as Material).toLowerCase()}.`;
        //  What to do first, then what the level takes.
        return step.key === Material.Ember
            ? {
                  ...step,
                  line: {
                      before: `Clear another camp, or hunt Ashen in the burnt woods. ${takes}`,
                  },
              }
            : {
                  ...step,
                  line: !step.line
                      ? { before: takes }
                      : step.line.after !== undefined ||
                          step.line.then !== undefined
                        ? step.line.then !== undefined
                            ? {
                                  ...step.line,
                                  then: `${step.line.then} ${takes}`,
                              }
                            : {
                                  ...step.line,
                                  after: `${step.line.after} ${takes}`,
                              }
                        : {
                              ...step.line,
                              before: `${step.line.before} ${takes}`,
                          },
              };
    });
    const levelThreeSections: readonly StarterSection[] = [
        ...buildRows.map(({ piece, label }) => ({
            key: piece,
            title: label,
            //  The build's wood in the first piece not built.
            steps:
                (unbuilt[0]?.piece ?? buildRows[0]?.piece) === piece
                    ? [buildWoodStep, piece]
                    : [piece],
        })),
        ...makeSteps.map(({ key, label }) => ({
            key,
            title: label,
            steps: [key],
        })),
        {
            key: shelterStep,
            title: shelterLabel,
            steps: [shelterStep],
        },
        {
            key: tableStep,
            title: tableLabel,
            steps: [tableStep],
        },
        {
            key: readyStep,
            title: "Get ready for level 3",
            steps: readySteps.map(({ key }) => key),
        },
        { key: bellStep, title: `Call ${nightName}`, steps: [bellStep] },
    ];
    const levelThreeAllSteps: readonly StarterStep[] = [
        ...buildSteps,
        ...makeSteps,
        ...shelterSteps,
        ...readySteps,
        {
            key: bellStep,
            label: `Call ${nightName}`,
            icon: "moon",
            ...readBellHelp(3),
            place: StepPlace.Home,
            isComplete: level >= 3,
        },
    ];
    const { parts: levelThreeParts, steps: levelThreeSteps } =
        selectObjectiveParts(
            levelThree.parts,
            levelThreeSections,
            levelThreeAllSteps,
        );
    const levelThreeCard: StarterObjective = {
        key: "level-3",
        title: "Lantern level 3",
        parts: levelThreeParts,
        steps: levelThreeSteps,
    };

    //  The rifle: any long gun in the bag, its refits included.
    const hasRifle = rifles.some((gun) => countItem(character, gun) > 0);
    //  A rifle made at the table waits there: its cost is spent.
    const isRifleReady =
        !hasRifle && rifles.some((gun) => countReady(world, gun) > 0);

    //  The card for the rise to 4 includes the guardian's spark.
    const riseCards = trackedRiseLevels.map((rise): StarterObjective => {
        const band = readSparkBand(rise);
        const steps: StarterStep[] = [];
        if (band > 0) {
            const fort = findGuardianFort(sites, band, from);
            //  Name the fort and the creature the player can see.
            const where = fort
                ? `at ${inLine(fort.name)}`
                : band <= 1
                  ? "at a fort in the burnt woods"
                  : "at a fort deeper in the burnt woods";
            const hasSpark =
                findSparkFor(record?.sparks ?? [], rise) !== null ||
                isPast(rise);
            steps.push({
                key: "spark",
                label: "Take a guardian's spark",
                item: "spark",
                icon: "flame",
                line: { before: `Beat the guardian ${where}.` },
                ...(fort && {
                    place: StepPlace.Fort,
                    at: { x: fort.middle.x, z: fort.middle.z },
                }),
                progress: { count: hasSpark ? 1 : 0, target: 1 },
                isComplete: hasSpark,
            });
        }
        return {
            key: `level-${rise}`,
            title: `Lantern level ${rise}`,
            steps: [
                ...steps,
                ...readCostSteps(world, character, readRiseCost(rise), {
                    isMet: isPast(rise),
                    player,
                    stocked: readStocked(rise),
                }),
                {
                    key: bellStep,
                    label: `Call ${nightName}`,
                    icon: "moon",
                    ...readBellHelp(rise),
                    place: StepPlace.Home,
                    isComplete: level >= rise,
                },
            ],
        };
    });

    const stash = findStash(world, player);
    const hasOpenedAtPine = stash?.get(StashTrait)?.hasOpenedAtPine ?? false;

    //  The party step shows only to a player in a party: friends who
    //  arrive together plant one home for the group, so no lantern packs.
    //  It is the plant's own line, since the tracker draws no step that
    //  comes in done.
    const isGrouped = (record?.members.length ?? 0) >= 2;
    const isPlanted = home !== null || isPast(2);
    const view = player.get(GroupViewTrait);
    if (isPlanted) plantedSeen.set(world, groupId);
    const hasInviteNote = isInviteNoteShown({
        isPlanted,
        wasSeenPlanted: plantedSeen.get(world) === groupId,
        isPacked: (view?.packed ?? null) !== null,
        waiting: view?.waiting ?? null,
    });
    //  Rung before and not standing now: the first night was lost, since a
    //  held one raises the level.
    const isFirstNightLost = level < 2 && hasRung && !isNightStanding;
    const plantLabel = isGrouped
        ? "Plant your party's lantern"
        : "Plant your home lantern";
    //  "Again" between nights alone: while the night the bell called
    //  stands, it is still the first.
    const startLabel = isFirstNightLost
        ? `Call ${nightName} again`
        : `Call ${nightName}`;
    const bandageLabel = `Make ${firstBellBandages} ${readItem(BenchItem.Bandage).displayName}s`;
    const nightCard: StarterObjective = {
        key: firstNightObjective,
        title: "First night",
        //  The plant, the night's makings together, the start, and the
        //  night, which the night's own display carries.
        sections: [
            { key: "plant", title: plantLabel, steps: ["plant"] },
            {
                key: "ready",
                title: "Get ready for the night",
                steps: [Material.Wood, BenchItem.Bandage],
            },
            { key: "start", title: startLabel, steps: [bellStep] },
            {
                key: "night",
                title: `Hold ${nightName}`,
                steps: [holdStep],
                isNight: true,
            },
        ],
        //  Friends who invite each other before anyone plants share one
        //  home; a note and not a step, so it never blocks the plant.
        ...(hasInviteNote && {
            note: {
                line: {
                    before: "Press ",
                    after: " to invite friends before anyone plants",
                },
                input: groups.actions.open,
            },
        }),
        steps: [
            {
                key: "plant",
                label: plantLabel,
                icon: "house",
                //  The lantern's window says how a dry home packs, once it
                //  is dark.
                line: {
                    before: "Press ",
                    after: " for your lantern, then ",
                    mouse: "LMB",
                    then: " on open ground.",
                    touch: {
                        before: "Tap ",
                        input: lanterns.actions.plant,
                        after: ", then Place on open ground.",
                    },
                },
                input: lanterns.actions.plant,
                //  The valley is big, and where the home goes is the
                //  player's to choose.
                tip: {
                    line: {
                        before: "",
                        after: " shows the map: pick your spot.",
                    },
                    input: lanterns.actions.map,
                },
                place: StepPlace.Plot,
                isComplete: isPlanted,
            },
            {
                key: Material.Wood,
                label: labelMaterial(Material.Wood),
                item: Material.Wood,
                icon: materialNames[Material.Wood].icon,
                line: readWoodLine(axeInput, isAxeInHand),
                ...(axeInput && { input: axeInput }),
                place: StepPlace.Wood,
                progress: {
                    count: Math.min(firstWoodCount, firstWood),
                    target: firstWood,
                },
                isComplete: firstWoodState.isComplete,
            },
            {
                key: BenchItem.Bandage,
                label: bandageLabel,
                item: BenchItem.Bandage,
                icon: "bandage",
                //  The crafting window lists the cost.
                line: {
                    before: "Press ",
                    after: " and craft them. They heal you in the night.",
                },
                input: inventory.actions.toggleInventory,
                benchHint: bandageLabel,
                benchItem: BenchItem.Bandage,
                //  No place: a bandage is made anywhere, on Tab.
                progress: {
                    count: Math.min(bandages, firstBellBandages),
                    target: firstBellBandages,
                },
                isComplete: hasBandages,
            },
            {
                key: bellStep,
                label: startLabel,
                icon: "moon",
                //  The lantern's Start says the night comes at once; a lost
                //  night's card and the knockout's say what was kept.
                line: {
                    before: "Open your lantern ",
                    after: isFirstNightLost
                        ? " and hold Start again."
                        : " and hold Start.",
                },
                input: engineActions.interact,
                place: StepPlace.Home,
                isComplete: isPast(2) || isNightStanding,
            },
            {
                key: holdStep,
                label: `Hold ${nightName}`,
                icon: "lantern",
                line: { before: "Keep the lantern lit through every wave." },
                place: StepPlace.Home,
                isComplete: level >= 2,
            },
        ],
    };
    return [
        nightCard,
        levelThreeCard,
        {
            key: "rifle",
            title: "The rifle",
            steps: [
                ...readCostSteps(world, character, rifleCost, {
                    isMet: hasRifle || isRifleReady || isPast(4),
                    player,
                    crafting: BenchItem.SingleShotRifle,
                }),
                {
                    key: "make",
                    label: "Make the rifle",
                    item: BenchItem.SingleShotRifle,
                    icon: "rifle",
                    line: isRifleReady ? takeLine : benchLine,
                    input: engineActions.interact,
                    benchHint: "Make the rifle",
                    benchItem: BenchItem.SingleShotRifle,
                    place: StepPlace.Home,
                    isComplete: hasRifle || isPast(4),
                },
            ],
        },
        riseCards[0],
        ...riseCards.slice(1),
        {
            key: "pine-stash",
            title: "Keep what you carry",
            steps: [
                {
                    key: "open",
                    label: "Open the Pine's stash",
                    icon: "lock",
                    line: { before: "A knockout never touches what it holds." },
                    place: StepPlace.Pine,
                    at: stashChestPositions.pine,
                    isComplete: hasOpenedAtPine,
                },
            ],
        },
    ];
}

/** The current starter step: the first step not done of the first
 *  objective not done, as the tracker leads with it. */
export function findCurrentStep(world: World): StarterStep | null {
    for (const objective of readStarterObjectives(world) ?? []) {
        const step = objective.steps.find((each) => !each.isComplete);
        if (step) return step;
    }
    return null;
}

/** The recipe the current starter step asks the bench for, such as the
 *  bandage, which the crafting list opens on. None while no such step
 *  leads. */
export function readLeadRecipe(world: World): BenchItem | null {
    return findCurrentStep(world)?.benchItem ?? null;
}
