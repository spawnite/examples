import type { DeepReadonly } from "@spawnite/engine/core";
import { columnTitles, formatOrdinal, readBoardName } from "../board/lines";
import { boardColumns, type BoardColumn } from "../board/rules";
import type { BoardResults, OwnColumn } from "../board/traits";

//  A fight's standings as its end screen draws them, one rule for the
//  night's plate and the Pine's card: alone, the player's own three numbers
//  and no table; with two or more, the table, the player's own line lit and
//  each column's leader marked, as Deep Rock Galactic's debrief sets each
//  player's numbers side by side and Helldivers 2's marks each stat's best.

/** One of the player's own numbers. */
export interface StandingNumber {
    column: BoardColumn;
    title: string;
    value: number;
    /** "2nd of 12" among two or more, or empty. */
    place: string;
}

/** One line of a ranked column. */
export interface StandingLine {
    rank: number;
    /** "You" for the player's own line. */
    name: string;
    value: number;
    isOwn: boolean;
}

/** One ranked column: its named lines, and the player's own line pinned at
 *  its foot where it ranks past them. */
export interface StandingColumn {
    column: BoardColumn;
    title: string;
    lines: StandingLine[];
    pinned: StandingLine | null;
}

/** What the end screen draws: the player's numbers, and the columns once
 *  two or more players were counted. */
export interface Standings {
    numbers: StandingNumber[];
    columns: StandingColumn[] | null;
}

/** The player's place among `counted`, such as "2nd of 80", or empty for a
 *  player alone or at nothing. */
export const readPlace = (rank: number, counted: number) =>
    rank > 0 && counted > 1 ? `${formatOrdinal(rank)} of ${counted}` : "";

/** The player's own numbers by `values`, in the board's order. */
export const composeOwnNumbers = (
    values: Readonly<Record<BoardColumn, number>>,
    places: Partial<Record<BoardColumn, string>> = {},
    titles: Readonly<Record<BoardColumn, string>> = columnTitles,
): StandingNumber[] =>
    boardColumns.map((column) => ({
        column,
        title: titles[column],
        value: values[column],
        place: places[column] ?? "",
    }));

/** The standings of a fight's board as `own` reads it; null for no board,
 *  or one nobody scored in. */
export function composeStandings(
    results: DeepReadonly<BoardResults> | null | undefined,
    own: readonly OwnColumn[],
): Standings | null {
    if (!results || results.counted <= 0) return null;
    if (!results.columns.some(({ lines }) => lines.length > 0)) return null;
    const mine = (column: BoardColumn) =>
        own.find((each) => each.column === column);
    const values = {} as Record<BoardColumn, number>;
    const places: Partial<Record<BoardColumn, string>> = {};
    for (const column of boardColumns) {
        values[column] = mine(column)?.value ?? 0;
        places[column] = readPlace(mine(column)?.rank ?? 0, results.counted);
    }
    const numbers = composeOwnNumbers(values, places);
    if (results.counted <= 1) return { numbers, columns: null };
    const columns = results.columns.map(({ column, lines }) => {
        const rank = mine(column)?.rank ?? 0;
        return {
            column,
            title: columnTitles[column],
            lines: lines.map((line, index) => ({
                rank: index + 1,
                name: rank === index + 1 ? "You" : readBoardName(line.name),
                value: line.value,
                isOwn: rank === index + 1,
            })),
            pinned:
                rank > lines.length
                    ? {
                          rank,
                          name: "You",
                          value: mine(column)?.value ?? 0,
                          isOwn: true,
                      }
                    : null,
        };
    });
    return { numbers, columns };
}
