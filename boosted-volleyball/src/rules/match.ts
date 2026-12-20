import {
    defineEvent,
    measureLength,
    WhenAbsent,
    type Entity,
} from "@spawnite/engine/core";
import { readArenaNumbers, type ArenaNumbers } from "../arena/dimensions";
import { readCurveRadius } from "../arena/surface";
import { facingBlueYaw, readCarStance } from "../car/car";
import type { Tuning } from "../tuning/defaults";
import { MatchPhase } from "./matchState";
import { PointReason } from "./referee";
import { Side } from "./sides";

export {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
    RefereeTrait,
} from "./matchState";

//  The match's scoring, serve order and car spots.

/** A touch the referee counted, on the match's entity: the car, null
 *  where the page does not hold it, its side, its number in the side's
 *  count, whether it was the side's final legal touch, and the game
 *  seconds it was judged at. The HUD's third-touch flash and the lockout
 *  read it, since a page that receives several room updates at once sees
 *  only the last state, never each moment between them. */
export const TouchCountedEvent = defineEvent(
    "courtTouchCounted",
    {
        car: null as Entity | null,
        side: Side.Orange,
        count: 0,
        isFinal: false,
        atSeconds: 0,
    },
    { entities: { car: WhenAbsent.Null } },
);

/** A point, on the match's entity: the side that won it, why the other
 *  lost it, where the ball came down or stood when called and its speed
 *  then, the player the stats credit, empty for a bot's or an idle car's
 *  point, and the effect it plays, empty for the stock one. */
export const PointScoredEvent = defineEvent("courtPointScored", {
    side: Side.Orange,
    reason: PointReason.BallDown,
    x: 0,
    z: 0,
    y: 0,
    speed: 0,
    scorerPlayerId: "",
    effectKey: "",
});

/** The match's end, on the match's entity, when its result has shown: the
 *  winner and the score. The lobby takes everyone back on it. */
export const MatchEndedEvent = defineEvent("courtMatchEnded", {
    winner: Side.Orange,
    orange: 0,
    blue: 0,
});

/** The numbers a match is won by. */
export interface MatchRules {
    pointsToWin: number;
    winBy: number;
    pointsCap: number;
}

/** The match's rules from the Rules sliders. */
export function readMatchRules(tuning: Readonly<Tuning>): MatchRules {
    return {
        pointsToWin: tuning.pointsToWin,
        winBy: tuning.winBy,
        pointsCap: tuning.pointsCap,
    };
}

/** Seconds the count before a match's first serve runs at least: the
 *  3, 2, 1 of Rocket League's kickoff. A later serve's count is the
 *  tuned `countdownSeconds`.
 *  ponytail: this and the pages' wait are rule constants, not tuning
 *  keys, while the replicated tuning record is frozen for launch; they
 *  move into tuning once that shape may change. */
export const firstCountSeconds = 3;

/** Seconds into a match after which its first count starts without a page
 *  still loading, so one page that loads slowly, stalls or stays in a
 *  hidden tab holds the others no longer. */
export const longestPagesWaitSeconds = 30;

/** The first serve's beats: `firstCountSeconds` at least. */
export function readFirstCountSeconds(
    tuning: Pick<Tuning, "countdownSeconds">,
): number {
    return Math.max(tuning.countdownSeconds, firstCountSeconds);
}

/** A match's points on each side. */
export interface MatchScore {
    orange: number;
    blue: number;
}

/** The seconds a serve's count runs, at `score`: the first serve's, at no
 *  points, is its beats'. */
export function readCountdownSeconds(
    { orange, blue }: MatchScore,
    tuning: Pick<Tuning, "countdownSeconds">,
): number {
    return orange === 0 && blue === 0
        ? readFirstCountSeconds(tuning)
        : tuning.countdownSeconds;
}

/** What a match's record says of its count. */
export interface CountRecord extends MatchScore {
    phase: MatchPhase;
    isWaitingForPages: boolean;
}

