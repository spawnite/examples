//  The results board as pure functions (R2-7, K-8): its three columns,
//  and who each names, ranks and ties. It pays nothing. The Pine's event
//  and a home night both read them, so the two boards cannot drift apart;
//  `src/board/tally.ts` keeps the values a fight adds up.

/** A column of the board. */
export enum BoardColumn {
    /** Health removed from the fight's creatures. */
    Damage = "damage",
    /** On a home night every ember picked up, one into a full flame too;
     *  at the Pine the embers banked that restored flame. */
    Embers = "embers",
    /** Revives, once for each revived player in 60 s. */
    Revives = "revives",
}

/** The columns in the order the board shows them. */
export const boardColumns: readonly BoardColumn[] = [
    BoardColumn.Damage,
    BoardColumn.Embers,
    BoardColumn.Revives,
];

/** One column's value for a player, and the game second it reached it,
 *  which settles a tie. */
export interface ColumnTally {
    value: number;
    reachedAtSeconds: number;
}

/** A player's values in every column. */
export type PlayerTally = Record<BoardColumn, ColumnTally>;

/** A player the board ranks, in the order the fight first met them. */
export interface BoardEntry {
    account: string;
    tally: PlayerTally;
}

/** A player's place in one column: rank from 1, or 0, unranked, in a
 *  column whose best value is 0. */
export interface ColumnRanking {
    rank: number;
    value: number;
}

/** A player's place in every column. */
export type BoardRanking = Record<BoardColumn, ColumnRanking>;

/** One line a column names. */
export interface BoardLine {
    account: string;
    value: number;
}

/** One column as the board names it. */
export interface BoardColumnLines {
    column: BoardColumn;
    lines: BoardLine[];
}

/** What `composeBoard` answers. */
export interface BoardResult {
    columns: BoardColumnLines[];
    /** Each player's place in every column, by account. */
    rankings: Map<string, BoardRanking>;
}

/** K-8: players a column names for `players` ranked: every one at 8 or
 *  fewer, the top 8 above, and the top 10 from 80. */
export function readNamedCount(players: number) {
    if (players <= 8) return Math.max(players, 0);
    return players >= 80 ? 10 : 8;
}

/** `entries` in `column`'s order: the higher value first, then the one
 *  that reached it first, then the one the fight met first, so a player at
 *  0 follows every value above it. None where the best value is 0. */
function rankColumn(entries: readonly BoardEntry[], column: BoardColumn) {
    if (!entries.some((entry) => entry.tally[column].value > 0)) return [];
    //  A player at 0 reached nothing, so the fight's order alone ranks it.
    const reachedAt = (entry: BoardEntry) =>
        entry.tally[column].value > 0
            ? entry.tally[column].reachedAtSeconds
            : 0;
    return entries
        .map((entry, order) => ({ entry, order }))
        .sort(
            (first, second) =>
                second.entry.tally[column].value -
                    first.entry.tally[column].value ||
                reachedAt(first.entry) - reachedAt(second.entry) ||
                first.order - second.order,
        )
        .map(({ entry }) => entry);
}

/** The board for `entries`, the players a fight ranks: each column's
 *  named lines and every player's rank and value under each. A column
 *  whose best value is 0 names nobody (K-8). */
export function composeBoard(entries: readonly BoardEntry[]): BoardResult {
    const named = readNamedCount(entries.length);
    const rankings = new Map<string, BoardRanking>();
    for (const { account, tally } of entries)
        rankings.set(account, {
            [BoardColumn.Damage]: { rank: 0, value: tally.damage.value },
            [BoardColumn.Embers]: { rank: 0, value: tally.embers.value },
            [BoardColumn.Revives]: { rank: 0, value: tally.revives.value },
        });
    const columns = boardColumns.map((column) => {
        const ranked = rankColumn(entries, column);
        ranked.forEach((entry, index) => {
            const ranking = rankings.get(entry.account);
            if (ranking) ranking[column].rank = index + 1;
        });
        return {
            column,
            lines: ranked.slice(0, named).map((entry) => ({
                account: entry.account,
                value: entry.tally[column].value,
            })),
        };
    });
    return { columns, rankings };
}
