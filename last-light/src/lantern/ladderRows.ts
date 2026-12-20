import { readItem } from "@spawnite/engine/inventory";
import type { GuardianBand } from "../landmarks/guardianRule";
import { Material, materialNames } from "../gathering/resources";
import { HomePiece, pieceRows } from "../home/pieces";
import { BenchItem } from "./benchItem";
import { largeChestMark, readBenchUnlock } from "./bench";
import { madeAnywhere } from "./craftQueue";
import { readLightRadius, type LanternLevel } from "./lantern";
import { readSparkNeed } from "./needSources";
import {
    ladder,
    LadderRise,
    LadderStep,
    type LadderLevel,
    type LadderOpen,
} from "./ladder";
import { readFullEmbers } from "../pine/pay";

//  The ladder as a screen shows it: for each of the 12 levels, what it
//  asks, what it gives in a player's words, and its state for one home.
//  The ladder's screen (`src/hud/LadderScreen.tsx`) reads these rows. The
//  prices and the unlocks are `ladder`'s in `src/lantern/ladder.ts`.

/** Where a level stands for a home. */
export enum LadderState {
    /** The home's level, or one below it. */
    Reached = "reached",
    /** The one level the home rises to next. */
    Next = "next",
    Later = "later",
}

/** What a level gives that its row of `ladder` opens under no name. */
export enum LadderGift {
    /** The hammer's first pieces, with the home's planting. */
    HomePieces = "home-pieces",
    /** A light that reaches further than the level below's. */
    Light = "light",
    /** A tank that holds more hours than the level below's. */
    Tank = "tank",
}

/** One material of a level's stake. */
export interface LadderStake {
    material: Material;
    /** The material's name as the bag shows it. */
    name: string;
    count: number;
}

/** What a rise to a level asks. */
export interface LadderAsks {
    rise: LadderRise;
    /** The materials the bell stakes, in the ladder's order. */
    stake: readonly LadderStake[];
    /** The band of the spark it spends, or 0 for none. */
    sparkBand: 0 | GuardianBand;
    /** The spark it spends, as `readSparkNeed` words it, or null. */
    spark: string | null;
    /** Whether it takes a held night: every rise but planting's. */
    isNightHeld: boolean;
}

/** One thing a level gives. */
export interface LadderGive {
    /** What it is, for a screen's picture of it. */
    key: LadderOpen | LadderGift;
    /** What a player calls it. */
    name: string;
    /** Its number, such as "16 m", where the number is the gift. */
    figure?: string;
    /** Where it comes from, or what it grew from. */
    detail?: string;
}

/** One level of the ladder for one home. */
export interface LadderRow {
    level: LanternLevel;
    state: LadderState;
    asks: LadderAsks;
    /** What it opens, in the ladder's order, then what grows with it. */
    gives: readonly LadderGive[];
}

/** A gift's words: all of `LadderGive` but the key. */
type GiftWords = Omit<LadderGive, "key">;

const built = "Built with the hammer";

const atKiln = (material: Material) => (): GiftWords => ({
    name: materialNames[material].displayName,
    detail: "Made at the kiln",
});

const piece = (kind: HomePiece) => (): GiftWords => ({
    name: pieceRows[kind].displayName,
    detail: built,
});

const healSlot = (name: string) => (): GiftWords => ({
    name,
    detail: "Carry one more stack of heals",
});

//  A win pays the full cache or more.
const pineCache = (level: LanternLevel): GiftWords => ({
    name: "Pine cache",
    figure: `${readFullEmbers(level)}+`,
    detail: "Embers in a full cache",
});

/** Each step's words, or null for one the build does not hold yet, which
 *  no level gives until its issue builds it. A step without a decision
 *  here is a type error. */
const stepWords: Readonly<
    Record<LadderStep, ((level: LanternLevel) => GiftWords) | null>
