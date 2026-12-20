import {
    arcCosine,
    cosine,
    FlightTrait,
    measureLength,
    readControlled,
    readFlight,
    readGameSeconds,
    readInput,
    readSecondsSince,
    readTrait,
    setTrait,
    sine,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { isKindOpen } from "../lobby/lobbyRecord";
import { readArena } from "../arena/arena";
import { CourtSwitch, createCourtCache } from "../arena/courts";
import { readArenaNumbers } from "../arena/dimensions";
import { BallTrait, findBall, holdBall } from "../ball/ball";
import { readTickHits } from "../ball/liveHits";
import { HitGrade } from "../ball/hitRule";
import { readSetDome } from "../ball/setDome";
import { addBot, readBots, scriptBot } from "../bots/botDrivers";
import { findBotCar } from "../bots/court";
import { recover } from "../bots/driving";
import { BotRole } from "../bots/roles";
import {
    CarTrait,
    facingBlueYaw,
    isJumpedOff,
    noRoll,
    readCarStance,
    resetCar,
    setCarFromRoom,
    type CarState,
} from "../car/car";
import { isCarStrikeReady } from "../car/cars";
import { FlipMode } from "../car/flipAssist";
import { driving, restingControls, type CarControls } from "../car/inputs";
import { MathUtils, Vector3, type Vector3Like } from "three";
import type { Tuning } from "../tuning/defaults";
import { readAppliedTuning } from "../tuning/tuning";
import {
    LessonId,
    LessonTrait,
    PracticePhase,
    RepOutcome,
    RepReason,
} from "./activity";
import {
    BallSupport,
    readBallSupport,
    watchBall,
    type BallSample,
    type BallSampleHit,
    type BallWatch,
} from "./ballSupport";

//  Learn to play's six steps on the real court: each one's start, the one
//  thing it asks, and the room's judgement of each rep. The controls come
//  first on an open court, then the ball, as Rocket League's first launch
//  teaches drive, boost, jump and the flip into the ball. Every clear is
//  the room's: the judgement below reads the room's own car, hits and
//  landings, and no command reports one. A clear miss, such as a car past
//  its target, is the room's too, so the player is always put back facing
//  it. Time alone is never a miss: a player may wait and read.

/** Where an exercise puts the car and the ball. */
export interface LessonPose {
    car: { x: number; z: number; yaw: number };
    /** Where the ball waits for its feed, or null where a match places it. */
    ball: { x: number; y: number; z: number } | null;
}

/** The yaw that faces the net from the orange half. */
const facingNet = facingBlueYaw;

/** The ball's place for the flip and the lift, and the car's behind it. */
function readHeldPose(
    tuning: Readonly<Tuning>,
    {
        height,
        fromNet,
        runUp,
    }: { height: number; fromNet: number; runUp: number },
): LessonPose {
    return {
        car: { x: -(fromNet + runUp), z: 0, yaw: facingNet },
        ball: { x: -fromNet, y: Math.max(height, tuning.ballRadius), z: 0 },
    };
}

/** The drive's three rings on the sand, in the order they are taken: a
 *  place on the court's ground, metres along the court and across it. The
 *  first straight ahead of the start, the next two a gentle turn each,
 *  all framed by the chase camera ahead of the car. */
export const driveRings: readonly { x: number; z: number }[] = [
    { x: -24, z: 0 },
    { x: -17, z: 4 },
    { x: -10, z: 0 },
];

/** How near a ring's centre the car's centre passes to take it, metres:
 *  half the ring's 6 m width. */
export const driveRingRadius = 3;

/** The boost's gate: its middle on the court's ground, and the width
 *  between its posts, metres. It stands square across the car's path, 22 m
 *  ahead of the start, so the step is one verb, the boost. */
export const boostGate = { x: -12, z: 0, width: 8 } as const;

/** Where the car starts the drive and the boost, metres from the net. */
const driveStart = 32;
const boostStart = 34;

/** Metres from the net the set's ball waits, near enough that Kai's
 *  spike from its place clears the net's top: by about 0.5 m, and 1.3 m
 *  on a set pressed past the ball (test/practice/kaiSmash.test.ts). */
const setBallFromNet = 5;

/** Kai's place in the set: metres from the ball, and the angle off the
 *  court's length it waits at, from the player's right. Beside the ball,
 *  Kai climbs almost straight up with a short boost and flips across into
 *  it, so the ball camera keeps Kai right of the ball through the drive and
 *  on every tick of the last 1.5 s before its hit
 *  (test/practice/lessonFraming.test.ts). */
const kaiStand = {
    distance: 6,
    angleRadians: MathUtils.degToRad(50),
} as const;
/** Metres a new bot may stand off Kai's place before it is put there. */
const kaiPlacedNear = 0.5;

/** A place on the court's ground, metres along it and across it. */
interface Spot {
    x: number;
    z: number;
}

/** The yaw that faces `to`, nearer the far end than `from`. */
function faceSpot(from: Spot, to: Spot) {
    const across = to.z - from.z;
    return -arcCosine(-across / measureLength(to.x - from.x, across));
}

/** Where the car starts for the drive's ring `beat`, the rings before it
 *  taken: the drive's start, then the ring before, facing the next. */
function readDriveStart(beat: number) {
    const from = driveRings[beat - 1] ?? { x: -driveStart, z: 0 };
    const ring = driveRings[beat] ?? boostGate;
    return { ...from, yaw: faceSpot(from, ring) };
}

/** Where the ball rests while a step needs none: on the sand across the
 *  net, ahead of the player, out of every path the step drives. */
function readRestingBall(tuning: Readonly<Tuning>) {
    return { x: 24, y: tuning.ballRadius, z: 0 };
}

/** Where `lessonId` starts the car and holds the ball on the applied
 *  court and tuning, with `beat` of its parts done. */
export function readLessonPose(
    world: World,
    lessonId: LessonId,
    beat = 0,
): LessonPose {
    const tuning = readAppliedTuning(world);
    switch (lessonId) {
        case LessonId.Drive:
            return { car: readDriveStart(beat), ball: readRestingBall(tuning) };
        case LessonId.Boost:
            return {
                car: { x: -boostStart, z: boostGate.z, yaw: facingNet },
                ball: readRestingBall(tuning),
            };
        case LessonId.Set: {
            const car = { x: -tuning.lessonSetFromNet, z: 0, yaw: facingNet };
            const stance = readCarStance(tuning);
            const roof = stance.boxHeight + stance.boxHalfHeight;
            const clean = readSetDome(tuning.setCleanReach, tuning);
            // Halfway up the clean window, clear of the roof as the car drives under.
            return {
                car,
                ball: {
                    x: -setBallFromNet,
                    y: roof + (tuning.ballRadius + clean.height) / 2,
                    z: 0,
                },
            };
        }
        //  The flip on open sand, then the same flip into the ball.
        case LessonId.Flip: {
            const pose = readHeldPose(tuning, {
                height: tuning.lessonFlipHeight,
                fromNet: tuning.lessonFlipFromNet,
                runUp: tuning.lessonFlipRunUp,
            });
            return beat > 0 ? pose : { ...pose, ball: readRestingBall(tuning) };
        }
        case LessonId.Lift:
            return readHeldPose(tuning, {
                height: tuning.lessonLiftHeight,
                fromNet: tuning.lessonLiftFromNet,
                runUp: tuning.lessonRunUp,
            });
        case LessonId.Smash:
            return readHeldPose(tuning, {
                height: tuning.lessonSmashHeight,
                fromNet: tuning.lessonSmashFromNet,
                runUp: tuning.lessonSmashRunUp,
            });
        //  The earlier tutorial's steps, which the room refuses to start.
        case LessonId.Serve:
        case LessonId.Receive:
        case LessonId.Rally:
            return {
                car: { x: tuning.practiceSpawnX, z: 0, yaw: facingNet },
                ball: null,
            };
    }
}

/** What the room remembers of the rep under way, between ticks. Kept
 *  beside the world rather than in a trait: the room alone reads it, and
 *  the contract's records already carry what a page shows.
 *  ponytail: a room restored from its checkpoint mid-rep forgets it, so
 *  that rep is never judged and the player's Retry starts a new one. An
 *  authority trait would carry it across, after the contract's freeze. */
interface LessonRun {
    repEpoch: number;
    startedAtSeconds: number;
    /** The player's car touched the ball this rep. */
    isTouched: boolean;
    /** A held ball's step: when the player's first touch came, and when
     *  the touch the step asks for, an airborne one, after a flip in the
     *  flip and the smash. */
    touchedAtSeconds: number | null;
    clearedAtSeconds: number | null;
    /** When the player's latest touch came, which a ball stopped on the
     *  net waits from. */
    lastTouchAtSeconds: number | null;
    /** What holds the ball up, read each tick from the rep's start. */
    ball: BallWatch | null;
    /** The boost: where along the court the car stood at the last judge,
     *  so a pass through the gate's line is seen between two ticks, and
     *  whether the player boosted since this rep began. */
    lastCarX: number | null;
    isBoosted: boolean;
    /** The learner flew beneath the waiting ball before clearing its height. */
    flewUnder: boolean;
    /** When the car left the floor, null on it, and when its latest flip
     *  began, null before one. */
    airborneAtSeconds: number | null;
    flippedAtSeconds: number | null;
    /** The car's second press went to a double jump in this rep, which
     *  leaves it no flip before it lands. */
    isDoubleJumped: boolean;
    /** The set: when the player's set went up, whether Kai has started
     *  the boost it holds to the spike, pressed its flip, and hit the
     *  ball. */
    setAtSeconds: number | null;
    isKaiBoosting: boolean;
    isKaiFlipping: boolean;
    isKaiHit: boolean;
    /** Seconds after the set that Kai meets it, planned on its first tick
     *  in the air, null before. */
    kaiMeetSeconds: number | null;
}

//  Each court's lesson keeps its own run: two players' private lessons
//  share the room's world, and the systems step one court at a time.
const runs = createCourtCache<LessonRun | undefined>();

function readPlayerCar(world: World, player: PlayerEntity | null) {
    if (!player) return null;
    const [car] = readControlled(world, player, CarTrait);
    return car ?? null;
}

interface LessonPoseOptions {
    player: PlayerEntity | null;
    lessonId: LessonId;
    /** The generation of the rep that begins now. */
    repEpoch: number;
    /** The step's parts done already, which its start goes on from. */
    beat: number;
}

/** Puts the car and the ball where `lessonId` starts, and judges the rep
 *  from now. No step runs a referee: the caller has ended any match
 *  before. */
export function poseLesson(
    step: AuthoritativeStep,
    { player, lessonId, repEpoch, beat }: LessonPoseOptions,
) {
    const { world } = step;
    runs.set(world, undefined);
    const car = readPlayerCar(world, player);
    const pose = readLessonPose(world, lessonId, beat);
    const ball = findBall(world);
    if (car) {
        resetCar(step, car, pose.car);
        //  A jump still held from the last try is no new press.
        setCarFromRoom(step, car, {
            isJumpDown: readInput(car, driving.inputs.jump),
        });
    }
    if (lessonId === LessonId.Set) placeKai(step);
    if (pose.ball) holdBall(step, pose.ball);
    if (ball) setTrait(step, ball, BallTrait, { returnsToHold: false });
    if (!player) return;
    runs.set(world, {
        repEpoch,
        startedAtSeconds: readGameSeconds(step),
        isTouched: false,
        touchedAtSeconds: null,
        clearedAtSeconds: null,
        lastTouchAtSeconds: null,
        ball: null,
        lastCarX: null,
        isBoosted: false,
        flewUnder: false,
        airborneAtSeconds: null,
        flippedAtSeconds: null,
        isDoubleJumped: false,
        setAtSeconds: null,
        isKaiBoosting: false,
        isKaiFlipping: false,
        isKaiHit: false,
        kaiMeetSeconds: null,
    });
}

/** Kai, the partner bot the set goes up to, or null while no seat or
 *  switch lets one play. */
function findKai(world: World) {
    const kai = readBots(world).find(({ role }) => role === BotRole.Partner);
    const car = kai && findBotCar(world, kai.bot);
    return kai && car ? { bot: kai.bot, car } : null;
}

/** Where Kai waits in the set: back from the ball and to the right of a
 *  player facing the net, whose right is the court's +z. */
function readKaiPlace(world: World): Spot | null {
    const { ball } = readLessonPose(world, LessonId.Set);
    if (!ball) return null;
    const { distance, angleRadians } = kaiStand;
    return {
        x: ball.x - distance * cosine(angleRadians),
        z: ball.z + distance * sine(angleRadians),
    };
}

/** Puts Kai at rest at its place, facing the set's ball. */
function placeKai(step: AuthoritativeStep) {
    const kai = findKai(step.world);
    const { ball } = readLessonPose(step.world, LessonId.Set);
    const at = readKaiPlace(step.world);
    if (!kai || !ball || !at) return;
    resetCar(step, kai.car, { ...at, yaw: faceSpot(at, ball) });
}

/** A rep's end, as the room judged it. */
export interface LessonVerdict {
    /** A part of the step done is a milestone: the step goes on from its
     *  next part's own start. */
    outcome: RepOutcome.Clear | RepOutcome.Miss | RepOutcome.Milestone;
    reason: RepReason;
}

interface JudgeContext {
    step: AuthoritativeStep;
    record: Entity;
    /** The step's parts done before this tick, as the record holds it. */
    beat: number;
    run: LessonRun;
    player: PlayerEntity;
    playerCar: Entity;
    ball: Entity;
    tuning: Readonly<Tuning>;
}

/** The ball's flight this tick: where it is, and whether it came down
 *  since `sinceSeconds`, and where. */
function readBallState(
    step: AuthoritativeStep,
    ball: Entity,
    sinceSeconds: number,
) {
    const flown = readFlight(step, ball);
    if (!flown) return null;
    const landedAt = flown.landedAtSeconds;
    const hasLanded =
        !flown.isHeld && landedAt !== null && landedAt >= sinceSeconds;
    return {
        x: flown.position.x,
        y: flown.position.y,
        z: flown.position.z,
        isHeld: flown.isHeld,
        landedX: hasLanded
            ? (readFlight(step.world, ball, { atSeconds: landedAt })?.position
                  .x ?? flown.position.x)
            : null,
    };
}

/** Whether the ball stands past the net wall, over the far half. */
function isAcross(x: number, tuning: Readonly<Tuning>, world: World) {
    const court = readArena(world) ?? readArenaNumbers(tuning);
    return x > court.netThickness / 2;
}

/** The ball on this tick, as the support reads it. */
function sampleBall(
    step: AuthoritativeStep,
    ball: Entity,
    flown: NonNullable<ReturnType<typeof readFlight>>,
): BallSample {
    const flight = readTrait(ball, FlightTrait);
    const hits: BallSampleHit[] = [];
    for (const record of readTickHits(step, ball)) {
        const car = record.car && readTrait(record.car, CarTrait);
        if (!car) continue;
        hits.push({
            grade: record.grade,
            launch: record.launch,
            isCarGrounded: car.isGrounded,
            carSpeed: car.velocity.length(),
        });
    }
    return {
        now: readGameSeconds(step),
        isHeld: flown.isHeld,
        launches: flight?.launches ?? 0,
        launchY: flight?.position.y ?? flown.position.y,
        landedAtSeconds: flown.landedAtSeconds,
        x: flown.position.x,
        y: flown.position.y,
        speed: flown.velocity.length(),
        hits,
    };
}

/** Reads what holds the ball up this tick into `run`, for the verdict and
 *  for the placement after it, and answers it. */
function noteBall(step: AuthoritativeStep, run: LessonRun, ball: Entity) {
    const flown = readFlight(step, ball);
    if (!flown) return BallSupport.Held;
    const tuning = readAppliedTuning(step.world);
    const court = readArena(step.world) ?? readArenaNumbers(tuning);
    run.ball = watchBall(run.ball, sampleBall(step, ball, flown), {
        netHeight: court.netHeight,
        netThickness: court.netThickness,
        ballRadius: tuning.ballRadius,
    });
    return readBallSupport(run.ball, readGameSeconds(step));
}

/** One accepted hit on the ball: the car, the hit's grade and the
 *  ball's launch count at the launch it made. */
interface BallHit {
    car: Entity;
    grade: HitGrade;
    launch: number;
}

/** This tick's hits, read into these in the step: the list and the
 *  records it reuses. */
const ballHits: BallHit[] = [];
const ballHitPool: BallHit[] = [];

/** This tick's accepted hits on the ball, in the events' order, in a list
 *  the next call reuses: every launch's, since a rep's serve stays its
 *  evidence past the dead ball's hop that launches the ball again on the
 *  same tick. */
function readBallHits(step: AuthoritativeStep, ball: Entity) {
    ballHits.length = 0;
    for (const record of readTickHits(step, ball)) {
        if (!record.car) continue;
        const hit = (ballHitPool[ballHits.length] ??= {
            car: record.car,
            grade: record.grade,
            launch: record.launch,
        });
        hit.car = record.car;
        hit.grade = record.grade;
        hit.launch = record.launch;
        ballHits.push(hit);
    }
    return ballHits;
}

/** Reads what the player's car did this tick into `run`: a boost in this
 *  rep, its time off the floor and its latest flip. */
function noteCar(step: AuthoritativeStep, run: LessonRun, playerCar: Entity) {
    const car = readTrait(playerCar, CarTrait);
    if (!car) return;
    const now = readGameSeconds(step);
    //  The held input as well as the thrust, so a press counts on an empty
    //  bar too.
    run.isBoosted ||=
        car.isBoosting || readInput(playerCar, driving.inputs.boost);
    run.airborneAtSeconds = car.isGrounded
        ? null
        : (run.airborneAtSeconds ?? now);
    if (
        car.rollStartSeconds !== noRoll &&
        car.rollStartSeconds >= run.startedAtSeconds
    )
        run.flippedAtSeconds = car.rollStartSeconds;
    run.isDoubleJumped ||=
        car.secondJumpSeconds !== noRoll &&
        car.secondJumpSeconds >= run.startedAtSeconds;
}

/** Metres past its target, beside the straight way to it, and back from
 *  its start, that the car has clearly missed it. */
const missedPast = 4.5;
const missedAside = 10;
const missedBack = 8;

/** Whether a car at `at` has clearly missed `target` on its way there from
 *  `from`: past it, wide of it, or driven off the other way. */
function hasMissed(at: Spot, from: Spot, target: Spot, past = missedPast) {
    const wayX = target.x - from.x;
    const wayZ = target.z - from.z;
    const length = measureLength(wayX, wayZ);
    const toX = at.x - target.x;
    const toZ = at.z - target.z;
    const along = (toX * wayX + toZ * wayZ) / length;
    const aside = Math.abs(toX * wayZ - toZ * wayX) / length;
    return (
        along > past || aside > missedAside || along < -(length + missedBack)
    );
}

const missed: LessonVerdict = {
    outcome: RepOutcome.Miss,
    reason: RepReason.None,
};

/** A press that spent the flip, or the take-off, the step needed. */
const mispressed: LessonVerdict = {
    outcome: RepOutcome.Miss,
    reason: RepReason.Press,
};

/** Whether `car` meets the ball in the air, after a flip where `isFlip`. */
function isAirborneTouch(car: Entity, isFlip: boolean) {
    const state = car.get(CarTrait);
    if (!state || state.isGrounded) return false;
    return !isFlip || state.flipsSpent > 0;
}

/** Writes the step's parts done. */
function writeBeat({ step, record }: JudgeContext, beat: number) {
    setTrait(step, record, LessonTrait, { beat });
}

/** The drive: the car's centre through each ring in turn. A ring the car
 *  passes by puts the player back behind it, the rings before it kept. */
function judgeDrive(context: JudgeContext): LessonVerdict | null {
    const { playerCar, beat } = context;
    const centre = readTrait(playerCar, CarTrait)?.centre;
    const ring = driveRings[beat];
    if (!centre || !ring) return null;
    if (measureLength(centre.x - ring.x, centre.z - ring.z) > driveRingRadius)
        return hasMissed(centre, readDriveStart(beat), ring) ? missed : null;
    writeBeat(context, beat + 1);
    return beat + 1 >= driveRings.length
        ? { outcome: RepOutcome.Clear, reason: RepReason.Crossed }
        : null;
}

/** The boost: the car through the gate after a boost in this rep, however
 *  fast it goes and however long ago the key came up. A pass without one,
 *  which reads as crossed, and a car past the gate's posts are misses. */
function judgeBoost({ run, playerCar }: JudgeContext): LessonVerdict | null {
    const centre = readTrait(playerCar, CarTrait)?.centre;
    if (!centre) return null;
    const before = run.lastCarX;
    run.lastCarX = centre.x;
    if (
        before !== null &&
        before < boostGate.x &&
        centre.x >= boostGate.x &&
        Math.abs(centre.z - boostGate.z) <= boostGate.width / 2
    )
        return {
            outcome: run.isBoosted ? RepOutcome.Clear : RepOutcome.Miss,
            reason: RepReason.Crossed,
        };
    return hasMissed(centre, { x: -boostStart, z: boostGate.z }, boostGate, 1)
        ? missed
        : null;
}

/** How near the net, metres, a car on the open sand runs out of room. */
const openSandEnd = 4;

/** The flip on open sand: any forward flip off a jump of the car's own,
 *  with no ball to meet. A second press that went to a double jump, or to a
 *  flip aside or back, ends the try at once with what it lacked. */
function judgeOpenFlip({ run, playerCar }: JudgeContext): LessonVerdict | null {
    const car = readTrait(playerCar, CarTrait);
    if (!car) return null;
    if (run.flippedAtSeconds !== null)
        return car.rollDirection.y > Math.abs(car.rollDirection.x)
            ? { outcome: RepOutcome.Milestone, reason: RepReason.None }
            : mispressed;
    if (run.isDoubleJumped) return mispressed;
    return car.isGrounded && car.centre.x > -openSandEnd ? missed : null;
}

/** How the player comes to a held ball: on the sand to a jump, as the
 *  flip does, or through the air on the lift and the boost from a start
 *  back, where the ball camera frames the car, the ball and the net, as
 *  the fly and the smash do. */
enum Approach {
    Drive = "drive",
    Fly = "fly",
}

/** How a held ball's step judges a touch: after a flip in the flip and the
 *  smash, any airborne touch in the fly; whether a clearing touch that
 *  leaves the ball on the player's side is still the step done, as in the
 *  flip and the fly, or a miss, as in the smash, which must score; and how
 *  the player comes to the ball. */
interface HeldBallRule {
    isFlip: boolean;
    mustCross: boolean;
    approach: Approach;
}

/** Seconds after a flip that has not met the ball that it never will. */
const flipMissSeconds = 1.1;
/** Metres over the ball that a car still climbing on Space alone has
 *  clearly left it below. */
const flownOver = 3;
/** Metres over the ball that a boosted car still climbing is past every
 *  flip back down into it. */
const flownHigh = 6;

/** What a climb over the waiting ball is read against: the ball, the
 *  step's start and the rep under way. */
interface ClimbContext {
    ball: Vector3Like;
    start: Spot;
    run: LessonRun;
}

/** Whether a car flown in and still climbing over the ball can no longer
 *  flip into it. Space alone, with no boost this rep, only climbs away. A
 *  boosted car may still pitch down and come back onto the ball, so its try
 *  ends once it has gone over and past the ball's centre, or climbs past
 *  `flownHigh`, and never while it still stands behind the ball under
 *  that height (test/practice/lessonPlay.test.ts). */
function hasClimbedClear(
    car: { centre: Vector3Like; velocity: Vector3Like },
    { ball, start, run }: ClimbContext,
) {
    const above = car.centre.y - ball.y;
    if (above <= flownOver || car.velocity.y <= 0) return false;
    if (!run.isBoosted || above > flownHigh) return true;
    const wayX = ball.x - start.x;
    const wayZ = ball.z - start.z;
    const length = measureLength(wayX, wayZ) || 1;
    const along =
        ((car.centre.x - ball.x) * wayX + (car.centre.z - ball.z) * wayZ) /
        length;
    return along > 0;
}

/** Whether the player's try at the waiting ball has clearly missed it: a
 *  flip spent, a car back on the sand past or wide of it, or a car flown
 *  in that went on past it or climbs where no flip reaches it, so a miss
 *  resets before the car reaches the roof. */
function hasMissedHeldBall(
    { step, run, playerCar, beat }: JudgeContext,
    ball: Vector3Like,
    lessonId: LessonId,
    { approach }: HeldBallRule,
) {
    const car = readTrait(playerCar, CarTrait);
    if (!car) return false;
    if (
        run.flippedAtSeconds !== null &&
        readSecondsSince(step, run.flippedAtSeconds) >= flipMissSeconds
    )
        return true;
    const start = readLessonPose(step.world, lessonId, beat).car;
    if (car.isGrounded) return hasMissed(car.centre, start, ball, 2);
    if (approach !== Approach.Fly) return false;
    return (
        hasMissed(car.centre, start, ball) ||
        hasClimbedClear(car, { ball, start, run })
    );
}

/** Whether an Assisted player's jump, not the lift, took the car off. */
function hasJumpedFirst(playerCar: Entity) {
    const car = readTrait(playerCar, CarTrait);
    return (
        !!car &&
        isJumpedOff(car) &&
        readInput(playerCar, driving.inputs.flipAssist)
    );
}

/** A held ball's step: the ball waits held, never timing out, until the
 *  player's touch or a try that clearly missed it. The touch it asks for
 *  is confirmed as it lands, then the ball's flight plays out, and the
 *  result comes as it comes down, so nothing resets a ball still in the
 *  air. */
function judgeHeldBall(
    context: JudgeContext,
    rule: HeldBallRule,
): LessonVerdict | null {
    const { step, run, playerCar, ball, tuning, record } = context;
    const now = readGameSeconds(step);
    //  The latest touch is the shot that lands, so it alone decides
    //  whether the step's touch was made.
    for (const hit of readBallHits(step, ball))
        if (hit.car === playerCar) {
            run.isTouched = true;
            run.touchedAtSeconds ??= now;
            run.lastTouchAtSeconds = now;
            run.clearedAtSeconds = isAirborneTouch(playerCar, rule.isFlip)
                ? (run.clearedAtSeconds ?? now)
                : null;
        }
    const state = readBallState(step, ball, run.startedAtSeconds);
    const lessonId = record.get(LessonTrait)?.lessonId;
    //  With its flip gone, the try is over before it meets the ball. So is
    //  a flown one that jumps off the sand in Assisted, whose one press
    //  strikes only after the lift's own take-off.
    if (
        state?.isHeld &&
        rule.isFlip &&
        (run.isDoubleJumped ||
            (rule.approach === Approach.Fly && hasJumpedFirst(playerCar)))
    )
        return mispressed;
    if (state?.isHeld && lessonId) {
        if (lessonId === LessonId.Lift) {
            const car = playerCar.get(CarTrait);
            if (
                car &&
                !car.isGrounded &&
                car.centre.x >= state.x &&
                car.centre.y < state.y
            )
                run.flewUnder = true;
        }
        if (!hasMissedHeldBall(context, state, lessonId, rule)) return null;
        return run.flewUnder ? mispressed : missed;
    }
    if (
        !state ||
        state.isHeld ||
        run.touchedAtSeconds === null ||
        run.lastTouchAtSeconds === null
    )
        return null;
    //  A ball comes down on the floor, or stops on the net: one in flight
    //  is never judged, however long it flies.
    const isStuck =
        state.landedX === null &&
        run.ball !== null &&
        readBallSupport(run.ball, now) === BallSupport.Net &&
        readSecondsSince(step, run.lastTouchAtSeconds) >=
            tuning.lessonNetRestSeconds;
    if (state.landedX === null && !isStuck) return null;
    //  Only a landing on the far floor is over: a ball on the net is not.
    const isOver =
        state.landedX !== null && isAcross(state.landedX, tuning, step.world);
    if (run.clearedAtSeconds === null)
        return { outcome: RepOutcome.Miss, reason: RepReason.Contact };
    if (isOver) return { outcome: RepOutcome.Clear, reason: RepReason.Crossed };
    return rule.mustCross
        ? { outcome: RepOutcome.Miss, reason: RepReason.Landed }
        : { outcome: RepOutcome.Clear, reason: RepReason.Contact };
}

/** Kai's spike from beside the ball, planned on the set's own flight, which rises
 *  straight up wherever the player pressed:
 *  - `liftSeconds`: after the set, when Kai starts to climb.
 *  - `meetSeconds` and `meetHeight`: Kai meets the ball as it falls back
 *    through this height, or at its top where it never rises so high,
 *    and never later than this after the set. A set pressed past the
 *    ball rises about 2 m less, and met at the latest it falls to 5.6 m,
 *    too low for the spike to clear the net.
 *  - `above` and `short`: metres over the ball's centre and back from it
 *    that Kai's centre aims for then. A quarter metre over the centre,
 *    the flip across from beside the ball drives it down over the net,
 *    where level lands it slow and flat and 0.3 m over puts it into the
 *    net's top.
 *  - `flipLeadSeconds`: Kai flips this long before the contact, so its nose
 *    comes down through the ball.
 *  Each is measured along Kai's level way to the meeting, wherever Kai
 *  comes in from. The ball leaves at about 23 m/s, 0.63 of the cap, 10 to
 *  11 degrees down toward the player's left, and clears the net by 0.3 to
 *  0.8 m: twice the hover spike's speed, short of a long run-up's 29 m/s
 *  (test/practice/kaiSmash.test.ts). */
const kaiSpike = {
    liftSeconds: 0.2,
    meetSeconds: 3,
    meetHeight: 8.8,
    above: 0.25,
    short: 1.8,
    flipLeadSeconds: 0.16,
} as const;
/** Seconds from a ball at `height` rising at `rise` until it falls back
 *  through Kai's meeting height, or until its top where it never gets so
 *  high. */
function readMeetAfter(height: number, rise: number, tuning: Readonly<Tuning>) {
    const gravity = tuning.ballGravity;
    const reach = rise * rise + 2 * gravity * (height - kaiSpike.meetHeight);
    return reach >= 0
        ? (rise + Math.sqrt(reach)) / gravity
        : Math.max(rise, 0) / gravity;
}

/** Seconds after the set that the step moves on, whatever Kai did. */
const kaiMostSeconds = 7;

/** The set, then Kai's smash of that same ball: the player's press sends
 *  it up, Kai runs up, climbs and flips into it on a player's inputs and
 *  the same hit, and the step is done as the ball comes down, whether Kai
 *  met it or not. */
function judgeSet(context: JudgeContext): LessonVerdict | null {
    const { step, run, playerCar, ball, beat, tuning } = context;
    const now = readGameSeconds(step);
    const canPlay = isKindOpen(step.world, CourtSwitch.Rally);
    const kai = canPlay ? findKai(step.world) : null;
    if (canPlay && !kai && beat === 0)
        addBot(step, {
            role: BotRole.Partner,
            sign: -1,
            skill: tuning.lessonPartnerSkill,
        });
    if (beat > 0) return judgeKai(context, kai);
    if (kai) {
        //  A new bot stands at its own place first.
        const centre = readTrait(kai.car, CarTrait)?.centre;
        const place = readKaiPlace(step.world);
        if (
            centre &&
            place &&
            measureLength(centre.x - place.x, centre.z - place.z) >
                kaiPlacedNear
        )
            placeKai(step);
        scriptBot(step.world, kai.bot, {}, now);
    }
    for (const hit of readBallHits(step, ball))
        if (hit.car === playerCar) {
            if (hit.grade === HitGrade.Set) {
                if (!kai)
                    return { outcome: RepOutcome.Clear, reason: RepReason.Set };
                run.setAtSeconds = now;
                writeBeat(context, 1);
                return null;
            }
            run.isTouched = true;
        }
    const state = readBallState(step, ball, run.startedAtSeconds);
    if (state?.landedX !== null && state?.landedX !== undefined)
        return {
            outcome: RepOutcome.Miss,
            reason: run.isTouched ? RepReason.Contact : RepReason.Landed,
        };
    const centre = readTrait(playerCar, CarTrait)?.centre;
    return state?.isHeld &&
        centre &&
        hasMissed(
            centre,
            { x: -tuning.lessonSetFromNet, z: 0 },
            { x: state.x, z: state.z },
        )
        ? missed
        : null;
}

/** What Kai holds this tick, its nose, and its level way to the meeting,
 *  written in place. */
const kaiControls: CarControls = { ...restingControls };
const kaiNose = new Vector3();
const kaiWay = new Vector3();
/** Kai's steering, a full turn per this many radians its nose stands off
 *  the meeting, on the sand and in the air. */
const kaiSteerRadians = 0.25;

/** Kai's inputs for the spike, `sinceSeconds` after the set, as a player
 *  would press them: the lift while the climb would fall short of the
 *  meeting, the boost from the latest moment a full boost still arrives
 *  on time, the flip as the contact comes, then the bots' own recovery
 *  onto the wheels. */
function writeKaiSpike(
    { step, run, ball, tuning }: JudgeContext,
    kai: Entity,
    sinceSeconds: number,
) {
    Object.assign(kaiControls, restingControls);
    kaiControls.flipMode = FlipMode.Assisted;
    //  Read alone: Kai presses keys and never writes its car.
    const car = readTrait(kai, CarTrait) as CarState | undefined;
    const flown = readFlight(step, ball);
    if (!car || !flown) return kaiControls;
    if (run.isKaiHit) {
        recover(car, tuning, kaiControls);
        kaiControls.flipMode = FlipMode.Assisted;
        return kaiControls;
    }
    const { centre, velocity } = car;
    //  Where the set will be at the meeting, from where it is now: the set
    //  rises straight up, so gravity alone carries it there.
    run.kaiMeetSeconds ??=
        sinceSeconds +
        readMeetAfter(flown.position.y, flown.velocity.y, tuning);
    const left = Math.max(
        Math.min(run.kaiMeetSeconds, kaiSpike.meetSeconds) - sinceSeconds,
        0,
    );
    const meetX = flown.position.x + flown.velocity.x * left;
    const meetZ = flown.position.z + flown.velocity.z * left;
    const meetY =
        flown.position.y +
        flown.velocity.y * left -
        0.5 * tuning.ballGravity * left * left;
    //  The level way from Kai to the meeting, which the run-up, the boost
    //  and the flip are measured along wherever Kai comes in from.
    kaiWay.set(meetX - centre.x, 0, meetZ - centre.z);
    const meetDistance = kaiWay.length();
    if (meetDistance > 1e-6) kaiWay.divideScalar(meetDistance);
    const closing = velocity.dot(kaiWay);
    //  The lift: until the coast after it would top out over the meeting,
    //  under gravity less what the boost, held to the contact, gives back
    //  along a nose tipped up.
    const rise = Math.max(velocity.y, 0);
    const nose = kaiNose.set(0, 0, -1).applyQuaternion(car.rotation);
    const pull = tuning.carGravity - tuning.airBoostAcceleration * nose.y;
    const coastTop =
        pull > 0 ? centre.y + (rise * rise) / (2 * pull) : Infinity;
    kaiControls.lift =
        sinceSeconds >= kaiSpike.liftSeconds &&
        coastTop < meetY + kaiSpike.above;
    //  The steering keeps the nose on the meeting, as the set rises where
    //  the player pressed rather than where the ball waited: right where
    //  the meeting stands right of the nose.
    const level = measureLength(nose.x, nose.z) || 1;
    const across = (nose.z * kaiWay.x - nose.x * kaiWay.z) / level;
    const along = (nose.x * kaiWay.x + nose.z * kaiWay.z) / level;
    const off = arcCosine(MathUtils.clamp(along, -1, 1));
    kaiControls.steer = MathUtils.clamp(
        (-Math.sign(across) * off) / kaiSteerRadians,
        -1,
        1,
    );
    //  The boost: held from when a full boost from here just arrives at
    //  the meeting, so Kai comes in as fast as the run-up allows.
    const ahead = meetDistance - kaiSpike.short;
    run.isKaiBoosting ||=
        ahead >=
        closing * left + 0.5 * tuning.airBoostAcceleration * left * left;
    kaiControls.boost = run.isKaiBoosting;
    //  The flip: once the strike is in reach and the ball a flip's lead
    //  ahead at Kai's speed, held from then on.
    const toBall =
        measureLength(
            flown.position.x - centre.x,
            flown.position.z - centre.z,
        ) - kaiSpike.short;
    run.isKaiFlipping ||=
        toBall <= Math.max(closing, 0) * kaiSpike.flipLeadSeconds &&
        isCarStrikeReady(step.world, kai, readGameSeconds(step));
    kaiControls.jump = run.isKaiFlipping;
    return kaiControls;
}

/** Kai's part of the set: the run-up spike, then the landing. */
function judgeKai(
    context: JudgeContext,
    kai: ReturnType<typeof findKai>,
): LessonVerdict | null {
    const { step, run, ball, tuning } = context;
    const now = readGameSeconds(step);
    const since = now - (run.setAtSeconds ?? now);
    if (kai) {
        for (const hit of readBallHits(step, ball))
            run.isKaiHit ||= hit.car === kai.car;
        scriptBot(
            step.world,
            kai.bot,
            writeKaiSpike(context, kai.car, since),
            now,
        );
    }
    const state = readBallState(step, ball, run.setAtSeconds ?? now);
    const landedX = state?.landedX ?? null;
    if (landedX === null && since < kaiMostSeconds) return null;
    return {
        outcome: RepOutcome.Clear,
        reason:
            run.isKaiHit &&
            landedX !== null &&
            isAcross(landedX, tuning, step.world)
                ? RepReason.Handoff
                : RepReason.Set,
    };
}

/** What holds the court's ball up, which a placement waits on so it
 *  never resets a ball in the air: held, on the floor, resting on the
 *  net, or come down on a stopped car. Read on each tick of a result, as
 *  it watches the ball. */
export function readLessonBallSupport(step: AuthoritativeStep) {
    const ball = findBall(step.world);
    const run = runs.get(step.world);
    if (!ball) return BallSupport.Held;
    if (!run) {
        const flown = readFlight(step, ball);
        return flown?.isHeld ? BallSupport.Held : BallSupport.Air;
    }
    return noteBall(step, run, ball);
}

/** The room's judgement of the running rep this tick, or null while it
 *  is still in play. */
export function judgeLesson(
    step: AuthoritativeStep,
    { record, player }: { record: Entity; player: PlayerEntity | null },
): LessonVerdict | null {
    const lesson = record.get(LessonTrait);
    const run = runs.get(step.world);
    const ball = findBall(step.world);
    const playerCar = readPlayerCar(step.world, player);
    if (
        !lesson ||
        lesson.phase !== PracticePhase.Running ||
        !run ||
        run.repEpoch !== lesson.repEpoch ||
        !ball ||
        !player ||
        !playerCar
    )
        return null;
    noteBall(step, run, ball);
    noteCar(step, run, playerCar);
    const context: JudgeContext = {
        step,
        record,
        beat: lesson.beat,
        run,
        player,
        playerCar,
        ball,
        tuning: readAppliedTuning(step.world),
    };
    switch (lesson.lessonId) {
        case LessonId.Drive:
            return judgeDrive(context);
        case LessonId.Boost:
            return judgeBoost(context);
        case LessonId.Flip:
            return lesson.beat === 0
                ? judgeOpenFlip(context)
                : judgeHeldBall(context, {
                      isFlip: true,
                      mustCross: false,
                      approach: Approach.Drive,
                  });
        case LessonId.Lift:
            return judgeHeldBall(context, {
                isFlip: false,
                mustCross: false,
                approach: Approach.Fly,
            });
        case LessonId.Set:
            return judgeSet(context);
        case LessonId.Smash:
            return judgeHeldBall(context, {
                isFlip: true,
                mustCross: true,
                approach: Approach.Fly,
            });
        //  The earlier tutorial's steps, which the room refuses to start.
        case LessonId.Serve:
        case LessonId.Receive:
        case LessonId.Rally:
            return null;
    }
}
