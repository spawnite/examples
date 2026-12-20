import { readOtherSide, type Side } from "../rules/sides";
import { readRowPlayer, type MatchStats } from "../rules/stats";

//  The scoreboard's model at a match's end, apart from its drawing: the
//  winning team first, each with its rows by points as Rocket League's
//  are by score, ties in the order the players first took a seat, the
//  local player's row marked, the best player marked and a player who
//  left before the end named so. Beside it, each winner's accolades for
//  the line-up, as Rocket League gives each car a title and its count.

/** Where the scoreboard's left edge stands across the HUD's centred 16:9
 *  frame: right of the ball, which the end holds on the losers' serve
 *  spot near the middle of the shot (test/views/camera/endCamera.test.ts). */
export const boardLeftShare = 0.57;

/** The scoreboard's left edge across a screen of `aspect`, 0 at its left
 *  and 1 at its right: the 16:9 frame centred on a wider screen. */
export function readBoardLeftShare(aspect: number) {
    const frame = Math.min(1, 16 / 9 / aspect);
    return (1 - frame) / 2 + boardLeftShare * frame;
}

/** The scoreboard's columns, in their order, with their headings, and
 *  the accolade each gives: its title and the count's noun, one and
 *  many. */
export const boardColumns = [
    { key: "points", heading: "Points", title: "SCORER", one: "Point" },
    { key: "aces", heading: "Aces", title: "ACE", one: "Ace" },
    { key: "smashes", heading: "Smashes", title: "SMASHER", one: "Smash" },
    { key: "blocks", heading: "Blocks", title: "BLOCKER", one: "Block" },
    { key: "sets", heading: "Sets", title: "SETTER", one: "Set" },
] as const;

/** One accolade under a winner's car: its title, such as "SMASHER", and
 *  its count with the count's noun, such as 5 "Smashes". */
export interface Accolade {
    title: string;
    count: number;
    noun: string;
}

/** Most accolades a car shows, as Rocket League shows two. */
const mostAccolades = 2;

/** The accolades of the row `id`: one a column whose count is at least 1,
 *  the largest counts first, ties in the columns' order, at most two. A
 *  row with no count, or no row, has none. */
export function readAccolades(
    stats: MatchStats,
    id: string | null,
): Accolade[] {
    const at = id === null ? -1 : stats.ids.indexOf(id);
    if (at < 0) return [];
    return boardColumns
        .map(({ key, heading, title, one }) => {
            const count = stats[key][at] ?? 0;
            return { title, count, noun: count === 1 ? one : heading };
        })
        .filter(({ count }) => count >= 1)
        .sort((one, other) => other.count - one.count)
        .slice(0, mostAccolades);
}

/** One row of the scoreboard. */
export interface BoardRow {
    id: string;
    /** The player the row belongs to, null for a bot's. */
    playerId: string | null;
    name: string;
    isBot: boolean;
    /** The local player's own row. */
    isYou: boolean;
    /** The winning side's best player, by `readBestPlayer`. */
    isBest: boolean;
    /** The player left before the end. */
    isGone: boolean;
    /** Each of `boardColumns`' counts, in their order. */
    values: number[];
}

/** The player whose card in the app a press on `row` opens: a person
 *  still in the match other than this page's player, or null for a bot's
 *  row, a leaver's and the player's own, which have none. */
export function readProfilePlayer(row: BoardRow): string | null {
    return row.isBot || row.isGone || row.isYou ? null : row.playerId;
}

/** One team's block of the scoreboard. */
export interface BoardTeam {
    side: Side;
    isWinner: boolean;
    rows: BoardRow[];
}

/** The scoreboard's two teams, the winner's first, each by points. */
export function readEndBoard({
    stats,
    winner,
    localId,
    bestId,
    goneIds,
}: {
    stats: MatchStats;
    winner: Side;
    localId: string | null;
    bestId: string | null;
    goneIds: readonly string[];
}): BoardTeam[] {
    return [winner, readOtherSide(winner)].map((side) => ({
        side,
        isWinner: side === winner,
        rows: stats.ids
            .flatMap((id, at) =>
                stats.sides[at] === side
                    ? [
                          {
                              id,
                              name: stats.names[at] ?? "",
                              playerId: stats.isBots[at]
                                  ? null
                                  : readRowPlayer(id),
                              isBot: stats.isBots[at] ?? false,
                              isYou: readRowPlayer(id) === localId,
                              isBest:
                                  id === bestId &&
                                  !goneIds.includes(readRowPlayer(id)),
                              isGone: goneIds.includes(readRowPlayer(id)),
                              values: boardColumns.map(
                                  ({ key }) => stats[key][at] ?? 0,
                              ),
                          },
                      ]
                    : [],
            )
            .sort(
                (one, other) => (other.values[0] ?? 0) - (one.values[0] ?? 0),
            ),
    }));
}

/** The local player's side on the scoreboard, the latest where the
 *  player drove for both, or null for none. */
export function readBoardSide(
    stats: MatchStats,
    localId: string | null,
): Side | null {
    let at = -1;
    stats.ids.forEach((id, index) => {
        if (localId !== null && readRowPlayer(id) === localId) at = index;
    });
    return at < 0 ? null : (stats.sides[at] ?? null);
}

/** The side the local player's verdict reads from: the side of the car the
 *  player drives now, or where the player has none, the player's one side
 *  on the scoreboard. A player with rows on both sides and no car reads
 *  neither, as the rows' order cannot say which side the player last
 *  drove for. */
export function readVerdictSide(
    carSide: Side | null,
    stats: MatchStats | null,
    localId: string | null,
): Side | null {
    if (carSide !== null) return carSide;
    if (!stats || localId === null) return null;
    const sides = new Set(
        stats.sides.filter((_, at) => {
            const id = stats.ids[at];
            return id !== undefined && readRowPlayer(id) === localId;
        }),
    );
    const [side] = sides;
    return sides.size === 1 && side !== undefined ? side : null;
}

/** A player's own word under the verdict. */
export enum OwnVerdict {
    Victory = "victory",
    Defeat = "defeat",
}

/** The verdict's own word on the page that played for `mySide`: Victory
 *  on a winner's, Defeat on a loser's and none on a spectator's. */
export function readOwnVerdict(
    mySide: Side | null,
    winner: Side,
): OwnVerdict | null {
    if (mySide === null) return null;
    return mySide === winner ? OwnVerdict.Victory : OwnVerdict.Defeat;
}
