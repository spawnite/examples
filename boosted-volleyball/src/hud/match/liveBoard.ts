import { readBoardSide, readEndBoard, type BoardTeam } from "../endBoard";
import { Side } from "../../rules/sides";
import { readRowPlayer, type MatchStats } from "../../rules/stats";

//  The scoreboard a held key shows during a match, as Rocket League's Tab
//  board: the end board's rows and live counts, the local player's team
//  on top, no winner and no MVP while the match plays, and a player who
//  left named so.

/** What the live board reads. */
export interface LiveBoardOptions {
    stats: MatchStats;
    localId: string | null;
    /** The player ids in the room now. */
    presentIds: readonly string[];
    /** The player ids who left while still in the room, such as a private
     *  match's players who went home, as the end board names them. */
    leftIds: readonly string[];
}

/** The live board's two teams, the local player's first, or orange first
 *  for a page with no row on the board. */
export function readLiveBoard({
    stats,
    localId,
    presentIds,
    leftIds,
}: LiveBoardOptions): BoardTeam[] {
    const first = readBoardSide(stats, localId) ?? Side.Orange;
    const goneIds = stats.ids.flatMap((id, at) => {
        const player = readRowPlayer(id);
        if (stats.isBots[at]) return [];
        return presentIds.includes(player) && !leftIds.includes(player)
            ? []
            : [player];
    });
    return readEndBoard({
        stats,
        winner: first,
        localId,
        bestId: null,
        goneIds,
    }).map((team) => ({ ...team, isWinner: false }));
}
