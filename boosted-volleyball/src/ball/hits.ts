import {
    simulateFlight,
    createQuery,
    defineEvent,
    emitEvent,
    findController,
    FlightTrait,
    addPredictedTarget,
    isFlightLaunchable,
    launchFlight,
    PlayerTrait,
    Role,
    readCommands,
    readControlled,
    readEach,
    readFlight,
    readGameSeconds,
    readGameSecondsAfter,
    readLocalPlayer,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type SimulateFlightResult,
    type PredictedEntity,
    type PredictedStep,
    type ReadCommand,
    type SystemStep,
    type UnpredictedStep,
    type World,
} from "@spawnite/engine/core";
import { Quaternion, Vector3, type Vector3Like } from "three";
import { readArena } from "../arena/arena";
import { isInActiveCourt, readCourtCommands } from "../arena/courts";
import { readArenaNumbers } from "../arena/dimensions";
import { readRollWorldDirection } from "../car/air";
import { CarTrait, drivenCars, type CarState } from "../car/car";
import {
    findClearLift,
    isStraightMove,
    measureCarGap,
    partedGap,
    readBlockedLift,
    readCarBox,
    readCarNormal,
} from "./contact";
import { isBallKais, isLessonSetWaiting } from "../practice/activity";
import { ContactKind, readContactKind } from "../rules/referee";
import { readServeFlight, shapeServe } from "../rules/serve";
import { findSideAt, Side, SideTrait } from "../rules/sides";
import type { Tuning } from "../tuning/defaults";
import { readTuning, readTuningRevision } from "../tuning/tuning";
import { readAcceptedHits, rememberHit, rememberTouchPlace } from "./accepted";
import { BallTrait, findBall, RallyPhase, RallyTrait } from "./ball";
import { balls } from "./balls";
import { computeHit, HitGrade, type Hit, type Recoil } from "./hitRule";
import { HitRefusal, SetRefusal } from "./refusals";
import {
    coolSet,
    keepSetSpend,
    readPossession,
    isClearOfNet,
    readSetCourt,
    readSetPress,
    solveSet,
    type SetCandidate,
} from "./set";
import { noteSetPress } from "./setPresses";

//  The hit: the hitter's page tests its own car's move in each tick against
//  the ball's flight over the same tick and sends a predicted `hit`
//  command, whose handler launches the ball on the page at once. The room
//  runs the same handler on the next tick with its own copy of the car,
//  tests every car no command named, such as a bot's, and accepts the
//  earliest touch. The set's presses, `set.ts`'s rule, resolve in the same
//  handler, so one contest takes every claim on the ball in a tick.

export { HitRefusal };

/** A hit the room accepted, on the ball: every page that did not make it
 *  draws its effects and readout from this, and the hitter's page from its
 *  own guess. */
export const BallHitEvent = defineEvent(
    "courtBallHit",
    {
        car: null as Entity | null,
        grade: HitGrade.Touch,
        /** The launch's speed, metres a second. */
        speed: 0,
        /** `T`, 0 for a touch and 1 at the roll's peak. */
        timing: 0,
        /** Seconds the contact came after the roll's peak, negative before
         *  it, 0 for a touch: the readout's "late by". */
        offsetSeconds: 0,
        /** `C`, 0 to 1. */
        centrality: 0,
        /** Metres a second the car's body and the ball closed at, at the
         *  contact point. */
        closingSpeed: 0,
        /** The part of the closing speed the car's spin gave. */
        spinClosingSpeed: 0,
        /** Whether the car bounced the ball alone, its push spent in this
         *  contact. */
        isPlain: false,
        /** From the ball's surface to the car's box at the contact: 0 or
         *  less, its depth inside. */
        gap: 0,
        /** The tuning record's revision the hit was made under. */
        tuningRevision: 0,
        /** The ball's launch count at the launch the hit met: with the car,
         *  the hit's identity, which the hitter's page matches its own guess
         *  by, so one effect plays for each launch. A count, not a moment,
         *  tells apart two launches written on one tick. */
        fromLaunch: 0,
        /** The ball's launch count at the launch the hit made. */
        launch: 0,
        /** The game seconds of the launch the hit met. */
        fromLaunchSeconds: 0,
        /** The game seconds of the launch the hit made. */
        launchSeconds: 0,
        /** The set's tier where the launch was a set, graded `Set`, and
         *  empty for a hit. */
        setTier: "",
    },
    { entities: { car: WhenAbsent.Null } },
);

/** The record of a hit, as `BallHitEvent` carries it. */
export type BallHitRecord = ReturnType<typeof readHitRecord>;

/** The sprung car's spin about the world's axes, scratch. */
const sprungSpin = new Vector3();

const cars = createQuery(CarTrait, TransformTrait);

/** A car's contact with the ball in one interval. */
export interface CarContact {
    car: Entity;
    hit: Hit;
    /** The share of the interval at the contact. */
    fraction: number;
    /** Metres from the car's box to the ball's surface at the contact. */
    gap: number;
    /** Where the ball's centre stood at the contact: the point the rules
     *  read. */
    position: Vector3;
    /** The contact moved out to the car's box where it stood then: where
     *  the rest of the interval's flight starts. */
    start: Vector3;
    /** The seconds of the interval left after the contact. */
    restSeconds: number;
    /** The ball's launch count at the launch the contact met. */
    fromLaunch: number;
    /** The game seconds of the launch the contact met. */
    fromLaunchSeconds: number;
}

//  Scratch, written in place.
const ballFrom = new Vector3();
const ballTo = new Vector3();
const ballFromVelocity = new Vector3();
const landingTravel = new Vector3();
const rollDirection = new Vector3();

