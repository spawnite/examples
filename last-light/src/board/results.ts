import type { RolledStack } from "../pine/roll";
import {
    addOrSetTrait,
    readPlayerId,
    readPlayerName,
    readPlayers,
    type AuthoritativeStep,
    type DeepReadonly,
    type PlayerEntity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import type { BoardResult } from "./rules";
import {
    BoardFight,
    BoardRankingTrait,
    type BoardResults,
    type OwnColumn,
} from "./traits";

//  The Pine's board as it reaches the pages: the named lines with the
//  players' names, and each player's own ranking. A home night's columns
//  ride its plate's rows, `src/night/result.ts`.

/** Each player in the room by account, for a board's names and its
 *  rankings. */
export function readPlayersByAccount(world: World) {
    const players = new Map<string, PlayerEntity>();
    for (const player of readPlayers(world))
        players.set(readPlayerId(player), player);
    return players;
}

/** What `composeResults` reads. */
export interface ResultsOptions {
    fight: BoardFight;
    end: string;
    seconds: number;
    board: BoardResult;
    counted: number;
    /** The players in the room, whose names the lines take first. */
    players: ReadonlyMap<string, PlayerEntity>;
    /** Each player's name as the fight met them, for a player who left;
     *  one in neither is named "" and the board says so. */
    names: Readonly<Record<string, string>>;
}

/** The board's results as a page shows them. */
export function composeResults({
    fight,
    end,
    seconds,
    board,
    counted,
    players,
    names,
}: ResultsOptions): BoardResults {
    return {
        fight,
        end,
        seconds,
        counted,
        columns: board.columns.map(({ column, lines }) => ({
            column,
            lines: lines.map(({ account, value }) => ({
                name:
                    readPlayerName(players.get(account) ?? null) ||
                    (names[account] ?? ""),
                value,
            })),
        })),
    };
}

/** `results` as plain copies, to write again. */
export const copyResults = (
    results: DeepReadonly<BoardResults>,
): BoardResults => ({
    ...results,
    columns: results.columns.map(({ column, lines }) => ({
        column,
        lines: lines.map((line) => ({ ...line })),
    })),
});

/** `account`'s rank and value under each column of `board`. */
export function readOwnColumns(
    board: BoardResult,
    account: string,
): OwnColumn[] {
    const ranking = board.rankings.get(account);
    return board.columns.map(({ column }) => ({
        column,
        rank: ranking?.[column].rank ?? 0,
        value: ranking?.[column].value ?? 0,
    }));
}

/** A player's ranking as `BoardRankingTrait` holds it. */
export type RankingRecord = TraitRecord<typeof BoardRankingTrait>;

/** Writes `player`'s own ranking on the last fight's board. */
export function writeRanking(
    step: AuthoritativeStep,
    player: PlayerEntity,
    ranking: RankingRecord,
) {
    addOrSetTrait(step, player, BoardRankingTrait, ranking);
}

/** Replaces the waiting line of `player`'s ranking, and keeps the rest. */
export function writeRankingWaiting(
    step: AuthoritativeStep,
    player: PlayerEntity,
    waiting: readonly RolledStack[],
) {
    const ranking = player.get(BoardRankingTrait);
    if (!ranking) return;
    const copyStacks = (stacks: readonly RolledStack[]) =>
        stacks.map((stack) => ({ ...stack }));
    writeRanking(step, player, {
        ...ranking,
        results: ranking.results && copyResults(ranking.results),
        own: ranking.own.map((column) => ({ ...column })),
        roll: copyStacks(ranking.roll),
        stashed: copyStacks(ranking.stashed),
        waiting: copyStacks(waiting),
    });
}
