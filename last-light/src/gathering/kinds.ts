import type { IconName } from "@spawnite/engine";
import { Tool } from "./tool";

//  Last Light's resources as data, with no item registered, so the forest's
//  worker and a rule read them with none of the bag's items loaded: the
//  materials a player gathers and stakes, the tools and node yields, the
//  gather minute and its pay, and the bench's costs. One
//  file, so the bench, the building and the night read one set of values,
//  and the playtest tunes each number here. Every number is an estimate.

/** A material a player gathers, a night drops or a bell stakes, by the
 *  name its bag item is registered under. */
export enum Material {
    /** Keep the stored item ID so existing bags, kiln queues and ledgers load.
     *  The home and kiln enums use this string literal to keep their values
     *  limited to stored IDs in the bundle. */
    Wood = "timber",
    /** The pick's from an outcrop; the kiln smelts it into iron. */
    Ore = "ore",
    /** The one currency, the spark a shade carries. Held nights, wild coals
     *  and chests pay it, and every price, the fuel and the stakes take it
     *  from the bag and the player's purse (`purse.ts`), carried first. */
    Ember = "ember",
    Blackwood = "blackwood",
    Heartwood = "heartwood",
    /** Found only past the line; cargo, and half of a crafted round. */
    Sulfur = "sulfur",
    /** The kiln's from wood; the other half of a crafted round. */
    Charcoal = "charcoal",
    /** The kiln's from heartwood; the third round tier's charcoal. */
    HeartCharcoal = "heart-charcoal",
    /** The kiln's from 16 ore and 4 wood, from level 4. */
    Iron = "iron",
}

/** The bag items the game no longer gives, by item and name: the stone,
 *  the bench's stone facing, its door, window and blackwood facing, the
 *  watch lens, the cold lantern's fitting, the crafted lamps, the bows and
 *  their arrows, the scoped rifle, the spears and the spike row. Each
 *  stays registered, so a record
 *  that held it loads, and leaves every bag, stash, chest and packed home,
 *  as nothing or as the item `replacedItems` names. */
export const retiredItems: Readonly<Record<string, string>> = {
    stone: "Stone",
    "stone-facing": "Stone facing",
    door: "Door",
    window: "Window",
    "blackwood-facing": "Blackwood facing",
    "watch-lens": "Watch lens",
    "lantern-fitting": "Lantern fitting",
    "lamp-2": "Lamp II",
    "lamp-3": "Lamp III",
    "lamp-4": "Lamp IV",
    "top-lamp": "The top lamp",
    bow: "Bow",
    "blackwood-bow": "Blackwood bow",
    "timber-arrow": "Wood arrows",
    "scoped-rifle": "Scoped blackwood rifle",
    spear: "Spear",
    "resin-spear": "Resin spear",
    "best-spear": "The best spear",
    "spike-row": "Spike row",
};

/** The retired items that come back as another, by item: the scoped
 *  rifle as the blackwood rifle its refit took, since the heavy refit now
 *  carries the scope and the braced stock. */
export const replacedItems: Readonly<Record<string, string>> = {
    "scoped-rifle": "blackwood-rifle",
};

/** The retired items' bag names. */
export const retiredItemNames: readonly string[] = Object.keys(retiredItems);

/** What a slot that held `stack` holds once its retired item leaves: the
 *  item it is replaced by, nothing for any other retired item, and the
 *  stack itself where it is not retired. */
export function readKeptStack<Stack extends { item: string }>(
    stack: Stack,
): Stack | null {
    const replaced = replacedItems[stack.item];
    if (replaced) return { ...stack, item: replaced };
    return retiredItemNames.includes(stack.item) ? null : stack;
}

/** `stacks` with each retired item's stack emptied or replaced in its
 *  place, as a record kept before it retired loads. */
export function dropRetiredItems<Stack extends { item: string }>(
    stacks: readonly (Stack | null)[],
): (Stack | null)[] {
    return stacks.map((stack) => stack && readKeptStack(stack));
}

/** The materials that left the economy, by the name a record kept
 *  before then may hold them under. */
export const retiredMaterialNames: readonly string[] = ["stone"];

/** `amounts` with each retired material's amount taken out, as a record
 *  that held one loads. */
export function dropRetiredMaterials<Amount>(
    amounts: Readonly<Record<string, Amount>>,
): Record<string, Amount> {
    return Object.fromEntries(
        Object.entries(amounts).filter(
            ([name]) => !retiredMaterialNames.includes(name),
        ),
    );
}

/** The item a record kept before embers were the one currency may hold:
 *  each becomes embers, as `convertResin` counts them, so it stays
 *  registered too. */
export const resinItem = "resin";

/** The embers `resin` is worth: 3 for every 5, a gather minute of each,
 *  rounded up. */
export const convertResin = (resin: number) => Math.ceil((resin * 3) / 5);