/** The interval a contact is swept over: the car's move made in the
 *  Physics of tick T, from where it stood at the tick's start to where it
 *  stands after, against the ball's flight from the Input sample of T to
 *  that of T+1. The page sweeps it after T's physics (`ticksAfter` 0),
 *  and the hit resolves in the Input of T+1 (`ticksAfter` 1), where no
 *  move has run yet. */
function readInterval(step: SystemStep, ticksAfter: 0 | 1) {
    const tick = step.deltaSeconds;
    return ticksAfter === 0
        ? {
              fromSeconds: readGameSeconds(step),
              toSeconds: readGameSecondsAfter(step, tick),
          }
        : {
              fromSeconds: readGameSecondsAfter(step, -tick),
              toSeconds: readGameSeconds(step),
          };
}

/** The share of a landing tick, from 0 to 1, the ball made before it met
 *  the flat floor at `landedAt`, from `from` at `velocity` the tick before:
 *  the flight's own step, gravity then drag, gives the tick's fall, and the
 *  fall to the floor is its share. A bounce off a wall inside the tick
 *  keeps the fall, so the share holds. */
function readLandingFraction(
    ball: Entity,
    from: Vector3Like,
    velocity: Vector3Like,
    landedAt: Vector3Like,
    tickSeconds: number,
) {
    const pull = readTrait(ball, FlightTrait)?.gravity;
    landingTravel.copy(velocity);
    if (pull) landingTravel.addScaledVector(pull, tickSeconds);
    //  The flight's drag, at the precision its record streams.
    const drag = Math.round((ball.get(BallTrait)?.drag ?? 0) * 1e4) / 1e4;
    const fall =
        (landingTravel.y * tickSeconds) /
        (1 + drag * landingTravel.length() * tickSeconds);
    if (fall >= 0) return 1;
    const share = (landedAt.y - from.y) / fall;
    return share < 0 ? 0 : share > 1 ? 1 : share;
}

/** Where in its landing tick the ball met the floor, once it has landed:
 *  the share of the tick from 0 to 1, and the moment in game seconds. A
 *  contact at that moment or after it is too late, so the referee scores
 *  a landing only against a contact strictly earlier. Null in the air. */
export function readFloorFraction(step: SystemStep, ball: Entity) {
    const landed = readFlight(step, ball)?.landedAtSeconds ?? null;
    if (landed === null) return null;
    const tickSeconds = step.deltaSeconds;
    const impact = readFlight(step.world, ball, { atSeconds: landed });
    if (!impact) return null;
    const landedAt = new Vector3().copy(impact.position);
    const before = readFlight(step.world, ball, {
        atSeconds: landed - tickSeconds,
    });
    if (!before) return null;
    const fraction = readLandingFraction(
        ball,
        before.position,
        before.velocity,
        landedAt,
        tickSeconds,
    );
    return {
        landedAtSeconds: landed,
        fraction,
        atSeconds: landed - tickSeconds + fraction * tickSeconds,
    };
}

/** Tests `car` against `ball` over the interval from `fromSeconds` to
 *  `toSeconds`: the car moved from its pose at its tick's start to its pose
 *  now, and the ball between its flight's two moments. A landing in the
 *  interval ends it at the floor. Answers the contact, or why there is
 *  none. */
function testCar(
    world: World,
    car: Entity,
    ball: Entity,
    {
        fromSeconds,
        toSeconds,
        tuning,
    }: { fromSeconds: number; toSeconds: number; tuning: Readonly<Tuning> },
): CarContact | HitRefusal {
    const state = car.get(CarTrait);
    const pose = car.get(TransformTrait);
    if (!state || !pose) return HitRefusal.OutOfReach;
    const span = toSeconds - fromSeconds;
    const rally = ball.get(RallyTrait);
    if (rally?.phase === RallyPhase.Dead) return HitRefusal.DeadBall;
    //  A lesson's set on its way to Kai's smash is Kai's alone.
    if (isBallKais(world) && !isBotCar(world, car))
        return HitRefusal.NotInMatch;
    //  A match's ball takes only the seated cars' hits.
    if (rally && rally.phase !== RallyPhase.Free && !car.has(SideTrait))
        return HitRefusal.NotInMatch;
    if (rally?.phase === RallyPhase.Serving && rally.server !== car)
        return HitRefusal.NotServer;
    //  A serve leaves at its cap, which can be slower than the car that
    //  struck it, so the server's car passes through its own serve for the
    //  re-touch gap, until the serve crosses.
    if (
        rally?.phase === RallyPhase.Rally &&
        rally.crossings === 0 &&
        rally.server === car &&
        rally.lastToucher === car &&
        state.touchReadyAtSeconds > fromSeconds
    )
        return HitRefusal.TouchGap;
    const flight = readTrait(ball, FlightTrait);
    const fromLaunch = flight?.launches ?? 0;
    const fromLaunchSeconds = flight?.atSeconds ?? 0;
    //  Each read answers in one shared record, so copy the first first.
    const before = readFlight(world, ball, { atSeconds: fromSeconds });
    if (!before) return HitRefusal.DeadBall;
    ballFrom.copy(before.position);
    ballFromVelocity.copy(before.velocity);
    const after = readFlight(world, ball, { atSeconds: toSeconds });
    if (!after) return HitRefusal.DeadBall;
    const landedAt = after.landedAtSeconds;
    if (landedAt !== null && landedAt <= fromSeconds)
        return HitRefusal.DeadBall;
    ballTo.copy(after.position);
    //  A landing in the interval: the ball reached the floor at its
    //  fraction, so its chord runs on past it at the same pace, and the
    //  test ends there.
    let floorFraction = Infinity;
    if (landedAt !== null) {
        floorFraction = readLandingFraction(
            ball,
            ballFrom,
            ballFromVelocity,
            ballTo,
            span,
        );
        if (floorFraction > 0)
            ballTo.sub(ballFrom).divideScalar(floorFraction).add(ballFrom);
    }
    //  The roll's direction as the car latched it at the press, so a
    //  flip that turns the nose past vertical still pushes the ball on.
    //  The reader only reads the car's record.
    const direction =
        readRollWorldDirection(state as CarState, rollDirection).lengthSq() >
        1e-6
            ? rollDirection
            : null;
    const hit = computeHit(
        {
            carFrom: state.previousPosition,
            carTo: pose.position,
            carRotationFrom: state.previousRotation,
            carRotationTo: state.rotation,
            ballFrom,
            ballTo,
            tickSeconds: span,
            roll: direction
                ? {
                      ageAtStartSeconds: fromSeconds - state.rollStartSeconds,
                      direction,
                  }
                : null,
            floorFraction,
            crossings: rally?.crossings ?? 0,
            //  The touch reads the car's record's speed and spin, and
            //  Octane's box off its centre of mass.
            carMotion: {
                velocity: state.velocity,
                spin: sprungSpin
                    .copy(state.angularVelocity)
                    .applyQuaternion(state.rotation),
            },
            carBox: readCarBox(),
            isPushSpent: state.isPushSpent,
        },
        tuning,
    );
    if (!hit)
        return floorFraction <= 1 ? HitRefusal.DeadBall : HitRefusal.OutOfReach;
    //  A match's contact past the net wall's plane is a block only on the
    //  other side's ball.
    const place = car.get(SideTrait);
    if (
        place &&
        rally?.phase === RallyPhase.Rally &&
        readContactKind(place.side, hit.position.x, rally.touchSide) ===
            ContactKind.None
    )
        return HitRefusal.ReachOver;
    return {
        car,
        hit,
        fraction: hit.fraction,
        gap: hit.gap,
        position: hit.position,
        start: hit.start,
        restSeconds: (1 - hit.fraction) * span,
        fromLaunch,
        fromLaunchSeconds,
    };
}

