import {
    addTrait,
    core,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    destroy,
    LeaveReason,
    moveAndSlide,
    Phase,
    Reach,
    readControlled,
    readEach,
    readFlight,
    readGameSeconds,
    readInput,
    readMatch as readQueueMatch,
    readPlayerId,
    readPlayers,
    readSecondsSince,
    readTrait,
    releaseControl,
    removeTrait,
    type AuthoritativeStep,
    type Entity,
    type JoinStep,
    type PlayerEntity,
    type PredictedEntity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { findFreeCarSpot, readArena } from "../arena/arena";
import { readArenaNumbers } from "../arena/dimensions";
import {
    buildArenaSurface,
    makeSurfaceHit,
    measureNet,
} from "../arena/surface";
import { findCourtBall, RallyPhase, RallyTrait } from "../ball/ball";
import { readEntityCourt, runInCourt, sharedCourt } from "../arena/courts";
import { readWinnerControls } from "../bots/celebrate";
import { notePageHullStrike } from "./hullStrikes";
import { measureCarGap, readCarBox } from "../ball/contact";
import { findMatchEntity, RefereeTrait } from "../rules/matchState";
import { readRefereeRules, wouldDoubleTouch } from "../rules/referee";
import {
    findMatchRoom,
    MatchRoomPhase,
    MatchRoomTrait,
} from "../lobby/matchRoomRecord";
import { readQueueSeats } from "../rules/roster";
import {
    Side,
    SideTrait,
    TeamColorTrait,
    findSideAt,
    readOtherSide,
} from "../rules/sides";
import { tuningDefaults } from "../tuning/defaults";
import {
    isKickoffHeld,
    isKickoffPressHeld,
    readDrill,
} from "../practice/drills";
import { readAppliedTuning, readTuning } from "../tuning/tuning";
import { isStrikeReady } from "./air";
import {
    CarTrait,
    drivenCars,
    spawnCar,
    takeWheel,
    type CarState,
} from "./car";
import { FlipMode, readFlipMode, type FlipBall } from "./flipAssist";
import { driving, holdMoves, type CarControls } from "./inputs";
import { isCountJustOver } from "./latePress";
import {
    isHeldForCount,
    MatchPhase,
    openServeOrder,
    readMatch,
    readSeatSpot,
} from "../rules/match";
import { fillCourseBars, holdOverSea } from "../practice/courseGround";
import { readCourseGround } from "../practice/courses";
import { readCourtSurface } from "./court";
import {
    measureHullOffNet,
    readWheelContacts,
    stepSprungCar,
    type CarCourt,
} from "./sprung";

//  The cars plugin: players join at a free spot near the active drill's
//  spawn and lose their car on leaving. Each tick the drive reads their input,
//  steps the car on the court's surface and moves its box onto the car's
//  centre, predicted on the driver's page.

//  Scratch, written before every read.
const controls: CarControls = {
    throttle: 0,
    pitch: 0,
    stickPitch: 0,
    steer: 0,
    stickSteer: 0,
    boost: false,
    jump: false,
    wasBoostPressed: false,
    wasJumpPressed: false,
    lift: false,
    slide: false,
    airRoll: false,
    aerialSafety: false,
    flipMode: FlipMode.Classic,
};

/** Use the full queue lineup so a late arrival never displaces a parked car. */
function findWaitingSeat(step: JoinStep, player: PlayerEntity) {
    const match = readQueueMatch(step);
    if (!match || match.assembled) return;
    const everyone = match.groups.flatMap((group) =>
        group.members.map((member) => member.playerId),
    );
    const id = readPlayerId(player);
    return readQueueSeats(match, everyone).find((entry) => entry.player === id);
}

// CustomMatch has no slot deadline. Allow the room's 15-second wait for a seat move.
const replacementHoldSeconds = 15;

// The referee and the serve order refer to the car itself. A failed save
// capture can leave the old driver listed even after control is released.
const ReturningDriverTrait = defineTrait(
    "courtReturningDriver",
    { playerId: "", leaving: null as Entity | null, leftAtSeconds: 0 },
    { reach: Reach.Authority, entities: ["leaving"] },
);
const returningCars = createQuery(ReturningDriverTrait);

function isMatchInPlay(world: World) {
    if (
        findMatchRoom(world)?.get(MatchRoomTrait)?.phase !==
        MatchRoomPhase.Playing
    )
        return false;
    const match = runInCourt(world, sharedCourt, () => readMatch(world));
    return (
        match?.winner === null &&
        match.phase !== MatchPhase.Off &&
        match.phase !== MatchPhase.Over
    );
}

function hasReturningCar(world: World, player: PlayerEntity) {
    const id = readPlayerId(player);
    return world
        .query(ReturningDriverTrait)
        .some(
            (car) =>
                car.get(ReturningDriverTrait)?.playerId === id &&
                isMatchInPlay(world),
        );
}

// A join can control only what it spawned. The room can hand over the
// original car once the replacement has actually joined.
function returnCars(step: AuthoritativeStep) {
    readEach(
        step.world,
        returningCars,
        ([{ playerId, leaving, leftAtSeconds }], car) => {
            if (!isMatchInPlay(step.world)) {
                destroy(step, car);
                return;
            }
            const player = readPlayers(step.world).find(
                (candidate) =>
                    candidate !== leaving &&
                    candidate.isAlive() &&
                    readPlayerId(candidate) === playerId,
            );
            if (player) {
                removeTrait(step, car, ReturningDriverTrait);
                takeWheel(step, player, car);
            } else if (
                readSecondsSince(step, leftAtSeconds) >= replacementHoldSeconds
            )
                destroy(step, car);
        },
    );
}

/** The cars: one for each player, driven by the player's page. */
export const cars = definePlugin(() => ({
    name: "cars",
    description:
        "Gives each player a car and drives every car on its driver's input.",
    onPlayerJoin: ({ step, player }) =>
        runInCourt(step.world, sharedCourt, () => {
            if (hasReturningCar(step.world, player)) return;
            const tuning = readAppliedTuning(step.world);
            const seat = findWaitingSeat(step, player);
            if (seat) {
                // Both sides wait in receiving positions until the serve toss.
                const spot = readSeatSpot(tuning, {
                    side: seat.side,
                    seat: seat.seat,
                    order: openServeOrder(readOtherSide(seat.side)),
                    lastPointZ: 0,
                });
                const car = spawnCar(
                    step,
                    { ...spot, court: sharedCourt },
                    tuning,
                );
                // A real seat also enables team voice and the referee.
                addTrait(step, car, TeamColorTrait, { side: seat.side });
                takeWheel(step, player, car);
                return;
            }
            const { spawnX, spawnZ, spawnYaw } = readDrill(step.world);
            const spot = findFreeCarSpot(step.world, { x: spawnX, z: spawnZ });
            takeWheel(
                step,
                player,
                spawnCar(
                    step,
                    { ...spot, yaw: spawnYaw, court: sharedCourt },
                    tuning,
                ),
            );
        }),
    onPlayerLeave: ({ step, player, reason }) => {
        for (const car of readControlled(step.world, player, CarTrait)) {
            if (
                reason === LeaveReason.ConnectionReplaced &&
                car.has(SideTrait) &&
                readEntityCourt(car) === sharedCourt &&
                isMatchInPlay(step.world)
            ) {
                releaseControl(step, car);
                addTrait(step, car, ReturningDriverTrait, {
                    playerId: readPlayerId(player),
                    leaving: player,
                    leftAtSeconds: readGameSeconds(step),
                });
            } else destroy(step, car);
        }
    },
    systems: [
        defineSystem({
            name: "returnCars",
            phase: Phase.Input,
            run: returnCars,
        }),
        defineSystem({
            name: "drive",
            phase: Phase.Physics,
            //  Before the physics step, which takes the move as the body's
            //  kinematic target this tick, as the kart's drive.
            before: [core.systems.physics],
            predicted: true,
            description:
                "Steps every car's verbs on its driver's input and moves its box.",
            run: (step) => driveCars(step),
        }),
    ],
}));

function driveCars(step: PredictedStep) {
    const tuning = readTuning(step.world);
    const nowSeconds = readGameSeconds(step);
    const isAssembling =
        findMatchRoom(step.world)?.get(MatchRoomTrait)?.phase ===
        MatchRoomPhase.Assembling;
    ballRead.world = step.world;
    ballRead.nowSeconds = nowSeconds;
    flipBall.radius = tuning.ballRadius;
    step.updateEachPredicted(drivenCars, ([car, transform], entity) => {
        //  Each car flips at its own court's ball, and flies its own
        //  court's circuit outdoors.
        const carCourt = readEntityCourt(entity);
        ballRead.ball = findCourtBall(step.world, carCourt);
        ballRead.car = entity;
        court.ball = ballRead.ball ? flipBall : null;
        car.previousRotation.copy(car.rotation);
        readCarControls(entity, controls);
        if (
            (isAssembling && carCourt === sharedCourt) ||
            isCourtCounting(step, carCourt) ||
            isCourtKickoffHeld(step, carCourt)
        )
            holdMoves(controls);
        else if (
            (controls.wasBoostPressed || controls.wasJumpPressed) &&
            isCourtPressHeld(step, carCourt)
        ) {
            //  A late press may be one the count held: the held state alone
            //  moves the car until none can land.
            controls.wasBoostPressed = false;
            controls.wasJumpPressed = false;
        }
        celebrateWin(step, carCourt, entity);
        car.previousPosition.copy(car.centre);
        const ground = runInCourt(step.world, carCourt, () =>
            readCourseGround(step.world),
        );
        court.surface = readCourtSurface(
            step.world,
            readArena(step.world),
            tuning,
            ground,
        );
        court.side = findSideAt(car.centre.x);
        const struck = stepSprungCar(
            car,
            controls,
            court,
            tuning,
            nowSeconds,
            step.deltaSeconds,
        );
        if (ground) holdOverSea(car, ground);
        fillCourseBars(car, tuning, ground, readWheelContacts());
        //  The page's own prediction alone, for its pad's rumble.
        if (!step.authoritative)
            notePageHullStrike(step.world, entity, struck, nowSeconds);
        //  The box meets nothing, so the move lands it on the centre.
        moveAndSlide(step, entity, {
            velocity: carMove
                .subVectors(car.centre, transform.position)
                .divideScalar(step.deltaSeconds),
            rotation: carTurn.copy(car.rotation).normalize(),
        });
    });
}

/** Whether the match on `carCourt` holds its cars for its count this
 *  tick: the room and the driver's page read the same record and clock,
 *  so the page's prediction lets go on GO!'s tick as the room does. */
function isCourtCounting(step: PredictedStep, carCourt: number) {
    return runInCourt(step.world, carCourt, () => {
        const record = readMatch(step.world);
        return (
            record !== null &&
            isHeldForCount(
                record,
                readSecondsSince(step, record.phaseAtSeconds),
                readAppliedTuning(step.world),
            )
        );
    });
}

/** Ignore a delayed tap that could have come from the countdown. */
function isCourtPressHeld(step: PredictedStep, carCourt: number) {
    return runInCourt(step.world, carCourt, () => {
        if (isKickoffPressHeld(step)) return true;
        const record = readMatch(step.world);
        return (
            record !== null &&
            isCountJustOver(
                record,
                readSecondsSince(step, record.phaseAtSeconds),
                readAppliedTuning(step.world),
            )
        );
    });
}

/** Puts a winning car's celebration in `controls`, a person's and a bot's
 *  alike, whatever its driver holds. The room holds every person's own
 *  input through the match's end. The driver's page reads the same record
 *  and clock, so it predicts the same jumps. */
function celebrateWin(
    step: PredictedStep,
    carCourt: number,
    car: PredictedEntity,
) {
    runInCourt(step.world, carCourt, () =>
        readWinnerControls(
            controls,
            step.world,
            car,
            readAppliedTuning(step.world),
        ),
    );
}

/** Whether open practice's shot on `carCourt` holds its kickoff this
 *  tick, its cars at rest on their start while the camera stays free. */
function isCourtKickoffHeld(step: PredictedStep, carCourt: number) {
    return runInCourt(step.world, carCourt, () => isKickoffHeld(step));
}

/** The car's move this tick, m/s, written in place. */
const carMove = new Vector3();
/** Its attitude at unit length, off the record's grid. */
const carTurn = new Quaternion();

/** The court the cars meet, its half set for each car. */
const court: CarCourt = {
    surface: buildArenaSurface(readArenaNumbers(tuningDefaults)),
    side: Side.Orange,
    ball: null,
};

/** The world and the moment the flips read the ball at: the tick's
 *  start, the same moment the hit's sweep starts from. */
const ballRead = {
    world: undefined as World | undefined,
    ball: undefined as Entity | undefined,
    /** The car that reads it. */
    car: undefined as Entity | undefined,
    nowSeconds: 0,
};
const ballNow = new Vector3();
const ballNowVelocity = new Vector3();
const netHit = makeSurfaceHit();
/** Seconds ahead a flip reads the ball's landing: past the assist's
 *  longest lead and its look beyond it. */
const landingLookSeconds = 4;

/** The ball as a flip pressed this tick reads it: its flight, the room's
 *  last launch or the page's own guess of one, ahead of the tick, so the
 *  room and the driver's page read the same ball. A landed ball and a
 *  ball held after a point are dead. */
const flipBall: FlipBall = {
    radius: 0,
    isBarred() {
        const { world, car } = ballRead;
        const seat = car && readTrait(car, SideTrait);
        if (!world || !car || !seat) return false;
        const referee = runInCourt(world, readEntityCourt(car), () =>
            findMatchEntity(world),
        )?.get(RefereeTrait);
        return (
            !!referee &&
            wouldDoubleTouch(
                referee,
                { car, side: seat.side },
                readRefereeRules(readTuning(world)),
            )
        );
    },
    readAt(seconds, position, velocity) {
        const { world, ball, nowSeconds } = ballRead;
        if (!world || !ball) return false;
        if (ball.get(RallyTrait)?.phase === RallyPhase.Dead) return false;
        const flight = readFlight(world, ball, {
            atSeconds: nowSeconds + seconds,
        });
        if (!flight) return false;
        const landed = flight.landedAtSeconds;
        if (landed !== null && landed <= nowSeconds) return false;
        position.copy(flight.position);
        velocity.copy(flight.velocity);
        return true;
    },
    measureLanding() {
        const { world, ball, nowSeconds } = ballRead;
        if (!world || !ball) return Infinity;
        const flight = readFlight(world, ball, {
            atSeconds: nowSeconds + landingLookSeconds,
        });
        const landed = flight?.landedAtSeconds ?? null;
        return landed === null ? Infinity : Math.max(0, landed - nowSeconds);
    },
    measureGap(centre, rotation) {
        if (!flipBall.readAt(0, ballNow, ballNowVelocity)) return Infinity;
        return measureCarGap(
            centre,
            rotation,
            ballNow,
            flipBall.radius,
            readCarBox(),
        );
    },
    measureNetDepth(position) {
        return measureNet(court.surface, court.side, position, netHit)
            .clearance;
    },
    measureBarrier(centre, rotation, normal) {
        return measureHullOffNet(court, centre, rotation, normal);
    },
};

/** Whether a neutral press of jump in Assisted strikes the court's ball
 *  from `car` at the game's `nowSeconds`: the press's own answer. */
export function isCarStrikeReady(
    world: World,
    car: Entity,
    nowSeconds: number,
) {
    const state = readTrait(car, CarTrait);
    return !!state && readStrike(world, car, state as CarState, nowSeconds);
}

/** How long a press must go on striking for its cue to stay lit, seconds.
 *  A car the lift still raises passes over the ball on the last 0.12 s of
 *  presses that flip at it, and a press on the cue's last frame reaches its
 *  tick a few steps later. */
const cueLeadSeconds = 0.15;
const cuedCentre = new Vector3();

/** Whether to show the player the strike: a press strikes now, and still
 *  does `cueLeadSeconds` on, so the cue goes out before the strike does and no
 *  press on it comes too late. */
export function isCarStrikeCued(world: World, car: Entity, nowSeconds: number) {
    if (!isCarStrikeReady(world, car, nowSeconds)) return false;
    const state = readTrait(car, CarTrait);
    if (!state) return false;
    cuedCentre
        .copy(state.centre)
        .addScaledVector(state.velocity, cueLeadSeconds);
    return readStrike(
        world,
        car,
        { ...(state as CarState), centre: cuedCentre },
        nowSeconds + cueLeadSeconds,
    );
}

/** The press's answer for `car` in `state` with the ball as it flies at
 *  `nowSeconds`. Only read, never written. */
function readStrike(
    world: World,
    car: Entity,
    state: CarState,
    nowSeconds: number,
) {
    const tuning = readTuning(world);
    ballRead.world = world;
    ballRead.nowSeconds = nowSeconds;
    ballRead.ball = findCourtBall(world, readEntityCourt(car));
    ballRead.car = car;
    flipBall.radius = tuning.ballRadius;
    court.surface = readCourtSurface(
        world,
        readArena(world),
        tuning,
        runInCourt(world, readEntityCourt(car), () => readCourseGround(world)),
    );
    court.side = findSideAt(state.centre.x);
    return isStrikeReady(state, tuning, ballRead.ball ? flipBall : null);
}

/** The driver's input this tick, from the driving context's inputs. */
export function readCarControls(entity: PredictedEntity, into: CarControls) {
    into.throttle = readInput(entity, driving.inputs.throttle);
    into.pitch = readInput(entity, driving.inputs.pitch);
    into.stickPitch = readInput(entity, driving.inputs.stickPitch);
    into.steer = readInput(entity, driving.inputs.steer);
    into.stickSteer = readInput(entity, driving.inputs.stickSteer);
    into.boost = readInput(entity, driving.inputs.boost);
    into.jump = readInput(entity, driving.inputs.jump);
    into.wasBoostPressed = readInput(entity, driving.inputs.boostPress);
    // Only the press input can distinguish a fresh second jump from
    // changes the room carried forward after the press expired.
    into.wasJumpPressed = readInput(entity, driving.inputs.jumpPress);
    into.lift = readInput(entity, driving.inputs.lift);
    into.slide = readInput(entity, driving.inputs.slide);
    into.airRoll = readInput(entity, driving.inputs.airRoll);
    into.aerialSafety = readInput(entity, driving.inputs.aerialSafety);
    into.flipMode = readFlipMode(
        readInput(entity, driving.inputs.flipAssist),
        readInput(entity, driving.inputs.flipManual),
    );
    return into;
}