/** `stack` as embers where it holds resin, and as it is where not. */
export function convertResinStack<
    Stack extends { item: string; count: number },
>(stack: Stack): Stack {
    return stack.item === resinItem
        ? { ...stack, item: Material.Ember, count: convertResin(stack.count) }
        : stack;
}

/** `amounts` with its resin added to its embers, as a record that held
 *  any loads. */
export function convertResinAmounts(
    amounts: Readonly<Record<string, number>>,
): Record<string, number> {
    const { [resinItem]: resin = 0, ...kept } = amounts;
    if (resin <= 0) return kept;
    return {
        ...kept,
        [Material.Ember]: (kept[Material.Ember] ?? 0) + convertResin(resin),
    };
}

/** A material's name, as a string: what a bag's stack and another
 *  stream's own cost table name it by. */
export type MaterialName = `${Material}`;

/** Every material, in the order a readout lists them. */
export const materials: readonly Material[] = Object.values(Material);

/** An amount of each material; one left out is none. */
export type Materials = Partial<Record<MaterialName, number>>;

export { Tool };

/** The most of one material a bag slot holds, in units of 1: a material
 *  whose unit is larger holds that many times more, as
 *  `readMaterialStack` reads it. */
export const materialStack = 100;

/** Each material's unit: what every yield, cost, drop, stack and kiln
 *  rate in it is multiplied by, so every stroke at a node pays a whole
 *  amount at every tool tier, and a first-tier tool's take buys what it
 *  did. A stored count from before is multiplied once on load, as
 *  `unitScale.ts` does. */
export const materialUnits: Readonly<Record<Material, number>> = {
    [Material.Wood]: 4,
    [Material.Ore]: 8,
    [Material.Ember]: 1,
    [Material.Blackwood]: 8,
    [Material.Heartwood]: 8,
    [Material.Sulfur]: 8,
    [Material.Charcoal]: 1,
    [Material.HeartCharcoal]: 1,
    [Material.Iron]: 1,
};

/** The unit of the bag item named `item`: a material's, else 1. */
export function readMaterialUnit(item: string): number {
    return (materialUnits as Readonly<Record<string, number>>)[item] ?? 1;
}

/** `amounts` written in units of 1, each multiplied by its material's
 *  unit: how every cost, drop and load in this game is declared. */
export function inUnits<const Amounts extends Materials>(
    amounts: Amounts,
): InUnits<Amounts> {
    const scaled: Materials = {};
    for (const [item, count] of Object.entries(amounts))
        scaled[item as MaterialName] = (count ?? 0) * readMaterialUnit(item);
    return scaled as InUnits<Amounts>;
}

/** `Amounts` with its keys kept and each count a number, since a unit
 *  changes the literal it was written as. */
export type InUnits<Amounts extends Materials> = {
    readonly [Item in keyof Amounts]: number;
};

/** Each row of `table` in units, as `inUnits` writes one. */
export function tableInUnits<
    const Table extends Readonly<Record<string, Materials>>,
>(table: Table): { readonly [Key in keyof Table]: InUnits<Table[Key]> } {
    const scaled: Record<string, Materials> = {};
    for (const [key, row] of Object.entries(table)) scaled[key] = inUnits(row);
    return scaled as { readonly [Key in keyof Table]: InUnits<Table[Key]> };
}

/** The tag of a material a kiln burns, which a kiln's storage takes in. */
export const burnableTag = "burnable";

/** The materials a kiln burns, each naming one recipe in `home/kiln.ts`. */
export const burnableMaterials: ReadonlySet<Material> = new Set([
    Material.Wood,
    Material.Ore,
    Material.Heartwood,
]);

/** The most of `material` one bag slot holds. */
export function readMaterialStack(material: string): number {
    return materialStack * readMaterialUnit(material);
}

/** What a player reads of a material: its name, its colour and its
 *  glyph in the engine's icon set, the flat picture `src/items/icons.ts`
 *  draws where the material has no painted one. */
export interface MaterialLook {
    displayName: string;
    color: string;
    icon: IconName;
}

/** Each material's name a player reads, its colour and its picture. */
export const materialNames: Record<Material, MaterialLook> = {
    [Material.Wood]: {
        displayName: "Wood",
        color: "#9a6b3f",
        icon: "timber",
    },
    [Material.Ore]: {
        displayName: "Ore",
        color: "#a0603a",
        icon: "stone",
    },
    [Material.Ember]: {
        displayName: "Ember",
        color: "#e0582c",
        icon: "flame-kindling",
    },
    [Material.Blackwood]: {
        displayName: "Blackwood",
        color: "#2c2622",
        icon: "blackwood",
    },
    [Material.Heartwood]: {
        displayName: "Heartwood",
        color: "#a2372c",
        icon: "heartwood",
    },
    //  The glyphs of ore above and the four below stand nearest in the
    //  engine's set: each material's painted picture is its own.
    [Material.Sulfur]: {
        displayName: "Sulfur",
        color: "#d9c43c",
        icon: "gem",
    },
    [Material.Charcoal]: {
        displayName: "Charcoal",
        color: "#3a3633",
        icon: "flame",
    },
    [Material.HeartCharcoal]: {
        displayName: "Heart-charcoal",
        color: "#6b2a22",
        icon: "heartwood",
    },
    [Material.Iron]: {
        displayName: "Iron",
        color: "#8e9aa4",
        icon: "wrench",
    },
};