function isBotCar(world: World, car: Entity) {
    const player = findController(world, car);
    return !!player && readTrait(player, PlayerTrait)?.role === Role.Bot;
}

/** The seat of the player who drives `car`, or Infinity for none. */
function readSeat(world: World, car: Entity) {
    const player = findController(world, car);
    return (player && readTrait(player, PlayerTrait)?.seat) ?? Infinity;
}

/** The contact's place in a same-tick contest: its fraction rounded to a
 *  256th of the tick, so two pages' float noise never decides it. */
const contestSteps = 256;

/** A claim on the ball in one tick, a contact or a set press: what the
 *  contest compares. */
export type BallClaim = Pick<
    CarContact,
    "car" | "fraction" | "gap" | "position"
>;

/** Whether `a` wins the ball over `b` on one tick: the earlier contact, by
 *  its fraction to a 256th of the tick, then the smaller gap, then the car
 *  on the side the ball is over, then the lower seat. */
export function isContactBefore(world: World, a: BallClaim, b: BallClaim) {
    const aStep = Math.round(a.fraction * contestSteps);
    const bStep = Math.round(b.fraction * contestSteps);
    if (aStep !== bStep) return aStep < bStep;
    if (a.gap !== b.gap) return a.gap < b.gap;
    const side = findSideAt(a.position.x);
    const aHome = findSideAt(a.car.get(TransformTrait)?.position.x ?? 0);
    const bHome = findSideAt(b.car.get(TransformTrait)?.position.x ?? 0);
    if ((aHome === side) !== (bHome === side)) return aHome === side;
    return readSeat(world, a.car) < readSeat(world, b.car);
}

function readHitRecord(
    world: World,
    contact: CarContact,
    { launch, launchSeconds }: { launch: number; launchSeconds: number },
) {
    const { car, hit } = contact;
    return {
        car,
        grade: hit.grade,
        speed: hit.speed,
        timing: hit.timing,
        offsetSeconds: hit.offsetSeconds,
        centrality: hit.centrality,
        closingSpeed: hit.closingSpeed,
        spinClosingSpeed: hit.spinClosingSpeed,
        isPlain: hit.isPlain,
        gap: contact.gap,
        tuningRevision: readTuningRevision(world).revision,
        fromLaunch: contact.fromLaunch,
        launch,
        fromLaunchSeconds: contact.fromLaunchSeconds,
        launchSeconds,
        setTier: "" as string,
    };
}

/** The last hit each page guessed for its own car, for the readout. */
const guesses = new WeakMap<World, { record: BallHitRecord; ball: Entity }>();

/** The last hit this page guessed for its own car, before the room's word:
 *  the readout and the effects draw from it at once. */
export function readLocalHitGuess(world: World): BallHitRecord | null {
    return guesses.get(world)?.record ?? null;
}

/** The ball the page's last guess hit: a guess on a ball since replaced
 *  is spent. */
export function readLocalHitGuessBall(world: World): Entity | null {
    return guesses.get(world)?.ball ?? null;
}

/** On the room, this tick's accepted contacts by car: the launch each
 *  made, and how far the car's centre stood over the ball's where its
 *  sweep met the ball. By the rules' read the car has moved on and the
 *  ball has left, so a rule that asks how the car met the ball reads
 *  this on the hit's tick, every court's judge included. */
const contactRises = new WeakMap<
    World,
    { atSeconds: number; rises: Map<Entity, { launch: number; rise: number }> }
>();

