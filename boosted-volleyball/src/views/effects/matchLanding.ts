import { readDrawnViewSeconds } from "@spawnite/engine";
import {
    createQuery,
    FlightTrait,
    isPlayer,
    PlayerTrait,
    readEach,
    readEquippedProduct,
    readFlight,
    readGameSeconds,
    readTickRate,
    readTrait,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { isInActiveCourt } from "../../arena/courts";
import { drawReach, findBall, RallyPhase, RallyTrait } from "../../ball/ball";
import { CarTrait, readLocalCar } from "../../car/car";
import { readPrivateLeave } from "../../lobby/privateLeave";
import { MatchPhase } from "../../rules/match";
import { readMatch } from "../../rules/matchState";
import { PointReason } from "../../rules/referee";
import { pointEffectSlot } from "../../products";
import { isProductionMatch } from "../../tuning/tuning";
import type { LessonLanding } from "./freePlayPoint";
import { readDrawnBallSeconds } from "./pointBall";
import { PointEffectName, readPointEffectName } from "./pointEffectDefinitions";

//  A match's ball on the frame the page draws it down. The page draws the
//  ball ahead of the room, near its own car, and the room scores a landing
//  a tick after it, so its point reaches the page several frames after
//  the ball lies on the sand. The fan plays from that frame where no other
//  car could still touch the ball in the part of its flight the room has
//  not shown, and the room's point confirms it or ends it. The engine's
//  drawn clock runs on past another car that is farther than the
//  player's own, or that turns or dives after its last pose, so a save
//  there is the room's ordinary word, never a point the page took back.

/** A match ball's landing, as `findLessonLanding` gives a lesson's. */
export type MatchLanding = LessonLanding;

/** The rallying ball once the page draws it down on the sand, or null
 *  while it flies, before the rally or after its point. */
export function findMatchLanding(world: World): MatchLanding | null {
    if (readMatch(world)?.phase !== MatchPhase.Playing) return null;
    const ball = findBall(world);
    if (!ball || readTrait(ball, RallyTrait)?.phase !== RallyPhase.Rally)
        return null;
    const launchedAtSeconds = readTrait(ball, FlightTrait)?.atSeconds;
    if (launchedAtSeconds === undefined) return null;
    const flight = readFlight(world, ball, {
        atSeconds: readDrawnBallSeconds(world, ball),
    });
    if (!flight || flight.isHeld || flight.landedAtSeconds === null)
        return null;
    //  Read before the contest's reads, which write the flight in place.
    const atSeconds = flight.landedAtSeconds;
    if (isLandingContested(world, ball, atSeconds)) return null;
    return { ball, launchedAtSeconds, atSeconds };
}

const cars = createQuery(CarTrait, TransformTrait);
//  Each other car's x, y, z and speed in turn, written in place each read.
const otherCars: number[] = [];

/** Whether a car other than the player's own is within reach of `ball`
 *  at a tick from the room's newest shown moment to its landing at
 *  `landedAtSeconds`, so the room may still save it: the ball's drawing
 *  reach, the same an engine bound scans, plus the car's run at its speed
 *  over that span. A world no stream draws reads its own clock. */
function isLandingContested(
    world: World,
    ball: Entity,
    landedAtSeconds: number,
) {
    const shownAt = readDrawnViewSeconds(world) ?? readGameSeconds(world);
    const launchedAt = readTrait(ball, FlightTrait)?.atSeconds ?? shownAt;
    const from = Math.max(shownAt, launchedAt);
    if (from >= landedAtSeconds) return false;
    const own = readLocalCar(world);
    otherCars.length = 0;
    readEach(world, cars, ([car, transform], entity) => {
        if (entity === own || !isInActiveCourt(world, entity)) return;
        const { x, y, z } = transform.position;
        otherCars.push(x, y, z, car.velocity.length());
    });
    if (otherCars.length === 0) return false;
    const span = landedAtSeconds - from;
    const tickSeconds = 1 / readTickRate(world);
    for (let ticks = 0; ticks * tickSeconds < span + tickSeconds; ticks++) {
        const atSeconds = Math.max(from, landedAtSeconds - ticks * tickSeconds);
        const ballAt = readFlight(world, ball, { atSeconds })?.position;
        if (!ballAt) continue;
        for (let at = 0; at < otherCars.length; at += 4)
            if (
                Math.hypot(
                    ballAt.x - otherCars[at],
                    ballAt.y - otherCars[at + 1],
                    ballAt.z - otherCars[at + 2],
                ) <=
                drawReach + otherCars[at + 3] * span
            )
                return true;
    }
    return false;
}

/** Seconds a room's correction may move a landing by and leave its burst,
 *  as a lesson's. */
const landingSlack = 0.1;

/** Page seconds past a landing by which the room's point for it has come,
 *  over any link a player could play on. */
const wordWithin = 1;

const players = createQuery(PlayerTrait);

/** Whether `landing`'s burst still stands before the room's point: the
 *  match still plays the rally, and the ball still comes down there. The
 *  room's point, once its record shows, keeps it until its event. */
export function isMatchLandingActive(world: World, landing: MatchLanding) {
    if (readPrivateLeave(world).hasLeft || findBall(world) !== landing.ball)
        return false;
    const record = readMatch(world);
    if (
        record?.phase === MatchPhase.Point &&
        record.phaseAtSeconds >= landing.atSeconds
    )
        return true;
    if (record?.phase !== MatchPhase.Playing) return false;
    if (readGameSeconds(world) > landing.atSeconds + wordWithin) return false;
    const launchedAt = readTrait(landing.ball, FlightTrait)?.atSeconds;
    if (launchedAt === undefined || launchedAt > landing.atSeconds)
        return false;
    const flight = readFlight(world, landing.ball, {
        atSeconds: Math.max(
            landing.atSeconds + landingSlack,
            readDrawnBallSeconds(world, landing.ball),
        ),
    });
    return (
        !!flight &&
        !flight.isHeld &&
        flight.landedAtSeconds !== null &&
        Math.abs(flight.landedAtSeconds - landing.atSeconds) <= landingSlack
    );
}

/** The effect the room will pick for a point on this court where the page
 *  can know it before the room's word: the stock fan in a production
 *  contest, which plays no creator's trial, where no driver on the court
 *  wears another. Null where the room's word decides. */
export function readKnownPointEffect(world: World): PointEffectName | null {
    if (!isProductionMatch(world)) return null;
    let isStock = true;
    readEach(world, players, (_traits, player) => {
        if (
            isStock &&
            isPlayer(player) &&
            isInActiveCourt(world, player) &&
            readPointEffectName(
                readEquippedProduct(world, player, pointEffectSlot),
            ) !== PointEffectName.SandFan
        )
            isStock = false;
    });
    return isStock ? PointEffectName.SandFan : null;
}

/** The room's point as its event tells it. */
export interface ScoredLanding {
    reason: PointReason;
    x: number;
    z: number;
    /** The game seconds of the room's step that scored it. */
    atSeconds: number;
    name: PointEffectName;
}

/** Metres the room's point may stand from the page's drawn landing. */
const placeSlack = 0.5;
/** Seconds after a landing the room scores it, a tick and slack. */
const scoredWithin = 0.25;

/** A burst the page played for a match ball's landing before the room's
 *  point: the landing, where the ball lay and the effect it plays. */
export interface EarlyLanding {
    landing: MatchLanding;
    x: number;
    z: number;
    name: PointEffectName;
}

/** Whether the room's point `scored` is the one `early` played for. */
export function isLandingScored(
    early: Readonly<EarlyLanding>,
    scored: Readonly<ScoredLanding>,
) {
    const landedAt = early.landing.atSeconds;
    return (
        scored.reason === PointReason.BallDown &&
        scored.name === early.name &&
        scored.atSeconds >= landedAt &&
        scored.atSeconds <= landedAt + scoredWithin &&
        Math.hypot(scored.x - early.x, scored.z - early.z) <= placeSlack
    );
}
