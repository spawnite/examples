import {
    Euler,
    MathUtils,
    Vector3,
    type Quaternion,
    type Vector3Like,
} from "three";
import { airSubstepsPerSecond } from "../../car/air";
import type { CarState } from "../../car/car";
import type { HullStrike } from "../../car/hullStrikes";
import { isNewMove, readNewestMove, type DatedMove } from "../../car/moveDates";
import {
    readRestTravel,
    springTravel,
    strikeBoxCorners,
    wheels,
} from "../../car/sprung";
import { landSpeed } from "../../sound/cues";
import { tuningDefaults, type Tuning } from "../../tuning/defaults";

//  The sprung car's motion as the page draws it, on top of its physics: the
//  body's lift, dive, lean and landing, the wheels' hang and spin, and how
//  hard the exhaust and the sand answer. Rocket League's tyres add no pitch
//  or lean to the car, so its physics drives level, and so does ours. This
//  layer reads the car's record and writes none of it: the hit box, the room
//  and the camera never see it. The numbers are the "Car motion" tuning
//  group's, and nothing here allocates once a car has its record.

/** The car's record the layer reads. */
export type MotionCar = Readonly<
    Pick<
        CarState,
        | "isGrounded"
        | "isBoosting"
        | "isLifting"
        | "wheelDrive"
        | "wheelBrake"
        | "jumpSubsteps"
        | "jumpStartSeconds"
        | "hasSecondJump"
        | "secondJumpSeconds"
        | "rollStartSeconds"
        | "boostStartSeconds"
        | "touchReadyAtSeconds"
        | "setReadyAtSeconds"
        | "slide"
    >
> & {
    readonly rollDirection: { readonly x: number; readonly y: number };
    readonly velocity: Readonly<Vector3Like>;
    readonly centre: Readonly<Vector3Like>;
};

/** One damped spring's place and speed. */
export interface MotionSpring {
    at: number;
    speed: number;
}

/** A spring of the body, with where its last tick's push would hold it. */
interface PushedSpring extends MotionSpring {
    held: number;
}

/** What the layer keeps of one car between frames, and what it draws. */
export interface CarMotion {
    /** The body's turn about its own x, nose up positive, radians. */
    pitch: PushedSpring;
    /** Its turn about its own z, right side up positive, radians. */
    roll: PushedSpring;
    /** Its height over where the physics holds it, metres. */
    heave: PushedSpring;
    /** The body as drawn this frame, its scale in it, within the wheels' travel and with
     *  the idle's tremble. */
    drawn: { pitch: number; roll: number; heave: number };
    /** How far each wheel hangs under where the model holds it, metres:
     *  front left, front right, rear left, rear right. */
    drops: number[];
    /** Metres each axle has rolled. */
    rolledFront: number;
    rolledRear: number;
    /** The treads' speeds, metres a second. */
    treadFront: number;
    treadRear: number;
    /** The drive's share of a full throttle at rest, 0 to 1. */
    power: number;
    /** How hard the driver brakes, 0 to 1, for the car's lamps: 0 in the air,
     *  on a coast, and as the car holds itself still. */
    brake: number;
    /** The throttle's flash at the exhaust, 0 to 1. */
    flash: number;
    /** The boost's plume, 0 to 1: it grows over its first moment. */
    boost: number;
    /** How much sand the driven wheels throw, 0 to 1. */
    sand: number;
    /** The closing speed the wheels met the court at, metres a second, on
     *  the frame a landing is heard, once a fall, else 0. */
    touchdown: number;
    /** The closing speed of the hull's strike on the court or the net's
     *  barrier, metres a second, on the frame the record first shows it,
     *  else 0. */
    hullStrikeSpeed: number;
    /** Whether the boost lit this frame. */
    wasBoostLit: boolean;
    /** Whether the car was set down somewhere this frame, rather than
     *  driven there. */
    isSetDown: boolean;
    /** Whether the car left the floor on a jump this frame, and whether it
     *  jumped again in the air. */
    hasJumped: boolean;
    hasAirJumped: boolean;
    /** How hard a forward flip struck the ball, 0 to 1, on the frame it
     *  did, else 0. */
    struck: number;
    /** Whether a flip began this frame. */
    hasFlipped: boolean;
    /** Whether each wheel meets the court, in the drops' order. */
    isTouching: boolean[];
    /** Whether the car stands on the sand, and whether it is upright enough
     *  and low enough that its jump and landing move it. */
    isOnSand: boolean;
    isOverSand: boolean;

