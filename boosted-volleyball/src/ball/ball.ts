import {
    createQuery,
    definePrefab,
    defineTrait,
    destroy,
    Display,
    flight,
    FlightTrait,
    holdFlight,
    launchFlight,
    Reach,
    readFlight,
    readGameSeconds,
    readSceneGravity,
    readTrait,
    RigidBodyType,
    setBody,
    setGravity,
    setTrait,
    sphere,
    teleport,
    type AuthoritativeStep,
    type CollisionMask,
    type Entity,
    type FlightMotion,
    type World,
    readCommands,
    readEach,
} from "@spawnite/engine/core";
import { Vector3, type Vector3Like } from "three";
import { readArena, type AppliedArena } from "../arena/arena";
import {
    isInActiveCourt,
    findInActiveCourt,
    findInCourt,
    readCourtCommands,
    spawnInCourt,
} from "../arena/courts";
import { readCurveRadius } from "../arena/surface";
import { CarTrait, readCarStance, setCarFromRoom } from "../car/car";
import {
    buildArena,
    fitInsideShell,
    isBallPlaceable,
    readArenaFlight,
    readArenaNumbers,
    type ArenaNumbers,
} from "../arena/dimensions";
import type { Side } from "../rules/sides";
import { tuningDefaults, type Tuning } from "../tuning/defaults";
import { isPrivateMatch } from "../lobby/matchRoomRecord";
import { isFreePlayLanded, readKeptHold } from "../practice/drills";
import {
    beginPracticeBallFeed,
    judgeActiveAttempt,
} from "../practice/activityRoom";
import { PracticeActivity, readPracticeActivity } from "../practice/activity";
import { readAppliedTuning } from "../tuning/tuning";
import { AcceptedHitsTrait, forgetHits, TouchPlaceTrait } from "./accepted";
import { balls as ballsPlugin } from "./balls";
import { PlaceBallRefusal } from "./refusals";
import { BallView } from "../views/ball/BallView";
import { readTickHits } from "./liveHits";

//  The ball: a body on rails that every page flies alike from its last
//  launch, as the engine's flight computes it, over the arena's boxes. The
//  room keeps its flight in step with the arena's record and the tuning
//  record's drag, bounce and gravity, and puts a landed ball back on its
//  hold in free practice.

/** Where a rally stands. The rules move it; with none, the ball stays
 *  free, so every hit counts and nothing judges it. */
export enum RallyPhase {
    /** No rules run: free practice and the drills. */
    Free = "free",
    /** The ball waits held for the serve. */
    Serving = "serving",
    /** The ball is in play. */
    Rally = "rally",
    /** A point was scored, and the next serve follows. */
    Dead = "dead",
}

/** What the ball's flight was built from, so the room knows when to build
 *  it again, and whether a landed ball goes back to its hold. */
export const BallTrait = defineTrait(
    "courtBall",
    {
        /** The arena record's version the flight's boxes came from. */
        arenaVersion: 0,
        drag: 0,
        bounce: 0,
        radius: 0,
        /** Radius at which the practice launcher last placed its held ball. */
        launcherHoldRadius: 0,
        /** Whether the ball goes back to its hold a second after it
         *  lands: free practice's, until a drill or the rules take the
         *  ball over and set it false. */
        returnsToHold: true,
    },
    { reach: Reach.Everyone },
);

/** When the room last put the ball somewhere else, oldest first: a feed, a
 *  drill's reset, the serve's wait, a creator's hold, and never a hit or a
 *  ball that stops. A page draws the ball on a clock of its own, so its
 *  camera cuts as that clock reaches each.
 *  ponytail: the engine reports a teleport count and interpolates positions
 *  across the teleport tick. A readable tick and a snap at that tick would
 *  replace this record and the camera's hold. */
export const BallPlacementsTrait = defineTrait(
    "courtBallPlacements",
    () => ({
        /** The game seconds of the flight each began. */
        atSeconds: [] as number[],
    }),
    { reach: Reach.Everyone },
);

/** How long a placement is kept, seconds: past the furthest a page's draw
 *  is behind the room. */
const keptPlacementSeconds = 1;
/** A hold or a launch that moves the ball by less leaves it where it
 *  stands, metres. */
const leastPlacement = 0.01;

/** The rally the ball is in, which the room writes and every page reads.
 *  The hit writes the last toucher and the launch's time; the rules write
 *  the rest. */