/** The tag a tool held in the right hand carries, the axe, the pick and
 *  the hammer, which the hotbar's tools group takes. */
export const handTag = "hand";

/** The axe's and the pick's refits (N7-08), each its own item, which the
 *  bench makes by trading the tool before it, as a gun's refit is made.
 *  Named for the material each costs, as the guns' refits are. */
export enum ToolItem {
    BlackwoodAxe = "blackwood-axe",
    HeartwoodAxe = "heartwood-axe",
    BlackwoodPick = "blackwood-pick",
    HeartwoodPick = "heartwood-pick",
}

/** One tier of a tool: the item that holds it, the tool it is, its name,
 *  how many times a first-tier swing's work it does, and how many times
 *  a first-tier tool's take it gets from a node. */
export interface ToolTier {
    item: Tool | ToolItem;
    tool: Tool;
    displayName: string;
    /** 1, 4/3 or 2 (N7-08): a node that takes 8 first-tier swings takes
     *  8, 6 or 4. */
    gatherRate: number;
    /** The node's take at this tier against the first tier's, the yield
     *  the node holds: 1, `secondTierYieldRate` or `thirdTierYieldRate`. */
    yieldRate: number;
    /** The tier before it, which the bench takes in the trade; null for
     *  the first. */
    trades: Tool | ToolItem | null;
}

/** A tool's refit: a tier with the tier before it, which the bench takes
 *  in the trade. */
export type ToolRefit = ToolTier & { trades: Tool | ToolItem };

/** A second-tier tool's take from a node against the first tier's, as
 *  Rust's metal hatchet gets 867 wood from a fir its stone hatchet gets
 *  810 from (rust-data.com, read 2026-12-06): a better tool gets more. */
export const secondTierYieldRate = 1.125;
/** A third-tier tool's, as Rust's salvaged axe gets the fir's whole
 *  1,000. */
export const thirdTierYieldRate = 1.25;

/** Each refit by its item, every `ToolItem` with one, so the bench's rows
 *  read them by key. */
export const toolRefits: Readonly<Record<ToolItem, ToolRefit>> = {
    [ToolItem.BlackwoodAxe]: {
        item: ToolItem.BlackwoodAxe,
        tool: Tool.Axe,
        displayName: "Blackwood axe",
        gatherRate: 4 / 3,
        yieldRate: secondTierYieldRate,
        trades: Tool.Axe,
    },
    [ToolItem.HeartwoodAxe]: {
        item: ToolItem.HeartwoodAxe,
        tool: Tool.Axe,
        displayName: "Heartwood axe",
        gatherRate: 2,
        yieldRate: thirdTierYieldRate,
        trades: ToolItem.BlackwoodAxe,
    },
    [ToolItem.BlackwoodPick]: {
        item: ToolItem.BlackwoodPick,
        tool: Tool.Pick,
        displayName: "Blackwood pick",
        gatherRate: 4 / 3,
        yieldRate: secondTierYieldRate,
        trades: Tool.Pick,
    },
    [ToolItem.HeartwoodPick]: {
        item: ToolItem.HeartwoodPick,
        tool: Tool.Pick,
        displayName: "Heartwood pick",
        gatherRate: 2,
        yieldRate: thirdTierYieldRate,
        trades: ToolItem.BlackwoodPick,
    },
};

/** Every tool tier, the axe's and then the pick's, each from the first.
 *  As in Rust, a better tool fells and breaks in fewer swings and gets
 *  more from the node (rust-data.com, read 2026-12-06). */
export const toolTiers: readonly ToolTier[] = [
    {
        item: Tool.Axe,
        tool: Tool.Axe,
        displayName: "Axe",
        gatherRate: 1,
        yieldRate: 1,
        trades: null,
    },
    toolRefits[ToolItem.BlackwoodAxe],
    toolRefits[ToolItem.HeartwoodAxe],
    {
        item: Tool.Pick,
        tool: Tool.Pick,
        displayName: "Pick",
        gatherRate: 1,
        yieldRate: 1,
        trades: null,
    },
    toolRefits[ToolItem.BlackwoodPick],
    toolRefits[ToolItem.HeartwoodPick],
];

/** The tier `item` holds, or undefined for an item that is no tool. */
export function findToolTier(item: string): ToolTier | undefined {
    return toolTiers.find((tier) => tier.item === item);
}

