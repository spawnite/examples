import {
    PlayerTrait,
    readControlled,
    readTrait,
    Role,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { CarTrait } from "../car/car";
import type { Tuning } from "../tuning/defaults";
import { MatchPhase, readMatch } from "./matchState";
import { SideTrait, type Side } from "./sides";

/** Which part of the match's end shows. */
export enum EndBeat {
    /** The match is not over. */
    None = "none",
    /** Waiting for the page to draw the winners before showing the verdict. */
    Verdict = "verdict",
    /** The winners on their mark, the camera on them. */
    Celebration = "celebration",
    /** The scoreboard over the celebration, until the way home. */
    Board = "board",
}

/** Seconds from the winning point to the winners: the default point
 *  effect is over by 1.1 s, and past 1.5 s the page shows bare sand. */
const winningPointSeconds = 1.5;
/** Seconds the winning point's effect paces itself by, long enough that
 *  the Pearl Bloom keeps its burst and its dust. */
const winningEffectSeconds = 2;
/** Seconds before the board that the camera starts in on the winners:
 *  0.8 s to move, then a moment on their cars and names alone. */
const closeUpLeadSeconds = 1.5;

/** Leave time for the last impact before cutting to the winners.
 *  A shorter point pause still wins. */
export function readPointSeconds(
    winner: Side | null,
    tuning: Pick<Tuning, "betweenPointsSeconds">,
) {
    return winner === null
        ? tuning.betweenPointsSeconds
        : Math.min(winningPointSeconds, tuning.betweenPointsSeconds);
}

/** The seconds a point's effect has: the pause until the next serve. No
 *  serve follows the winning point, so its effect never hurries for the
 *  shorter wait before the winners, whose shot cuts away from it. */
export function readPointEffectSeconds(
    winner: Side | null,
    tuning: Pick<Tuning, "betweenPointsSeconds">,
) {
    return winner === null
        ? tuning.betweenPointsSeconds
        : Math.min(winningEffectSeconds, tuning.betweenPointsSeconds);
}

/** Seconds from the win until the camera moves in on the winners, by
 *  when their last move has landed. A line-up shorter than the move and
 *  the names opens on it at once. */
export function readCloseUpSeconds(tuning: Pick<Tuning, "celebrationSeconds">) {
    return Math.max(0, tuning.celebrationSeconds - closeUpLeadSeconds);
}

/** Where the match's end stands `since` seconds after it was won: the
 *  beat and the seconds left before the way home. The verdict waits until
 *  the page draws the winners on their marks, `isLinedUp`, and the
 *  line-up holds from then until the celebration's seconds are out. */
export function readEndBeat(
    record: { phase: MatchPhase; winner: Side | null },
    since: number,
    tuning: Pick<Tuning, "celebrationSeconds" | "resultSeconds">,
    isLinedUp: boolean,
): { beat: EndBeat; secondsLeft: number } {
    if (record.phase !== MatchPhase.Over || record.winner === null)
        return { beat: EndBeat.None, secondsLeft: 0 };
    const total = tuning.celebrationSeconds + tuning.resultSeconds;
    return {
        beat:
            since >= tuning.celebrationSeconds
                ? EndBeat.Board
                : isLinedUp
                  ? EndBeat.Celebration
                  : EndBeat.Verdict,
        secondsLeft: Math.max(0, total - since),
    };
}

/** The match end, `at` its record's time, whose board a page opened, and
 *  the game seconds it opened at. */
export interface BoardHeld {
    at: number;
    openedAt: number;
}

/** The beat a page shows for `beat` at game second `now`: once its board
 *  opens it holds through its match end, so a celebration raised after
 *  it never shows the line-up a second time. A clock gone back before
 *  the opening, as a replay sought back, lets it go. */
export function readHeldBeat(
    held: BoardHeld | null,
    at: number,
    now: number,
    beat: EndBeat,
): { beat: EndBeat; held: BoardHeld | null } {
    if (beat === EndBeat.None) return { beat, held: null };
    const kept = held?.at === at && now >= held.openedAt ? held : null;
    if (beat === EndBeat.Board)
        return { beat, held: kept ?? { at, openedAt: now } };
    return kept ? { beat: EndBeat.Board, held: kept } : { beat, held: null };
}

/** The room places the winners once, on the step the match ends. */
export function isLineUpDue(record: {
    phase: MatchPhase;
    winner: Side | null;
    lineUpAtSeconds: number | null;
}): boolean {
    return (
        record.phase === MatchPhase.Over &&
        record.winner !== null &&
        record.lineUpAtSeconds === null
    );
}

/** The seconds the match stays Over: the celebration and the board. */
export function readEndSeconds(
    tuning: Pick<Tuning, "celebrationSeconds" | "resultSeconds">,
) {
    return tuning.celebrationSeconds + tuning.resultSeconds;
}

/** Whether a joiner takes a seat and a row on the scoreboard: not once
 *  the match is won, from the winning point's flash on, so the final
 *  board holds only the players who played it. */
export function isSeatingOpen(record: {
    phase: MatchPhase;
    winner: Side | null;
}): boolean {
    return record.phase !== MatchPhase.Over && record.winner === null;
}

/** Whether `player` drives a car of the side that won the match. */
export function isOnWinningSide(world: World, player: Entity): boolean {
    const winner = readMatch(world)?.winner ?? null;
    return (
        winner !== null &&
        readControlled(world, player, CarTrait).some(
            (car) => car.get(SideTrait)?.side === winner,
        )
    );
}

/** Whether `player`'s input is held for the match's end: every player's,
 *  on either side, so the keys reach the results and not the car. A
 *  winning car celebrates by itself, so a person never has to let go. Only
 *  a winning bot keeps its keys, which are that celebration. */
export function isHeldForEnd(world: World, player: Entity): boolean {
    const record = readMatch(world);
    if (record?.phase !== MatchPhase.Over || record.winner === null)
        return false;
    const isWinningBot =
        readTrait(player, PlayerTrait)?.role === Role.Bot &&
        isOnWinningSide(world, player);
    return !isWinningBot;
}
