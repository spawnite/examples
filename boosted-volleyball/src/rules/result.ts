import {
    defineTrait,
    MatchResultOutcome,
    MatchResultRefusal,
    Reach,
    type MatchStanding,
    type PlayerId,
} from "@spawnite/engine/core";
import { readOtherSide, type Side } from "./sides";

//  A match's one authoritative result, which the room writes as the match
//  ends: the winning side, the score, and the humans who left before the
//  end. The queue reports it once it lands, and a filler, being no player,
//  never appears in it.

/** One person a match started with, by the player's id and the name shown. */
export interface ResultPlayer {
    id: string;
    name: string;
}

/** The match's result, on an entity of its own that every page reads. The
 *  winner is null before the first match ends. The two lists name the
 *  humans who left before the end, by player id and by name, index for
 *  index. */
export const MatchResultTrait = defineTrait(
    "courtMatchResult",
    () => ({
        winner: null as Side | null,
        orange: 0,
        blue: 0,
        leftEarlyIds: [] as string[],
        leftEarlyNames: [] as string[],
        /** Whether the other side had no car left, so the winner won by
         *  forfeit with the score as it stood. */
        isForfeit: false,
    }),
    { reach: Reach.Everyone },
);

/** The players of `started` no longer in the match, in the order they
 *  started: those whose id `present` lacks. */
export function findLeftEarly(
    started: readonly ResultPlayer[],
    present: ReadonlySet<string>,
): ResultPlayer[] {
    return started.filter((player) => !present.has(player.id));
}

/** A player who left a ranked match early, and the team the match put
 *  the player on, or null for none. */
export interface RankedLeaver {
    id: PlayerId;
    team: string | null;
}

/** A ranked match's standings for `reportMatchResult`: the side that won
 *  first, the other second, each named by its team, which is its side's
 *  name. Each player in `leftEarly` stands apart below both teams, so the
 *  leaver takes a loss and the rest of the team is rated as if the
 *  leaver had stayed. */
export function readRankedStandings(
    winner: Side,
    leftEarly: readonly RankedLeaver[],
): MatchStanding[] {
    return [winner, readOtherSide(winner)].map((team, index) => {
        const playerIds = leftEarly
            .filter((leaver) => leaver.team === team)
            .map((leaver) => leaver.id);
        return playerIds.length === 0
            ? { team, rank: index + 1 }
            : { team, rank: index + 1, apart: [{ playerIds, rank: 3 }] };
    });
}

/** The platform's roster for the match's first rated contest: players
 *  who arrived at assembly or reached the room and left before it. */
export function readRatedPlayerIds(assembled: {
    arrivedPlayerIds: readonly PlayerId[];
    leftPlayerIds: readonly PlayerId[];
}): PlayerId[] {
    return [...assembled.arrivedPlayerIds, ...assembled.leftPlayerIds];
}

/** The rated players no longer here. The platform's roster, not the cars
 *  the room seated, decides who takes a loss as a leaver. */
export function readRatedLeavers(
    assembled: Parameters<typeof readRatedPlayerIds>[0],
    here: ReadonlySet<string>,
): PlayerId[] {
    return readRatedPlayerIds(assembled).filter((id) => !here.has(id));
}

/** Where a rated result stands, for the room and the way home. */
export enum ReportState {
    /** The match rates nobody, as Casual. */
    None = "",
    /** The report waits for its answer. */
    Pending = "pending",
    /** The platform rated the result. */
    Settled = "settled",
    /** The platform refused the result, or never answered it. */
    Failed = "failed",
}

/** What a rated report's answer leaves: settled where the platform rated
 *  it, unknown or failed otherwise. The caller gives the first unavailable
 *  answer one fresh request before deciding its final state. */
export function decideReportAnswer(answer: {
    reason: string | null;
    outcome: string | null;
}): ReportState {
    if (answer.reason === null) return ReportState.Settled;
    if (answer.reason === MatchResultRefusal.ContestSettled)
        return answer.outcome === MatchResultOutcome.Played
            ? ReportState.Settled
            : ReportState.Failed;
    return ReportState.Failed;
}