/** Metres `car`'s centre stood over the ball's at this tick's contact
 *  that made `launch`, negative under it, or null for none. */
export function readContactRise(step: SystemStep, car: Entity, launch: number) {
    const contacts = contactRises.get(step.world);
    if (contacts?.atSeconds !== readGameSeconds(step)) return null;
    const contact = contacts.rises.get(car);
    return contact?.launch === launch ? contact.rise : null;
}

/** Launches the ball from `contact` and starts the car's re-touch gap; on
 *  the room, records the touch and tells every page. */
function launchFrom(
    step: PredictedStep | AuthoritativeStep,
    ball: Entity,
    contact: CarContact,
    tuning: Readonly<Tuning>,
) {
    const { car, hit, position } = contact;
    const now = readGameSeconds(step);
    //  A serve takes the serve's cap and raise, the same on the page.
    const velocity =
        ball.get(RallyTrait)?.phase === RallyPhase.Serving
            ? shapeServe(
                  hit.velocity,
                  position,
                  tuning,
                  readServeFlight(
                      tuning,
                      readArena(step.world) ?? readArenaNumbers(tuning),
                      step.deltaSeconds,
                  ),
              )
            : hit.velocity;
    const flown = placeHitLaunch(step.world, ball, {
        car,
        at: contact.position,
        start: contact.start,
        velocity,
        seconds: Math.min(contact.restSeconds, step.deltaSeconds),
        isOthers: step.authoritative,
        tuning,
    });
    launchFlight(step, ball, flown.velocity, {
        position: flown.position,
        source: car,
    });
    //  A collision's push is the contact's until the two part.
    if (hit.recoil) {
        applyRecoil(step, car, hit.recoil);
        setTrait(step as PredictedStep, car as PredictedEntity, CarTrait, {
            isPushSpent: true,
        });
    }
    const made = readTrait(ball, FlightTrait);
    const from = car.get(CarTrait)?.previousPosition;
    const to = car.get(TransformTrait)?.position;
    //  The swept car's height at the contact, as the hit test moved it.
    if (step.authoritative && from && to) {
        let contacts = contactRises.get(step.world);
        if (contacts?.atSeconds !== now) {
            contacts = { atSeconds: now, rises: new Map() };
            contactRises.set(step.world, contacts);
        }
        contacts.rises.set(car, {
            launch: made?.launches ?? 0,
            rise: from.y + (to.y - from.y) * contact.fraction - position.y,
        });
    }
    const record = {
        ...readHitRecord(step.world, contact, {
            launch: made?.launches ?? 0,
            launchSeconds: made?.atSeconds ?? now,
        }),
        //  A served hit's speed is the shaped launch's.
        speed: velocity.length(),
    };
    commitLaunch(
        step,
        ball,
        { car, fromLaunch: contact.fromLaunch, record, touchX: position.x },
        tuning,
    );
}

/** Where a hit by `car` launches the ball, and at what: it moves out from
 *  `at` toward `start`, the car's surface at the touch, and flies the
 *  rest of the interval, `seconds`, at `velocity`, each through the arena
 *  as its flight does, so a wall or the roof wins over the car. It ends
 *  the tick where it would have, cleared of the hitter's box and squeezed
 *  out from between cars, as `squeezeOut` says with `isOthers`. Writes
 *  nothing. */
export function placeHitLaunch(
    world: World,
    ball: Entity,
    {
        car,
        at,
        start,
        velocity,
        seconds,
        isOthers,
        tuning,
    }: {
        car: Entity;
        at: Vector3Like;
        start: Vector3Like;
        velocity: Vector3Like;
        seconds: number;
        isOthers: boolean;
        tuning: Readonly<Tuning>;
    },
): SimulateFlightResult {
    const outward = outwardAt.copy(at);
    moveToSurface(world, ball, outward, outwardTo.copy(start));
    const flown = simulateFlight(world, ball, {
        position: outward,
        velocity,
        seconds,
    });
    //  A ball the rest of the tick landed stays down where it landed, as
    //  the referee reads it: a clear or a lift would start a new fall.
    if (flown.isLanded) return flown;
    clearCar(world, ball, flown.position, car, tuning.ballRadius);
    squeezeOut(world, ball, flown.position, {
        hitter: car,
        from: outward,
        isOthers,
        tuning,
    });
    return flown;
}

const outwardTo = new Vector3();

/** Lifts `position` to leave a ball there clear of every car's box but
 *  `hitter`'s, where the cars stand at the launch, as between two noses
 *  closer together than the ball is wide: the ball squeezes out over them,
 *  the way a pinch squirts it out where it has room. The hitter's box the
 *  ball leaves no deeper than at `from`, where the hit started it: a wall
 *  the rest of the tick bounced it off sends it back into the car. Each lift is flown straight up
 *  through the arena's own surfaces, so it counts only where it meets none:
 *  under the roof and clear of a bevel, as the room has them now. Under
 *  that, each car blocks one span of lifts, and the ball takes the least
 *  lift outside them all, so a car overhead leaves the room under it.
 *  Where no lift clears, the ball launches where the hit put it. The
 *  other cars count with `isOthers`, on the room alone: a page knows them
 *  only as they stream, so it reads the hitter's box, which it knows as
 *  the room does, and shows its guess until the room's launch corrects
 *  it. */