export const RallyTrait = defineTrait(
    "courtRally",
    {
        phase: RallyPhase.Free,
        /** The game seconds the phase began at. */
        phaseAtSeconds: 0,
        server: null as Entity | null,
        /** The touches of the side that has the ball. */
        touches: 0,
        touchSide: null as Side | null,
        /** The car that touched the ball last. */
        lastToucher: null as Entity | null,
        /** Net crossings this rally, which rally heat multiplies by. */
        crossings: 0,
        /** The game seconds the ball came onto the side it is on, for the
         *  side clock. */
        sideClockAtSeconds: 0,
        /** The game seconds of the last launch. */
        launchAtSeconds: 0,
        /** The side whose set is spent in its possession, which ends as
         *  the ball leaves its half or the other side touches it, and the
         *  rally whose key is `setPossession`, as the set's
         *  `readPossession` gives it. */
        setSide: null as Side | null,
        setPossession: "",
    },
    { reach: Reach.Everyone, entities: ["server", "lastToucher"] },
);

/** A player's reach for the ball's drawing, metres from a car's centre
 *  to the ball's: inside it of the player's own car the ball is drawn at
 *  the page's tick, so the player sets and hits the ball they see. It
 *  covers the highest point of the default dome even when the car
 *  stands on its nose, and a tick of the
 *  fastest ball the set takes. ponytail: fixed at the ball's spawn, so a
 *  large enough set reach outgrows it. A reach the body reads
 *  from the tuning would lift that. */
export const drawReach = 8;

/** The ball's body: a flight on rails, drawn at the page's tick near the
 *  player's own car. A spawn that passes its own flight keeps this. */
const ballBody = {
    bodyType: RigidBodyType.Kinematic,
    display: { mode: Display.NearestPlayer, reach: drawReach },
    //  The ball meets nothing through the physics world: a hit is the
    //  game's own test, and the courts stand at one place, so two courts'
    //  balls must form no trigger pair.
    collisionMask: [] as CollisionMask,
} as const;

/** The ball, its flight given at its spawn from the arena and the tuning
 *  record. */
export const ballPrefab = definePrefab("courtBall", {
    traits: [
        BallTrait,
        BallPlacementsTrait,
        RallyTrait,
        AcceptedHitsTrait,
        TouchPlaceTrait,
    ],
    view: BallView,
    body: { ...ballBody, motion: flight() },
    //  A trigger: a car drives through the ball and meets it only through
    //  the hit, so the mover never shoves a car off it.
    collider: {
        shape: sphere({ radius: tuningDefaults.ballRadius }),
        trigger: true,
    },
});

const balls = createQuery(BallTrait, RallyTrait);

/** The court's ball, or undefined before the room spawns it or before the
 *  page holds it. */
export function findBall(world: World): Entity | undefined {
    return findInActiveCourt(world, balls);
}

/** The ball of `court`, or undefined while it has none. */
export function findCourtBall(world: World, court: number): Entity | undefined {
    return findInCourt(world, balls, court);
}

/** Metres Free play's ball waits ahead of the practice spawn, towards the
 *  net: full throttle from rest meets it in 1.03 s on the default court
 *  (0.93 s from 6 m, 1.13 s from 8 m), by test/practice/freePlayRoom.test.ts. */
export const freePlayBallAhead = 7;

/** Metres between the car's footprint and the ball where the net brings
 *  them closest, and between either and the side wall. */
const spotGap = 0.05;

/** The practice spawn and Free play's ball on `court`, fitted together.
 *  The car stands on the flat floor as near the practice spawn as it fits,
 *  on the spawn's line, far enough from the net for the ball to stand
 *  between them. The ball waits `freePlayBallAhead` ahead of the car,
 *  towards the net, off the sand at the height a match holds its serve,
 *  so a first press of W drives into it and sends it over the net. Only
 *  the net's clearance shortens that distance, and the ball keeps its
 *  radius clear of the floor, the roof, the side wall's top edge and the
 *  court's shell, whose own fit may move it a few centimetres. */
