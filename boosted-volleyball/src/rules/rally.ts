import {
    addOrSetTrait,
    ConnectionState,
    ConnectionTrait,
    createQuery,
    destroy,
    emitEvent,
    findController,
    FlightTrait,
    isPageLoaded,
    isPlayer,
    PlayerTrait,
    random,
    readControlled,
    readPendingControlled,
    readPlayerId,
    readEach,
    readEquippedProduct,
    readFlight,
    readGameSeconds,
    readSecondsSince,
    readTickRate,
    readTrait,
    removeTrait,
    setIgnoreInput,
    isInputIgnored,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { pointEffectSlot } from "../products";
import {
    findMatchRoom,
    MatchRoomTrait,
    MatchMode,
    isPrivateMatch,
    isOutOfPrivateContest,
    readPrivateMatch,
} from "../lobby/matchRoomRecord";
import { readArena } from "../arena/arena";
import { isInActiveCourt, spawnInCourt } from "../arena/courts";
import { readArenaNumbers } from "../arena/dimensions";
import {
    BallTrait,
    findBall,
    holdBall,
    launchBall,
    RallyPhase,
    RallyTrait,
    readBallHold,
} from "../ball/ball";
import { forgetHits, readTouchPlace } from "../ball/accepted";
import { readLiveHits } from "../ball/liveHits";
import { readPossession, readPossessionKey } from "../ball/set";
import { HitGrade } from "../ball/hitRule";
import { HitTier, measureStrength, readHitTier } from "../ball/hitTier";
import { CarTrait, resetCar, setCarFromRoom, takeWheel } from "../car/car";
import type { Tuning } from "../tuning/defaults";
import { isProductionMatch, readAppliedTuning } from "../tuning/tuning";
import { beginPracticeBallFeed } from "../practice/activityRoom";
import {
    findMatchEntity,
    findMatchWinner,
    longestPagesWaitSeconds,
    MatchEndedEvent,
    MatchPhase,
    MatchTrait,
    openServeOrder,
    passServe,
    PointScoredEvent,
    readCelebrationSpot,
    readCountdownSeconds,
    readMatchRules,
    readSeatSpot,
    readServerSeat,
    readServeSpot,
    RefereeTrait,
    TouchCountedEvent,
    type ServeOrder,
} from "./match";
import {
    ContactKind,
    countServe,
    judgeRally,
    noStall,
    PointReason,
    readContactKind,
    readContactSide,
    readRefereeRules,
    serveRally,
    type CountedTouch,
    type PointCall,
    type RefereeState,
    type Touch,
} from "./referee";
import {
    isHeldForEnd,
    isLineUpDue,
    isSeatingOpen,
    readEndSeconds,
    readPointSeconds,
} from "./celebration";
import { readIncoming } from "./deadBall";
import { PointEffectTrialTrait, readScoredPointEffectKey } from "./pointEffect";
import {
    clearStats,
    countStats,
    idleStatsCount,
    MatchStatsTrait,
    newMatchStats,
    readBestSeat,
    readPointCredit,
    readReturningSide,
    readStatsId,
    seatStats,
    StatsCountTrait,
} from "./stats";
import { spawnFiller } from "./fillers";
import { seatsPerSide, type RosterSeat } from "./roster";
import { readServeFlight, solveServeLob } from "./serve";
import { readOtherSide, Side, SideTrait } from "./sides";

//  The match on the room: the seats, the countdown, the serve and its
//  clock, the referee's tick, the point, the reset between points and the
//  result. Free practice runs with no match, and a match starts by
//  `startMatch`, which the dev panel's command and the lobby call.

/** The four seats, each side's two. */
const seats: readonly { side: Side; seat: number }[] = [
    { side: Side.Orange, seat: 0 },
    { side: Side.Orange, seat: 1 },
    { side: Side.Blue, seat: 0 },
    { side: Side.Blue, seat: 1 },
];

const seatedCars = createQuery(SideTrait, CarTrait);
const players = createQuery(PlayerTrait);

/** Spawns the match's record on the room's first tick. */
export function standMatch(step: AuthoritativeStep) {
    if (findMatchEntity(step.world)) return;
    spawnInCourt(step, { traits: [MatchTrait, RefereeTrait] });
}

/** Each seated car with its side and seat. */
export function readSeatedCars(world: World) {
    const found: {
        car: Entity;
        side: Side;
        seat: number;
        isFiller: boolean;
    }[] = [];
    readEach(world, seatedCars, ([place], car) => {
        if (isInActiveCourt(world, car)) found.push({ car, ...place });
    });
    return found;
}

/** The car in `side`'s `seat`, or undefined. */
function findSeatCar(world: World, side: Side, seat: number) {
    let found: Entity | undefined;
    readEach(world, seatedCars, ([place], car) => {
        if (
            place.side === side &&
            place.seat === seat &&
            isInActiveCourt(world, car)
        )
            found = car;
    });
    return found;
}

/** The credited player's slot at the point, including a player held for rejoin. */
function readScorerEffect(world: World, playerId: string): string | null {
    if (!playerId) return null;
    let equipped: string | null = null;
    readEach(world, players, (_traits, player) => {
        if (
            isPlayer(player) &&
            isInActiveCourt(world, player) &&
            readPlayerId(player) === playerId
        )
            equipped = readEquippedProduct(world, player, pointEffectSlot);
    });
    return equipped;
}

/** Whether `car`'s driver waits in the rejoin hold, so it cannot serve. */
function isDriverHeld(world: World, car: Entity): boolean {
    const driver = findController(world, car);
    return (
        driver !== null &&
        readTrait(driver, ConnectionTrait)?.state === ConnectionState.Held
    );
}

/** The car that serves for `side`: its server's seat's, or the side's
 *  other car where a side on short left that seat empty or its driver
 *  waits in the rejoin hold, or null. A side whose every driver waits
 *  serves with the server's car, which the serve clock's lob answers. */
function findServerCar(world: World, order: ServeOrder, side: Side) {
    const seat = readServerSeat(order, side);
    const cars = [
        findSeatCar(world, side, seat),
        findSeatCar(world, side, 1 - seat),
    ].filter((car) => car !== undefined);
    return cars.find((car) => !isDriverHeld(world, car)) ?? cars[0] ?? null;
}

/** Which of the four seats hold a car, by `seatIndex`: kept between
 *  ticks, since the match reads it every tick. */
const filled = [false, false, false, false];

/** A seat's place in `seats` and `filled`. */
function seatIndex(side: Side, seat: number) {
    return (side === Side.Orange ? 0 : 2) + seat;
}

/** The court the match stands on: the applied arena's, or the tuning's
 *  before the room builds it. */
function readCourt(world: World, tuning: Readonly<Tuning>) {
    return readArena(world) ?? readArenaNumbers(tuning);
}

/** The match's order of serve, from its record. */
function readOrder(record: {
    servingSide: Side;
    orangeServer: number;
    blueServer: number;
}): ServeOrder {
    return {
        servingSide: record.servingSide,
        orangeServer: record.orangeServer,
        blueServer: record.blueServer,
    };
}

/** What `startMatch` takes. */
export interface StartMatchOptions {
    /** The side that serves first: a coin toss where left out. */
    first?: Side;
    /** Each player's side and seat, as `readRoster` gives them: every
     *  player in turn, orange then blue by seat, where left out. A player
     *  the roster leaves out plays no part. */
    roster?: readonly RosterSeat<Entity>[];
    /** Whether an idle car takes each seat no player holds, at the start
     *  and after a player leaves: true where left out. False plays a
     *  side on short, its one car serving, and a side with no car left
     *  loses the match. */
    fillsEmptySeats?: boolean;
}

/** Starts a match on the court: every player's car seated, by `roster` or
 *  orange and blue in turn by seat, a filler in each seat left, the
 *  serving side picked by a coin toss or given as `first`, and the first
 *  countdown, whose count starts once every player's page shows the
 *  court. Answers false while a match is on, or before the room has
 *  stood the match's record and the ball. */
export function startMatch(
    step: AuthoritativeStep,
    { first, roster, fillsEmptySeats = true }: StartMatchOptions = {},
): boolean {
    const match = findMatchEntity(step.world);
    const ball = findBall(step.world);
    const record = match?.get(MatchTrait);
    if (!match || !ball || !record || record.phase !== MatchPhase.Off)
        return false;
    const tuning = readAppliedTuning(step.world);
    // oxlint-disable-next-line engine/tick-count -- one toss for the match's first serve
    const side = first ?? (random(step) < 0.5 ? Side.Orange : Side.Blue);
    const order = openServeOrder(side);
    setTrait(step, match, MatchTrait, {
        ...order,
        phase: MatchPhase.Countdown,
        phaseAtSeconds: readGameSeconds(step),
        isWaitingForPages: true,
        orange: 0,
        blue: 0,
        winner: null,
        fillsEmptySeats,
        isForfeit: false,
        pointSide: null,
        pointReason: null,
        pointX: 0,
        pointZ: 0,
        pointY: 0,
        pointSpeed: 0,
        pointScorerPlayerId: "",
        pointScorerName: "",
        pointEffectKey: "",
    });
    setTrait(step, ball, BallTrait, { returnsToHold: false });
    clearStats(step, match);
    if (roster) seatRoster(step, roster);
    else seatCars(step);
    fillSeats(step, order, tuning);
    placeForServe(step);
    startFirstCount(step, match);
    return true;
}

/** Starts the first serve's count, once: when the page of every player
 *  with a seat shows the court, so the last of them sees it from its 3,
 *  or `longestPagesWaitSeconds` into the match without a page that still
 *  does not, whenever its player joined the room. */
function startFirstCount(step: AuthoritativeStep, match: Entity) {
    const record = match.get(MatchTrait);
    if (!record?.isWaitingForPages) return;
    const seated: PlayerEntity[] = [];
    for (const { car } of readSeatedCars(step.world)) {
        const driver = findController(step.world, car);
        if (driver && isPlayer(driver)) seated.push(driver);
    }
    if (
        readSecondsSince(step, record.phaseAtSeconds) <
            longestPagesWaitSeconds &&
        !seated.every((driver) => isPageLoaded(step, driver))
    )
        return;
    setTrait(step, match, MatchTrait, {
        isWaitingForPages: false,
        phaseAtSeconds: readGameSeconds(step),
    });
}

/** Seats each player's car where `roster` places the player. */
function seatRoster(
    step: AuthoritativeStep,
    roster: readonly RosterSeat<Entity>[],
) {
    for (const { player, side, seat } of roster) {
        //  A bot added this step drives a car its join staged.
        const car = readPendingControlled(step, player).find((each) =>
            each.has(CarTrait),
        );
        if (car)
            addOrSetTrait(step, car, SideTrait, {
                side,
                seat,
                isFiller: false,
            });
    }
}

/** Seats every player's car, in seat order, orange then blue. */
function seatCars(step: AuthoritativeStep) {
    const drivers: { seat: number; car: Entity }[] = [];
    readEach(step.world, players, ([player], entity) => {
        if (!isInActiveCourt(step.world, entity)) return;
        const [car] = readControlled(step.world, entity, CarTrait);
        if (car) drivers.push({ seat: player.seat, car });
    });
    drivers.sort((a, b) => a.seat - b.seat);
    const placed = drivers.slice(0, seats.length);
    placed.forEach(({ car }, index) => {
        const side = index % 2 === 0 ? Side.Orange : Side.Blue;
        addOrSetTrait(step, car, SideTrait, {
            side,
            seat: Math.floor(index / 2),
            isFiller: false,
        });
    });
}

/** Spawns a filler in each empty seat, on its spot: a seat a player
 *  never filled, or one a leaving player's car left. */
function fillSeats(
    step: AuthoritativeStep,
    order: ServeOrder,
    tuning: Readonly<Tuning>,
    lastPointZ = 0,
) {
    if (findMatchEntity(step.world)?.get(MatchTrait)?.fillsEmptySeats === false)
        return;
    filled.fill(false);
    readEach(step.world, seatedCars, ([place], car) => {
        if (isInActiveCourt(step.world, car))
            filled[seatIndex(place.side, place.seat)] = true;
    });
    if (filled.every(Boolean)) return;
    const court = readCourt(step.world, tuning);
    for (const { side, seat } of seats) {
        if (filled[seatIndex(side, seat)]) continue;
        const spot = readSeatSpot(tuning, {
            order,
            side,
            seat,
            lastPointZ,
            court,
        });
        const car = spawnFiller(step, { side, seat, spot });
        addOrSetTrait(step, car, SideTrait, { side, seat, isFiller: true });
    }
}

/** Seats each player whose car has no seat, such as one who joined
 *  during the match, in an idle car's seat by `seatOnFiller`, in place of
 *  the car the cars plugin gave the player. A room
 *  system does it rather than the join, whose step reaches only the
 *  joining player. */
function seatJoiners(step: AuthoritativeStep) {
    readEach(step.world, players, (_traits, player) => {
        seatOnFiller(step, player);
    });
}

/** Whether the active court's match seats a player who arrives now, a
 *  joiner or a return: from its countdown to its result, and in a private
 *  match only before the serve. */
export function isSeatingArrivals(world: World): boolean {
    const record = findMatchEntity(world)?.get(MatchTrait);
    const ball = findBall(world);
    return (
        !!record &&
        !!ball &&
        record.phase !== MatchPhase.Off &&
        isSeatingOpen(record) &&
        (!isPrivateMatch(world) || isBeforeServe(record, ball))
    );
}

/** Puts `player`'s unseated car in the seat of a car of `leaving`, whose
 *  driver goes home as this step ends: a return over the court's bots
 *  takes the seat of the bot it sends home, so no refill makes a car for
 *  that seat. Only while the match seats arrivals. Answers the car whose
 *  seat it took, where the player's car then stands, or null. */
export function seatInLeavingSeat(
    step: AuthoritativeStep,
    player: Entity,
    leaving: readonly Entity[],
): Entity | null {
    if (
        !isSeatingArrivals(step.world) ||
        isOutOfPrivateContest(step.world, player)
    )
        return null;
    const [car] = readControlled(step.world, player, CarTrait);
    if (!car || car.has(SideTrait)) return null;
    for (const from of leaving) {
        const place = from.get(SideTrait);
        if (!place) continue;
        const { side, seat } = place;
        removeTrait(step, from, SideTrait);
        addOrSetTrait(step, car, SideTrait, { side, seat, isFiller: false });
        return from;
    }
    return null;
}

/** The side `player` already played on in the active court's match, as
 *  `readReturningSide` gives it, or null for a newcomer. */
export function findReturningSide(world: World, player: Entity): Side | null {
    const stats = findMatchEntity(world)?.get(MatchStatsTrait);
    if (!stats || !isPlayer(player)) return null;
    return readReturningSide(
        {
            stats,
            privateSides: isPrivateMatch(world)
                ? readPrivateMatch(world)?.sideByPlayerId
                : undefined,
        },
        readPlayerId(player),
    );
}

/** Puts `player`, whose car has no seat, in an idle car's seat, in place
 *  of the player's own car: on the side they already played on, else on
 *  the active court's side with fewer players. Answers whether it did:
 *  false where the player's car is seated, the player sits out a private
 *  contest, no filler waits, or a seat of their own side has yet to get
 *  its filler. */
export function seatOnFiller(step: AuthoritativeStep, player: Entity): boolean {
    if (
        !isInActiveCourt(step.world, player) ||
        isOutOfPrivateContest(step.world, player)
    )
        return false;
    const cars = readControlled(step.world, player, CarTrait);
    if (cars.length === 0 || cars.some((car) => car.has(SideTrait)))
        return false;
    const seated = readSeatedCars(step.world);
    const countPlayers = (side: Side) =>
        seated.filter((each) => each.side === side && !each.isFiller).length;
    const fillers = seated.filter((each) => each.isFiller);
    const fewer =
        countPlayers(Side.Blue) < countPlayers(Side.Orange)
            ? Side.Blue
            : Side.Orange;
    const own = findReturningSide(step.world, player);
    const ownFiller = fillers.find((each) => each.side === own);
    //  A bot that left for the player has an empty seat until the refill.
    if (
        own &&
        !ownFiller &&
        seated.filter((each) => each.side === own).length < seatsPerSide
    )
        return false;
    const filler =
        ownFiller ?? fillers.find((each) => each.side === fewer) ?? fillers[0];
    if (!filler) return false;
    for (const car of cars) destroy(step, car);
    setTrait(step, filler.car, SideTrait, { isFiller: false });
    takeWheel(step, player, filler.car);
    return true;
}

/** Every car on its spot at rest and the ball held at the serving side's
 *  serve spot, for the countdown. */
function placeForServe(step: AuthoritativeStep) {
    const match = findMatchEntity(step.world);
    const ball = findBall(step.world);
    const record = match?.get(MatchTrait);
    if (!match || !ball || !record) return;
    const tuning = readAppliedTuning(step.world);
    const order = readOrder(record);
    const now = readGameSeconds(step);
    const court = readCourt(step.world, tuning);
    fillSeats(step, order, tuning, record.pointZ);
    for (const { car, side, seat } of readSeatedCars(step.world))
        resetCar(
            step,
            car,
            readSeatSpot(tuning, {
                order,
                side,
                seat,
                lastPointZ: record.pointZ,
                court,
            }),
        );
    const side = order.servingSide;
    holdBall(step, readServeSpot(tuning, side, court));
    setTrait(step, ball, RallyTrait, {
        phase: RallyPhase.Dead,
        phaseAtSeconds: now,
        server: findServerCar(step.world, order, side),
        touches: 0,
        touchSide: null,
        lastToucher: null,
        crossings: 0,
        sideClockAtSeconds: now,
    });
    //  The touch pips and marks start clear for the countdown.
    setTrait(step, match, RefereeTrait, {
        ...serveRally({ server: null, side, nowSeconds: now }),
        touches: 0,
        countSide: null,
        isServe: false,
        countedLaunch: -1,
    });
    setTrait(step, match, MatchTrait, {
        phase: MatchPhase.Countdown,
        phaseAtSeconds: now,
    });
}

/** Sets the court for the winners' celebration: the winning pair side by
 *  side on their mark facing their own end, the losing cars back on their
 *  half, and the ball held over the losers' serve spot, out of play.
 *  ponytail: the celebration starts without a replay. Client-side replay
 *  of the last few seconds would let it show the winning point first. */
function placeCelebration(step: AuthoritativeStep, winner: Side) {
    const ball = findBall(step.world);
    const tuning = readAppliedTuning(step.world);
    const court = readCourt(step.world, tuning);
    const loser = readOtherSide(winner);
    const order = openServeOrder(winner);
    const nearSeat = readBestSeat(step.world, winner);
    for (const { car, side, seat } of readSeatedCars(step.world))
        resetCar(
            step,
            car,
            side === winner
                ? readCelebrationSpot(tuning, side, seat, court, nearSeat)
                : readSeatSpot(tuning, {
                      order,
                      side,
                      seat,
                      lastPointZ: 0,
                      court,
                  }),
        );
    if (ball) {
        holdBall(step, readServeSpot(tuning, loser, court));
        setTrait(step, ball, RallyTrait, {
            phase: RallyPhase.Dead,
            phaseAtSeconds: readGameSeconds(step),
        });
    }
    holdForEnd(step);
}

/** Put the winners on their marks at the cut and hold every player. */
function stepEnd(step: AuthoritativeStep, match: Entity) {
    const record = match.get(MatchTrait);
    if (record?.winner && isLineUpDue(record)) {
        placeCelebration(step, record.winner);
        setTrait(step, match, MatchTrait, {
            lineUpAtSeconds: readGameSeconds(step),
        });
    } else holdForEnd(step);
}

/** Holds the input of every player and losing bot while the match is over,
 *  writing only what changes. */
function holdForEnd(step: AuthoritativeStep) {
    readEach(step.world, players, (_, player) => {
        if (!isInActiveCourt(step.world, player)) return;
        const isHeld = isHeldForEnd(step.world, player);
        if (isInputIgnored(player) !== isHeld)
            setIgnoreInput(step, player, isHeld);
    });
}

/** Ends the match: the idle cars go, the others leave their seats, and the
 *  court goes back to free practice with the ball on its hold. Only the
 *  results room closes a finished queue contest, after its arrivals leave. */
export function endMatch(
    step: AuthoritativeStep,
    { closeQueueResults = false } = {},
) {
    const match = findMatchEntity(step.world);
    const record = match?.get(MatchTrait);
    if (!match || !record || record.phase === MatchPhase.Off) return false;
    if (record.winner && !closeQueueResults) {
        const room = findMatchRoom(step.world)?.get(MatchRoomTrait);
        if (room && !room.isInPlace) return false;
    }
    //  The match's end held the players: a rematch and free play free them.
    if (record.phase === MatchPhase.Over)
        readEach(step.world, players, (_, player) => {
            if (isInputIgnored(player) && isInActiveCourt(step.world, player))
                setIgnoreInput(step, player, false);
        });
    for (const { car, isFiller } of readSeatedCars(step.world))
        if (isFiller && !findController(step.world, car)) destroy(step, car);
        else removeTrait(step, car, SideTrait);
    const ball = findBall(step.world);
    const tuning = readAppliedTuning(step.world);
    if (ball) {
        holdBall(step, readBallHold(tuning));
        setTrait(step, ball, BallTrait, { returnsToHold: true });
        setTrait(step, ball, RallyTrait, {
            phase: RallyPhase.Free,
            phaseAtSeconds: readGameSeconds(step),
            server: null,
            touches: 0,
            touchSide: null,
            lastToucher: null,
            crossings: 0,
        });
    }
    setTrait(step, match, MatchTrait, {
        phase: MatchPhase.Off,
        phaseAtSeconds: readGameSeconds(step),
    });
    // A standalone trial or the lobby's Casual match hands back a new
    // practice rep. Private matches and lessons own their exit transitions.
    if (!isProductionMatch(step.world)) beginPracticeBallFeed(step);
    if (record.winner)
        emitEvent(
            step,
            MatchEndedEvent,
            { winner: record.winner, orange: record.orange, blue: record.blue },
            { entity: match },
        );
    return true;
}

/** Steps the match between rallies: the countdown into the serve, the
 *  point's flash into the next countdown or the result, the result into
 *  free practice, and an idle car in any seat a leaving player emptied,
 *  at once before the serve is struck and otherwise at the next point. */
export function stepMatch(step: AuthoritativeStep) {
    const match = findMatchEntity(step.world);
    const record = match?.get(MatchTrait);
    const ball = findBall(step.world);
    if (!match || !record || !ball || record.phase === MatchPhase.Off) return;
    const tuning = readAppliedTuning(step.world);
    if (forfeitEmptySide(step, { match, record, ball, tuning })) return;
    //  The result is final from the winning point: a player who joins
    //  then waits for the next match, and the scoreboard keeps its rows.
    if (isSeatingOpen(record)) {
        if (isSeatingArrivals(step.world)) seatJoiners(step);
        for (const { car, side } of readSeatedCars(step.world))
            seatStats(step, match, car, side);
    }
    //  A seat left mid-point stays empty until the point ends, when
    //  `placeForServe` fills it, so the point is played out as it began.
    if (isBeforeServe(record, ball))
        fillSeats(step, readOrder(record), tuning, record.pointZ);
    keepServer(step, { record, ball });
    const since = readSecondsSince(step, record.phaseAtSeconds);
    const now = readGameSeconds(step);
    switch (record.phase) {
        case MatchPhase.Countdown:
            if (record.isWaitingForPages) {
                startFirstCount(step, match);
                return;
            }
            if (since < readCountdownSeconds(record, tuning)) return;
            setTrait(step, ball, RallyTrait, {
                phase: RallyPhase.Serving,
                phaseAtSeconds: now,
            });
            setTrait(step, match, MatchTrait, {
                phase: MatchPhase.Playing,
                phaseAtSeconds: now,
            });
            return;
        case MatchPhase.Point:
            if (since < readPointSeconds(record.winner, tuning)) return;
            if (record.winner) {
                setTrait(step, match, MatchTrait, {
                    phase: MatchPhase.Over,
                    phaseAtSeconds: now,
                    lineUpAtSeconds: null,
                });
                stepEnd(step, match);
            } else placeForServe(step);
            return;
        case MatchPhase.Over:
            if (since >= readEndSeconds(tuning)) {
                //  The match room keeps queue results open until its arrivals leave.
                const room = findMatchRoom(step.world)?.get(MatchRoomTrait);
                if (
                    !room ||
                    (room.isInPlace && room.mode !== MatchMode.Private)
                )
                    endMatch(step);
            } else stepEnd(step, match);
            return;
        case MatchPhase.Playing:
            return;
    }
}

/** Ends a match that plays on short once a side has no car left: the
 *  other side wins by forfeit, with the score as it stood, and the result
 *  shows. Where both sides lost their last car at once, the match ends
 *  with no winner. Answers whether it ended the match. */
function forfeitEmptySide(
    step: AuthoritativeStep,
    {
        match,
        record,
        ball,
        tuning,
    }: {
        match: Entity;
        record: TraitRecord<typeof MatchTrait>;
        ball: Entity;
        tuning: Readonly<Tuning>;
    },
): boolean {
    if (record.fillsEmptySeats || record.winner) return false;
    const seated = readSeatedCars(step.world);
    const empties = [Side.Orange, Side.Blue].filter(
        (side) => !seated.some((each) => each.side === side),
    );
    const [empty] = empties;
    if (empty === undefined) return false;
    if (empties.length === 2) return endMatch(step);
    const now = readGameSeconds(step);
    holdBall(step, readServeSpot(tuning, empty, readCourt(step.world, tuning)));
    setTrait(step, ball, RallyTrait, {
        phase: RallyPhase.Dead,
        phaseAtSeconds: now,
    });
    setTrait(step, match, MatchTrait, {
        phase: MatchPhase.Over,
        phaseAtSeconds: now,
        winner: readOtherSide(empty),
        isForfeit: true,
        lineUpAtSeconds: null,
    });
    stepEnd(step, match);
    return true;
}

/** Gives the serve to whichever car now holds the server's seat, before
 *  the serve is struck: a leaving player's seat goes to an idle car, and
 *  a joining player takes an idle car over. */
function keepServer(
    step: AuthoritativeStep,
    { record, ball }: { record: TraitRecord<typeof MatchTrait>; ball: Entity },
) {
    const rally = ball.get(RallyTrait);
    if (!rally || !isBeforeServe(record, ball)) return;
    const side = record.servingSide;
    const server = findServerCar(step.world, readOrder(record), side);
    if (rally.server !== server) setTrait(step, ball, RallyTrait, { server });
}

/** Whether the point has yet to start: the countdown, or the ball held
 *  for a serve not yet struck. */
export function isBeforeServe(
    record: TraitRecord<typeof MatchTrait>,
    ball: Entity,
): boolean {
    return (
        record.phase === MatchPhase.Countdown ||
        (record.phase === MatchPhase.Playing &&
            ball.get(RallyTrait)?.phase === RallyPhase.Serving)
    );
}

/** The referee's record as the pure referee reads it. */
function readState(
    record: TraitRecord<typeof RefereeTrait>,
): RefereeState<Entity> {
    return {
        touches: record.touches,
        countSide: record.countSide,
        toucher: record.toucher,
        contactCar: record.contactCar,
        contactAtSeconds: record.contactAtSeconds,
        isServe: record.isServe,
        lastTouchSide: record.lastTouchSide,
        ballSide: record.ballSide,
        sideClockAtSeconds: record.sideClockAtSeconds,
        stallAtSeconds: record.stallAtSeconds,
        crossings: record.crossings,
    };
}

/** The touch the hit accepted on `ball` this tick, counted once for its
 *  launch: a launch already counted, such as a late command the room
 *  answered with a launch it had made, is no touch. */
function readTickTouch(
    step: AuthoritativeStep,
    ball: Entity,
    {
        countedLaunch,
        lastTouchSide,
    }: Pick<
        TraitRecord<typeof RefereeTrait>,
        "countedLaunch" | "lastTouchSide"
    >,
): { touch: Touch<Entity>; launch: number; hit: TickHit } | null {
    let found: Entity | null = null;
    let hit: TickHit = { grade: HitGrade.Touch, strength: 0 };
    for (const record of readLiveHits(step, ball))
        if (record.car) {
            found = record.car;
            hit = { grade: record.grade, strength: measureStrength(record) };
        }
    const launched = readTrait(ball, FlightTrait);
    if (!found || !launched || launched.launches === countedLaunch) return null;
    const side = found.get(SideTrait)?.side;
    if (!side) return null;
    //  The hit refuses a contact of no kind, so one here was never
    //  counted.
    const kind = readContactKind(
        side,
        readTouchX(ball, launched.launches) ?? launched.position.x,
        lastTouchSide,
    );
    if (kind === ContactKind.None) return null;
    const isBlock = kind === ContactKind.Block;
    return {
        touch: { car: found, side, isBlock },
        launch: launched.launches,
        hit,
    };
}

/** Where along the court the touch that made `ball`'s launch `launch`
 *  stood, as the referee judges it: the hit's own place, since the launch
 *  may start past it, or the launch's start; null with no flight. */
export function readTouchX(ball: Entity, launch: number): number | null {
    return (
        readTouchPlace(ball, launch) ??
        readTrait(ball, FlightTrait)?.position.x ??
        null
    );
}

/** What the scoreboard reads of the hit a touch came from. */
interface TickHit {
    grade: HitGrade;
    strength: number;
}

/** The calls a touch itself makes, so the scoreboard counts it for
 *  nothing. */
const touchFaults: ReadonlySet<PointReason> = new Set([
    PointReason.TooManyTouches,
    PointReason.DoubleTouch,
    PointReason.ServeTouched,
]);

/** Counts `ticked`'s touch on the scoreboard. */
function countTouch(
    step: AuthoritativeStep,
    match: Entity,
    {
        touch,
        hit,
        isFault = false,
    }: { touch: Touch<Entity>; hit: TickHit; isFault?: boolean },
) {
    //  An idle car's touch counts for no row, but still receives a serve.
    countStats(step, match, {
        kind: "touch",
        id: readStatsId(step.world, touch.car) ?? "",
        side: touch.side,
        isBlock: touch.isBlock,
        isSet: hit.grade === HitGrade.Set,
        isHeavy:
            readHitTier(hit.strength, readAppliedTuning(step.world)) ===
            HitTier.Heavy,
        isFault,
    });
}

/** The point's place and the speed the ball came down at, read into these
 *  in the step. */
const pointAt = new Vector3();
const pointIncoming = new Vector3();

/** The referee's tick, while a match plays: the serve, by a hit or by the
 *  room's lob when the serve clock runs out, then each tick of the rally
 *  judged, and the point it calls awarded. */
export function referee(step: AuthoritativeStep) {
    const match = findMatchEntity(step.world);
    const record = match?.get(MatchTrait);
    const kept = match?.get(RefereeTrait);
    const ball = findBall(step.world);
    const rally = ball?.get(RallyTrait);
    if (!match || !record || !kept || !ball || !rally) return;
    if (record.phase !== MatchPhase.Playing) return;
    const tuning = readAppliedTuning(step.world);
    const now = readGameSeconds(step);
    const ticked = readTickTouch(step, ball, kept);
    if (rally.phase === RallyPhase.Serving) {
        //  Only the server's own hit releases the held serve. Its set
        //  lifts the ball for that hit, so it counts no touch and leaves
        //  the serve's clock running.
        if (
            ticked &&
            ticked.touch.car === rally.server &&
            ticked.hit.grade !== HitGrade.Set
        ) {
            countStats(step, match, {
                kind: "serve",
                id: readStatsId(step.world, ticked.touch.car) ?? "",
                side: ticked.touch.side,
            });
            countTouch(step, match, ticked);
            openRally(step, {
                match,
                ball,
                state: serveRally({
                    server: ticked.touch.car,
                    side: ticked.touch.side,
                    nowSeconds: now,
                }),
                launch: ticked.launch,
            });
            return;
        }
        //  A set the server let fall is held again where the serve waits,
        //  on the clock it started, so no dead ball lies on the sand.
        const flown = readFlight(step, ball);
        if (flown && !flown.isHeld && flown.landedAtSeconds !== null)
            holdBall(
                step,
                readServeSpot(
                    tuning,
                    record.servingSide,
                    readCourt(step.world, tuning),
                ),
            );
        if (
            readSecondsSince(step, rally.phaseAtSeconds) >=
            tuning.serveClockSeconds
        )
            serveFromRoom(step, { match, ball, side: record.servingSide });
        return;
    }
    if (rally.phase !== RallyPhase.Rally) return;
    //  The referee crosses the ball to the contact's half before the touch
    //  and to where it ends after it. The scoreboard reads each crossing
    //  in that order, for the smash waiting on one.
    const isCrossedFirst =
        ticked !== null && readContactSide(ticked.touch) !== kept.ballSide;
    if (isCrossedFirst) countStats(step, match, { kind: "cross" });
    //  The ball as of the end of the interval this tick's Input resolved:
    //  a contact in the interval the ball lands in resolves on the next
    //  tick's Input, so a landing is judged a tick after its own, when a
    //  save before the floor has had its chance. A launch this tick starts
    //  the reading at the launch.
    const judgedAt = Math.max(
        now - step.deltaSeconds,
        readTrait(ball, FlightTrait)?.atSeconds ?? now,
    );
    const flown = readFlight(step.world, ball, { atSeconds: judgedAt });
    if (!flown) return;
    const landedAt = flown.landedAtSeconds;
    const { state, call, counted } = judgeRally(
        readState(kept),
        {
            nowSeconds: judgedAt,
            touch: ticked?.touch ?? null,
            ball: {
                x: flown.position.x,
                y: flown.position.y,
                z: flown.position.z,
                speed: flown.velocity.length(),
                isLanded: landedAt !== null && landedAt <= judgedAt,
            },
        },
        readRefereeRules(tuning, readArena(step.world) ?? tuning),
    );
    writeState(step, {
        match,
        ball,
        state,
        launch: ticked?.launch ?? kept.countedLaunch,
    });
    if (ticked && counted)
        emitTouchCounted(step, match, {
            touch: ticked.touch,
            counted,
            atSeconds: judgedAt,
        });
    //  The touch counts once judged: a touch the referee faults counts
    //  nothing.
    if (ticked)
        countTouch(step, match, {
            ...ticked,
            isFault:
                call !== null &&
                call.loser === ticked.touch.side &&
                touchFaults.has(call.reason),
        });
    if (state.crossings > kept.crossings + (isCrossedFirst ? 1 : 0))
        countStats(step, match, { kind: "cross" });
    if (call) {
        //  Copied before the incoming read, which reads the flight again.
        pointAt.copy(flown.position);
        awardPoint(step, {
            match,
            ball,
            call,
            at: pointAt,
            speed: (landedAt !== null && landedAt <= judgedAt
                ? readIncoming(step.world, ball, {
                      landedAtSeconds: landedAt,
                      tickSeconds: step.deltaSeconds,
                      into: pointIncoming,
                  })
                : flown.velocity
            ).length(),
        });
    }
}

/** Writes the referee's record, and the rally fields the bots and the
 *  touch pips read. */
function writeState(
    step: AuthoritativeStep,
    {
        match,
        ball,
        state,
        launch,
    }: {
        match: Entity;
        ball: Entity;
        state: RefereeState<Entity>;
        launch: number;
    },
) {
    setTrait(step, match, RefereeTrait, { ...state, countedLaunch: launch });
    setTrait(step, ball, RallyTrait, {
        touches: state.touches,
        crossings: state.crossings,
        sideClockAtSeconds: state.sideClockAtSeconds,
    });
}

/** The touch the referee counted, as the event the pages cue by. */
function emitTouchCounted(
    step: AuthoritativeStep,
    match: Entity,
    {
        touch,
        counted,
        atSeconds,
    }: {
        touch: Pick<Touch<Entity | null>, "car" | "side">;
        counted: CountedTouch;
        atSeconds: number;
    },
) {
    emitEvent(
        step,
        TouchCountedEvent,
        { car: touch.car, side: touch.side, ...counted, atSeconds },
        { entity: match },
    );
}

/** The serve is in play: the rally begins with the serving side's first
 *  touch, counted as the serve's. */
function openRally(
    step: AuthoritativeStep,
    options: {
        match: Entity;
        ball: Entity;
        state: RefereeState<Entity>;
        launch: number;
    },
) {
    writeState(step, options);
    const tuning = readAppliedTuning(step.world);
    const { state } = options;
    emitTouchCounted(step, options.match, {
        touch: { car: state.toucher, side: state.countSide ?? state.ballSide },
        counted: countServe(
            readRefereeRules(tuning, readArena(step.world) ?? tuning),
        ),
        atSeconds: state.contactAtSeconds,
    });
    const now = readGameSeconds(step);
    const rally = options.ball.get(RallyTrait);
    //  A set on the serve spent the serving side's set in the serve's
    //  possession, which goes on until the serve crosses.
    const isServeSetSpent =
        rally !== undefined &&
        rally.setSide !== null &&
        rally.setPossession === readPossession(options.ball);
    setTrait(step, options.ball, RallyTrait, {
        phase: RallyPhase.Rally,
        phaseAtSeconds: now,
        ...(isServeSetSpent && {
            setPossession:
                readPossessionKey(
                    { phase: RallyPhase.Rally, phaseAtSeconds: now },
                    readTickRate(options.ball),
                ) ?? "",
        }),
    });
}

/** The room's own serve when the serve clock runs out: the lob solved to
 *  clear the net wall and land past it, counted as the server's touch. The
 *  server's re-touch gap starts with it, so a hit the server's page sent
 *  against the held ball before it heard of the lob is refused, never a
 *  second launch. */
function serveFromRoom(
    step: AuthoritativeStep,
    { match, ball, side }: { match: Entity; ball: Entity; side: Side },
) {
    const tuning = readAppliedTuning(step.world);
    const from = readFlight(step, ball)?.position.clone();
    if (!from) return;
    const flight = readServeFlight(
        tuning,
        readCourt(step.world, tuning),
        step.deltaSeconds,
    );
    const { velocity } = solveServeLob(
        from,
        readOtherSide(side),
        tuning,
        flight,
    );
    launchBall(step, { position: from, velocity });
    //  The room's lob is no one's serve, so it makes no ace.
    countStats(step, match, { kind: "serve", id: "", side });
    const now = readGameSeconds(step);
    const server = ball.get(RallyTrait)?.server ?? null;
    if (server?.isAlive()) {
        //  The lob is the server's touch, as the referee counts it, so a
        //  point it wins is the server's.
        countStats(step, match, {
            kind: "touch",
            id: readStatsId(step.world, server) ?? "",
            side,
            isBlock: false,
            isSet: false,
            isHeavy: false,
            isFault: false,
        });
        setCarFromRoom(step, server, {
            touchReadyAtSeconds: now + tuning.retouchGapSeconds,
        });
        setTrait(step, ball, RallyTrait, {
            lastToucher: server,
            touchSide: side,
        });
    }
    openRally(step, {
        match,
        ball,
        state: serveRally({ server, side, nowSeconds: now }),
        launch: readTrait(ball, FlightTrait)?.launches ?? -1,
    });
}

/** Awards the point `call` names: the score, the serve order, the rally
 *  dead with the ball left to fly or hop on, the point's mark and credit,
 *  the flash, and the match's winner once it has one. */
function awardPoint(
    step: AuthoritativeStep,
    {
        match,
        ball,
        call,
        at,
        speed,
    }: {
        match: Entity;
        ball: Entity;
        call: PointCall;
        at: { x: number; y: number; z: number };
        speed: number;
    },
) {
    const record = match.get(MatchTrait);
    if (!record) return;
    const tuning = readAppliedTuning(step.world);
    const winner = readOtherSide(call.loser);
    const score = {
        orange: record.orange + (winner === Side.Orange ? 1 : 0),
        blue: record.blue + (winner === Side.Blue ? 1 : 0),
    };
    const now = readGameSeconds(step);
    //  The ball stays a physical ball, dead: `bounceDeadBall` hops it off
    //  the sand until it rests, and nothing can hit it before the serve.
    forgetHits(step, ball);
    setTrait(step, ball, RallyTrait, {
        phase: RallyPhase.Dead,
        phaseAtSeconds: now,
    });
    //  Taken before the stats clear the count.
    const { playerId: scorerPlayerId, name: scorerName } = readPointCredit({
        stats: match.get(MatchStatsTrait) ?? newMatchStats(),
        count: match.get(StatsCountTrait) ?? idleStatsCount,
        side: winner,
    });
    const effectKey = readScoredPointEffectKey({
        trial: match.get(PointEffectTrialTrait)?.productKey ?? null,
        equipped: readScorerEffect(step.world, scorerPlayerId),
        isProduction: isProductionMatch(step.world),
    });
    setTrait(step, match, RefereeTrait, { stallAtSeconds: noStall });
    setTrait(step, match, MatchTrait, {
        ...score,
        ...passServe(readOrder(record), winner),
        phase: MatchPhase.Point,
        phaseAtSeconds: now,
        winner: findMatchWinner(score, readMatchRules(tuning)),
        pointSide: winner,
        pointReason: call.reason,
        pointX: at.x,
        pointZ: at.z,
        pointY: at.y,
        pointSpeed: speed,
        pointScorerPlayerId: scorerPlayerId,
        pointScorerName: scorerName,
        pointEffectKey: effectKey,
    });
    countStats(step, match, {
        kind: "point",
        side: winner,
        reason: call.reason,
    });
    emitEvent(
        step,
        PointScoredEvent,
        {
            side: winner,
            reason: call.reason,
            x: at.x,
            z: at.z,
            y: at.y,
            speed,
            scorerPlayerId,
            effectKey,
        },
        { entity: match },
    );
}