    //  What the last frame read.
    velocity: Vector3;
    centre: Vector3;
    isStarted: boolean;
    closing: number;
    /** Whether its next touch of the court can be a touchdown: it has been
     *  off it with no wheel down, and has neither touched down nor settled
     *  since. A curve takes closing speed from a car that drives up it, which
     *  is no touchdown. */
    isAloft: boolean;
    /** The game seconds of the last hull strike read. */
    hullStrikeReadAtSeconds: number;
    /** The game seconds and closing speed of the last strike read out. */
    hullStrikeHeardAtSeconds: number;
    hullStrikeHeardSpeed: number;
    flashAge: number;
    /** Seconds since a throttle last popped, whether a brake ended it or
     *  not. */
    firedAge: number;
    isPowerGrounded: boolean;
    /** Whether each move ran last frame, and the jump's count: a move
     *  plays as its state turns it on. */
    isBoosting: boolean;
    isJumping: boolean;
    jumpSubsteps: number;
    isFlipping: boolean;
    hasSecondJump: boolean;
    /** The date of the newest move of each kind read, as
     *  `isNewMove` reads it. */
    readAt: Record<DatedMove, number>;
    touchReadyAt: number;
    setReadyAt: number;
    tickAt: number;
    teleports: number;
    seconds: number;
}

/** A car's layer at rest. */
export function createCarMotion(): CarMotion {
    return {
        pitch: { at: 0, speed: 0, held: 0 },
        roll: { at: 0, speed: 0, held: 0 },
        heave: { at: 0, speed: 0, held: 0 },
        drawn: { pitch: 0, roll: 0, heave: 0 },
        drops: [0, 0, 0, 0],
        rolledFront: 0,
        rolledRear: 0,
        treadFront: 0,
        treadRear: 0,
        power: 0,
        brake: 0,
        flash: 0,
        boost: 0,
        sand: 0,
        touchdown: 0,
        hullStrikeSpeed: 0,
        wasBoostLit: false,
        isSetDown: false,
        hasJumped: false,
        hasAirJumped: false,
        struck: 0,
        hasFlipped: false,
        isTouching: [false, false, false, false],
        isOnSand: false,
        isOverSand: false,
        velocity: new Vector3(),
        centre: new Vector3(),
        isStarted: false,
        closing: 0,
        isAloft: false,
        hullStrikeReadAtSeconds: -1,
        hullStrikeHeardAtSeconds: -1,
        hullStrikeHeardSpeed: 0,
        flashAge: Infinity,
        firedAge: Infinity,
        isPowerGrounded: false,
        isBoosting: false,
        isJumping: false,
        jumpSubsteps: 0,
        isFlipping: false,
        hasSecondJump: false,
        readAt: {
            jump: -Infinity,
            secondJump: -Infinity,
            flip: -Infinity,
            boost: -Infinity,
        },
        touchReadyAt: 0,
        setReadyAt: 0,
        tickAt: 0,
        teleports: 0,
        seconds: 0,
    };
}

/** The moves each amount is given at: a throttle from rest, a full brake,
 *  the tightest turn at 15 m/s, m/s², and a full jump's landing, m/s. */
const startAcceleration = 16;
const brakeAcceleration = 35;
const turnAcceleration = 31;
const jumpLandingSpeed = 5.2;
/** The most of one change of speed the body answers, m/s: a hit on the
 *  ball or a wall jolts it and never throws it over. */
const mostJolt = 3;
/** The shortest tick a change of speed is read over, seconds. */
const leastTick = 1 / 60;
/** The time a body loaded on the floor takes to come level in the air,
 *  seconds, as `motionLeanSeconds` counts it. */
const airSeconds = 0.12;
/** The least a flip points ahead, of a whole one, to strike. */
const strikeAhead = 0.5;
/** The car's speeds a flip strikes the ball least and most hard at, m/s. */
const leastStrike = 6;
const mostStrike = 16;
/** The shell's recoil at the hardest strike, at its amount of 1: its nose
 *  thrown up and its springs driven down, radians and metres. */
const strikePitch = MathUtils.degToRad(2);
const strikeDrop = 0.015;
/** How far up the car's own up points, and how low its centre stands,
 *  metres, where the court under it is the sand. */
const sandUp = 0.98;
const sandReach = 0.6;
/** The sideways speed a powerslide leans the body its whole key at,
 *  m/s. */
const slideLeanSpeed = 6;
/** The furthest the body may turn and drop, radians and metres. */
const mostTurn = MathUtils.degToRad(7);
const mostDrop = 0.08;
/** How far the sand lets a tyre sink past its model's travel, metres. */
const sandGive = 0.012;
/** A car that moves further than this between two frames was set down
 *  there, metres. */
const setDownDistance = 3;
/** A wheel hanging within this of its spring's whole reach meets no court,
 *  metres: a trace that meets one ends 2.5 cm short of it. */
const freeSlack = 0.01;