export function fitFreePlay(
    court: ArenaNumbers,
    tuning: Pick<
        Tuning,
        "practiceSpawnX" | "practiceSpawnZ" | "ballRadius" | "serveBallHeight"
    >,
    footprintRadius: number,
) {
    const side = tuning.practiceSpawnX <= 0 ? -1 : 1;
    const { ballRadius } = tuning;
    const netClear = court.netThickness / 2 + ballRadius;
    //  The nearest the car stands to the net with the ball clear of both,
    //  with a hair between the car and the ball, whose spot a car's seat
    //  must stand strictly clear of.
    const nearest = netClear + ballRadius + footprintRadius + spotGap;
    //  The flat floor the car and the ball both stand clear of the walls
    //  on, as `isInsideCourt` measures it for the wider of the two, a hair
    //  inside so the fitted spot passes that test.
    const margin =
        Math.max(footprintRadius, ballRadius) + readCurveRadius(court);
    const halfLength = court.length / 2 - margin - 1e-6;
    const cornerReach =
        court.cornerCut > 0
            ? court.length / 2 +
              court.width / 2 -
              court.cornerCut -
              margin * Math.SQRT2 -
              1e-6
            : Infinity;
    const height = Math.min(
        Math.max(tuning.serveBallHeight, ballRadius),
        court.roofHeight - ballRadius,
    );
    //  The side wall's 45° top edge, the line |z| + y = its offset, which a
    //  high ball by the wall would meet.
    const underTopEdge =
        court.width / 2 +
        court.roofHeight -
        court.topEdge / Math.SQRT2 -
        height -
        ballRadius * Math.SQRT2 -
        1e-6;
    const acrossMost = Math.max(
        0,
        Math.min(
            court.width / 2 - margin - spotGap,
            cornerReach - nearest,
            underTopEdge,
        ),
    );
    const across = Math.min(
        Math.max(tuning.practiceSpawnZ, -acrossMost),
        acrossMost,
    );
    const floorEnd = Math.min(halfLength, cornerReach - Math.abs(across));
    const carAlong = Math.min(
        Math.max(Math.abs(tuning.practiceSpawnX), nearest),
        floorEnd,
    );
    const ballAlong = Math.max(netClear, carAlong - freePlayBallAhead);
    return {
        car: { x: side * carAlong, z: across },
        ball: fitInsideShell(
            court,
            { x: side * ballAlong, y: height, z: across },
            ballRadius,
        ),
    };
}

/** Where the ball waits in free practice, by `fitFreePlay`. */
export function readBallHold(tuning: Readonly<Tuning>): Vector3 {
    return fitFreePlay(
        readArenaNumbers(tuning),
        tuning,
        readCarStance(tuning).footprintRadius,
    ).ball;
}

/** Holds `ball` at `position`, or launches it from there at `velocity`,
 *  on the room. Where that puts the ball somewhere else it is a teleport
 *  too, so no page glides the ball there, and its time is noted. */
function startAt(
    step: AuthoritativeStep,
    ball: Entity,
    position: Vector3Like,
    velocity?: Vector3Like,
) {
    const from = readFlight(step, ball)?.position;
    const isPlaced =
        !from || from.distanceToSquared(position) > leastPlacement ** 2;
    if (isPlaced) teleport(step, ball, { position, keepVelocity: false });
    if (velocity) launchFlight(step, ball, velocity, { position });
    else if (!isPlaced) holdFlight(step, ball, { position });
    if (!isPlaced) return;
    const now =
        readTrait(ball, FlightTrait)?.atSeconds ?? readGameSeconds(step);
    const kept = readTrait(ball, BallPlacementsTrait)?.atSeconds ?? [];
    setTrait(step, ball, BallPlacementsTrait, {
        atSeconds: [
            ...kept.filter((at) => at < now && at > now - keptPlacementSeconds),
            now,
        ],
    });
}

/** Launches the court's ball at `velocity` from `position`, on the room:
 *  the serve, the ball machine and the drills. Answers the ball, or null
 *  before it is spawned. */
export function launchBall(
    step: AuthoritativeStep,
    { position, velocity }: { position: Vector3Like; velocity: Vector3Like },
): Entity | null {
    const ball = findBall(step.world);
    if (!ball) return null;
    startAt(step, ball, position, velocity);
    clearLauncherHold(step, ball);
    endContacts(step);
    setTrait(step, ball, RallyTrait, {
        launchAtSeconds: readGameSeconds(step),
    });
    return ball;
}

/** Holds the court's ball still at `position`, on the room: the serve's
 *  wait and a drill's reset. Answers the ball, or null before it is
 *  spawned. */