/** Seconds until a serve goes live, `sinceSeconds` into the match's phase:
 *  negative once it has, and Infinity while the first count waits for the
 *  pages. The count's numbers and its sounds read it on one clock, so each
 *  sound lands with its number. */
export function readServeLeftSeconds(
    record: CountRecord,
    sinceSeconds: number,
    tuning: Pick<Tuning, "countdownSeconds">,
): number {
    if (record.phase === MatchPhase.Countdown && record.isWaitingForPages)
        return Infinity;
    return record.phase === MatchPhase.Countdown
        ? readCountdownSeconds(record, tuning) - sinceSeconds
        : -sinceSeconds;
}

/** Whether a match's cars are held for its count, `sinceSeconds` into
 *  the match's phase: from the countdown's start until GO!, every serve's
 *  and the first's wait for the pages with it, each car at rest on its
 *  spot while the camera stays free. It reads the record and the step's
 *  clock alone, so the driver's page predicts the hold the room steps and
 *  lets go on the room's tick, a page that joins mid-count included. */
export function isHeldForCount(
    record: CountRecord,
    sinceSeconds: number,
    tuning: Pick<Tuning, "countdownSeconds">,
): boolean {
    return (
        record.phase === MatchPhase.Countdown &&
        (record.isWaitingForPages ||
            sinceSeconds < readCountdownSeconds(record, tuning))
    );
}

/** The side that has won at `score`, or null while the set goes on: first
 *  to `pointsToWin` by `winBy`, or first to `pointsCap` whatever the
 *  lead. */
export function findMatchWinner(
    { orange, blue }: { orange: number; blue: number },
    { pointsToWin, winBy, pointsCap }: MatchRules,
): Side | null {
    const leader = orange > blue ? Side.Orange : Side.Blue;
    const top = Math.max(orange, blue);
    if (top >= pointsCap && orange !== blue) return leader;
    if (top >= pointsToWin && Math.abs(orange - blue) >= winBy) return leader;
    return null;
}

/** Who serves: the side, and the seat of each side's next server. */
export interface ServeOrder {
    servingSide: Side;
    orangeServer: number;
    blueServer: number;
}

/** The order a coin toss opens: the side it picked serves with its first
 *  seat, and the other side's first serve, once it wins the serve, is its
 *  first seat's too. */
export function openServeOrder(first: Side): ServeOrder {
    return first === Side.Orange
        ? { servingSide: Side.Orange, orangeServer: 0, blueServer: 1 }
        : { servingSide: Side.Blue, orangeServer: 1, blueServer: 0 };
}

/** The order after `winner` wins a point: the winner serves, and a side
 *  that wins the serve back changes server, as the old volleyball's
 *  `passServe` does. */
export function passServe(order: ServeOrder, winner: Side): ServeOrder {
    if (winner === order.servingSide) return order;
    return winner === Side.Orange
        ? {
              ...order,
              servingSide: winner,
              orangeServer: 1 - order.orangeServer,
          }
        : { ...order, servingSide: winner, blueServer: 1 - order.blueServer };
}

/** The seat of `side`'s next server. */
export function readServerSeat(order: ServeOrder, side: Side) {
    return side === Side.Orange ? order.orangeServer : order.blueServer;
}

/** Where a car stands and faces before a serve, on the floor. */
export interface SeatSpot {
    x: number;
    z: number;
    /** Radians about +y from -z, as `resetCar` takes it. */
    yaw: number;
}

/** `x` on orange's half, as `side`'s half holds it. */
function mirror(x: number, side: Side) {
    return side === Side.Orange ? x : -x;
}

/** Metres a spot keeps from the court's walls and the net wall. */
const spotMargin = 0.5;

/** The spot nearest `at` where a thing of `radius` stands wholly inside
 *  `court`, on `at`'s half: pulled in from the end and side walls, then
 *  toward the net where a corner wall cuts the spot off, keeping its
 *  distance across the court where it can. */