/** The exhaust's flash on a throttle: two pops, each from one second to
 *  another after the throttle, as Rocket League's start shows two in its
 *  first 0.08 s. */
const pops = [
    { from: 0, to: 0.06, size: 1 },
    { from: 0.075, to: 0.15, size: 0.7 },
] as const;
/** Seconds between two throttles' flashes. */
const flashEvery = 0.4;
/** The power a throttle gains at once as it is pressed. The drive also
 *  grows as a fast car slows, over many ticks, which is no press. */
const pressPower = 0.4;
/** The plume's share the moment the boost fires, the seconds it grows to
 *  full, as Rocket League's 0.15 to 0.2, and the seconds it dies in. */
const boostFrom = 0.4;
const boostGrowSeconds = 0.18;
const boostDieSeconds = 0.09;
/** The rear treads' speed over the floor's on a hard start, m/s. */
const startSpin = 5;
/** The treads' speed at a full throttle in the air, m/s, and how fast they
 *  reach it, a second. */
const airTread = 18;
const airTreadRate = 4;
/** The share of the physics' most that is a brake, and the speed under
 *  which it only holds the car still, m/s. */
const fullBrake = 0.9;
const heldSpeed = 0.3;
/** The sand a full brake throws, as a share of a start's. */
const brakeSand = 0.7;
/** The sand a tyre throws as it rolls at speed, as a share of a start's, and the
 *  speed it is whole at, m/s. */
const rollingSand = 0.35;
const rollingSandSpeed = 16;
/** The tremble's two tones, radians a second. */
const trembleFast = 2 * Math.PI * 17;
const trembleSlow = 2 * Math.PI * 11;

/** The rate, radians a second, of a spring that passes its rest `seconds`
 *  after its furthest, at `damping` of critical. A step's first reach of
 *  its target takes the same time. */
export function readSpringRate(seconds: number, damping: number) {
    const ring = Math.sqrt(1 - damping * damping);
    return (Math.PI - Math.acos(damping)) / (Math.max(seconds, 0.02) * ring);
}

/** Moves `spring` toward `target` over `seconds` by the damped spring's
 *  exact motion, so every frame rate draws alike. `damping` is under 1. */
export function stepMotionSpring(
    spring: MotionSpring,
    {
        target,
        rate,
        damping,
    }: { target: number; rate: number; damping: number },
    seconds: number,
) {
    const ring = rate * Math.sqrt(1 - damping * damping);
    const fade = Math.exp(-damping * rate * seconds);
    const cos = Math.cos(ring * seconds);
    const sin = Math.sin(ring * seconds);
    const offset = spring.at - target;
    const { speed } = spring;
    spring.at =
        target +
        fade *
            (offset * cos + ((speed + damping * rate * offset) / ring) * sin);
    spring.speed =
        fade *
        (speed * cos -
            ((damping * rate * speed + rate * rate * offset) / ring) * sin);
}

/** The speed that takes a spring at rest 1 out at its furthest. */
function readReach({ rate, damping }: { rate: number; damping: number }) {
    const ring = Math.sqrt(1 - damping * damping);
    return rate * Math.exp((damping * Math.acos(damping)) / ring);
}

/** What a frame of the layer reads beside the car's record. */
export interface CarMotionFrame {
    /** Home gives the parked car its own slow sway instead of the
     *  engine tremble, which flickers along the hood in a close shot. */
    isStaged: boolean;
    /** The car's attitude, the nose along its -z. */
    attitude: Readonly<Quaternion>;
    /** Metres each spring is past its rest at the pose the car is drawn
     *  at, front left, front right, rear left, rear right. Undefined before
     *  any car has stepped. */
    springs: readonly number[] | undefined;
    /** Each wheel's hub in the model's frame, in the springs' order. */
    hubs: readonly { readonly x: number; readonly z: number }[];
    /** How far the model lets a wheel rise and hang, metres. */
    travel: { bump: number; droop: number } | undefined;
    /** How many times the car was set down somewhere, as the engine counts
     *  its teleports. */
    teleports: number;
    /** Seconds of play at the record's own tick. */
    tickSeconds: number;
    tuning: Readonly<Tuning>;
    /** The page's own record of the car's hard hull strikes, or null. */
    strike: Readonly<HullStrike> | null;
}

/** Each spring's whole reach past its rest, metres: where a wheel that
 *  meets no court hangs. Built on use, since the car's module names the
 *  view that imports this one. */
let freeHangs: readonly number[] | undefined;
function readFreeHangs() {
    return (freeHangs ??= readRestTravel().map(
        (rest, index) => (wheels[index]?.rest ?? 0) + springTravel - rest,
    ));
}

//  Scratch, written in place each frame.
const forward = new Vector3();
const right = new Vector3();
const up = new Vector3();
const change = new Vector3();
const spring = { target: 0, rate: 0, damping: 0 };