export function holdBall(
    step: AuthoritativeStep,
    position: Vector3Like,
): Entity | null {
    const ball = findBall(step.world);
    if (!ball) return null;
    startAt(step, ball, position);
    clearLauncherHold(step, ball);
    forgetHits(step, ball);
    endContacts(step);
    return ball;
}

function clearLauncherHold(step: AuthoritativeStep, ball: Entity) {
    if (ball.get(BallTrait)?.launcherHoldRadius)
        setTrait(step, ball, BallTrait, { launcherHoldRadius: 0 });
}

const cars = createQuery(CarTrait);

/** Ends every car's contact with the ball, on the room: a ball the room
 *  holds, places, feeds or makes anew starts touching no car, so each
 *  car's next touch of it is pushed. A hit's own launch leaves the
 *  contact open. */
function endContacts(step: AuthoritativeStep) {
    readEach(step.world, cars, ([state], car) => {
        if (state.isPushSpent && isInActiveCourt(step.world, car))
            setCarFromRoom(step, car, { isPushSpent: false });
    });
}

/** The ball's flight over `arena`'s boxes at `tuning`'s drag and bounce. */
function buildFlight(arena: AppliedArena, tuning: Readonly<Tuning>) {
    return flight({
        drag: tuning.ballDrag,
        restitution: tuning.ballBounce,
        ...readArenaFlight(buildArena(arena)),
    });
}

/** The ball's record of what its flight was built from. */
function readBuilt(arena: AppliedArena, tuning: Readonly<Tuning>) {
    return {
        arenaVersion: arena.version,
        drag: tuning.ballDrag,
        bounce: tuning.ballBounce,
        radius: tuning.ballRadius,
    };
}

/** Spawns the ball held at its hold, its flight over `arena`. */
function spawnBall(
    step: AuthoritativeStep,
    arena: AppliedArena,
    tuning: Readonly<Tuning>,
    at: Vector3Like = readBallHold(tuning),
    launcherHoldRadius = 0,
) {
    const ball = spawnInCourt(step, ballPrefab, {
        position: [at.x, at.y, at.z],
        body: { ...ballBody, motion: buildFlight(arena, tuning) },
        collider: {
            shape: sphere({ radius: tuning.ballRadius }),
            trigger: true,
        },
        traits: [
            BallTrait({ ...readBuilt(arena, tuning), launcherHoldRadius }),
        ],
    });
    holdFlight(step, ball, { position: at });
    endContacts(step);
    return ball;
}

//  Scratch, written in place.
const gravity = new Vector3();

/** Keeps the ball in step with the arena and the tuning record, on the
 *  room: spawns it once the arena stands, sets the scene's gravity to the
 *  ball's, and builds its flight again when the arena is rebuilt, holding
 *  it on its hold, or when the drag or bounce move, going on from where it
 *  is. A new radius takes a new ball, held where the old one was. */