function fitOnCourt(
    court: ArenaNumbers,
    at: { x: number; z: number },
    radius: number,
) {
    const room = radius + spotMargin;
    const nearNet = court.netThickness / 2 + room;
    //  The flat floor ends the curve's radius in from each wall.
    const wallRoom = room + readCurveRadius(court);
    const along = Math.max(nearNet, court.length / 2 - wallRoom);
    //  The corner wall's face is |x| + |z| = L/2 + W/2 - cut, and a spot
    //  stands `wallRoom` in from it along its normal.
    const corner =
        court.length / 2 +
        court.width / 2 -
        court.cornerCut -
        wallRoom * Math.SQRT2;
    let z = Math.min(Math.abs(at.z), court.width / 2 - wallRoom);
    const x = Math.max(nearNet, Math.min(Math.abs(at.x), along, corner - z));
    z = Math.max(0, Math.min(z, corner - x));
    return { x: Math.sign(at.x) * x, z: Math.sign(at.z) * z };
}

/** The least distance between two cars' centres on one side. */
/** Metres between two cars' centres that keeps them `spotMargin` apart. */
function readCarSpacing(footprintRadius: number) {
    return 2 * (footprintRadius + spotMargin);
}

/** The server's spot and the held ball's, along x on orange's half, on
 *  `court`: at their sliders where the court holds them, and moved toward
 *  the net together where the floor is shorter, keeping the server's gap
 *  behind the ball as far as the net allows. The server always stands
 *  behind the ball, clear of it. */
function fitServe(tuning: Readonly<Tuning>, court: ArenaNumbers) {
    //  Each fit on orange's half, from a distance to the net.
    const fitAt = (x: number, radius: number) =>
        Math.abs(
            fitOnCourt(court, { x: -Math.max(x, Number.EPSILON), z: 0 }, radius)
                .x,
        );
    const { footprintRadius } = readCarStance(tuning);
    const carAt = (x: number) => fitAt(x, footprintRadius);
    const ballAt = (x: number) => fitAt(x, tuning.ballRadius);
    let server = carAt(Math.abs(tuning.serverX));
    const shift = Math.abs(tuning.serverX) - server;
    let ball = ballAt(Math.abs(tuning.serveBallX) - shift);
    const gap = footprintRadius + tuning.ballRadius + spotMargin;
    if (server - ball < gap) ball = ballAt(server - gap);
    if (server - ball < gap) server = carAt(ball + gap);
    return { server: -server, ball: -ball };
}

/** The spot of `side`'s car in `seat` before a serve: the server behind
 *  the held ball, its partner behind the server on the side away from the
 *  last point's landing, so its camera looks down the court past the ball,
 *  and the receivers back, each facing the net. The
 *  Arena sliders hold orange's spots, and blue's mirror them. Each stands
 *  inside `court`, the tuning's own by default. */
export function readSeatSpot(
    tuning: Readonly<Tuning>,
    {
        order,
        side,
        seat,
        lastPointZ,
        court = readArenaNumbers(tuning),
    }: {
        order: ServeOrder;
        side: Side;
        seat: number;
        lastPointZ: number;
        court?: ArenaNumbers;
    },
): SeatSpot {
    const yaw = side === Side.Orange ? facingBlueYaw : -facingBlueYaw;
    const { footprintRadius } = readCarStance(tuning);
    const carSpacing = readCarSpacing(footprintRadius);
    const fitted = (x: number, z: number) => {
        const spot = fitOnCourt(court, { x, z }, footprintRadius);
        return { x: mirror(spot.x, side), z: spot.z, yaw };
    };
    if (side === order.servingSide) {
        const server = fitServe(tuning, court).server;
        if (seat === readServerSeat(order, side))
            return { x: mirror(server, side), z: 0, yaw };
        const away = lastPointZ > 0 ? -1 : 1;
        //  Clear of the server as both stand fitted: across the court
        //  where they would meet.
        const partner = fitted(tuning.partnerX, away * tuning.partnerZ);
        const isOnServer =
            measureLength(partner.x - mirror(server, side), partner.z) <
            carSpacing;
        return isOnServer
            ? fitted(
                  tuning.partnerX,
                  away * Math.max(tuning.partnerZ, carSpacing),
              )
            : partner;
    }
    //  The receivers apart across the court.
    const across = Math.max(tuning.receiverZ, carSpacing / 2);
    return fitted(tuning.receiverX, seat === 0 ? across : -across);
}

