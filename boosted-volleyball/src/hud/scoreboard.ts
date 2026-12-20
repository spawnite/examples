import { RallyPhase } from "../ball/ball";
import {
    findMatchWinner,
    MatchPhase,
    readMatchRules,
    type MatchRules,
} from "../rules/match";
import { Side } from "../rules/sides";
import type { Tuning } from "../tuning/defaults";

//  The score display's model, apart from its drawing: each side's points,
//  touches left and serve, and what the centre tile shows. The rules count
//  points to a target and keep no match clock, so the tile shows the
//  target, the points to win by two, a match point, the match won, or the
//  serve or side clock while one runs, and the call the serve's line says.

/** The match record's fields the display reads. */
export interface ScoreRecord {
    phase: MatchPhase;
    orange: number;
    blue: number;
    servingSide: Side;
    pointSide: Side | null;
    /** The winner the room recorded on the winning point. */
    winner: Side | null;
}

/** The referee record's fields the display reads. */
export interface ScoreReferee {
    touches: number;
    countSide: Side | null;
}

/** One side's tile. */
export interface ScoreSide {
    points: number;
    /** Touches the side has left in the possession. */
    touchesLeft: number;
    /** The markers drawn: 0 with the touch limit off. */
    touchesPerSide: number;
    isServing: boolean;
    /** The side won the point that is showing. */
    hasScored: boolean;
}

/** Each side's tile from the match's and the referee's records. */
export function readScoreSides(
    record: ScoreRecord,
    referee: ScoreReferee | null,
    tuning: Pick<Tuning, "touchLimit" | "touchesPerSide">,
): Record<Side, ScoreSide> {
    const touchesPerSide = tuning.touchLimit === 1 ? tuning.touchesPerSide : 0;
    const read = (side: Side): ScoreSide => {
        const used = referee?.countSide === side ? referee.touches : 0;
        return {
            points: side === Side.Orange ? record.orange : record.blue,
            touchesLeft: Math.max(0, touchesPerSide - used),
            touchesPerSide,
            isServing:
                record.servingSide === side && record.phase !== MatchPhase.Over,
            hasScored:
                record.phase === MatchPhase.Point && record.pointSide === side,
        };
    };
    return { [Side.Orange]: read(Side.Orange), [Side.Blue]: read(Side.Blue) };
}

/** What the centre tile shows. */
export enum CenterKind {
    /** The points the match is played to, or a match point. */
    Target = "target",
    /** The serve clock while the ball waits for the server. */
    Serve = "serve",
    /** The side clock in a rally, where it is on. */
    Side = "side",
}

/** The centre tile's two lines, narrow enough for the 58u tile at
 *  the kit's label floor in every state, so the score's plates never
 *  move. SERVE names the countdown. A colon marks the side clock. */
export interface CenterClock {
    kind: CenterKind;
    /** TO, SERVE, or empty for the side clock. */
    label: string;
    /** The target, seconds with an s for the serve or a colon for the side clock. */
    value: string;
    /** The last seconds of a clock, drawn in red. */
    isUrgent: boolean;
    /** A match point, its target drawn in gold. */
    isMatchPoint: boolean;
}

/** The seconds under which a clock reads urgent. */
const urgentSeconds = 2;

/** The centre tile for the match as it stands: the serve clock while the
 *  ball waits in play, the side clock in a rally where it is on, and
 *  otherwise the target. */
export function readCenterClock({
    record,
    rallyPhase,
    secondsServing,
    secondsOnSide,
    tuning,
}: {
    record: ScoreRecord;
    rallyPhase: RallyPhase | null;
    /** Seconds since the ball was held for the serve. */
    secondsServing: number;
    /** Seconds since the ball's side clock started. */
    secondsOnSide: number;
    tuning: Readonly<Tuning>;
}): CenterClock {
    const isPlaying = record.phase === MatchPhase.Playing;
    if (isPlaying && rallyPhase === RallyPhase.Serving)
        return readClock(
            CenterKind.Serve,
            tuning.serveClockSeconds - secondsServing,
        );
    if (
        isPlaying &&
        rallyPhase === RallyPhase.Rally &&
        tuning.sideClockSeconds > 0
    )
        return readClock(
            CenterKind.Side,
            tuning.sideClockSeconds - secondsOnSide,
        );
    return readTarget(record, tuning);
}

/** A clock's whole seconds, rounded up as a player counts them down. */
export function readClock(
    kind: CenterKind.Serve | CenterKind.Side,
    left: number,
): CenterClock {
    const shown = Math.max(0, left);
    const seconds = String(Math.ceil(shown));
    return {
        kind,
        label: kind === CenterKind.Serve ? "SERVE" : "",
        value:
            kind === CenterKind.Serve
                ? `${seconds}s`
                : `:${seconds.padStart(2, "0")}`,
        isUrgent: shown < urgentSeconds,
        isMatchPoint: false,
    };
}

/** The target tile: the score that wins, which a close score moves past
 *  the target by the margin and the cap holds, in gold at a match point;
 *  the winning score once the match is won. */