/** Moves one sprung car's layer on by a frame of `seconds`. */
export function stepCarMotion(
    motion: CarMotion,
    car: MotionCar,
    frame: CarMotionFrame,
    seconds: number,
) {
    const { attitude, tuning } = frame;
    forward.set(0, 0, -1).applyQuaternion(attitude);
    right.set(1, 0, 0).applyQuaternion(attitude);
    up.set(0, 1, 0).applyQuaternion(attitude);
    motion.seconds += seconds;
    motion.flashAge += seconds;
    motion.firedAge += seconds;

    const isSetDown =
        !motion.isStarted ||
        motion.teleports !== frame.teleports ||
        motion.centre.distanceToSquared(car.centre) > setDownDistance ** 2;
    motion.isSetDown = isSetDown;
    if (isSetDown) settle(motion, car, frame.tickSeconds);
    motion.centre.copy(car.centre);
    motion.teleports = frame.teleports;

    readFooting(motion, car, frame);
    motion.touchdown = 0;
    motion.wasBoostLit = readMove(motion, "boost", {
        isTurnedOn: car.isBoosting && !motion.isBoosting,
        at: car.boostStartSeconds,
        isSetDown,
    });
    motion.isBoosting = car.isBoosting;
    if (isSetDown)
        motion.hullStrikeReadAtSeconds =
            frame.strike?.atSeconds ?? motion.hullStrikeReadAtSeconds;
    readHullStrike(motion, frame.strike, frame.tickSeconds);
    //  The speed the car came at, which a hit takes some of.
    const { x, y, z } = car.velocity;
    const speed = Math.max(motion.velocity.length(), Math.hypot(x, y, z));
    const sinceTick = frame.tickSeconds - motion.tickAt;
    motion.tickAt = frame.tickSeconds;
    if (sinceTick > 0)
        readPushes(motion, car, tuning, Math.max(sinceTick, leastTick));
    stepBody(motion, car, tuning, seconds);
    strike(motion, car, tuning, { speed, isSetDown });
    holdInTravel(motion, car, frame);
    holdNearBox(motion, tuning);
    hangWheels(motion, car, frame, seconds);
    const along = forward.dot(car.velocity);
    rollWheels(motion, car, along, seconds);
    answerThrottle(motion, car, { along, tuning }, seconds);
    readJumps(motion, car, tuning, { isSetDown, sinceTick });
    flare(motion);
}

/** Whether a move plays this frame: its state turned on, its date `at`
 *  new as `isNewMove` reads it, on a car not set down. So a correction that
 *  shows the move gone for a frame and replays it on its own tick plays
 *  none, nor one that restores an earlier move, and a press the room
 *  applied late, shown running on, turns nothing on. `moveDates.ts` names
 *  what stays. */
function readMove(
    motion: CarMotion,
    move: DatedMove,
    {
        isTurnedOn,
        at,
        isSetDown,
    }: { isTurnedOn: boolean; at: number; isSetDown: boolean },
) {
    const isNew = isNewMove(at, motion.readAt[move]);
    motion.readAt[move] = readNewestMove(at, motion.readAt[move]);
    return isTurnedOn && isNew && !isSetDown;
}

/** Notes a jump from the floor, and the second one in the air, which the
 *  record marks by the jump it no longer has. A landing clears that too. A
 *  car that lands and jumps within one frame shows no frame on the floor, and
 *  its count of the jump's substeps starts again: at no more than the frame
 *  has run, with the time the last jump needs to land before it. A count the
 *  room corrects by a little meets neither. */
function readJumps(
    motion: CarMotion,
    car: MotionCar,
    tuning: Readonly<Tuning>,
    { isSetDown, sinceTick }: { isSetDown: boolean; sinceTick: number },
) {
    const isJumping = !car.isGrounded && car.jumpSubsteps > 0;
    const run = sinceTick * airSubstepsPerSecond + 1e-6;
    const soonestLanding =
        (tuning.jumpMinSeconds + tuning.jumpResetPadSeconds) *
        airSubstepsPerSecond;
    const isRestarted =
        car.jumpSubsteps < motion.jumpSubsteps &&
        car.jumpSubsteps <= run &&
        motion.jumpSubsteps + run >= car.jumpSubsteps + soonestLanding;
    motion.hasJumped = readMove(motion, "jump", {
        isTurnedOn: isJumping && (!motion.isJumping || isRestarted),
        at: car.jumpStartSeconds,
        isSetDown,
    });
    motion.isJumping = isJumping;
    motion.jumpSubsteps = car.jumpSubsteps;
    motion.hasAirJumped = readMove(motion, "secondJump", {
        isTurnedOn:
            motion.hasSecondJump && !car.hasSecondJump && !car.isGrounded,
        at: car.secondJumpSeconds,
        isSetDown,
    });
    motion.hasSecondJump = car.hasSecondJump;
}