/** Parts of work a whole node holds, its health: a first, second and
 *  third tier swing take 3, 4 and 6 of a node a first tier fells in 8.
 *  Each hit spends these parts of work, even with mixed tiers. Saves before
 *  the 8 swings held twelfths, which `scaleStoredHealth` doubles. */
export const nodeHealth = 24;

/** Health a node saved in twelfths holds in today's parts. */
export function scaleStoredHealth(twelfths: number): number {
    return twelfths * (nodeHealth / 12);
}

/** Health one hit at `gatherRate` takes from a node of `gather`: a whole
 *  node over its first-tier swings, times the rate. */
export function readHitDamage(gather: NodeGather, gatherRate: number) {
    return Math.round((nodeHealth / gather.swings) * gatherRate);
}

/** What a node of `gather` whose first tier takes `total` pays at `tier`:
 *  its take, `total` times the tier's yield rate, each stroke's pay, its
 *  stroke share over the tier's hits rounded down to whole items, and
 *  the bonus the stroke that spends it adds, the rest of the take. */
export function readTierPay(
    gather: NodeGather,
    total: number,
    tier: Pick<ToolTier, "gatherRate" | "yieldRate">,
) {
    const take = Math.round(total * tier.yieldRate);
    const hits = readHitsLeft(
        nodeHealth,
        readHitDamage(gather, tier.gatherRate),
    );
    const stroke = Math.floor((take * gather.strokeShare) / hits);
    return { take, hits, stroke, bonus: take - hits * stroke };
}

/** Items a stroke at a node that varies pays either side of its share, so
 *  a first-tier axe's hit pays 1, 2 or 3 where the share is 2. Provisional,
 *  tuned from play. */
export const strokeSpread = 1;

/** The part of its yield a node that varies holds either side of its
 *  kind's: 28 to 36 wood for a tree of 32, so the least tree still makes
 *  the first night's 2 bandages. Provisional, tuned from play. */
export const yieldSpread = 1 / 8;

/** What a node of `gather` holds of `total`, its kind's yield, by `roll`,
 *  a draw from 0 to 1: `total` itself where its kind does not vary, and
 *  `total` on average where it does. */
export function readVariedYield(
    gather: Pick<NodeGather, "isVaried">,
    total: number,
    roll: number,
): number {
    if (!gather.isVaried) return total;
    return Math.round(total * (1 + yieldSpread * (2 * roll - 1)));
}

/** What a stroke at `tier` that takes a node of `gather`, whose first
 *  tier takes `total` and whose strokes have paid `paid`, to `after`
 *  health pays: the tier's stroke, up to `strokeSpread` either side of it
 *  by `roll`, a draw from 0 to 1, where the node varies, and for the
 *  stroke that spends it the rest of the tier's take. So a node's total
 *  is its take whatever its strokes drew, and one struck by mixed tiers
 *  pays the take of the tier that spends it. Never more than the take has
 *  left. */
export function readStrokePay(
    gather: NodeGather,
    total: number,
    tier: Pick<ToolTier, "gatherRate" | "yieldRate">,
    paid: number,
    after: number,
    roll: number,
): number {
    const { take, hits, stroke } = readTierPay(gather, total, tier);
    const left = Math.max(take - paid, 0);
    if (after <= 0) return left;
    if (!gather.isVaried) return Math.min(stroke, left);
    //  The share before it is rounded down, so the rounding favors neither
    //  side and the mean of the draws is the share itself.
    const share = (take * gather.strokeShare) / hits;
    const drawn = Math.floor(
        share - strokeSpread + roll * (2 * strokeSpread + 1),
    );
    return Math.min(Math.max(drawn, 1), left);
}

/** Hits of `damage` a node with `health` left takes before it is spent. */
export function readHitsLeft(health: number, damage: number) {
    return Math.ceil(health / damage);
}

/** A kind of gathering node. */
export enum NodeKind {
    /** A spruce of the forest's stand marked for felling: wood. */
    MarkedTree = "marked-tree",
    /** A boulder seamed with ore, broken with the pick: ore. */
    OreOutcrop = "ore-outcrop",
    /** A blackwood trunk, in the second band. */
    Blackwood = "blackwood",
    /** A giant's heartwood, in the third and fourth bands. */
    Heartwood = "heartwood",
    /** A sulfur vein past the line, broken with a pick. */
    SulfurVein = "sulfur-vein",
}

/** One node kind's gather. A click on it through the crosshair is one
 *  swing with a tool: each swing's hit lands at the clip's strike, and the
 *  last fells the tree or breaks the rock, which lays its yield on the
 *  ground as chunks, as Rust and Valheim do it. A press while a swing is
 *  under way is dropped, so there is no hold, no bar and no timer. */