export function keepBall(step: AuthoritativeStep) {
    if (
        readPracticeActivity(step.world).activity ===
        PracticeActivity.FlightCourse
    )
        return;
    const arena = readArena(step.world);
    if (!arena) return;
    const tuning = readAppliedTuning(step.world);
    const sceneGravity = readSceneGravity(step.world);
    if (sceneGravity.x !== 0 || sceneGravity.y !== -tuning.ballGravity)
        setGravity(step, gravity.set(0, -tuning.ballGravity, 0));
    const ball = findBall(step.world);
    if (!ball) {
        spawnBall(step, arena, tuning);
        return;
    }
    const built = ball.get(BallTrait);
    if (!built) return;
    if (built.radius !== tuning.ballRadius) {
        //  The tick's attempt is judged on the ball it flew before that
        //  ball goes, a lesson's and a course's as well as a drill's.
        judgeActiveAttempt(step);
        beginPracticeBallFeed(step);
        const flown = readFlight(step, ball);
        //  On a curved court new walls send the ball to its hold, as a
        //  rebuild does. Else it stays where it was, moved off a curve the
        //  larger ball meets.
        const numbers = readArenaNumbers(tuning);
        const toHold =
            built.arenaVersion !== arena.version &&
            readCurveRadius(numbers) > 0;
        const at =
            toHold || !flown
                ? undefined
                : fitInsideShell(numbers, flown.position, tuning.ballRadius);
        const launcherHoldRadius =
            !toHold && flown?.isHeld ? built.launcherHoldRadius : 0;
        destroy(step, ball);
        spawnBall(step, arena, tuning, at, launcherHoldRadius);
        return;
    }
    if (
        built.arenaVersion === arena.version &&
        built.drag === tuning.ballDrag &&
        built.bounce === tuning.ballBounce
    )
        return;
    const isRebuilt = built.arenaVersion !== arena.version;
    //  A new drag or bounce relaunches the flight from where it is, so a hit
    //  this tick would name a launch the ball no longer flies. The change
    //  waits a tick, after the tick's readers took the hit.
    if (!isRebuilt && readTickHits(step, ball).length > 0) return;
    const flown = readFlight(step, ball);
    if (isRebuilt || (flown && !flown.isHeld && flown.landedAtSeconds !== null))
        beginPracticeBallFeed(step);
    else judgeActiveAttempt(step);
    setBody(step, ball, {
        motion: buildFlight(arena, tuning) satisfies FlightMotion,
    });
    setTrait(step, ball, BallTrait, readBuilt(arena, tuning));
    if (!flown) return;
    //  New walls: the ball waits on its hold, never on a path through
    //  where the old walls stood. A slider goes on from where it stands,
    //  by `setBody`'s own relaunch, held or in the air. A landed ball is
    //  held where it lies, so the new motion never starts it rolling.
    if (isRebuilt) holdBall(step, readBallHold(tuning));
    else if (!flown.isHeld && flown.landedAtSeconds !== null)
        holdFlight(step, ball, { position: flown.position.clone() });
}

/** Answers each creator's `placeBall`: holds the ball at its point, or
 *  launches it from there at its velocity. A hold the drill in play would
 *  move is refused. */
export function placeBalls(step: AuthoritativeStep) {
    for (const command of readCourtCommands(
        step.world,
        readCommands(step, ballsPlugin.commands.placeBall),
    )) {
        if (
            isPrivateMatch(step.world) ||
            readPracticeActivity(step.world).activity !== PracticeActivity.Open
        ) {
            command.refuse(PlaceBallRefusal.InMatch);
            continue;
        }
        const { x, y, z, vx, vy, vz, atHold } = command.payload;
        const position = { x, y, z };
        const isHold = atHold || (vx === 0 && vy === 0 && vz === 0);
        const kept = isHold
            ? readKeptHold(step.world, atHold ? undefined : position)
            : null;
        if (isHold && !kept) {
            command.refuse(PlaceBallRefusal.DrillHolds);
            continue;
        }
        //  Where the ball ends up, held or launched, clear of what its
        //  flight meets.
        const tuning = readAppliedTuning(step.world);
        if (
            !isBallPlaceable(
                readArenaNumbers(tuning),
                kept ?? position,
                findBall(step.world)?.get(BallTrait)?.radius ??
                    tuning.ballRadius,
            )
        ) {
            command.refuse(PlaceBallRefusal.OutsideCourt);
            continue;
        }
        if (findBall(step.world)) beginPracticeBallFeed(step, "creator-ball");
        const ball = kept
            ? holdBall(step, kept)
            : launchBall(step, {
                  position,
                  velocity: new Vector3(vx, vy, vz),
              });
        if (ball) command.accept();
        else command.refuse(PlaceBallRefusal.NoBall);
    }
}

/** Puts a ball that landed a while ago back on its hold, on the room,
 *  while `BallTrait`'s `returnsToHold` is on and no try judged the landing,
 *  as under the lobby's menu: the drills place free play's judged one. */
export function returnBall(step: AuthoritativeStep) {
    if (readPracticeActivity(step.world).activity !== PracticeActivity.Open)
        return;
    const ball = findBall(step.world);
    if (!ball?.get(BallTrait)?.returnsToHold) return;
    const landedAt = readFlight(step, ball)?.landedAtSeconds ?? null;
    if (landedAt === null) return;
    const tuning = readAppliedTuning(step.world);
    if (readGameSeconds(step) < landedAt + tuning.ballReturnSeconds) return;
    //  Judged first, since a return due on the landing's own tick runs
    //  before the drills judge it. A judged ball then lies where it came
    //  down until the drills place the next serve.
    judgeActiveAttempt(step);
    if (isFreePlayLanded(step.world)) return;
    beginPracticeBallFeed(step);
    holdBall(step, readBallHold(tuning));
}