/** Reads which wheels meet the court, and whether that is the sand. */
function readFooting(
    motion: CarMotion,
    car: MotionCar,
    { springs }: CarMotionFrame,
) {
    const free = readFreeHangs();
    for (let index = 0; index < motion.isTouching.length; index++)
        motion.isTouching[index] =
            !!springs && (springs[index] ?? 0) < (free[index] ?? 0) - freeSlack;
    motion.isOverSand = up.y > sandUp && car.centre.y < sandReach;
    motion.isOnSand = motion.isOverSand && car.isGrounded;
}

/** Reads a flip's press, and jolts the car as a forward flip strikes the
 *  ball: the shell rocks on its springs.
 *  The re-touch clock the step sets at each touch says when, on the
 *  driver's page with no wait for the room. A set moves that clock too, with
 *  its own. The body's springs have taken this frame already, so the jolt
 *  starts at the next however long this one is. */
function strike(
    motion: CarMotion,
    car: MotionCar,
    tuning: Readonly<Tuning>,
    { speed, isSetDown }: { speed: number; isSetDown: boolean },
) {
    const isFlipping = car.rollStartSeconds >= 0;
    motion.hasFlipped = readMove(motion, "flip", {
        isTurnedOn: isFlipping && !motion.isFlipping,
        at: car.rollStartSeconds,
        isSetDown,
    });
    motion.isFlipping = isFlipping;
    const hasTouched = car.touchReadyAtSeconds > motion.touchReadyAt;
    //  A set made at this touch, and not a press refused beside it, whose
    //  cooldown is the whiff's.
    const touchedAt = car.touchReadyAtSeconds - tuning.retouchGapSeconds;
    const hasSet =
        car.setReadyAtSeconds > motion.setReadyAt &&
        Math.abs(
            car.setReadyAtSeconds - tuning.setCooldownSeconds - touchedAt,
        ) <
            leastTick / 2;
    motion.touchReadyAt = car.touchReadyAtSeconds;
    motion.setReadyAt = car.setReadyAtSeconds;
    motion.struck = 0;
    if (!hasTouched || hasSet || isSetDown || !isFlipping) return;
    //  The flip's age at the end of the touch's tick, some part of which is
    //  within the window its slam has.
    const age = touchedAt - car.rollStartSeconds;
    if (
        car.rollDirection.y < strikeAhead ||
        age < tuning.rollStrikeFromSeconds ||
        age > tuning.rollStrikeToSeconds + leastTick
    )
        return;
    motion.struck = MathUtils.clamp(
        (speed - leastStrike) / (mostStrike - leastStrike),
        0.35,
        1,
    );
    const amount = tuning.motionStrike * motion.struck;
    readBodySpring(car, tuning, tuning.motionLeanSeconds);
    motion.pitch.speed += amount * strikePitch * readReach(spring);
    readBodySpring(car, tuning, tuning.motionSettleSeconds);
    motion.heave.speed -= amount * strikeDrop * readReach(spring);
}

/** Reads how bright the throttle's flash is at its age. */
function flare(motion: CarMotion) {
    motion.flash = 0;
    for (const { from, to, size } of pops) {
        const share = (motion.flashAge - from) / (to - from);
        if (share >= 0 && share < 1) motion.flash = size * (1 - share * share);
    }
}

/** Stands the layer at rest on a car seen for the first time or set down
 *  somewhere else. */
function settle(motion: CarMotion, car: MotionCar, tickSeconds: number) {
    for (const body of [motion.pitch, motion.roll, motion.heave]) {
        body.at = 0;
        body.speed = 0;
        body.held = 0;
    }
    motion.velocity.copy(car.velocity);
    motion.closing = 0;
    motion.isPowerGrounded = car.isGrounded;
    motion.flashAge = Infinity;
    motion.boost = 0;
    motion.tickAt = tickSeconds;
    motion.isStarted = true;
}

/** Sets `spring` to one of the body's, which passes its rest `seconds`
 *  after its furthest. In the air it is quicker, so a player soon aims a
 *  flight by the car's own attitude. */
function readBodySpring(
    car: MotionCar,
    tuning: Readonly<Tuning>,
    seconds: number,
) {
    spring.target = 0;
    spring.damping = tuning.motionDamping;
    spring.rate = readSpringRate(
        car.isGrounded ? seconds : Math.min(seconds, airSeconds),
        spring.damping,
    );
}