export interface NodeGather {
    /** The name the room's Interact gives it: a rarer node's alone. The
     *  player's page draws a prompt of its own, `SwingNodePrompt`. */
    prompt: string;
    /** The material it gives. */
    item: MaterialName;
    /** The tool the player's hand must hold. */
    tool: Tool;
    /** Seconds one swing takes, from its press to the next press it
     *  answers: the chop clip's length for an axe's or a pick's swing. */
    swingSeconds: number;
    /** Seconds the swing's clip plays on past the swing's end: the stroke's
     *  recovery and the hold after it, which the next swing takes over, and
     *  a step or any other play ends. */
    recoverySeconds: number;
    /** Seconds a stroke that another swing may follow plays on past the
     *  swing's end: the hold on the pose its file opens on, its last
     *  `strokeFadeSeconds` fading out from that pose to the carry under
     *  it, so a swing pressed in the fade opens on the pose it fades from.
     *  A last stroke plays on through `recoverySeconds`, since no swing
     *  follows. */
    chainSeconds: number;
    /** Seconds into the swing its hit lands: the chop clip's strike mark,
     *  so the hit's chips, shake and sound meet the blade. */
    strikeSeconds: number;
    /** The clips the gatherer's character plays at each swing's start,
     *  names `registerClip` gives, in turn: the one after the stroke he
     *  last played, while the hatchet is still in his hand, and round
     *  again; none where empty. */
    swingClips: readonly string[];
    /** The clip a swing that spends the node plays in place of each of
     *  `swingClips`: the same stroke to its pull, then settling into the
     *  carry, since no swing follows. */
    lastClips: Readonly<Record<string, string>>;
    /** First-tier hits it takes before it is spent, which a tier's hit
     *  shares `nodeHealth` by. */
    swings: number;
    /** What it gives a first-tier tool in all, which a better tier's
     *  yield rate multiplies: its strokes pay it into the bag, and what a
     *  full bag has no room for lies on the ground. */
    yield: number;
    /** The share of the take its strokes pay, each the same, so a better
     *  tool's stroke pays more; the stroke that spends the node adds the
     *  rest, `readTierPay`'s bonus. */
    strokeShare: number;
    /** Whether its yield varies from node to node and its strokes' pay from
     *  hit to hit, as `readVariedYield` and `readStrokePay` draw them. */
    isVaried?: boolean;
    /** Chunks a felled tree or broken rock lays the share of its last
     *  stroke a full bag had no room for in, as near the same as whole
     *  items allow. */
    chunks: number;
    /** Seconds from the last hit to the chunks landing: a tree's fall to
     *  its thud; 0 for a rock, whose chips fly at once. */
    fallSeconds: number;
    /** Dawns of the night's clock until a spent node is whole again: 1
     *  renews it at the next dawn, 2 keeps it spent a whole day at
     *  least. */
    renewDawns: number;
    /** Whether its return is read from the wall clock's dawns since it was
     *  spent, rather than counted at each dawn the room saw, so a dawn
     *  that passed while the room was closed still renews it. */
    isRenewedByClock?: boolean;
}

/** Whether a dawn makes whole a node struck and left short of spent, such
 *  as a tree hit twice. False, chosen: a tree keeps its hits until it is
 *  felled, as Rust's and Valheim's do, so chopping may span days and a
 *  swing that gives a yield never pays twice for one tree. True makes a
 *  half-felled tree whole each dawn, as a spent one is at its dawns. */
export const isStruckWholeAtDawn = false;

/** The woodsman's chop, which an axe's swing plays each time: a level
 *  stroke into the trunk at his waist's height. Valheim's and Rust's axe
 *  swings repeat one stroke (from memory). */
export const chopClip = "chop";
/** The hatchet's stroke, its one stroke at a node. */
export const chopClips = [chopClip] as const;
/** The stroke as the swing that fells a tree plays it: to its pull, then
 *  lowering the hatchet into the hold rather than rising into the next
 *  stroke's opening, since no swing follows. Valheim and Rust lower a
 *  tool after the last swing (from memory). */
export const chopLastClip = "chop-last";
/** The last stroke each stroke stands for at a node's last swing. */
export const chopLastClips: Readonly<Record<string, string>> = {
    [chopClip]: chopLastClip,
};
/** The pick's stroke, which a rock's and a sulfur vein's swings play
 *  each time: raised high over his head and driven down and low into the
 *  stone's face ahead of him, its point meeting the face at the same
 *  strike mark as the chop's edge meets the bark. Valheim's and Rust's
 *  pick swings repeat one stroke (from memory). */
export const pickClip = "pick";
/** The pick's stroke, its one stroke at a node. */
export const pickClips = [pickClip] as const;
/** The pick's stroke as the swing that breaks the stone plays it: to the
 *  pull, then lowered into the hold. */
export const pickLastClip = "pick-last";
/** The last stroke each pick stroke stands for at a node's last swing. */
export const pickLastClips: Readonly<Record<string, string>> = {
    [pickClip]: pickLastClip,
};

