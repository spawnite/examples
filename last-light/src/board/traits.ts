import { defineTrait, Reach } from "@spawnite/engine/core";
import type { CacheShare } from "../pine/pay";
import type { PayTier } from "../landmarks/pay";
import type { RolledStack } from "../pine/roll";
import type { MarkLeader, PineMark } from "../pine/bell";
import type { BoardColumn } from "./rules";

//  What a page reads of a board (R2-7, M-6): the Pine's results and mark
//  on its post, which every page near the plaza holds, and each player's
//  own ranking, which that player's page alone holds. A home night's
//  columns ride its plate's rows, `src/night/result.ts`, which reach its
//  listed players alone.

/** Which fight a board reports. */
export enum BoardFight {
    Pine = "pine",
}

/** One named line of a column: the player's name, as last seen, and the
 *  value. */
export interface NamedLine {
    name: string;
    value: number;
}

/** One column as a board shows it. */
export interface NamedColumn {
    column: BoardColumn;
    lines: NamedLine[];
}

/** A fight's results as its board shows them. */
export interface BoardResults {
    fight: BoardFight;
    /** How it ended: a `PineEnd`. */
    end: string;
    /** Seconds from its first wave to its end; 0 where unknown. */
    seconds: number;
    /** The players it ranked. */
    counted: number;
    columns: NamedColumn[];
}

/** A player's place in one column: rank from 1, or 0, unranked, in a
 *  column whose best value is 0. */
export interface OwnColumn {
    column: BoardColumn;
    rank: number;
    value: number;
}

/** A leader of the win's mark as a page reads it: the name alone, never
 *  the account the world's record keeps beside it. */
export type BoardMarkLeader = Pick<MarkLeader, "column" | "name">;

/** The win's mark as a page reads it, its leaders by name alone. */
export interface BoardMark extends Omit<PineMark, "leaders"> {
    leaders: BoardMarkLeader[];
}

/** A world's mark before its first win. */
const noMark = (): BoardMark => ({
    wins: 0,
    lastWinAtSeconds: -1,
    leaders: [] as BoardMarkLeader[],
});

/** On the Pine's post, every page's: the last event's results until the
 *  next ring, and the win's mark. */
export const PineBoardTrait = defineTrait("pineBoard", () => ({
    results: null as BoardResults | null,
    mark: noMark(),
}));

/** On a player, that player's page alone: the player's own line on the
 *  last fight's board, until the next one. */
export const BoardRankingTrait = defineTrait(
    "boardRanking",
    () => ({
        results: null as BoardResults | null,
        own: [] as OwnColumn[],
        /** The Pine's cache paid, in embers, and its share; none where the
         *  ranking was written with no cache. */
        embers: 0,
        share: "" as CacheShare | "",
        /** What the Pine's roll gave, what of it went to the stash since
         *  the pack was full, and what of the award has not reached the
         *  pack yet: its embers and its items alike, as they wait for room. */
        roll: [] as RolledStack[],
        stashed: [] as RolledStack[],
        waiting: [] as RolledStack[],
        /** The roll's tier, which the result card's cue reads; none where
         *  nothing rolled. */
        rollTier: "" as PayTier | "",
        /** Unix seconds the screen shows from: the fight's end, or the
         *  player's return for a cache paid then. */
        endedAtSeconds: 0,
        /** For a Pine's cache paid on the player's return, the Unix second
         *  its event ended at; -1 for a fight the player saw end. */
        owedFromSeconds: -1,
    }),
    {
        reach: Reach.Owner,
        types: { endedAtSeconds: "float64", owedFromSeconds: "float64" },
    },
);