/** Reads what the car's speed changed by over the `tickSeconds` since the
 *  last tick seen, as the place each spring is pushed to until the next
 *  one, so the page's frame rate changes no push. The nose goes up as the
 *  car gathers speed and down as it brakes, the outside goes down in a turn,
 *  and the body drops by the closing speed the wheels take off it. */
function readPushes(
    motion: CarMotion,
    car: MotionCar,
    tuning: Readonly<Tuning>,
    tickSeconds: number,
) {
    const { pitch, roll, heave } = motion;
    change.copy(car.velocity).sub(motion.velocity);
    motion.velocity.copy(car.velocity);
    pitch.held = 0;
    roll.held = 0;
    heave.held = 0;
    if (car.isGrounded) {
        const gained =
            MathUtils.clamp(change.dot(forward), -mostJolt, mostJolt) /
            tickSeconds;
        pitch.held =
            MathUtils.degToRad(
                gained > 0
                    ? tuning.motionNoseLift / startAcceleration
                    : tuning.motionNoseDive / brakeAcceleration,
            ) * gained;
        roll.held =
            (MathUtils.degToRad(tuning.motionLean / turnAcceleration) *
                MathUtils.clamp(change.dot(right), -mostJolt, mostJolt)) /
            tickSeconds;
    }
    let isTouching = car.isGrounded;
    for (const isDown of motion.isTouching) isTouching ||= isDown;
    const closing = Math.max(0, -up.dot(car.velocity));
    const taken = motion.closing - closing;
    motion.closing = closing;
    if (!isTouching) {
        motion.isAloft = true;
    } else if (taken > 0) {
        readBodySpring(car, tuning, tuning.motionSettleSeconds);
        heave.held =
            (-tuning.motionLandingDip * readReach(spring) * taken) /
            (jumpLandingSpeed * tickSeconds * spring.rate * spring.rate);
        if (motion.isAloft && closing + taken >= landSpeed.least) {
            motion.touchdown = closing + taken;
            motion.isAloft = false;
        }
    }
    if (car.isGrounded && closing < 0.5) motion.isAloft = false;
}

/** A strike older than this on the game clock plays nothing, s: a room's
 *  word replays the page's ticks a round trip late, and a late rumble reads
 *  as a fault. A page drawn at 30 frames a second still reads its strikes
 *  in time. */
const strikeStaleSeconds = 0.1;
/** A strike within this of the last one read is the same strike, s: a
 *  correction that moves it a tick or two never starts the rumble again,
 *  and the rumble lasts 70 ms. */
const strikeRepeatSeconds = 0.1;
/** A strike within this of the last one read out, s, and under this share
 *  of its speed, is its rebound: a car that lands on its roof meets the
 *  floor again 0.13 to 0.38 s later at 0.41 to 0.72 of the speed, over
 *  120 boosted side-wall rides of the sprung step (measured 2026-12-06). */
const reboundSeconds = 0.4;
const reboundShare = 0.75;

/** Reads a hull strike the page's record shows for the first time. A car
 *  that lands on its wheels keeps its hull off the court, even from 15 m
 *  (test/views/car/carMotion.test.ts), so that is the touchdown's alone. */
function readHullStrike(
    motion: CarMotion,
    strike: Readonly<HullStrike> | null,
    tickSeconds: number,
) {
    motion.hullStrikeSpeed = 0;
    if (!strike || strike.atSeconds <= motion.hullStrikeReadAtSeconds) return;
    const isRepeat =
        strike.atSeconds - motion.hullStrikeReadAtSeconds < strikeRepeatSeconds;
    const isRebound =
        strike.atSeconds - motion.hullStrikeHeardAtSeconds < reboundSeconds &&
        strike.speed < motion.hullStrikeHeardSpeed * reboundShare;
    motion.hullStrikeReadAtSeconds = strike.atSeconds;
    if (
        isRepeat ||
        isRebound ||
        tickSeconds - strike.atSeconds > strikeStaleSeconds
    )
        return;
    motion.hullStrikeSpeed = strike.speed;
    motion.hullStrikeHeardAtSeconds = strike.atSeconds;
    motion.hullStrikeHeardSpeed = strike.speed;
}

/** Moves the body's springs on by the frame, each toward where its push
 *  and a lit boost hold it. */
function stepBody(
    motion: CarMotion,
    car: MotionCar,
    tuning: Readonly<Tuning>,
    seconds: number,
) {
    readBodySpring(car, tuning, tuning.motionLeanSeconds);
    spring.target = motion.pitch.held;
    if (car.isGrounded && car.isBoosting)
        spring.target += MathUtils.degToRad(tuning.motionBoostLift);
    stepMotionSpring(motion.pitch, spring, seconds);
    spring.target = motion.roll.held;
    //  A powerslide grips little sideways, so the turn's own lean fades as
    //  it slides: the body leans onto the side it slides toward instead.
    if (car.isGrounded && car.slide > 0)
        spring.target -=
            MathUtils.degToRad(tuning.motionSlideLean) *
            car.slide *
            MathUtils.clamp(right.dot(car.velocity) / slideLeanSpeed, -1, 1);
    stepMotionSpring(motion.roll, spring, seconds);
    readBodySpring(car, tuning, tuning.motionSettleSeconds);
    spring.target = motion.heave.held;
    stepMotionSpring(motion.heave, spring, seconds);
}