//  Each last stroke's stroke, and each stroke's tool, read once, so a step
//  reads them with no allocation.
const strokesOfLast = new Map(
    [...Object.entries(chopLastClips), ...Object.entries(pickLastClips)].map(
        ([stroke, last]) => [last, stroke],
    ),
);
const strokeTools = new Map<string, Tool>([
    ...chopClips.map((clip) => [clip, Tool.Axe] as const),
    ...pickClips.map((clip) => [clip, Tool.Pick] as const),
]);

/** The stroke `clip` plays, its last stroke read as the stroke itself:
 *  `clip` for any other. */
export function readStrokeOf(clip: string) {
    return strokesOfLast.get(clip) ?? clip;
}

/** The tool `clip`'s stroke swings, its last stroke among them: the
 *  hatchet's or the pick's; null for a clip that is no stroke. */
export function readStrokeTool(clip: string | undefined): Tool | null {
    if (!clip) return null;
    return strokeTools.get(readStrokeOf(clip)) ?? null;
}

/** Whether `clip` names one of the woodsman's tool strokes, the hatchet's
 *  or the pick's, the last strokes among them. */
export function isStrokeClip(clip: string | undefined) {
    return readStrokeTool(clip) !== null;
}

/** Seconds each chop stroke's swing runs, from its press to the next
 *  press it answers, and the strike mark in it where the blade meets the
 *  wood, as its file keys them. */
export const chopSeconds = 1.2;
export const chopStrikeSeconds = 0.52;
/** Seconds each stroke's file runs on past its swing's end, provisional:
 *  the hold on its opening pose, then the settle into the carry, the
 *  hatchet hanging loose in his hand. A last stroke plays all of it, and
 *  a stroke another swing may follow only its first `chopChainSeconds`.
 *  Hunt's light melee and Valheim's axe chain a strike from the
 *  last one's recovery and settle only when none follows (from memory). */
export const chopRecoverySeconds = 1.8;
/** Seconds each stroke's file runs, which `forestAvatars.ts` registers. */
export const chopClipSeconds = chopSeconds + chopRecoverySeconds;
/** Seconds past the swing's end each stroke's file holds the pose it opens
 *  on, the tool drawn back, as `scripts/woodsman/packStroke.py` keys the
 *  pick's (`CHAIN_SECONDS`). */
export const chopChainSeconds = 0.45;
/** Seconds the chop's file runs: its hold's end on the first key at 30 a
 *  second past `chopChainSeconds`, so no play reaches a settle the gather
 *  never shows. The pick's shipped files
 *  run for the same duration as the chop until the pick gets its own timing. */
export const chopStrokeFileSeconds =
    Math.ceil((chopSeconds + chopChainSeconds) * 30 - 1e-9) / 30;
/** Seconds a stroke fades in over the carry and back out to it: in over
 *  its draw to the top, which its file reaches at 0.33 s, so a swing from
 *  the carry lifts the tool from his hanging hand rather than opening on
 *  the drawn-back pose, and out inside its hold on that pose, before the
 *  file eases into its own carry. One faded in over 0.15 s moves his hand
 *  at 4 times the draw's pace from the carry, as checked with the
 *  engine's replay fade. His legs take the same fade on the
 *  press, since their play on his whole body lays his arms too. */
export const strokeFadeSeconds = 0.3;

/** Seconds a felled trunk takes to reach the ground: an estimate the
 *  page's fall is drawn to. */
export const treeFallSeconds = 2.2;

/** Each swung tool's strokes: the hatchet's chop, and the pick's. Both
 *  keep the chop's beat, its length, strike mark and recovery, so a swing
 *  times alike whatever the tool. */
const toolStrokes = {
    [Tool.Axe]: {
        swingClips: chopClips,
        lastClips: chopLastClips,
    },
    [Tool.Pick]: {
        swingClips: pickClips,
        lastClips: pickLastClips,
    },
} as const;

/** A swing with a tool, its strokes the tool's, and what it gives. */
const chop = (
    gather: Omit<
        NodeGather,
        | "swingSeconds"
        | "recoverySeconds"
        | "chainSeconds"
        | "strikeSeconds"
        | "swingClips"
        | "lastClips"
    >,
): NodeGather => ({
    ...gather,
    yield: gather.yield * readMaterialUnit(gather.item),
    swingSeconds: chopSeconds,
    recoverySeconds: chopRecoverySeconds,
    chainSeconds: chopChainSeconds,
    strikeSeconds: chopStrikeSeconds,
    ...toolStrokes[gather.tool],
});

/** The share of a tree's take its strokes pay, half: the other half
 *  comes at the felling, as Rust keeps half a tree's wood for its fall
 *  (rust-data.com, read 2026-12-06). A first-tier axe pays 2 a stroke
 *  of a spruce's 32 wood, and 16 more at the fall, both on average. */
const treeStrokeShare = 0.5;
/** The same for a rock, an ore outcrop or a sulfur vein, three quarters:
 *  a quarter comes at the break, near Rust's stone node's quarter. A
 *  first-tier pick pays 3 a stroke of a vein's 32 sulfur, and 8 more at
 *  the break. */
