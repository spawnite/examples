import { Hud, Text, useWorldRead } from "@spawnite/engine";
import {
    readLocalPlayer,
    readPlayerId,
    readSecondsSince,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { findBall, RallyPhase, RallyTrait } from "../../ball/ball";
import { readPrivateLeave } from "../../lobby/privateLeave";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../rules/matchState";
import { readServeLeftSeconds } from "../../rules/match";
import { describePoint, PointReason } from "../../rules/referee";
import { Side } from "../../rules/sides";
import { readTuning } from "../../tuning/tuning";
import { useHudClass } from "../hudClass";
import { readCarMatchName } from "../teams";
import {
    CenterKind,
    readCenterClock,
    readCountdownNumber,
    readIsGoShown,
    readScoreSides,
    readServeCall,
} from "../scoreboard";
import { CourtMarks } from "./CourtMarks";
import { GoClearance } from "./GoClearance";
import { HeldBoard } from "./HeldBoard";
import { readLocalMatch } from "./localMatch";
import { readScoringSide } from "./matchMarks";
import { goBeat, Moment, type MomentShown } from "./Moment";
import { ScoreBlock, type ScoreBlockProps } from "./ScoreBlock";
import { useFinalTouchFlashes } from "./touchCues";
import "./match.css";

//  The match's HUD while a match is on: the score with its pips at the
//  top centre, the point and the serve line under it, and the marks in
//  the scene. The plate at the bottom right is `MeterHud`, which practice
//  shows too.

/** What the top centre shows, as the score block and the moment take it. */
interface TopShown {
    score: ScoreBlockProps;
    moment: MomentShown | null;
}

/** The point's scorer as the caption names it: "You" for the local
 *  player, as the serve line reads "YOUR SERVE", and the name otherwise. */
function readScorerName(
    world: World,
    record: { pointScorerPlayerId: string; pointScorerName: string },
) {
    const local = readLocalPlayer(world);
    return local && readPlayerId(local) === record.pointScorerPlayerId
        ? "You"
        : record.pointScorerName;
}

/** The serving side's word in the count's serve line, as the side's
 *  colour names it. */
const sideWords: Record<Side, string> = {
    [Side.Orange]: "ORANGE",
    [Side.Blue]: "BLUE",
};

/** The longest server's name the count's serve line spells out, in
 *  letters: a longer one reads TEAMMATE SERVES. */
const serveNameLetters = 10;

/** The count's serve line in three roles: YOUR SERVE for the server, the
 *  server's name to the server's teammate, and the side's word to the
 *  other side. */
function readServeWords(
    world: World,
    local: ReturnType<typeof readLocalMatch>,
    side: Side,
    server: Entity | null,
) {
    if (isLocalServer(local)) return "YOUR SERVE";
    if (local?.side === side && server !== null && server !== local.car) {
        const name = readCarMatchName(world, server).toUpperCase();
        return name.length <= serveNameLetters
            ? `${name} SERVES`
            : "TEAMMATE SERVES";
    }
    return `${sideWords[side]} SERVES`;
}

/** Whether the local player serves next. */
function isLocalServer(local: ReturnType<typeof readLocalMatch>) {
    return local !== null && local.reading.mustPlay === local.car;
}

/** The top centre for this player's match. A custom match can still be
 *  playing for the rest of the party after this player went home. */
export function readTopShown(world: World): TopShown | null {
    const match = findMatchEntity(world);
    const record = match?.get(MatchTrait);
    const referee = match?.get(RefereeTrait) ?? null;
    if (!match || !record || record.phase === MatchPhase.Off) return null;
    if (readPrivateLeave(world).hasLeft) return null;
    const tuning = readTuning(world);
    const ball = findBall(world);
    const rally = ball?.get(RallyTrait);
    const sides = readScoreSides(record, referee, tuning);
    const center = readCenterClock({
        record,
        rallyPhase: rally?.phase ?? null,
        secondsServing:
            ball && rally
                ? readSecondsSince(ball, RallyTrait, rally.phaseAtSeconds)
                : 0,
        secondsOnSide: referee
            ? readSecondsSince(match, RefereeTrait, referee.sideClockAtSeconds)
            : 0,
        tuning,
    });
    const local = readLocalMatch(world);
    //  From the winning point on, no side serves again.
    const isWon = record.winner !== null || record.phase === MatchPhase.Over;
    const score: ScoreBlockProps = {
        points: {
            [Side.Orange]: sides[Side.Orange].points,
            [Side.Blue]: sides[Side.Blue].points,
        },
        serving: isWon ? null : record.servingSide,
        scoring: readScoringSide(record),
        center: {
            label: center.label,
            //  The clocks to the tenth, re-read ten times a second at most.
            value: center.value,
            isUrgent: center.isUrgent,
            isMatchPoint: center.isMatchPoint,
            isServe: center.kind === CenterKind.Serve,
        },
        pips: local?.pips ?? null,
        pipTotal: sides[Side.Orange].touchesPerSide,
    };
    let moment: MomentShown | null = null;
    if (
        record.phase === MatchPhase.Point &&
        record.pointSide !== null &&
        record.pointReason !== null
    ) {
        const scorer =
            record.pointReason === PointReason.BallDown &&
            record.pointScorerName
                ? readScorerName(world, record)
                : null;
        moment = {
            kind: "point",
            side: record.pointSide,
            scorer,
            words: scorer
                ? "scored"
                : describePoint(record.pointReason, tuning),
            slab: record.winner !== null ? "MATCH" : "POINT",
        };
    } else if (
        (record.phase === MatchPhase.Countdown ||
            record.phase === MatchPhase.Playing) &&
        record.orange === 0 &&
        record.blue === 0
    ) {
        //  The match's first serve, on the page's own clock: the drive lets
        //  the page's predicted car go on it, a round trip before the
        //  room's Playing arrives, so the count and GO! stand with the car.
        const left = readServeLeftSeconds(
            record,
            readSecondsSince(world, record.phaseAtSeconds),
            tuning,
        );
        if (record.phase === MatchPhase.Countdown && record.isWaitingForPages)
            //  Every car is held with no count yet: the page says why.
            moment = { kind: "waiting" };
        else if (left > 0) {
            //  A count under the score for every player, with the serving
            //  side.
            moment = {
                kind: "count",
                beat: `${readCountdownNumber(left)}`,
                serve: {
                    side: record.servingSide,
                    words: readServeWords(
                        world,
                        local,
                        record.servingSide,
                        rally?.server ?? null,
                    ),
                },
            };
        } else {
            //  The count's last beat as the first serve goes live, so a
            //  serve struck at once keeps it on the other pages. Once it
            //  ends, nothing of the count draws: only a first serve's
            //  call, which a short match can give.
            const isServer = local !== null && rally?.server === local.car;
            const isGoShown = readIsGoShown({
                secondsLive: -left,
                isServer,
                //  No serve is struck before the room's Playing.
                isServeHeld:
                    record.phase === MatchPhase.Countdown ||
                    rally?.phase === RallyPhase.Serving,
            });
            const call = readServeCall(record, tuning);
            if (isGoShown)
                moment = isServer
                    ? {
                          kind: "count",
                          beat: goBeat,
                          serve: null,
                          isServerPage: true,
                      }
                    : { kind: "count", beat: goBeat, serve: null };
            else if (call && rally?.phase === RallyPhase.Serving)
                moment = { kind: "serve", words: null, count: null, call };
        }
    } else if (
        record.phase === MatchPhase.Countdown ||
        (record.phase === MatchPhase.Playing &&
            rally?.phase === RallyPhase.Serving)
    ) {
        //  The serve line is the local server's alone: the serve's
        //  triangle on the score already shows which side serves. The
        //  call is every player's.
        const isServer = isLocalServer(local);
        const call = readServeCall(record, tuning);
        if (isServer || call)
            moment = {
                kind: "serve",
                words: isServer ? "YOUR SERVE" : null,
                //  On the page's clock, as the first count's.
                count:
                    isServer && record.phase === MatchPhase.Countdown
                        ? readCountdownNumber(
                              readServeLeftSeconds(
                                  record,
                                  readSecondsSince(
                                      world,
                                      record.phaseAtSeconds,
                                  ),
                                  tuning,
                              ),
                          )
                        : null,
                call,
            };
    }
    return { score, moment };
}

/** The match's top centre, the marks in the scene and the scoreboard on
 *  its held key. Nothing in free practice. */
export function MatchHud() {
    const hudClass = useHudClass();
    const shown = useWorldRead((world) => {
        const top = readTopShown(world);
        return top ? JSON.stringify(top) : "";
    });
    const top = shown ? (JSON.parse(shown) as TopShown) : null;
    const flashes = useFinalTouchFlashes();
    if (!top) return null;
    return (
        <>
            <Hud>
                <Text as="div" className={`${hudClass} ss-match-frame`}>
                    <ScoreBlock {...top.score} flashes={flashes} />
                    <Moment moment={top.moment} />
                </Text>
            </Hud>
            <CourtMarks />
            <HeldBoard />
            {top.moment?.kind === "count" && top.moment.isServerPage && (
                <GoClearance />
            )}
        </>
    );
}