/** Draws the body where its springs stand, raised where a wheel would pass
 *  the model's travel or the sand's give, and trembling as it idles. */
function holdInTravel(
    motion: CarMotion,
    car: MotionCar,
    { springs, hubs, travel, tuning, isStaged }: CarMotionFrame,
) {
    const { drawn } = motion;
    const scale = tuning.carMotion;
    drawn.pitch = MathUtils.clamp(scale * motion.pitch.at, -mostTurn, mostTurn);
    drawn.roll = MathUtils.clamp(scale * motion.roll.at, -mostTurn, mostTurn);
    drawn.heave = Math.max(scale * motion.heave.at, -mostDrop);
    if (car.isGrounded && !isStaged) {
        const amount =
            scale * 0.001 * tuning.motionTremble * (0.6 + 0.4 * motion.power);
        drawn.heave += amount * Math.sin(motion.seconds * trembleFast);
        //  A small roll moves bright reflections across the hood. Keep the
        //  engine vibration mostly vertical so the highlights stay steady.
        drawn.roll += 0.5 * amount * Math.sin(motion.seconds * trembleSlow);
    }
    if (!travel || !springs) return;
    let raise = 0;
    for (let index = 0; index < hubs.length; index++) {
        //  The least this corner may move, 0 where the springs alone are
        //  past the travel.
        const least = Math.min(
            0,
            -(travel.bump + sandGive) - (springs[index] ?? 0),
        );
        raise = Math.max(raise, least - readCornerRise(drawn, hubs[index]));
    }
    drawn.heave += raise;
}

/** Scratch to turn a corner of the box. */
const turnedCorner = new Vector3();
const drawnTurn = new Euler();

/** How far the drawn body takes the box's furthest corner from where the
 *  physics holds it, metres, as the car's view turns its shell by pitch
 *  and roll and lifts it by heave. */
function readMostLeave({ pitch, roll, heave }: CarMotion["drawn"]) {
    drawnTurn.set(pitch, 0, roll);
    let most = 0;
    //  Read here, not as the module loads: the car's module names the
    //  view that imports this one.
    for (const corner of strikeBoxCorners) {
        turnedCorner.copy(corner).applyEuler(drawnTurn);
        turnedCorner.y += heave;
        most = Math.max(most, turnedCorner.sub(corner).length());
    }
    return most;
}

/** Scales the drawn body's move down until no corner of the box leaves
 *  where the physics holds it by more than its key. A smaller move keeps
 *  every tyre inside the travel `holdInTravel` held it to, since that
 *  only raised a body that went down. */
function holdNearBox(motion: CarMotion, tuning: Readonly<Tuning>) {
    const { drawn } = motion;
    const most = tuning.motionMostLeave;
    //  The corners move by the sines of the turns, a little under their
    //  share, so a second pass closes what the first leaves.
    for (let pass = 0; pass < 3; pass++) {
        const leave = readMostLeave(drawn);
        if (leave <= most) return;
        const share = most / leave;
        drawn.pitch *= share;
        drawn.roll *= share;
        drawn.heave *= share;
    }
}

/** How far the drawn body lifts the corner over `hub`, metres. */
function readCornerRise(
    { pitch, roll, heave }: CarMotion["drawn"],
    hub: { readonly x: number; readonly z: number } | undefined,
) {
    if (!hub) return heave;
    return heave - hub.z * Math.sin(pitch) + hub.x * Math.sin(roll);
}

/** Hangs each wheel where the physics has it, less the body's own drawn
 *  move, so a tyre stays on the court as the body moves over it. A wheel
 *  pushed up follows at once, and one that leaves the court falls to its
 *  stop over its own time. */
function hangWheels(
    motion: CarMotion,
    car: MotionCar,
    { springs, hubs, travel, tuning }: CarMotionFrame,
    seconds: number,
) {
    const { drops, drawn } = motion;
    for (let index = 0; index < drops.length; index++) {
        const wanted = MathUtils.clamp(
            (springs?.[index] ?? 0) + readCornerRise(drawn, hubs[index]),
            -(travel?.bump ?? Infinity),
            travel?.droop ?? Infinity,
        );
        const held = drops[index] ?? 0;
        drops[index] =
            car.isGrounded || wanted <= held || tuning.motionWheelSeconds <= 0
                ? wanted
                : //  Within 5% of the stop by the time given.
                  MathUtils.damp(
                      held,
                      wanted,
                      3 / tuning.motionWheelSeconds,
                      seconds,
                  );
    }
}