function squeezeOut(
    world: World,
    ball: Entity,
    position: Vector3,
    {
        hitter,
        from,
        isOthers,
        tuning,
    }: {
        hitter: Entity;
        from: Vector3;
        isOthers: boolean;
        tuning: Readonly<Tuning>;
    },
) {
    const eachCar = (visit: (car: Entity) => void) => {
        if (isOthers)
            readEach(world, cars, (_traits, car) => {
                if (isInActiveCourt(world, car)) visit(car);
            });
        else visit(hitter);
    };
    const gapTo = (car: Entity, at: Vector3) => {
        const state = readTrait(car, CarTrait);
        const pose = readTrait(car, TransformTrait);
        if (!state || !pose) return Infinity;
        return measureCarGap(
            pose.position,
            state.rotation,
            at,
            tuning.ballRadius,
            readCarBox(),
        );
    };
    const hitterFloor = Math.min(0, gapTo(hitter, from));
    const isCarsClear = (at: Vector3) => {
        let isAll = true;
        eachCar((car) => {
            if (isAll)
                isAll = gapTo(car, at) >= (car === hitter ? hitterFloor : 0);
        });
        return isAll;
    };
    if (isCarsClear(position)) return;
    //  Into `squeezed`: whether the ball flown up by `lift` meets no
    //  surface, which turns its flight off straight up. Drag and gravity
    //  shorten the rise a lift flies, so the cars' spans are read in the
    //  rise, and the lift is solved for the rise it needs.
    const reaches = (lift: number) => {
        const flown = simulateFlight(world, ball, {
            position,
            velocity: squeezeVelocity.set(0, lift / squeezeSeconds, 0),
            seconds: squeezeSeconds,
        });
        squeezed.copy(flown.position);
        return (
            !flown.isLanded &&
            flown.velocity.y > 0 &&
            Math.abs(flown.velocity.x) + Math.abs(flown.velocity.z) < 1e-9
        );
    };
    //  The roof or a bevel stops every lift past the first one it meets,
    //  so the lifts that reach are one span from 0.
    let top = squeezeMostLift;
    if (!reaches(top)) {
        let low = 0;
        for (let pass = 0; pass < 12; pass++) {
            const middle = (low + top) / 2;
            if (reaches(middle)) low = middle;
            else top = middle;
        }
        top = low;
    }
    const riseOf = (lift: number) =>
        reaches(lift) ? squeezed.y - position.y : -Infinity;
    const topRise = riseOf(top);
    const blocked: (readonly [number, number])[] = [];
    eachCar((car) => {
        const state = readTrait(car, CarTrait);
        const pose = readTrait(car, TransformTrait);
        if (!state || !pose) return;
        const span = readBlockedLift(
            pose.position,
            state.rotation,
            readCarBox(),
            position,
            tuning.ballRadius,
            car === hitter ? hitterFloor : 0,
            topRise,
        );
        if (span) blocked.push(span);
    });
    const rise = findClearLift(blocked, topRise);
    if (rise === null) return;
    //  The least lift that flies at least `rise`: no less than the rise
    //  itself, and no more than the top, which flies the top's rise.
    let short = rise;
    let lift = top;
    for (let pass = 0; pass < liftPasses; pass++) {
        const middle = (short + lift) / 2;
        if (riseOf(middle) >= rise) lift = middle;
        else short = middle;
    }
    if (riseOf(lift) < rise || !isCarsClear(squeezed)) return;
    position.copy(squeezed);
}

/** Halvings that solve a lift for its rise: under a micrometre. */
const liftPasses = 32;

/** The most a squeeze lifts the ball, metres: past it, over a car's
 *  height, the ball launches where the hit put it. */
const squeezeMostLift = 4;
/** The seconds a squeeze's lift is flown over. */
const squeezeSeconds = 0.001;
const squeezeVelocity = new Vector3();

/** Where a squeeze tries the ball, written in place. */
const squeezed = new Vector3();

/** Moves the ball at `position` out of `car`'s box where the car stands
 *  at the launch, along the box's way out, by at most `mostClear`: the
 *  millimetres a turning face or a falling ball leaves after the rest of
 *  the tick. The move is flown through the arena, so it stops at a wall or
 *  the sand, which win over the car. Every world computes it alike, from
 *  the hitter's own pose. */
function clearCar(
    world: World,
    ball: Entity,
    position: Vector3,
    car: Entity,
    ballRadius: number,
    mostClear = endClearMost,
) {
    const state = readTrait(car, CarTrait);
    const pose = readTrait(car, TransformTrait);
    if (!state || !pose) return;
    const box = readCarBox();
    const gap = measureCarGap(
        pose.position,
        state.rotation,
        position,
        ballRadius,
        box,
    );
    if (gap >= 0) return;
    readCarNormal(pose.position, state.rotation, position, box, wayOut);
    moveToSurface(
        world,
        ball,
        position,
        clearTo
            .copy(position)
            .addScaledVector(wayOut, Math.min(-gap, mostClear)),
    );
}

/** Moves the ball at `position` toward `to` as far as it goes before the
 *  first surface of the arena it meets, which wins over a car: flown over
 *  a millisecond, whose gravity moves it under a hundredth of a
 *  millimetre and whose drag leaves it a little short. A flight that meets
 *  a wall bounces off it, so the move keeps the longest share of the way
 *  that flies unturned, as `isStraightMove` reads it: a graze that turns
 *  it by under its tolerance, 20 micrometres, counts as unturned.
 *  ponytail: a search over whole flights, since the flight's step tells no
 *  first impact: a step that stops there would replace it. */
