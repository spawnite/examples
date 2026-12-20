import { LadderStep, requireOpenLevel } from "../lantern/ladder";
import type { ModelName } from "@spawnite/engine";
import { HomePiece } from "./pieces";

//  The crafting table's contract: its tiers, its model ids and the rule
//  that says whether it takes a new order, as pure reads of plain facts,
//  so the room, the page and the first hour's card answer alike. A table
//  works under a roof, a gable roof or a floor of its own home, 2 to 6 m
//  over its base, for a player within 3 m, and its home's night shuts it
//  until the table and a cover over it have both returned, as Rust's
//  workbench works only where the base's privilege reaches (from memory).
//  A cover asleep in its home's record still counts, whatever keeps it
//  asleep: it is still the home's roof.

/** A table's tier, which follows its home's lantern. */
export enum TableTier {
    One = 1,
    Two = 2,
    Three = 3,
}

/** Each tier's numeral, as a player reads it. */
export const tierNames: Readonly<Record<TableTier, string>> = {
    [TableTier.One]: "I",
    [TableTier.Two]: "II",
    [TableTier.Three]: "III",
};

/** The lantern level each tier arrives at, the ladder's. */
export const tableTierLevels: Readonly<Record<TableTier, number>> = {
    [TableTier.One]: requireOpenLevel(LadderStep.CraftingTable),
    [TableTier.Two]: requireOpenLevel(LadderStep.CraftingTableTwo),
    [TableTier.Three]: requireOpenLevel(LadderStep.CraftingTableThree),
};

const tiersHighFirst = [TableTier.Three, TableTier.Two, TableTier.One];

/** The tier of a table whose home's lantern stands at `level`, or null
 *  below the table's own level. A recipe asks the tier of its own
 *  level, read the same way. */
export function readTableTier(level: number): TableTier | null {
    return (
        tiersHighFirst.find((tier) => level >= tableTierLevels[tier]) ?? null
    );
}

/** Each tier's model. The tier looks are drawn after the first, so a tier
 *  whose model is missing wears tier I's. */
export const tableModels: Readonly<Record<TableTier, ModelName>> = {
    [TableTier.One]: "home-crafting-table",
    [TableTier.Two]: "home-crafting-table-2",
    [TableTier.Three]: "home-crafting-table-3",
};

/** The tier whose model a table of `tier` wears: its own where `isRegistered`
 *  finds it, else tier I's, else null for the stand-in. */
export function readDrawnTableTier(
    tier: TableTier,
    isRegistered: (name: ModelName) => boolean,
): TableTier | null {
    for (const candidate of [tier, TableTier.One])
        if (isRegistered(tableModels[candidate])) return candidate;
    return null;
}

/** The model a table of `tier` wears: its tier's where `isRegistered`
 *  finds it, else tier I's, else null for the stand-in. */
export function readTableModel(
    tier: TableTier,
    isRegistered: (name: ModelName) => boolean,
): ModelName | null {
    const drawn = readDrawnTableTier(tier, isRegistered);
    return drawn ? tableModels[drawn] : null;
}

/** Metres from the player's character to the table it crafts at. */
export const tableReach = 3;
/** Metres over the table's base a cover's plane stands, at least and at
 *  most: a storey's walls carry a roof 3 m up, and a second storey's
 *  floor or roof stands within 6 m. */
export const coverLowMetres = 2;
export const coverHighMetres = 6;

/** The pieces that cover a table from over it. */
export const coverPieces: ReadonlySet<HomePiece> = new Set([
    HomePiece.Roof,
    HomePiece.GableRoof,
    HomePiece.Floor,
]);

/** Why a table takes no new order. */
export enum TableRefusal {
    /** The player's character stands past `tableReach`. */
    OutOfReach = "out-of-reach",
    /** Its home's night runs, from the bell's admission to its end. */
    Night = "night",
    /** The night is over, and the table, or every cover over it, has not
     *  returned yet. */
    NotBack = "not-back",
    /** No roof, gable roof or floor of its home stands over it. */
    NoCover = "no-cover",
}

/** The words a player reads for each refusal, where the player would
 *  craft. */
export const tableRefusalLines: Readonly<Record<TableRefusal, string>> = {
    [TableRefusal.OutOfReach]: "Stand at your crafting table",
    [TableRefusal.Night]:
        "Your crafting table opens when your home's night ends",
    [TableRefusal.NotBack]:
        "Your crafting table opens when it and its roof return",
    [TableRefusal.NoCover]: "Place your crafting table under your home's roof",
};

/** A cell across x and z. */
export type TableCell = readonly [x: number, z: number];

/** A piece that may stand over a table. */
export interface TableCover {
    piece: HomePiece;
    /** The cells it covers across x and z. */
    cells: readonly TableCell[];
    /** Metres its plane stands at. */
    baseMetres: number;
    /** The home it belongs to, compared by identity: its lantern. */
    home: unknown;
    /** Whether it stands, having returned from its home's night. */
    isBack: boolean;
    /** Whether it sleeps in its home's record. */
    isAsleep: boolean;
}

/** What the ready rule reads of one table and the player at it. */
export interface TableFacts {
    table: {
        cell: TableCell;
        /** Metres its base stands at. */
        baseMetres: number;
        /** Its home, its lantern, or null for one linked to none. */
        home: unknown;
        /** Whether it stands, having returned from its home's night. */
        isBack: boolean;
    };
    /** Metres from the player's character to the table. */
    reachMetres: number;
    /** Whether its home's night runs. */
    isNight: boolean;
    /** The pieces round it that may cover it, in any order. */
    covers: readonly TableCover[];
}

/** Whether `cover` stands over `facts`' table, returned or not. */
function isOver(cover: TableCover, { table }: TableFacts) {
    const above = cover.baseMetres - table.baseMetres;
    return (
        coverPieces.has(cover.piece) &&
        table.home !== null &&
        cover.home === table.home &&
        above >= coverLowMetres &&
        above <= coverHighMetres &&
        cover.cells.some(([x, z]) => x === table.cell[0] && z === table.cell[1])
    );
}

/** Whether the table `facts` describe takes a new order: null where it
 *  does, else why not, the reach first, then the night, then what has not
 *  returned, then the cover. A cover over it counts where it stands or
 *  sleeps. */
export function readTableReadiness(facts: TableFacts): TableRefusal | null {
    if (facts.reachMetres > tableReach) return TableRefusal.OutOfReach;
    if (facts.isNight) return TableRefusal.Night;
    if (!facts.table.isBack) return TableRefusal.NotBack;
    let isAway = false;
    for (const cover of facts.covers) {
        if (!isOver(cover, facts)) continue;
        if (cover.isBack || cover.isAsleep) return null;
        isAway = true;
    }
    return isAway ? TableRefusal.NotBack : TableRefusal.NoCover;
}