function readTarget(
    record: ScoreRecord,
    tuning: Readonly<Tuning>,
): CenterClock {
    const rules = readMatchRules(tuning);
    const target = (value: number, isMatchPoint = false): CenterClock => ({
        kind: CenterKind.Target,
        label: "TO",
        value: String(value),
        isUrgent: false,
        isMatchPoint,
    });
    const { orange, blue } = record;
    if (record.winner !== null) return target(Math.max(orange, blue));
    const winning = [
        { orange: orange + 1, blue },
        { orange, blue: blue + 1 },
    ].filter((score) => findMatchWinner(score, rules) !== null);
    if (winning.length > 0)
        return target(
            Math.max(
                ...winning.map((score) => Math.max(score.orange, score.blue)),
            ),
            true,
        );
    return target(readTargetScore(record, rules));
}

/** The nearer of the two sides' earliest winning scores, which a close
 *  score moves past the points to win by the margin and the cap holds. */
function readTargetScore(
    { orange, blue }: { orange: number; blue: number },
    rules: MatchRules,
): number {
    const winsAt = (opponent: number) =>
        Math.min(
            rules.pointsCap,
            Math.max(rules.pointsToWin, opponent + rules.winBy),
        );
    return Math.min(winsAt(blue), winsAt(orange));
}

/** The line said over the serve, once at the score it belongs to. */
export interface ServeCall {
    words: string;
    /** A point that can end the match, said in gold as its target is. */
    isGold: boolean;
}

/** The serve's call at the score as it stands: the cap's next point at
 *  the tie the cap ends, a match point, or the margin where the last
 *  point first raised the target past the points to win, which happens
 *  once a match; nothing else. The record keeps the last point's side
 *  until the next point, so the score before it is known. */
export function readServeCall(
    record: Pick<ScoreRecord, "orange" | "blue" | "winner" | "pointSide">,
    tuning: Readonly<Tuning>,
): ServeCall | null {
    if (record.winner !== null) return null;
    const rules = readMatchRules(tuning);
    const { orange, blue, pointSide } = record;
    if (rules.winBy > 1 && orange === blue && orange === rules.pointsCap - 1)
        return { words: "NEXT POINT WINS", isGold: true };
    const isMatchPoint = [
        { orange: orange + 1, blue },
        { orange, blue: blue + 1 },
    ].some((score) => findMatchWinner(score, rules) !== null);
    if (isMatchPoint) return { words: "MATCH POINT", isGold: true };
    const before =
        pointSide === null
            ? rules.pointsToWin
            : readTargetScore(
                  pointSide === Side.Orange
                      ? { orange: orange - 1, blue }
                      : { orange, blue: blue - 1 },
                  rules,
              );
    return before <= rules.pointsToWin &&
        readTargetScore({ orange, blue }, rules) > rules.pointsToWin
        ? { words: `WIN BY ${rules.winBy}`, isGold: false }
        : null;
}

/** Seconds the first serve's GO stands once the serve is live: one
 *  beat, as each of the count's. */
export const goBeatSeconds = 1;

/** Seconds GO stands at most on the server's own page, where the held
 *  ball rises into it once the car drives at the serve. From the car's
 *  held spot at full throttle and boost the ball meets GO's letters
 *  about 0.2 s in at 1366x768, and a car that waits ends GO here. */
export const goServerBeatSeconds = 0.4;

/** What a page knows of the first serve as it goes live. */
export interface GoShownOptions {
    /** Seconds since the first serve went live. */
    secondsLive: number;
    /** Whether the page's own car serves. */
    isServer: boolean;
    /** Whether the server still holds the ball. */
    isServeHeld: boolean;
}

/** Whether GO stands. On the server's page it ends at the first of its
 *  shorter beat and the serve's touch, and sooner where the drawn ball
 *  rises into it, which `isBallInGo` reads each frame. */
export function readIsGoShown({
    secondsLive,
    isServer,
    isServeHeld,
}: GoShownOptions): boolean {
    if (!isServer) return secondsLive < goBeatSeconds;
    return secondsLive < goServerBeatSeconds && isServeHeld;
}

/** A box on the canvas, in CSS pixels from its top left. */
export interface ScreenBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** The share of GO's box under its letters: their keyline ends about a
 *  tenth of the box's height above its foot, measured at 768 rows. */
export const goFootInset = 0.1;

/** Whether `ball`, the box round the drawn ball, meets GO's letters in
 *  `go`, GO's box. */
export function isBallInGo(go: ScreenBox, ball: ScreenBox): boolean {
    const foot = go.bottom - (go.bottom - go.top) * goFootInset;
    return (
        ball.top < foot &&
        ball.bottom > go.top &&
        ball.right > go.left &&
        ball.left < go.right
    );
}

/** Where GO! on the server's page stands for its serve: waiting hidden
 *  for its first frame, shown, or ended. */
export type GoClearance = "waiting" | "shown" | "ended";

/** GO!'s state on the server's page after a frame where the drawn ball
 *  is, or is not, in its letters (`isIn`, from `isBallInGo`). It ends
 *  for the serve once the ball meets it and never comes back. */
export function readGoClearance(was: GoClearance, isIn: boolean): GoClearance {
    //  ponytail: where a look pitched down already covers GO! with the ball
    //  as play starts, the server gets no GO! for that serve. The count
    //  holds the car on its spot, so only the free look can. A second
    //  placement clear of the ball would lift it, if play shows servers
    //  miss the start.
    if (was === "ended" || isIn) return "ended";
    return "shown";
}

/** The countdown's number for `left` seconds, or null once it ends. */
export function readCountdownNumber(left: number): number | null {
    return left > 0 ? Math.ceil(left) : null;
}