export function moveToSurface(
    world: World,
    ball: Entity,
    position: Vector3,
    to: Vector3,
) {
    const distance = position.distanceTo(to);
    if (distance === 0) return;
    moveWay.subVectors(to, position).divideScalar(distance);
    const reaches = (share: number) => {
        const flown = simulateFlight(world, ball, {
            position,
            velocity: moveVelocity
                .copy(moveWay)
                .multiplyScalar((share * distance) / clearSeconds),
            seconds: clearSeconds,
        });
        moved.copy(flown.position);
        return (
            !flown.isLanded &&
            isStraightMove(
                position,
                moved,
                { velocity: flown.velocity, seconds: clearSeconds },
                moveWay,
            )
        );
    };
    if (reaches(1)) {
        position.copy(moved);
        return;
    }
    let low = 0;
    let high = 1;
    for (let pass = 0; pass < movePasses; pass++) {
        const middle = (low + high) / 2;
        if (reaches(middle)) low = middle;
        else high = middle;
    }
    if (low > 0 && reaches(low)) position.copy(moved);
}

/** Halvings of a move cut short at a surface: under a micrometre on the
 *  ball's widest move. */
const movePasses = 24;
const moveWay = new Vector3();
const moveVelocity = new Vector3();
const moved = new Vector3();
const clearTo = new Vector3();

/** The most `clearCar` moves a hit's ball, metres. */
const endClearMost = 0.02;
/** The seconds `clearCar` flies its move over. */
const clearSeconds = 0.001;
const wayOut = new Vector3();
const outwardAt = new Vector3();

const recoilVelocity = new Vector3();
const recoilSpin = new Vector3();
const toCarFrame = new Quaternion();

/** Turns a collision's `recoil` back on `car`, on the page's guess and the
 *  room alike: its velocity, and its spin in its own frame as the tick
 *  leaves it. */
function applyRecoil(
    step: PredictedStep | AuthoritativeStep,
    car: Entity,
    recoil: Recoil,
) {
    const state = readTrait(car, CarTrait);
    if (!state || recoil.velocity.lengthSq() === 0) return;
    toCarFrame.copy(state.rotation).invert();
    recoilSpin
        .copy(recoil.spin)
        .applyQuaternion(toCarFrame)
        .add(state.angularVelocity);
    setTrait(step as PredictedStep, car as PredictedEntity, CarTrait, {
        velocity: recoilVelocity.copy(state.velocity).add(recoil.velocity),
        angularVelocity: recoilSpin,
    });
}

/** Launches the ball from `set`: the tier's lift on the setter's side,
 *  which starts the car's set cooldown and, in a possession, spends its
 *  side's set. Graded `Set` in the hit's event, so it counts as a touch. */
function launchSet(
    step: PredictedStep | AuthoritativeStep,
    ball: Entity,
    set: SetCandidate,
    tuning: Readonly<Tuning>,
) {
    //  A set pressed in a contact starts clear of the setter's car, by as
    //  much as the ball is wide, and its flight is solved from there, so
    //  the apex and the clearances it checks are the launch's own. Where
    //  that start stands in the net's margin, or leaves no flight that
    //  fits, the set leaves from the press as it would with no contact.
    //  The press's own place stays the rules'.
    const start = set.position.clone();
    clearCar(
        step.world,
        ball,
        start,
        set.car,
        tuning.ballRadius,
        tuning.ballRadius,
    );
    const court = readSetCourt(step.world, ball, step.deltaSeconds);
    const sideSign = set.side === Side.Orange ? -1 : 1;
    if (!isClearOfNet(start.x, sideSign, court.radius, court.netThickness))
        start.copy(set.position);
    const solveFrom = (position: Vector3) =>
        solveSet(
            {
                position,
                velocity: set.velocity,
                tier: set.tier,
                sideSign,
            },
            court,
            tuning,
        );
    let solved = solveFrom(start);
    if (solved.velocity.lengthSq() === 0 && !start.equals(set.position)) {
        start.copy(set.position);
        solved = solveFrom(start);
    }
    launchFlight(step, ball, solved.velocity, { position: start });
    coolSet(step as PredictedStep, set.car, tuning.setCooldownSeconds);
    const made = readTrait(ball, FlightTrait);
    const record = {
        car: set.car,
        grade: HitGrade.Set,
        speed: solved.velocity.length(),
        timing: 0,
        offsetSeconds: 0,
        centrality: 0,
        closingSpeed: 0,
        spinClosingSpeed: 0,
        isPlain: false,
        gap: set.gap,
        tuningRevision: readTuningRevision(step.world).revision,
        fromLaunch: set.fromLaunch,
        launch: made?.launches ?? 0,
        fromLaunchSeconds: set.fromLaunchSeconds,
        launchSeconds: made?.atSeconds ?? readGameSeconds(step),
        setTier: set.tier as string,
    };
    const possession = readPossession(ball);
    if (step.authoritative && possession !== null)
        setTrait(step, ball, RallyTrait, {
            setSide: set.side,
            setPossession: possession,
        });
    commitLaunch(
        step,
        ball,
        {
            car: set.car,
            fromLaunch: set.fromLaunch,
            record,
            touchX: set.position.x,
        },
        tuning,
    );
}

/** After a launch by `car`: starts its re-touch gap; on the page keeps the
 *  guess, and on the room records the touch and tells every page. */
