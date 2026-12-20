import {
    benchCosts,
    inUnits,
    Material,
    type Materials,
} from "../gathering/kinds";
import { BenchItem } from "./benchItem";
import type { GuardianBand } from "../landmarks/guardianRule";
import type { LanternLevel } from "./lantern";
import type { PerAshenKind } from "../night/table";

//  The game's ladder and pay by ring.

/** What raises a lantern to a level. */
export enum LadderRise {
    Planting = "planting",
    Night = "night",
    /** A guardian's spark and a held night. */
    Spark = "spark",
    /** The Heart's credit and the last held night. */
    Heart = "heart",
}

/** What a level opens alongside its bench rows. */
export enum LadderStep {
    /** The chest piece, built. */
    FirstChest = "first-chest",
    /** The roof, the gable roof and the gable end, built. */
    Roofs = "roofs",
    /** The door, built. */
    Doors = "doors",
    /** The window, built. */
    Windows = "windows",
    /** The stairs, built: the second storey opens with them. */
    Stairs = "stairs",
    /** The garden bed, built. */
    GardenBed = "garden-bed",
    /** The crafting table, built, and its tiers, which arrive with the
     *  lantern's level. */
    CraftingTable = "crafting-table",
    CraftingTableTwo = "crafting-table-2",
    CraftingTableThree = "crafting-table-3",
    SmallKiln = "small-kiln",
    Charcoal = "charcoal",
    /** Planned flare. */
    Flare = "flare",
    RingTwo = "ring-2",
    Iron = "iron",
    LargerChest = "larger-chest",
    /** Planned first coat. */
    CoatOne = "coat-1",
    HealSlotThree = "heal-slot-3",
    RingThree = "ring-3",
    LargeKiln = "large-kiln",
    HeartCharcoal = "heart-charcoal",
    /** Planned second coat. */
    CoatTwo = "coat-2",
    RingFour = "ring-4",
    HealSlotFour = "heal-slot-4",
    /** Planned third coat. */
    CoatThree = "coat-3",
    /** The blackwood facing for walls and floors, built. */
    BlackwoodFacing = "blackwood-facing",
    /** Planned white flame. */
    WhiteFlame = "white-flame",
}

export type LadderOpen = BenchItem | LadderStep;

/** A lantern's rise, fuel capacity, and unlocks at one level. */
export interface LadderLevel {
    level: LanternLevel;
    rise: LadderRise;
    /** The required spark band, or 0 for a rise that takes no spark. */
    sparkBand: 0 | GuardianBand;
    stake: Materials;
    tankHours: number;
    opens: readonly LadderOpen[];
}

/** Each level's modelled stake and estimated tank size, in level order. */
export const ladder: readonly LadderLevel[] = [
    {
        level: 1,
        rise: LadderRise.Planting,
        sparkBand: 0,
        stake: {},
        tankHours: 72,
        opens: [BenchItem.Pick, BenchItem.Bandage],
    },
    {
        level: 2,
        rise: LadderRise.Night,
        sparkBand: 0,
        stake: {},
        tankHours: 72,
        opens: [
            LadderStep.FirstChest,
            LadderStep.CraftingTable,
            LadderStep.Roofs,
            LadderStep.Doors,
            LadderStep.SmallKiln,
            LadderStep.Charcoal,
            BenchItem.RevolverCharcoalRounds,
            BenchItem.RifleCharcoalRounds,
        ],
    },
    {
        level: 3,
        rise: LadderRise.Night,
        sparkBand: 0,
        stake: inUnits({
            [Material.Ember]: 40,
            [Material.Wood]: 20,
        }),
        tankHours: 72,
        opens: [
            BenchItem.SingleShotRifle,
            LadderStep.Windows,
            LadderStep.Stairs,
            LadderStep.Flare,
        ],
    },
    {
        level: 4,
        rise: LadderRise.Spark,
        sparkBand: 1,
        stake: inUnits({
            [Material.Ember]: 45,
            [Material.Sulfur]: 12,
        }),
        tankHours: 72,
        opens: [
            LadderStep.RingTwo,
            LadderStep.CraftingTableTwo,
            LadderStep.GardenBed,
            BenchItem.DoubleAction,
            BenchItem.RifledSingleShot,
            LadderStep.Iron,
            BenchItem.BlackwoodAxe,
            BenchItem.BlackwoodPick,
        ],
    },
    {
        level: 5,
        rise: LadderRise.Night,
        sparkBand: 0,
        stake: inUnits({
            [Material.Ember]: 120,
            [Material.Blackwood]: 15,
        }),
        tankHours: 72,
        opens: [LadderStep.CoatOne, LadderStep.LargerChest, BenchItem.Tonic],
    },
    {
        level: 6,
        rise: LadderRise.Night,
        sparkBand: 0,
        stake: inUnits({
            [Material.Ember]: 150,
            [Material.Blackwood]: 20,
            [Material.Iron]: 8,
        }),
        tankHours: 72,
        opens: [
            BenchItem.BlackwoodRevolver,
            BenchItem.MagazineRefit,
            LadderStep.HealSlotThree,
        ],
    },
    {
        level: 7,
        rise: LadderRise.Spark,
        sparkBand: 2,
        stake: inUnits({
            [Material.Ember]: 180,
            [Material.Blackwood]: 25,
            [Material.Iron]: 15,
        }),
        tankHours: 96,
        opens: [
            LadderStep.RingThree,
            LadderStep.CraftingTableThree,
            LadderStep.LargeKiln,
            BenchItem.HeartwoodAxe,
            BenchItem.HeartwoodPick,
            LadderStep.HeartCharcoal,
            BenchItem.RevolverHeartCharcoalRounds,
            BenchItem.RifleHeartCharcoalRounds,
        ],
    },
    {
        level: 8,
        rise: LadderRise.Night,
        sparkBand: 0,
        stake: inUnits({
            [Material.Ember]: 350,
            [Material.Heartwood]: 25,
            [Material.Iron]: 15,
        }),
        tankHours: 108,
        opens: [BenchItem.HeartwoodRevolver, LadderStep.CoatTwo],
    },
    {
        level: 9,
        rise: LadderRise.Night,
        sparkBand: 0,
        stake: inUnits({
            [Material.Ember]: 400,
            [Material.Heartwood]: 35,
            [Material.Iron]: 20,
        }),
        tankHours: 120,
        opens: [BenchItem.HeartwoodRifle],
    },
    {
        level: 10,
        rise: LadderRise.Spark,
        sparkBand: 3,
        stake: inUnits({
            [Material.Ember]: 450,
            [Material.Heartwood]: 40,
            [Material.Iron]: 25,
        }),
        tankHours: 144,
        opens: [LadderStep.RingFour, LadderStep.HealSlotFour],
    },
    {
        level: 11,
        rise: LadderRise.Night,
        sparkBand: 0,
        stake: inUnits({
            [Material.Ember]: 700,
            [Material.Heartwood]: 45,
            [Material.Iron]: 25,
            [Material.Sulfur]: 20,
        }),
        tankHours: 156,
        opens: [
            LadderStep.CoatThree,
            // kept at its built level
            LadderStep.BlackwoodFacing,
        ],
    },
    {
        level: 12,
        rise: LadderRise.Heart,
        sparkBand: 4,
        stake: inUnits({
            [Material.Ember]: 600,
            [Material.Heartwood]: 60,
            [Material.Iron]: 30,
            [Material.Sulfur]: 30,
        }),
        tankHours: 168,
        opens: [
            LadderStep.WhiteFlame,
            // kept at its built level
            BenchItem.FinishedClaim,
        ],
    },
];

