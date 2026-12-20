import { arcCosine, cosine, measureLength, sine } from "@spawnite/engine/core";
import {
    MathUtils,
    Vector3,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import type { Tuning } from "../tuning/defaults";

//  The flip's kick, by the player's own mode: level as Rocket League's,
//  turned toward the ball near it, or tilted along the car's own pitch.
//  The spin stays the flip the player asked for. Pure, and only
//  `+ - * /`, `Math.sqrt` and the engine's own trigonometry, so the room
//  and the driver's page turn the same kick to the bit from the same
//  ball.

/** Which way a flip's kick goes, the player's own setting. Classic is 0,
 *  so a car stepped with no setting, a bot's, flips as Rocket League's. */
export enum FlipMode {
    /** Level along the asked direction: Rocket League's. */
    Classic = 0,
    /** Turned toward the ball near it, at the kick's own size. */
    Assisted = 1,
    /** Tilted down along the asked face's pitch, within the dive's turn,
     *  so a car pitched down and flipped forward dives by hand. */
    Manual = 2,
}

/** The mode the two held buttons carry. Both held, which no setting
 *  holds, reads as Assisted. */
export function readFlipMode(isAssist: boolean, isManual: boolean) {
    if (isAssist) return FlipMode.Assisted;
    return isManual ? FlipMode.Manual : FlipMode.Classic;
}

/** The ball a flip may aim at, as the car's court reads it at the press. */
export interface FlipBall {
    radius: number;
    /** Whether the car's next touch of the ball would lose the point. */
    isBarred(): boolean;
    /** Writes the ball's centre and velocity `seconds` after the press,
     *  answering false with no ball in play. */
    readAt(seconds: number, position: Vector3, velocity: Vector3): boolean;
    /** Seconds after the press the ball lands, or Infinity where it does
     *  not within the assist's look ahead. */
    measureLanding(): number;
    /** Metres from the ball's surface now to the strike box of a car at
     *  `centre` turned by `rotation`. */
    measureGap(centre: Vector3Like, rotation: QuaternionLike): number;
    /** Metres `position` stands inside the car's half from the net's plane,
     *  negative across it. */
    measureNetDepth(position: Vector3Like): number;
    /** Metres the hull of a car at `centre` turned by `rotation` stands
     *  off the net's barrier on its half, negative into it, with the
     *  barrier's normal into the half written to `normal`. */
    measureBarrier(
        centre: Vector3Like,
        rotation: QuaternionLike,
        normal: Vector3,
    ): number;
}

/** A flip at its press, as the kick reads it. */
export interface FlipAim {
    mode: FlipMode;
    centre: Vector3Like;
    velocity: Vector3Like;
    rotation: QuaternionLike;
    /** The direction the keys asked for, on the floor in world space, 1
     *  long. */
    asked: Vector3Like;
    /** Whether a stick asked the direction. The keys' eight steps, 45°
     *  apart, leave a ball between 12° and 33° off every one, so a
     *  direction they ask takes no aim across the ball. */
    isStickAsked: boolean;
    /** The face the keys asked for, the asked direction turned by the
     *  car's whole attitude, 1 long: its pitch tilts the Manual kick and
     *  slides the Assisted aim up or down the ball. */
    face: Vector3Like;
    /** Today's kick, level, metres a second: its size is kept. */
    kick: Vector3Like;
    /** The ball in play, read in Assisted alone, or null with none. */
    ball: FlipBall | null;
    /** Seconds of one of the air's substeps, the flip's height rule's
     *  step. */
    substepSeconds: number;
}

/** The speed, m/s, at which the kicked car closes on the ball, over which
 *  the assist fades in from none where the car cannot close on it. */
const approachFade = 1;
/** The sine of the angle off running straight away from the ball's line
 *  within which the kick that turns the car's flight furthest toward it
 *  fades to the kick straight along it: 10°. */
const awayBlend = 0.17365;
/** The passes that bring the lead to the kicked car's time to the ball. */
const leadPasses = 4;
/** The narrowest fade of the tilt's own lines, radians: with a fade key of
 *  0, a ball a hair either side of the line to heading alone, or a
 *  backward kick a hair either side of level, still tilts a hair apart.
 *  The outer edges keep the key's own fade. */
const leastFade = (1 * Math.PI) / 180;

//  Scratch, written before every read.
const worldUp: Readonly<Vector3> = new Vector3(0, 1, 0);
const base = new Vector3();
const roof = new Vector3();
const ballNow = new Vector3();
const ballNowVelocity = new Vector3();
const ballLed = new Vector3();
const ballLedVelocity = new Vector3();
const line = new Vector3();
const lineLevel = new Vector3();
const aimPoint = new Vector3();
const target = new Vector3();
const levelVelocity = new Vector3();
const solved = new Vector3();
const solvedLevel = new Vector3();
const side = new Vector3();
const flight = new Vector3();
const carAt = new Vector3();
const barrier = new Vector3();
const struck = new Vector3();
const apart = new Vector3();
const closing = new Vector3();
/** The nearest the miss's pass found: the ball's centre off the car's,
 *  and its length. */
const nearestApart = new Vector3();
let nearestLength = Infinity;
/** The miss's flight: the ball's centre, the car's and the ball's motion,
 *  and the car's hull's clearance off the net's barrier. */
const ballAt = new Vector3();
const carMove = new Vector3();
const ballMove = new Vector3();
let clearance = 0;

/** The line from the car's centre to the led ball's, up off the floor,
 *  radians: the table's limits and the rise read it, with no drift. */
let lineElevation = 0;
/** Seconds ahead the ball is led, and the car's own drift over them,
 *  metres up. */
let lead = 0;
let drift = 0;
/** Seconds after the press the ball lands: the aim pursues it no longer. */
let landing = Infinity;
/** Seconds after the press within which the kicked car must meet the
 *  ball: the reach's share of the flip's time, or the landing. */
let reachSeconds = 0;
/** Metres between the car's centre and the ball's as the car's strike box
 *  meets it, read along the line between them at the press. */
let contact = 0;

/** Writes into `into` the direction, 1 long, of the kick `aim`'s flip
 *  gives at `tuning`, and answers the assist's share of it: 0 for the
 *  mode's own kick, level or along the asked face, to 1 well inside
 *  every edge, falling to 0 across each edge's fade. */
export function aimFlip(
    aim: FlipAim,
    tuning: Readonly<Tuning>,
    into: Vector3,
): number {
    const { kick } = aim;
    const size = Math.sqrt(kick.x * kick.x + kick.z * kick.z);
    if (size === 0) {
        into.set(aim.asked.x, 0, aim.asked.z);
        return 0;
    }
    base.set(kick.x / size, 0, kick.z / size);
    const dive = -degrees(tuning.flipAssistDiveTurnDegrees);
    const baseElevation =
        aim.mode === FlipMode.Manual
            ? MathUtils.clamp(readElevation(aim.face.y), dive, 0)
            : 0;
    let share =
        aim.mode === FlipMode.Assisted && aim.ball
            ? aimAtBall(aim, aim.ball, size, tuning)
            : 0;
    //  The assisted kick's turn and tilt off the mode's own kick at the
    //  whole share, from `solved`, the kick that carries the car's flight
    //  at the ball.
    let turn = 0;
    let tilt = 0;
    if (share > 0) {
        const fadeAngle = degrees(tuning.flipAssistFadeDegrees);
        //  The tilt up fades out over the fade's angle below the rise, so
        //  a ball above it gets a turn in heading alone.
        const riseLine = degrees(tuning.flipAssistRiseDegrees);
        //  Either way: the drift may ask a ball above it for a dive.
        const tilting = ramp(
            riseLine - lineElevation,
            Math.max(fadeAngle, leastFade),
        );
        const rise = riseLine * tilting;
        const sink = dive * tilting;
        const solvedTilt = MathUtils.clamp(readElevation(solved.y), sink, rise);
        solvedLevel.set(solved.x, 0, solved.z);
        //  A kick solved near straight up or down has no heading to speak
        //  of: its turn fades with its level part, to none at vertical,
        //  where the steepest tilt allowed still keeps that much level.
        const level = solvedLevel.length();
        tilt = solvedTilt - baseElevation;
        if (level > 1e-12) {
            solvedLevel.divideScalar(level);
            //  A kick that would point back brakes the car: it turns as far
            //  as its mirror ahead, and tilts toward its steepest as it
            //  points straight back, so it never flips the car round. The
            //  steepest grows from level with the solved kick's own tilt,
            //  so a kick a hair above or below level tilts a hair apart.
            const back = Math.max(0, -solvedLevel.dot(base));
            solvedLevel.addScaledVector(base, 2 * back);
            const steep = sine(Math.max(fadeAngle, leastFade));
            const steepest =
                sink * ramp(-solved.y, steep) + rise * ramp(solved.y, steep);
            tilt += back * (steepest - solvedTilt);
            const cap = degrees(tuning.flipAssistTurnDegrees);
            turn =
                ramp(level, cosine(dive)) *
                Math.min(readAngle(base, solvedLevel), cap);
            //  Toward the solved heading: to its side of the base.
            side.set(base.z, 0, -base.x);
            if (side.dot(solvedLevel) < 0) turn = -turn;
        }
        //  The reach: a kick that leaves the car short of the ball within
        //  the reach's time, or that the net's barrier stops short of it,
        //  is no aim. A ball the car meets at the reach's end is assisted
        //  whole, and the assist fades out over the fade's metres of miss.
        writeKick(turn, baseElevation + tilt, into);
        const fade = tuning.flipAssistFadeMetres;
        share *= ramp(fade - measureMiss(aim, into, size), fade);
        //  A kick that leaves the car unable to close on the ball, as one
        //  moving away from it faster than the kick turns it, is no aim,
        //  whatever the ball it already touches.
        share *= ramp(measureApproach(aim, into, size), approachFade);
    }
    writeKick(share * turn, baseElevation + share * tilt, into);
    return share;
}

/** The least assist's share a clear strike has: well inside every edge,
 *  where the kick goes mostly at the ball. */
const clearShare = 0.5;
/** The lowest a clear strike's way to the ball points, past the car's own
 *  rise and fall: under it the flip drives the ball into the sand at the
 *  car's feet. */
const clearDive = -(45 * Math.PI) / 180;
/** The least share of the way to the ball that goes toward the net: within
 *  60 degrees of straight at it. */
const clearForward = 0.5;

/** Whether `aim`'s flip, a forward one the player asked no direction for,
 *  clearly strikes `ball`: the assist carries the car at it, it does not
 *  pass over the car, where a player rising to save it wants the jump, nor
 *  deep under it, and it lies toward the net. A car the lift raises meets a
 *  ball above it at its own level, so the way is read past the car's own
 *  drift, as the kick is. */
export function isClearStrike(
    aim: FlipAim,
    ball: FlipBall,
    tuning: Readonly<Tuning>,
) {
    if (aimFlip(aim, tuning, struck) < clearShare) return false;
    const way = readElevation(target.y);
    if (way > degrees(tuning.flipAssistRiseDegrees) || way < clearDive)
        return false;
    const closing =
        ball.measureNetDepth(aim.centre) - ball.measureNetDepth(ballNow);
    const across = measureLength(
        ballNow.x - aim.centre.x,
        ballNow.z - aim.centre.z,
    );
    return closing >= clearForward * across;
}

/** Writes into `into` the base heading turned by `turn` toward its right,
 *  then tilted up by `elevation`. */
function writeKick(turn: number, elevation: number, into: Vector3) {
    side.set(base.z, 0, -base.x);
    into.copy(base)
        .multiplyScalar(cosine(turn))
        .addScaledVector(side, sine(turn))
        .multiplyScalar(cosine(elevation))
        .addScaledVector(worldUp, sine(elevation));
}

/** The assist's share for `ball`, the product of each edge's ramp, and,
 *  where it is more than 0, the kick that carries the car at its aim
 *  point in `solved`. */
function aimAtBall(
    aim: FlipAim,
    ball: FlipBall,
    size: number,
    tuning: Readonly<Tuning>,
) {
    const fadeAngle = degrees(tuning.flipAssistFadeDegrees);
    const fadeMetres = tuning.flipAssistFadeMetres;
    //  The car's attitude: the flip's spin carries its face into the ball
    //  only with the roof up.
    roof.copy(worldUp).applyQuaternion(aim.rotation);
    const tilt = readAngleOfCosine(roof.y);
    let share = ramp(degrees(tuning.flipAssistTiltDegrees) - tilt, fadeAngle);
    if (share === 0) return 0;
    const gap = ball.measureGap(aim.centre, aim.rotation);
    if (!ball.readAt(0, ballNow, ballNowVelocity)) return 0;
    levelVelocity.set(aim.velocity.x, 0, aim.velocity.z);
    line.copy(ballNow).sub(aim.centre);
    const distance = line.length();
    if (distance < 1e-6) return 0;
    line.divideScalar(distance);
    //  The flip's own time: its torque's. The kicked car reaches the ball
    //  within a share of it, and the lead pursues the ball no longer, nor
    //  past its landing.
    const flipSeconds = tuning.rollTorqueSeconds;
    landing = ball.measureLanding();
    const leadCap = Math.min(flipSeconds, landing);
    reachSeconds = Math.min(tuning.flipAssistReachShare * flipSeconds, landing);
    //  The reach is the kicked car's miss within that time, which
    //  `aimFlip` fades over.
    //  The lead: first the gap over the speed the car closes on the ball
    //  at once kicked toward it, then the time the kicked car's flight
    //  takes to the led ball, a few passes over.
    const closingSpeed =
        levelVelocity.dot(line) + size - ballNowVelocity.dot(line);
    lead =
        closingSpeed > 0
            ? Math.min(leadCap, Math.max(gap, 0) / closingSpeed)
            : leadCap;
    contact = Math.max(distance - Math.max(gap, 0), ball.radius);
    for (let pass = 0; pass < leadPasses; pass++) {
        if (!ball.readAt(lead, ballLed, ballLedVelocity)) return 0;
        drift = measureDrift(aim.velocity.y, lead, tuning, aim.substepSeconds);
        target.copy(ballLed).sub(aim.centre);
        target.y -= drift;
        const span = target.length();
        if (span < 1e-6) break;
        target.divideScalar(span);
        solveKick(levelVelocity, target, size, solved);
        const along = flight
            .copy(levelVelocity)
            .addScaledVector(solved, size)
            .dot(target);
        lead =
            along > 0
                ? MathUtils.clamp((span - contact) / along, 0, leadCap)
                : leadCap;
    }
    if (!ball.readAt(lead, ballLed, ballLedVelocity)) return 0;
    //  The net's plane holds the car on its half: a ball wholly across it
    //  is out of reach.
    share *= ramp(ball.measureNetDepth(ballLed) + ball.radius, fadeMetres);
    if (share === 0) return 0;
    //  The ball's height off the car's level, its own range, read on the
    //  line from the car's centre.
    line.copy(ballLed).sub(aim.centre);
    if (line.lengthSq() < 1e-12) return 0;
    line.normalize();
    lineElevation = readElevation(line.y);
    share *=
        ramp(lineElevation + degrees(tuning.flipAssistDiveDegrees), fadeAngle) *
        ramp(degrees(tuning.flipAssistHighDegrees) - lineElevation, fadeAngle);
    if (share === 0) return 0;
    //  The ball's heading off the asked direction, a cone on the floor.
    lineLevel.set(line.x, 0, line.z);
    if (lineLevel.lengthSq() < 1e-12) return 0;
    lineLevel.normalize();
    const heading = readAngle(aim.asked, lineLevel);
    const cone = readCone({
        cone: degrees(tuning.flipAssistConeDegrees),
        corridor: tuning.flipAssistCorridor,
        distance: measureLength(
            ballLed.x - aim.centre.x,
            ballLed.z - aim.centre.z,
        ),
    });
    share *= ramp(cone - heading, fadeAngle);
    if (share === 0) return 0;
    aimAcross(aim, ball.radius, heading, cone, tuning);
    //  The car's own vertical speed and gravity move it while the height
    //  rule lets them, and the kick allows for that drift.
    drift = measureDrift(aim.velocity.y, lead, tuning, aim.substepSeconds);
    target.copy(aimPoint).sub(aim.centre);
    target.y -= drift;
    if (target.lengthSq() < 1e-12) return 0;
    target.normalize();
    solveKick(levelVelocity, target, size, solved);
    return share;
}

/** The cone, radians, and the corridor that narrows it. */
interface ConeOptions {
    cone: number;
    /** Metres, 0 for none. */
    corridor: number;
    /** The led ball's distance from the car's centre on the floor. */
    distance: number;
}

/** The cone narrowed where the corridor is more than 0 to the directions
 *  that pass within it of the ball: the whole cone up close, and about 11°
 *  at 16 m with a 3 m corridor. */
function readCone({ cone, corridor, distance }: ConeOptions) {
    if (!(corridor > 0) || distance <= corridor) return cone;
    return Math.min(cone, Math.PI / 2 - arcCosine(corridor / distance));
}

/** Writes into `aimPoint` where on the led ball the kick aims: its centre,
 *  or, past each dead zone, a point slid across it toward the side a
 *  stick's direction leans, and up it as the asked face pitches below
 *  level or down it as the face pitches above, each reaching its key's
 *  share of the radius at the cone's edge. The face's own pitch, not its
 *  angle to the line to the ball, so a level car over a ball aims at the
 *  centre. The face pitched down aims at the top half, as a stick pushed
 *  forward pitches it: a car
 *  pitched 20° down meets a ball ahead flatter than a level car, and the
 *  top half's aim at the whole radius gives the level car's downward
 *  speed back (`test/car/flipAssist.test.ts`). */
function aimAcross(
    aim: FlipAim,
    radius: number,
    heading: number,
    cone: number,
    tuning: Readonly<Tuning>,
) {
    aimPoint.copy(ballLed);
    const sideZone = degrees(tuning.flipAssistAimSideDeadZoneDegrees);
    const across =
        (aim.isStickAsked ? tuning.flipAssistAimSide : 0) *
        radius *
        slide(heading - sideZone, cone - sideZone);
    if (across > 0) {
        side.set(-lineLevel.z, 0, lineLevel.x);
        const lean = side.dot(aim.asked) >= 0 ? 1 : -1;
        aimPoint.addScaledVector(side, lean * across);
    }
    //  The face's pitch reads against the whole cone, not the corridor's,
    //  which moves with the ball's distance: the aim up and down the ball
    //  never jumps as the ball nears.
    const pitch = readElevation(aim.face.y);
    const heightZone = degrees(tuning.flipAssistAimHeightDeadZoneDegrees);
    const height =
        tuning.flipAssistAimHeight *
        radius *
        slide(
            Math.abs(pitch) - heightZone,
            degrees(tuning.flipAssistConeDegrees) - heightZone,
        );
    aimPoint.y += pitch >= 0 ? -height : height;
}

/** Metres the car's own vertical speed `rise` and gravity move it over
 *  `lead` seconds, stepped as the flip's height rule steps the speed: it
 *  keeps `rollVerticalKeep` of it each substep from `rollDampFromSeconds`,
 *  rising or falling until `rollDampToSeconds` and falling alone after,
 *  while the roll's torque runs. */
function measureDrift(
    rise: number,
    lead: number,
    tuning: Readonly<Tuning>,
    substepSeconds: number,
) {
    if (!(substepSeconds > 0)) return 0;
    const substeps = Math.round(lead / substepSeconds);
    const from = tuning.rollDampFromSeconds / substepSeconds - 1e-3;
    const to = tuning.rollDampToSeconds / substepSeconds - 1e-3;
    const end = tuning.rollTorqueSeconds / substepSeconds - 1e-3;
    let speed = rise;
    let drift = 0;
    for (let count = 1; count <= substeps; count++) {
        if (count - 1 < end && count >= from && (speed < 0 || count < to))
            speed *= tuning.rollVerticalKeep;
        speed -= tuning.carGravity * substepSeconds;
        drift += speed * substepSeconds;
    }
    return drift;
}

/** Metres the kicked car's strike box passes off the ball's surface at
 *  the nearest of their centres within the reach's time, the car kicked
 *  along `kick` at `size`. Each flies straight from where it stands at
 *  the press to where it stands at the lead, and on at its speed there.
 *  The net's barrier holds the car on its half from the press, the part
 *  of its motion into the barrier stopped. The box keeps the press's
 *  attitude. 0 or less where the kick meets the ball. */
function measureMiss(aim: FlipAim, kick: Vector3, size: number) {
    const ball = aim.ball;
    if (!ball) return Infinity;
    nearestLength = Infinity;
    flight.copy(levelVelocity).addScaledVector(kick, size);
    carAt.copy(aim.centre);
    ballAt.copy(ballNow);
    clearance = ball.measureBarrier(carAt, aim.rotation, barrier);
    //  A hull already into the barrier at the press stands on it.
    if (clearance < 0) {
        carAt.addScaledVector(barrier, -clearance);
        clearance = 0;
    }
    //  To the lead: the car's drift and the ball's curve spread evenly.
    const first = Math.min(lead, reachSeconds);
    if (lead > 0 && first > 0) {
        carMove.copy(flight);
        carMove.y += drift / lead;
        ballMove.copy(ballLed).sub(ballNow).divideScalar(lead);
        flyHeld(first);
    }
    //  From the lead to the reach's end, at their speeds there.
    if (lead < reachSeconds) {
        carMove.copy(flight);
        ballMove.copy(ballLedVelocity);
        flyHeld(reachSeconds - lead);
    }
    //  With no time to fly, where they stand at the press.
    if (nearestLength === Infinity)
        noteNearest(apart.copy(ballAt).sub(carAt), closing.set(0, 0, 0), 0, 0);
    //  The box's gap there: the car placed off the ball as it stands now
    //  as it stands off the ball at the nearest.
    carAt.copy(ballNow).sub(nearestApart);
    return ball.measureGap(carAt, aim.rotation);
}

/** Flies `carAt` at `carMove` and `ballAt` at `ballMove` for `seconds`,
 *  noting their nearest, the car stopped against the barrier: what of its
 *  motion runs into the barrier, once it meets it, is dropped. */
function flyHeld(seconds: number) {
    const into = carMove.dot(barrier);
    let left = seconds;
    if (into < 0 && clearance > 0) {
        const meets = Math.min(clearance / -into, left);
        flyStraight(meets);
        left -= meets;
    }
    if (left <= 0) return;
    //  On the barrier, or into it from the press: along it alone.
    if (into < 0) carMove.addScaledVector(barrier, -into);
    flyStraight(left);
}

/** Flies `carAt` and `ballAt` straight for `seconds`, noting their
 *  nearest. */
function flyStraight(seconds: number) {
    apart.copy(ballAt).sub(carAt);
    closing.copy(ballMove).sub(carMove);
    noteNearest(apart, closing, 0, seconds);
    carAt.addScaledVector(carMove, seconds);
    ballAt.addScaledVector(ballMove, seconds);
    clearance += carMove.dot(barrier) * seconds;
}

/** The speed, m/s, at which the car kicked along `kick` at `size` closes
 *  on the ball at the press, its flight against the ball's. */
function measureApproach(aim: FlipAim, kick: Vector3, size: number) {
    const ball = aim.ball;
    if (!ball) return 0;
    apart.copy(ballNow).sub(aim.centre);
    const span = apart.length();
    if (span < 1e-9) return Infinity;
    closing
        .copy(levelVelocity)
        .addScaledVector(kick, size)
        .sub(ballNowVelocity);
    if (lead > 0) closing.y += drift / lead;
    return closing.dot(apart) / span;
}

/** Notes in `nearestApart` where `apart`, moving at `closing`, comes
 *  nearest zero between `from` and `to` seconds, where that is nearer than
 *  the nearest noted. */
function noteNearest(
    apart: Vector3,
    closing: Vector3,
    from: number,
    to: number,
) {
    const speed = closing.lengthSq();
    const at =
        speed > 1e-12
            ? MathUtils.clamp(
                  -apart.dot(closing) / speed,
                  from,
                  Math.max(from, to),
              )
            : from;
    const x = apart.x + closing.x * at;
    const y = apart.y + closing.y * at;
    const z = apart.z + closing.z * at;
    const length = Math.sqrt(x * x + y * y + z * z);
    if (length >= nearestLength) return;
    nearestLength = length;
    nearestApart.set(x, y, z);
}

/** Writes into `into` the direction, 1 long, of a kick of `size` that
 *  turns `velocity` onto the line along `toward`: where no kick of that
 *  size reaches the line, the one that turns it furthest toward it, whose
 *  flight after it is square to the kick. */
function solveKick(
    velocity: Vector3,
    toward: Vector3,
    size: number,
    into: Vector3,
) {
    const along = velocity.dot(toward);
    const speedSq = velocity.lengthSq();
    const reach = along * along - speedSq + size * size;
    const speed = reach >= 0 ? along + Math.sqrt(reach) : -1;
    if (speed > 0) {
        into.copy(toward)
            .multiplyScalar(speed)
            .sub(velocity)
            .divideScalar(size);
        return;
    }
    //  In the plane of the velocity and the line: the flight turned toward
    //  the line by the most a kick of `size` turns it, short of it.
    into.copy(velocity).addScaledVector(toward, -along);
    const across = into.length();
    if (across < 1e-9) {
        into.copy(toward);
        return;
    }
    into.divideScalar(across);
    const whole = Math.sqrt(speedSq);
    const flightSize = Math.sqrt(Math.max(speedSq - size * size, 0));
    //  The velocity's angle off the line, and the most the kick turns it,
    //  by their sines and cosines.
    const cosOff = along / whole;
    const sinOff = across / whole;
    const cosTurn = flightSize / whole;
    const sinTurn = size / whole;
    const cosLeft = cosOff * cosTurn + sinOff * sinTurn;
    const sinLeft = sinOff * cosTurn - cosOff * sinTurn;
    into.multiplyScalar(sinLeft * flightSize)
        .addScaledVector(toward, cosLeft * flightSize)
        .sub(velocity)
        .divideScalar(size);
    //  Moving away from the line nearly straight, the turn lies either
    //  side of it and flips side for a hair: within `awayBlend` of
    //  straight away it fades to the kick straight along the line. The
    //  fade narrows as the car's speed comes down to the kick's, where
    //  the turn is the kick that stops the car, as the exact solve's.
    if (cosOff >= 0) return;
    const turned = ramp(sinOff, awayBlend * cosTurn);
    if (turned >= 1) return;
    into.multiplyScalar(turned)
        .addScaledVector(toward, 1 - turned)
        .normalize();
}

/** The share 0 to 1 a ramp of `width` gives at `inside`, how far within
 *  its edge: 0 at or past the edge, 1 a whole width in. A width of 0 or
 *  less is a hard edge. */
function ramp(inside: number, width: number) {
    if (width <= 0) return inside >= 0 ? 1 : 0;
    return MathUtils.clamp(inside / width, 0, 1);
}

/** An aim's slide 0 to 1 past its dead zone, `inside` past it, over
 *  `width`: none where the dead zone leaves the cone no width. */
function slide(inside: number, width: number) {
    return width > 0 ? ramp(inside, width) : 0;
}

/** Radians, from a key's degrees. */
function degrees(value: number) {
    return (value * Math.PI) / 180;
}

/** The angle, radians, a direction 1 long whose up part is `up` makes
 *  with the floor: negative below. */
function readElevation(up: number) {
    return Math.PI / 2 - readAngleOfCosine(up);
}

/** The angle, radians, between two directions 1 long. */
function readAngle(a: Vector3Like, b: Vector3Like) {
    return readAngleOfCosine(a.x * b.x + a.y * b.y + a.z * b.z);
}

function readAngleOfCosine(value: number) {
    return arcCosine(MathUtils.clamp(value, -1, 1));
}