/** Rolls the treads with the court, the rear ones faster on a hard start,
 *  and spins them by the throttle in the air. */
function rollWheels(
    motion: CarMotion,
    car: MotionCar,
    along: number,
    seconds: number,
) {
    if (car.isGrounded) {
        motion.treadFront = along;
        motion.treadRear =
            along +
            startSpin * Math.sign(car.wheelDrive) * readStart(motion, along);
    } else {
        const wanted = airTread * Math.sign(car.wheelDrive) * motion.power;
        motion.treadFront = MathUtils.damp(
            motion.treadFront,
            wanted,
            airTreadRate,
            seconds,
        );
        motion.treadRear = MathUtils.damp(
            motion.treadRear,
            wanted,
            airTreadRate,
            seconds,
        );
    }
    motion.rolledFront += motion.treadFront * seconds;
    motion.rolledRear += motion.treadRear * seconds;
}

/** The driver's brake, 0 or 1. The physics brakes a share of its most on a
 *  coast, and its most to hold a car still with no key down. */
function readBrake(car: MotionCar, along: number, tuning: Readonly<Tuning>) {
    if (!car.isGrounded || Math.abs(along) < heldSpeed) return 0;
    const most = (tuning.brakeDeceleration * 3) / 4;
    return car.wheelBrake > most * fullBrake ? 1 : 0;
}

/** How hard a start this is: the drive's share, gone by 6 m/s. */
function readStart(motion: CarMotion, along: number) {
    return motion.power * MathUtils.clamp(1 - Math.abs(along) / 6, 0, 1);
}

/** The throttle's pops, the brake, the plume's growth and the sand off the
 *  driven wheels. */
function answerThrottle(
    motion: CarMotion,
    car: MotionCar,
    { along, tuning }: { along: number; tuning: Readonly<Tuning> },
    seconds: number,
) {
    //  The record's drive is one wheel's of four, and a quarter of that
    //  with fewer than three wheels down.
    const power = MathUtils.clamp(
        (Math.abs(car.wheelDrive) * (car.isGrounded ? 4 : 16)) /
            tuning.throttleAcceleration,
        0,
        1,
    );
    motion.brake = readBrake(car, along, tuning);
    //  A brake ends a throttle's pops, and so does leaving the court.
    if (motion.brake > 0 || !car.isGrounded) motion.flashAge = Infinity;
    //  On the court alone: a forward flip's key is a throttle in the air,
    //  and a pop there would draw over the flip's fire.
    const isPressed =
        car.wheelDrive > 0 &&
        car.isGrounded &&
        motion.isPowerGrounded &&
        power - motion.power >= pressPower;
    if (isPressed && motion.firedAge > flashEvery) {
        motion.flashAge = 0;
        motion.firedAge = 0;
    }
    motion.isPowerGrounded = car.isGrounded;
    motion.power = power;
    motion.boost = car.isBoosting
        ? Math.min(
              1,
              Math.max(motion.boost, boostFrom) +
                  ((1 - boostFrom) * seconds) / boostGrowSeconds,
          )
        : Math.max(0, motion.boost - seconds / boostDieSeconds);
    //  Sand flies off the rear tyres where they push hard or slide.
    const sideways = Math.abs(right.dot(car.velocity));
    const speed = Math.abs(along);
    motion.sand = motion.isOnSand
        ? Math.max(
              readStart(motion, along),
              rollingSand * Math.min(1, speed / rollingSandSpeed),
              MathUtils.clamp((sideways - 1.5) / 6, 0, 1),
              brakeSand * motion.brake * Math.min(1, speed / 4),
          )
        : 0;
}

/** The keys the car's own effects read beyond the drawn motion's. */
export type CarEffectTuning = Pick<
    Tuning,
    "motionBoostStart" | "motionSpeedTrailFrom" | "motionSpeedTrailSeconds"
>;

/** The car's effect keys from `tuning`: a record with no such key, such as
 *  one a room kept from before the keys, takes the default. */
export function readCarEffectTuning(
    tuning: Partial<CarEffectTuning>,
): CarEffectTuning {
    return {
        motionBoostStart:
            tuning.motionBoostStart ?? tuningDefaults.motionBoostStart,
        motionSpeedTrailFrom:
            tuning.motionSpeedTrailFrom ?? tuningDefaults.motionSpeedTrailFrom,
        motionSpeedTrailSeconds:
            tuning.motionSpeedTrailSeconds ??
            tuningDefaults.motionSpeedTrailSeconds,
    };
}