/** The row at `level`, rounded to the nearest level and clamped to the ladder. */
export function readLadderLevel(level: number): LadderLevel {
    return ladder[Math.min(Math.max(Math.round(level), 1), ladder.length) - 1];
}

/** A copy of the stake for a rise to `level`, clamped to the first and last rises. */
export function readRiseCost(level: number): Materials {
    return { ...readLadderLevel(Math.max(level, 2)).stake };
}

/** The level that opens `open`. Throws for an entry no row opens: the
 *  bench's hidden rows share `BenchItem` with the rows a level opens, so
 *  the type cannot hold them out. The ladder's test reads every row. */
export function requireOpenLevel(open: LadderOpen): LanternLevel {
    const row = ladder.find(({ opens }) => opens.includes(open));
    if (!row)
        throw new Error(
            `${open} is missing from the unlocks in src/lantern/ladder.ts.`,
        );
    return row.level;
}

const unlockCosts: Readonly<Partial<Record<LadderOpen, Materials>>> =
    benchCosts;

/** The embers needed to make the bench items a level opens. */
export function readKitEmbers(level: number): number {
    let embers = 0;
    for (const open of readLadderLevel(level).opens)
        embers += unlockCosts[open]?.[Material.Ember] ?? 0;
    return embers;
}

/** The ladder's ring steps, deepest first, with the depth each opens. */
const kitRings = [
    [LadderStep.RingFour, 4],
    [LadderStep.RingThree, 3],
    [LadderStep.RingTwo, 2],
] as const;

/** The depth whose kit a home at `level` has opened, from 1 to 4: the
 *  deepest ring step the ladder has opened by then, 1 before the first.
 *  A cache's wood is this depth's, chosen and provisional. */
export function readKitDepth(level: number): GuardianBand {
    for (const [step, depth] of kitRings)
        if (requireOpenLevel(step) <= level) return depth;
    return 1;
}

/** Estimated coal pay, starting at ring 1. A site's chest pays from
 *  `sitePay` in `src/landmarks/pay.ts`. */
export const ringPay = {
    commonCoal: [1, 2, 3, 4],
    throwerTimes: 3,
    heavyTimes: 5,
} as const;

/** Embers in a wild creature's coal, using the nearest ring outside the table. */
export function readWildCoal(kind: keyof PerAshenKind, ring: number): number {
    const index =
        Math.min(Math.max(Math.round(ring), 1), ringPay.commonCoal.length) - 1;
    const common = ringPay.commonCoal[index];
    if (kind === "thrower") return common * ringPay.throwerTimes;
    if (kind === "heavy") return common * ringPay.heavyTimes;
    return common;
}