const rockStrokeShare = 0.75;

/** Hits a first-tier tool takes to spend any node, a fifth of a Rust
 *  fir's 40 with the stone hatchet (rust-data.com, read 2026-12-06). */
export const firstTierSwings = 8;

/** Every node kind's gather. Every yield and chunk count is an estimate
 *  the playtest tunes. */
export const nodeGathers: Record<NodeKind, NodeGather> = {
    [NodeKind.MarkedTree]: chop({
        prompt: "",
        item: Material.Wood,
        tool: Tool.Axe,
        swings: firstTierSwings,
        yield: 8,
        strokeShare: treeStrokeShare,
        isVaried: true,
        chunks: 4,
        fallSeconds: treeFallSeconds,
        renewDawns: 2,
    }),
    //  The yield inside the line; past it `readBandYield` gives the band's.
    [NodeKind.OreOutcrop]: chop({
        prompt: materialNames[Material.Ore].displayName,
        item: Material.Ore,
        tool: Tool.Pick,
        swings: firstTierSwings,
        yield: 2,
        strokeShare: rockStrokeShare,
        chunks: 2,
        fallSeconds: 0,
        renewDawns: 2,
    }),
    [NodeKind.Blackwood]: chop({
        prompt: materialNames[Material.Blackwood].displayName,
        item: Material.Blackwood,
        tool: Tool.Axe,
        swings: firstTierSwings,
        yield: 3,
        strokeShare: treeStrokeShare,
        chunks: 3,
        fallSeconds: treeFallSeconds,
        renewDawns: 2,
    }),
    //  The design's N6-05: 4 sulfur for 4 pick hits, at the next dawn.
    [NodeKind.SulfurVein]: chop({
        prompt: materialNames[Material.Sulfur].displayName,
        item: Material.Sulfur,
        tool: Tool.Pick,
        swings: firstTierSwings,
        yield: 4,
        strokeShare: rockStrokeShare,
        chunks: 4,
        fallSeconds: 0,
        renewDawns: 1,
        isRenewedByClock: true,
    }),
    [NodeKind.Heartwood]: chop({
        prompt: materialNames[Material.Heartwood].displayName,
        item: Material.Heartwood,
        tool: Tool.Axe,
        swings: firstTierSwings,
        yield: 3,
        strokeShare: treeStrokeShare,
        chunks: 3,
        fallSeconds: treeFallSeconds,
        renewDawns: 2,
    }),
};

/** Wood a plain Deep trunk pays, including in the PvP wedge. */
export const deepPlainWoodYield = 8 * materialUnits[Material.Wood];

/** The share of the stand's trees past the line marked for felling.
 *  Chosen: one in five keeps the wood a walk apart. Inside the line
 *  every tree fells. */
export const markedTreeShare = 0.2;

/** A tree inside the line gives wood by its height: a marked tree's 8
 *  up to a full-grown valley spruce's 24 m, and a metre's share of that
 *  past it, to 16 for the tallest old growth, in units of 1. Never under
 *  a marked tree's, so its strokes pay as one's. Estimates the playtest
 *  tunes. */
export const standTreeYield = {
    atHeight: 24,
    least: 8 * materialUnits[Material.Wood],
    most: 16 * materialUnits[Material.Wood],
};

/** Wood a tree of the stand inside the line `height` metres tall
 *  gives, before a rich node's times. */
export function readStandTreeYield(height: number): number {
    const { atHeight, least, most } = standTreeYield;
    const byHeight = Math.round(
        (nodeGathers[NodeKind.MarkedTree].yield * height) / atHeight,
    );
    return Math.min(Math.max(byHeight, least), most);
}

/** What a node whose yield grows with the band gives, by band 0, inside
 *  the line, to 4, the Deep's deepest: ore and sulfur, richer deeper. The
 *  Deep's are the design's by ring, and the valley's is open: its own keeps
 *  the Deep no poorer. Guesses the economy run reads. In units of 1,
 *  multiplied by the material's unit. */
export const bandYields: Readonly<
    Partial<Record<NodeKind, readonly number[]>>
> = {
    [NodeKind.OreOutcrop]: [2, 2, 4, 6, 8].map(
        (count) => count * materialUnits[Material.Ore],
    ),
    [NodeKind.SulfurVein]: [4, 4, 6, 8, 10].map(
        (count) => count * materialUnits[Material.Sulfur],
    ),
};

/** What a node of `kind` in `band` gives, the bands' numbers clamped to 0
 *  to 4: none for a kind whose yield is the same in every band. */
export function readBandYield(
    kind: NodeKind,
    band: number,
): number | undefined {
    return bandYields[kind]?.[Math.min(Math.max(Math.round(band), 0), 4)];
}