function commitLaunch(
    step: PredictedStep | AuthoritativeStep,
    ball: Entity,
    {
        car,
        fromLaunch,
        record,
        touchX,
    }: {
        car: Entity;
        fromLaunch: number;
        record: BallHitRecord;
        /** Where along the court the touch was, which the referee reads. */
        touchX: number;
    },
    tuning: Readonly<Tuning>,
) {
    const now = readGameSeconds(step);
    setTrait(step as PredictedStep, car as PredictedEntity, CarTrait, {
        touchReadyAtSeconds: readGameSecondsAfter(
            step,
            tuning.retouchGapSeconds,
        ),
    });
    if (!step.authoritative) {
        guesses.set(step.world, { record, ball });
        return;
    }
    const touchSide = findSideAt(car.get(TransformTrait)?.position.x ?? 0);
    const rally = ball.get(RallyTrait);
    setTrait(step, ball, RallyTrait, {
        lastToucher: car,
        touchSide,
        launchAtSeconds: now,
        //  The other side's touch ends a side's possession and its spent
        //  set.
        setSide: keepSetSpend(
            rally?.setSide ?? null,
            rally?.setSide ?? touchSide,
            touchSide,
        ),
    });
    rememberHit(
        step,
        ball,
        { car, fromLaunch, launchSeconds: record.launchSeconds },
        tuning.lateHitSeconds,
    );
    rememberTouchPlace(step, ball, { launch: record.launch, x: touchX });
    emitEvent(step, BallHitEvent, record, { entity: ball });
}

/** The room's answer to a late command from `car`, one that names a
 *  launch the ball has moved on from: acknowledged with no launch where
 *  the room's own test already made that car's hit from that launch within
 *  the last `keepSeconds`, so the page's guess stands. Otherwise refused:
 *  `touch-gap` where the car made another hit meanwhile, `ball-taken`
 *  where it made none. */
function answerLate(
    ball: Entity,
    car: Entity,
    fromLaunch: number,
    { nowSeconds, keepSeconds }: { nowSeconds: number; keepSeconds: number },
): HitRefusal | null {
    let isToucher = false;
    for (const hit of readAcceptedHits(ball)) {
        if (hit.car !== car || hit.launchSeconds < nowSeconds - keepSeconds)
            continue;
        if (hit.fromLaunch === fromLaunch) return null;
        isToucher = true;
    }
    return isToucher ? HitRefusal.TouchGap : HitRefusal.BallTaken;
}

type HitCommand = ReadCommand<typeof balls.commands.hit>;
type SetCommand = ReadCommand<typeof balls.commands.set>;

/** Reads each `set` press, one a car: a press that cannot set is refused,
 *  charging the whiff where it is one, and the rest wait on the contest. */
function readSetPresses(
    step: PredictedStep,
    ball: Entity | undefined,
    { toSeconds, tuning }: { toSeconds: number; tuning: Readonly<Tuning> },
) {
    const pressed = new Map<
        Entity,
        { set: SetCandidate; command: SetCommand }
    >();
    //  The cars whose whiff counted this tick.
    const whiffed = new Set<Entity>();
    for (const command of readCourtCommands(
        step.world,
        readCommands(step, balls.commands.set),
    )) {
        const car = command.entity;
        if (!ball || command.payload.ball !== ball) {
            command.refuse(SetRefusal.BallTaken);
            continue;
        }
        //  A second press in one tick finds the first one's cooldown, a
        //  whiff's of 0 s included.
        if (pressed.has(car) || whiffed.has(car)) {
            command.refuse(SetRefusal.SetCooling);
            continue;
        }
        const read = readSetPress(step.world, car, ball, { toSeconds, tuning });
        if ("refusal" in read) {
            if (read.isWhiff) {
                whiffed.add(car);
                //  The lesson's ball waits held for the player's own set.
                const isFreeWhiff =
                    read.refusal === SetRefusal.OutOfReach &&
                    isLessonSetWaiting(step.world) &&
                    !!readFlight(step, ball)?.isHeld;
                if (!isFreeWhiff) coolSet(step, car, tuning.setWhiffSeconds);
                noteSetPress(step, command, {
                    isSet: false,
                    isReached: read.isReached,
                });
            }
            command.refuse(read.refusal);
            continue;
        }
        pressed.set(car, { set: read, command });
    }
    return pressed;
}

/** The claim that takes the ball in one tick, of every car's contact and
 *  set press, or null for none. A set press is a claim at the interval's
 *  end, its gap read there. Where its own car touched the ball in the
 *  interval, the set takes the touch's place in the contest, ranked by the
 *  touch's own fraction and gap, so a car's press and touch make one
 *  launch, the set. The rest go in the contest's order,
 *  `isContactBefore`. */
export function pickClaim(
    world: World,
    contacts: readonly CarContact[],
    sets: readonly SetCandidate[],
): CarContact | SetCandidate | null {
    const ranked: { rank: BallClaim; claim: CarContact | SetCandidate }[] = [];
    for (const contact of contacts) {
        const set = sets.find((press) => press.car === contact.car);
        if (set) set.fraction = contact.fraction;
        ranked.push({ rank: contact, claim: set ?? contact });
    }
    for (const set of sets)
        if (!contacts.some((contact) => contact.car === set.car))
            ranked.push({ rank: set, claim: set });
    let best: (typeof ranked)[number] | null = null;
    for (const entry of ranked)
        if (!best || isContactBefore(world, entry.rank, best.rank))
            best = entry;
    return best?.claim ?? null;
}

/** Answers each `hit` command, on the hitter's page as a guess and on the
 *  room, and on the room tests every car no live command named: the
 *  earliest contact launches the ball, and the rest are refused
 *  `ball-taken`. A command for another entity, or for a launch the ball
 *  has moved on from, is answered alone and never takes its car out of
 *  the test. */