> = {
    [LadderStep.FirstChest]: piece(HomePiece.Chest),
    [LadderStep.Roofs]: () => ({ name: "Roofs", detail: built }),
    [LadderStep.Doors]: () => ({
        name: pieceRows[HomePiece.Door].displayName,
        detail: "Built into a doorway with the hammer",
    }),
    [LadderStep.Windows]: piece(HomePiece.Window),
    [LadderStep.Stairs]: () => ({
        name: pieceRows[HomePiece.Ramp].displayName,
        detail: "Built with the hammer: a second storey",
    }),
    [LadderStep.GardenBed]: piece(HomePiece.GardenBed),
    [LadderStep.CraftingTable]: () => ({
        name: pieceRows[HomePiece.CraftingTable].displayName,
        detail: "Built with the hammer, under a roof",
    }),
    [LadderStep.CraftingTableTwo]: () => ({
        name: "Crafting table, tier II",
        detail: "Makes the level 4 to 6 recipes",
    }),
    [LadderStep.CraftingTableThree]: () => ({
        name: "Crafting table, tier III",
        detail: "Makes the level 7 and later recipes",
    }),
    [LadderStep.SmallKiln]: piece(HomePiece.Kiln),
    [LadderStep.Charcoal]: atKiln(Material.Charcoal),
    //  the game gives two free flares a night and crafts none.
    [LadderStep.Flare]: null,
    //  A depth's kit is the rows beside it; its own pay is the Pine's.
    [LadderStep.RingTwo]: pineCache,
    [LadderStep.Iron]: atKiln(Material.Iron),
    [LadderStep.LargerChest]: () => ({
        name: largeChestMark.displayName,
        detail: "Every chest holds more",
    }),
    //  The three coat upgrades have no payoff description yet.
    [LadderStep.CoatOne]: null,
    [LadderStep.HealSlotThree]: healSlot("Third heal slot"),
    [LadderStep.RingThree]: pineCache,
    [LadderStep.LargeKiln]: piece(HomePiece.LargeKiln),
    [LadderStep.HeartCharcoal]: atKiln(Material.HeartCharcoal),
    [LadderStep.CoatTwo]: null,
    [LadderStep.RingFour]: pineCache,
    [LadderStep.HealSlotFour]: healSlot("Fourth heal slot"),
    [LadderStep.CoatThree]: null,
    [LadderStep.BlackwoodFacing]: () => ({
        name: "Blackwood facing",
        detail: built,
    }),
    //  The White Flame has no payoff description yet.
    [LadderStep.WhiteFlame]: null,
};

/** A bench row's words: a refit names what it takes, any other the place
 *  it is made, anywhere or the player's lantern, as the crafting pane says. */
function readBenchWords(item: BenchItem): GiftWords {
    const { displayName, trades } = readBenchUnlock(item);
    return {
        name: displayName,
        detail: trades
            ? `Refits the ${readItem(trades).displayName.toLowerCase()}`
            : madeAnywhere.has(item)
              ? "Made anywhere"
              : "Made at your crafting table",
    };
}

/** The bench rows that give a name alone: the finished claim is an item
 *  with no use. */
const emptyBenchItems: readonly BenchItem[] = [BenchItem.FinishedClaim];

/** What the ladder opens that the build does not hold, which no row
 *  gives. */
export const unbuiltOpens: ReadonlySet<LadderOpen> = new Set<LadderOpen>([
    ...Object.values(LadderStep).filter((step) => stepWords[step] === null),
    ...emptyBenchItems,
]);

/** A cost's name: the plural for embers, the bag's name else. */
const readCostName = (material: Material) =>
    material === Material.Ember
        ? "Embers"
        : materialNames[material].displayName;

const isStep = (open: LadderOpen): open is LadderStep => open in stepWords;

/** The ladder's 12 levels for a home at `homeLevel`, or 0 for a player
 *  with no home, who plants for level 1 next. */
export function readLadderRows(homeLevel: number): LadderRow[] {
    return ladder.map((row, index) => ({
        level: row.level,
        state: readState(row.level, homeLevel),
        asks: {
            rise: row.rise,
            stake: (Object.entries(row.stake) as [Material, number][]).map(
                ([material, count]) => ({
                    material,
                    name: readCostName(material),
                    count,
                }),
            ),
            sparkBand: row.sparkBand,
            spark: row.sparkBand === 0 ? null : readSparkNeed(row.sparkBand),
            isNightHeld: row.rise !== LadderRise.Planting,
        },
        gives: listGives(row, ladder[index - 1]),
    }));
}

function readState(level: number, homeLevel: number) {
    if (level <= homeLevel) return LadderState.Reached;
    return level === homeLevel + 1 ? LadderState.Next : LadderState.Later;
}

/** What `row` gives over `below`, the level under it. */
function listGives(
    { level, opens, tankHours }: LadderLevel,
    below: LadderLevel | undefined,
): LadderGive[] {
    const gives: LadderGive[] = [];
    for (const open of opens) {
        if (unbuiltOpens.has(open)) continue;
        const words = isStep(open)
            ? stepWords[open]?.(level)
            : readBenchWords(open);
        if (words) gives.push({ key: open, ...words });
    }
    if (level === pieceRows[HomePiece.Wall].level)
        gives.push({
            key: LadderGift.HomePieces,
            name: "Floors and walls",
            detail: built,
        });
    if (!below || readLightRadius(level) > readLightRadius(below.level))
        gives.push({
            key: LadderGift.Light,
            name: below ? "Wider light" : "Lantern light",
            figure: formatLight(level),
            ...(below && { detail: `Up from ${formatLight(below.level)}` }),
        });
    if (tankHours > (below?.tankHours ?? 0))
        gives.push({
            key: LadderGift.Tank,
            name: below ? "Bigger tank" : "Fuel tank",
            figure: `${tankHours} h`,
            ...(below && { detail: `Up from ${below.tankHours} h` }),
        });
    return gives;
}

/** A light's radius to the tenth, as the lantern's window shows it. */
const formatLight = (level: LanternLevel) =>
    `${Math.round(readLightRadius(level) * 10) / 10} m`;