/** What one player with first-tier tools gathers in a minute, the walk
 *  between nodes included: the economy's unit of every cost and pay, an
 *  estimate the economy run measures. */
export const gatherMinute = inUnits({
    [Material.Wood]: 16,
    //  Two outcrops a minute, the walk between them included, as a rock's
    //  16 stone was two of 8. An estimate the economy run reads.
    [Material.Ore]: 4,
    [Material.Sulfur]: 7,
    [Material.Blackwood]: 4,
    [Material.Heartwood]: 3,
    [Material.Ember]: 3,
} as const satisfies Materials);

/** The crafted rounds' recipe: a charcoal and a sulfur make 6 revolver
 *  rounds or 3 rifle rounds of the second tier, and a heart-charcoal in
 *  the charcoal's place the same of the third (N7-06). */
export const roundRecipe = {
    cost: inUnits({ [Material.Charcoal]: 1, [Material.Sulfur]: 1 }),
    heartCost: inUnits({ [Material.HeartCharcoal]: 1, [Material.Sulfur]: 1 }),
    revolverRounds: 6,
    rifleRounds: 3,
} as const;

/** The three top refits' ember, the economy run's first knob: 1.5 times
 *  120, 200 and 200, inside its range of 1 to 2 times, and what each
 *  seam's resin converts to. */
export const topRefitEmber = { magazine: 183, heavy: 304, revolver: 304 };

/** What a tool's second and third tier cost (M-50): estimates the economy
 *  run reads. */
export const toolRefitCosts = tableInUnits({
    blackwood: { [Material.Ember]: 20, [Material.Blackwood]: 6 },
    heartwood: { [Material.Ember]: 40, [Material.Heartwood]: 6 },
} as const satisfies Record<string, Materials>);

/** What each thing the bench makes costs, by its registered item name:
 *  the lantern's bench rows and the pick. Placeholders the playtest tunes.
 *  Every bench item needs a row, `{}` for a free one, which the bench's
 *  types check. */
export const benchCosts = {
    [Tool.Pick]: inUnits({ [Material.Wood]: 6 }),
    //  The tools' refits (M-50), the same for the axe and the pick; the
    //  bench also takes the tool before each.
    [ToolItem.BlackwoodAxe]: toolRefitCosts.blackwood,
    [ToolItem.HeartwoodAxe]: toolRefitCosts.heartwood,
    [ToolItem.BlackwoodPick]: toolRefitCosts.blackwood,
    [ToolItem.HeartwoodPick]: toolRefitCosts.heartwood,
    //  The heals: the bandage of 3 wood, so the
    //  first hour makes two before the first night, and the tonic of a
    //  blackwood, a charcoal and a sulfur.
    bandage: inUnits({ [Material.Wood]: 3 }),
    tonic: inUnits({
        [Material.Blackwood]: 1,
        [Material.Charcoal]: 1,
        [Material.Sulfur]: 1,
    }),
    //  The long gun's rows: the rifle at about two nights' pots, the
    //  attachments' ember and the top refits', with a material of the
    //  row's band, the blackwood or the heartwood, estimates the economy
    //  run tunes. A row that took resin takes 3 embers for every 5 of it,
    //  rounded up, and one that took stone takes its other inputs until the data-driven
    //  ladder supplies those prices. Each refit also takes the rifle
    //  below it.
    "single-shot-rifle": inUnits({ [Material.Ember]: 27 }),
    //  The blackwood keeps it past the line: repeat nights alone never buy
    //  it. The bench also takes the start revolver.
    "double-action-revolver": inUnits({
        [Material.Ember]: 60,
        [Material.Blackwood]: 4,
    }),
    "rifled-single-shot": inUnits({ [Material.Ember]: 163 }),
    "blackwood-rifle": inUnits({
        [Material.Ember]: topRefitEmber.magazine,
        [Material.Blackwood]: 6,
    }),
    //  With the grip's blackwood, estimates for check 6; the bench also
    //  takes the double action.
    "blackwood-revolver": inUnits({
        [Material.Ember]: 123,
        [Material.Blackwood]: 6,
    }),
    "heartwood-rifle": inUnits({
        [Material.Ember]: topRefitEmber.heavy,
        [Material.Heartwood]: 8,
    }),
    //  The top refits' ember, with the grip's heartwood, estimates for
    //  check 6; the bench also takes the blackwood refit.
    "heartwood-revolver": inUnits({
        [Material.Ember]: topRefitEmber.revolver,
        [Material.Heartwood]: 8,
    }),
    "revolver-charcoal-rounds": roundRecipe.cost,
    "rifle-charcoal-rounds": roundRecipe.cost,
    "revolver-heart-charcoal-rounds": roundRecipe.heartCost,
    "rifle-heart-charcoal-rounds": roundRecipe.heartCost,
    "finished-claim": inUnits({ [Material.Heartwood]: 10 }),
} satisfies Readonly<Record<string, Materials>>;