export function readHits(step: PredictedStep) {
    const ball = findBall(step.world);
    const tuning = readTuning(step.world);
    const span = readInterval(step, 1);
    const launch = ball ? (readTrait(ball, FlightTrait)?.launches ?? 0) : 0;
    //  A contact clears before any test reads the car's push.
    if (ball) partCars(step, ball, { ...span, tuning });
    //  A car's touch follows from its driver's own input, so the driver's
    //  page tests its car on every tick, as the room does, and guesses the
    //  launch with no command.
    if (ball && step.authoritative)
        readEach(step.world, cars, (_traits, car) => {
            if (isInActiveCourt(step.world, car))
                addPredictedTarget(step, ball, { source: car });
        });
    //  Each car's test, made once a tick.
    const tests = new Map<Entity, CarContact | HitRefusal>();
    const test = (car: Entity, target: Entity) => {
        let tested = tests.get(car);
        if (!tested)
            tests.set(
                car,
                (tested = testCar(step.world, car, target, {
                    ...span,
                    tuning,
                })),
            );
        return tested;
    };
    //  Each car's live commands, answered together from one test.
    const named = new Map<Entity, HitCommand[]>();
    const late: { command: HitCommand; refusal: HitRefusal | null }[] = [];
    for (const command of readCourtCommands(
        step.world,
        readCommands(step, balls.commands.hit),
    )) {
        const { ball: target, from } = command.payload;
        if (!ball || target !== ball) {
            command.refuse(HitRefusal.BallTaken);
            continue;
        }
        //  A command for a launch the ball has moved on from launches
        //  nothing itself: the room answers it from its accepted hits, by
        //  the launch it names. The page accepts it, and tests its car as
        //  the room tests every car, so a re-run makes the hit the room's
        //  own test made on that tick.
        if (from !== launch) {
            late.push({
                command,
                refusal: step.authoritative
                    ? answerLate(ball, command.entity, from, {
                          nowSeconds: readGameSeconds(step),
                          keepSeconds: tuning.lateHitSeconds,
                      })
                    : null,
            });
            continue;
        }
        const commands = named.get(command.entity);
        if (commands) commands.push(command);
        else named.set(command.entity, [command]);
    }
    if (!ball) {
        readSetPresses(step, ball, { ...span, tuning });
        return;
    }
    const contacts: CarContact[] = [];
    for (const [car, commands] of named) {
        const tested = test(car, ball);
        if (typeof tested === "string")
            for (const command of commands) command.refuse(tested);
        else contacts.push(tested);
    }
    const testOwn = (car: Entity) => {
        if (named.has(car) || contacts.some((contact) => contact.car === car))
            return;
        const tested = test(car, ball);
        if (typeof tested === "string") return;
        //  A ball the room made or granted a moment ago reaches the page
        //  after its first touch can: the room's word takes that touch.
        //  Read once the contact is found, so a false read stands for a
        //  touch, which the engine's missing-grant warning counts.
        if (!isFlightLaunchable(step, ball, { source: car })) return;
        contacts.push(tested);
    };
    if (step.authoritative)
        readEach(step.world, cars, (_traits, car) => {
            if (isInActiveCourt(step.world, car)) testOwn(car);
        });
    else step.readEachPredicted(drivenCars, (_traits, car) => testOwn(car));
    const presses = readSetPresses(step, ball, { ...span, tuning });
    const best = pickClaim(
        step.world,
        contacts,
        [...presses.values()].map(({ set }) => set),
    );
    //  Every loser, hit or set, is refused before the launch writes the
    //  ball, since a refusal undoes no write of its target.
    for (const contact of contacts)
        if (contact !== best)
            for (const command of named.get(contact.car) ?? [])
                command.refuse(HitRefusal.BallTaken);
    for (const { set, command } of presses.values())
        if (set !== best) command.refuse(SetRefusal.BallTaken);
    for (const { command, refusal } of late)
        if (refusal) command.refuse(refusal);
    if (best) {
        if ("tier" in best) {
            launchSet(step, ball, best, tuning);
            const won = presses.get(best.car);
            if (won) {
                won.command.accept();
                noteSetPress(step, won.command, { isSet: true });
            }
        } else {
            launchFrom(step, ball, best, tuning);
            for (const command of named.get(best.car) ?? []) command.accept();
        }
    }
    for (const { command, refusal } of late) if (!refusal) command.accept();
}

/** Clears `isPushSpent` on each car this step writes whose box stood
 *  clear of the ball at the swept interval's start, so a touch in the
 *  interval is a new contact: every car on the room, the cars the page
 *  predicts on the page. */
function partCars(
    step: PredictedStep,
    ball: Entity,
    { fromSeconds, tuning }: { fromSeconds: number; tuning: Readonly<Tuning> },
) {
    const at = readFlight(step.world, ball, { atSeconds: fromSeconds });
    if (!at) return;
    const part = (car: Entity) => {
        const state = readTrait(car, CarTrait);
        if (!state?.isPushSpent) return;
        const gap = measureCarGap(
            state.previousPosition,
            state.previousRotation,
            at.position,
            tuning.ballRadius,
            readCarBox(),
        );
        if (gap > partedGap)
            setTrait(step, car as PredictedEntity, CarTrait, {
                isPushSpent: false,
            });
    };
    if (step.authoritative)
        readEach(step.world, cars, (_traits, car) => {
            if (isInActiveCourt(step.world, car)) part(car);
        });
    else step.readEachPredicted(drivenCars, (_traits, car) => part(car));
}

/** Sends the local car's hit on the page, the tick before it meets the
 *  ball: after this tick's move, against the ball's next tick, the test
 *  the room runs on that tick. */
export function sendHits(step: UnpredictedStep) {
    const player = readLocalPlayer(step.world);
    if (!player) return;
    const [car] = readControlled(step.world, player, CarTrait);
    const ball = findBall(step.world);
    if (!car || !ball) return;
    const tested = testCar(step.world, car, ball, {
        ...readInterval(step, 0),
        tuning: readTuning(step.world),
    });
    if (typeof tested === "string") return;
    void sendCommand(
        step.world,
        balls.commands.hit,
        { ball, from: tested.fromLaunch },
        { entity: car },
    );
}