/** Metres from the net to the middle of a half, as a share of the
 *  court's length: where the winners stand for their celebration. */
const celebrationShare = 0.25;
/** Metres between the two winners' footprints, and the radians each nose
 *  turns in toward the other: Rocket League's line-up, two cars close
 *  in a three-quarter view. */
const lineUpGap = 0.3;
const lineUpTurn = (30 * Math.PI) / 180;
/** Metres the car on the end camera's right stands nearer its own end,
 *  as Rocket League's line-up staggers its pair, so the near car stands
 *  larger without hiding the other car. */
const lineUpStagger = 1.2;

/** Where `side`'s car in `seat` stands for the winners' celebration: the
 *  pair close together across the middle of their half, facing their own
 *  end, where the celebration's camera stands, each nose turned in toward
 *  the other. The car in `nearSeat`, the best player's where there is
 *  one, stands on the camera's right a step nearer it, so it reads
 *  largest. */
export function readCelebrationSpot(
    tuning: Readonly<Tuning>,
    side: Side,
    seat: number,
    court: ArenaNumbers = readArenaNumbers(tuning),
    nearSeat: number | null = null,
): SeatSpot {
    const { footprintRadius } = readCarStance(tuning);
    const across = footprintRadius + lineUpGap / 2;
    //  The camera looks from the side's own end toward the net, so its
    //  right is +z for Orange, whose end is at -x, and -z for Blue. With
    //  no best player, the seat already on that side stands near.
    const right = side === Side.Orange ? 1 : -1;
    const isNear = seat === (nearSeat ?? (right === 1 ? 0 : 1));
    const z = isNear ? right * across : -right * across;
    const spot = fitOnCourt(
        court,
        {
            x: -court.length * celebrationShare - (isNear ? lineUpStagger : 0),
            z,
        },
        footprintRadius,
    );
    //  Turning in is toward -z for the car at +z, and a yaw's sense
    //  flips with the way the side faces.
    const turnIn =
        (side === Side.Orange ? -1 : 1) * Math.sign(spot.z) * lineUpTurn;
    return {
        x: mirror(spot.x, side),
        z: spot.z,
        yaw: (side === Side.Orange ? -facingBlueYaw : facingBlueYaw) + turnIn,
    };
}

/** The server and held ball fitted together on `side`'s half. */
export function readServeSetup(
    tuning: Readonly<Tuning>,
    side: Side,
    court: ArenaNumbers = readArenaNumbers(tuning),
) {
    const fit = fitServe(tuning, court);
    //  Clear of the floor and under the roof.
    const y = Math.min(
        Math.max(tuning.serveBallHeight, tuning.ballRadius),
        court.roofHeight - tuning.ballRadius - spotMargin,
    );
    return {
        server: {
            x: mirror(fit.server, side),
            z: 0,
            yaw: side === Side.Orange ? facingBlueYaw : -facingBlueYaw,
        },
        hold: { x: mirror(fit.ball, side), y, z: 0 },
    };
}

/** Where the ball waits for `side`'s serve, inside `court`. */
export function readServeSpot(
    tuning: Readonly<Tuning>,
    side: Side,
    court?: ArenaNumbers,
) {
    return readServeSetup(tuning, side, court).hold;
}
