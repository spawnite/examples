import {
    createQuery,
    defineCommand,
    definePlugin,
    defineSystem,
    defineTrait,
    findController,
    GamepadButton,
    oneOf,
    integer,
    lateEdgeSeconds,
    pageAction,
    PlayerTrait,
    quaternionToYaw,
    Phase,
    Reach,
    readCommands,
    readControlled,
    removePredictedTarget,
    readEach,
    readFlight,
    readGameSeconds,
    isPlayer,
    readPlayerId,
    readRoomSeconds,
    readSecondsSince,
    readTrait,
    readTickRate,
    Role,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type ReadonlyVector3,
    type TickSource,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { Vector3, type Vector3Like } from "three";
import { readArena } from "../arena/arena";
import {
    isInActiveCourt,
    findInActiveCourt,
    runCourtSystem,
    readActiveCourt,
    readEntityCourt,
    readCourtCommands,
    readCourtPeople,
    spawnInCourt,
    CourtKind,
    CourtSwitch,
    isCourtSwitchOn,
    moveToSharedCourt,
    runInCourt,
    sharedCourt,
    takePracticeCourt,
} from "../arena/courts";
import { clearBots } from "../bots/botDrivers";
import {
    findCourtSpot,
    isInsideCourt,
    isBallClear,
    readArenaNumbers,
    type ArenaNumbers,
    type CourtSpotObstacle,
} from "../arena/dimensions";
import {
    BallTrait,
    findBall,
    fitFreePlay,
    holdBall,
    keepBall,
    launchBall,
    readBallHold,
} from "../ball/ball";
import {
    MachineFeedKind,
    readMachineFeed,
    readMachineFeedInterval,
    readMachineFeedTargetZ,
    readMachineSet,
    MachineFeedLimit,
    type MachineFeed,
} from "../bots/machine";
import { readSlowFeed } from "../ball/set";
import { CarTrait, readCarStance, resetCar } from "../car/car";
import { readServeSetup, type SeatSpot } from "../rules/match";
import { launchLitBall, LitBallMiss, LitBallStrength } from "./litBall";
import {
    findLobby,
    isKindOpen,
    isLobbyLeader,
    isLobbyMember,
    LobbyTrait,
    LobbyView,
    isUnderLobbyMenu,
    PracticeGate,
    readPracticeGate,
} from "../lobby/lobbyRecord";
import { isMatchActive } from "../rules/matchState";
import {
    ActivityEndReason,
    CourseId,
    CourseAction,
    LessonAction,
    PracticeBallKind,
    LessonId,
    LessonTrait,
    FlightCourseTrait,
    PracticeActivity,
    PracticeActivityTrait,
    PracticePhase,
    PracticeSessionTrait,
    findPracticeActivity,
    readPracticeActivity,
    isLessonInSequence,
    RepOutcome,
} from "./activity";
import { findCourtCourseBlock } from "./courseFit";
import { findCourse, isBuiltCourse } from "./courses";
import { writePracticeProgress } from "./progress";
import {
    advanceRepEpoch,
    endPracticeCourt,
    isSolo,
    judgeAttempt,
    judgeAttemptsWith,
    leaveActivity,
    readActivityOwner,
    readShotId,
    readyCourtRecord,
    writeSession,
    advanceLessonResult,
    resolveLessonRep,
    resolveOpenRep,
    returnToSharedCourt,
    startLesson,
    switchLesson,
    startFlightCourse,
    takeLessonAction,
    takeCourseAction,
} from "./activityRoom";
import { isSearching, SearchState } from "../lobby/search";
import { Side } from "../rules/sides";
import type { Tuning } from "../tuning/defaults";
import {
    isMatchRoom,
    isProductionMatch,
    readAppliedKey,
    readAppliedTuning,
    readTuning,
    readTuningRevision,
} from "../tuning/tuning";

import { runInPlayerHook } from "../ball/liveHits";
import { DrillKind } from "./drillKind";
import {
    isStillShot,
    readDrillShot,
    readPackIndex,
    readPackShots,
    readSteppedPackShot,
} from "./drillShots";
import { isDriving } from "./driverInput";
import { judgeLesson } from "./lessons";
import { fitDigDrill, fitHangDrill, readFloorEnd } from "./drillFit";
export {
    beginFlightCourseRun,
    resolveFlightCourse,
    resolveDrillRep,
    resolveLessonRep,
} from "./activityRoom";
export { DrillKind } from "./drillKind";
export {
    digRunUp,
    fitDigDrill,
    fitHangDrill,
    hangRunUp,
    pickDigHeading,
    readDigHeadings,
    readFloorEnd,
    type DigSideLimit,
} from "./drillFit";

/** The drills a player picks from in Practice, in the picker's order: free
 *  play first, as Rocket League's Training menu opens with Free Play, then
 *  the packs from the touch a player meets first to the hardest read, and
 *  the Serve, one shot every point already plays, last. */
export const practiceDrills: readonly DrillKind[] = [
    DrillKind.FreePlay,
    DrillKind.Dig,
    DrillKind.Smash,
    DrillKind.Hang,
    DrillKind.WallRead,
    DrillKind.Serve,
];

/** The drill `step` places after `drill` in the picker's order, wrapping
 *  at both ends, as Rocket League's packs step through their shots. */
export function readSteppedDrill(drill: DrillKind, step: 1 | -1) {
    const at = practiceDrills.indexOf(drill);
    const count = practiceDrills.length;
    return practiceDrills[(((at + step) % count) + count) % count];
}

/** Whether the drill plays a pack of shots, each attempt placed again a
 *  moment after its ball lands: every drill but free play. */
function isPack(drill: DrillKind) {
    return drill !== DrillKind.FreePlay;
}

/** Why the room refused a drill command. */
export enum DrillRefusal {
    /** A match owns the court. */
    InMatch = "in-match",
    /** Set spawn here needs the sender's own car. */
    NoCar = "no-car",
    /** The room has not stood the drill's record yet. */
    NoRecord = "no-record",
    /** The drill has a fixed spawn. */
    FixedSpawn = "fixed-spawn",
    /** The lobby shows its menu, the party's cars parked behind it. */
    NotPractice = "not-practice",
    /** A lit ball needs a court ball beside the sender's own car. */
    NoBall = "no-ball",
    /** The party's leader alone drives the drill its party shares. */
    NotLeader = "not-leader",
    /** A lit ball would start in the net, a wall or past the court. */
    NoClearStart = "no-clear-start",
    /** A medium lit ball cannot fly fast enough to light under the
     *  tuning. */
    TooSlowToLight = "too-slow-to-light",
    StaleEpoch = "stale-epoch",
    /** The command was sent for an activity the court has since left: a
     *  match found, a private match, or another kind begun. */
    StaleActivity = "stale-activity",
    /** A picker command while a lesson or a flight course runs, or a ball
     *  of the shelf outside free play. */
    NotOpen = "not-open",
    /** A leave from a player with no private court of their own. */
    NoPrivateCourt = "no-private-court",
    NotAlone = "not-alone",
    Busy = "busy",
    WrongPhase = "wrong-phase",
    BadOption = "bad-option",
    NoClearSpawn = "no-clear-spawn",
}

const refusals = Object.values(DrillRefusal);

/** The drill's refusal for each lit ball the room could not launch. */
const litBallRefusals: Record<LitBallMiss | DrillRefusal.NoCar, DrillRefusal> =
    {
        [LitBallMiss.NoBall]: DrillRefusal.NoBall,
        [LitBallMiss.NoClearStart]: DrillRefusal.NoClearStart,
        [LitBallMiss.TooSlowToLight]: DrillRefusal.TooSlowToLight,
        [DrillRefusal.NoCar]: DrillRefusal.NoCar,
    };

interface ContinuousDrill {
    feed: MachineFeedKind;
    /** The car's fixed spawn, or null where the drill fits it to its feed. */
    spawnX: number | null;
}

const continuousDrills: Partial<Record<DrillKind, ContinuousDrill>> = {
    [DrillKind.Dig]: { feed: MachineFeedKind.FastDrive, spawnX: null },
    [DrillKind.WallRead]: { feed: MachineFeedKind.OffWall, spawnX: null },
};

/** The line across the court the wall read's ball comes down on. */
const wallReadLine = -20;

/** Metres the wall read's car stands behind its line, or at the flat
 *  floor's end in its lane where that comes first: W 1 s after the launch
 *  saves the short bank, W 0.75 s after reaches it, and W at the launch
 *  passes under it, so the drill stays a read. The line 12 m from the
 *  net leaves no bank the machine allows. Measured in a room on the
 *  default court. */
export const wallReadRunUp = 11;

/** Metres of slack for a parked car's simulated pose. */
const parkedAtSpawn = 0.01;

/** The new spot for a car still parked at a Serve spawn that moved. */
export function readServeCarRefit(
    previous: Pick<SeatSpot, "x" | "z">,
    fitted: SeatSpot,
    position: Vector3Like,
    motion: {
        readonly velocity: ReadonlyVector3;
        readonly angularVelocity: ReadonlyVector3;
    },
    rideHeight: number,
): SeatSpot | null {
    if (previous.x === fitted.x && previous.z === fitted.z) return null;
    return motion.velocity.lengthSq() === 0 &&
        motion.angularVelocity.lengthSq() === 0 &&
        Math.abs(position.x - previous.x) <= parkedAtSpawn &&
        Math.abs(position.y - rideHeight) <= parkedAtSpawn &&
        Math.abs(position.z - previous.z) <= parkedAtSpawn
        ? fitted
        : null;
}

/** The widest slice of the ball at the height of a parked car's box, of
 *  the model `tuning` picks. */
function readHoldObstacle(
    { x, y, z }: Vector3Like,
    radius: number,
    tuning: Readonly<Tuning>,
): CourtSpotObstacle | null {
    const { boxHeight, boxHalfHeight } = readCarStance(tuning);
    const heightGap = Math.max(0, Math.abs(y - boxHeight) - boxHalfHeight);
    if (heightGap > radius) return null;
    return { x, z, radius: Math.sqrt(radius ** 2 - heightGap ** 2) };
}

/** Fits both serving positions with the Arena settings as applied. */
function readPracticeServe(
    world: World,
    arena: ArenaNumbers | null = readArena(world),
) {
    const tuning = readAppliedTuning(world);
    const court = arena ?? readArenaNumbers(tuning);
    const setup = readServeSetup(tuning, Side.Orange, court);
    const obstacle = readHoldObstacle(setup.hold, tuning.ballRadius, tuning);
    return {
        ...setup,
        court,
        obstacles: obstacle ? [obstacle] : [],
    };
}

export function isDrillSpawnEditable(drill: DrillKind) {
    return (
        drill !== DrillKind.Serve &&
        drill !== DrillKind.Hang &&
        continuousDrills[drill] === undefined
    );
}

export enum DrillPace {
    Easy = "easy",
    Match = "match",
}

/** The drill, the editable practice spawn, and the room's reset state. */
export const DrillTrait = defineTrait(
    "courtDrill",
    {
        drill: DrillKind.FreePlay,
        pace: DrillPace.Easy,
        shotIndex: 0,
        isMirrored: false,
        repEpoch: 0,
        appliedFeedId: "",
        hasOwnSpawn: false,
        spawnX: 0,
        spawnZ: 0,
        spawnYaw: 0,
        /** Where the server last parked, before a refit changes that spot. */
        serveSpawnX: null as number | null,
        serveSpawnZ: 0,
        /** The arena's version and the tuning's reset revision the last
         *  reset saw: a newer one resets again. */
        arenaVersion: -1,
        resetRevision: 0,
        /** The last feed attempt's time, independent of touches and landings. */
        fedAtSeconds: 0,
        /** The obstruction that held the last attempt. */
        lastFeedBlock: null as MachineFeedLimit | null,
        /** How many times the drill was reset, for a test and the panel. */
        resets: 0,
        /** The player whose press last started or reset the drill, "" for
         *  none, so the party sees who moved its cars. */
        resetBy: "",
        /** That player's name at the press, kept so the note outlives the
         *  player's leaving. */
        resetByName: "",
        /** The room second of that press. */
        resetAtSeconds: 0,
    },
    { reach: Reach.Everyone },
);

const drillRecords = createQuery(DrillTrait);

/** The yaw, radians about +y from -z, that faces the net from a spawn at
 *  `x`: +x from the orange half, -x from the blue. */
function facingNet(x: number) {
    return x <= 0 ? -Math.PI / 2 : Math.PI / 2;
}

/** The active drill and the base spawn on the applied court. */
export function readDrill(world: World) {
    const held = findInActiveCourt(world, drillRecords)?.get(DrillTrait);
    const drill = held?.drill ?? DrillKind.FreePlay;
    const lastFeedBlock = held?.lastFeedBlock ?? null;
    if (drill === DrillKind.Serve) {
        const {
            server: { x, z, yaw },
        } = readPracticeServe(world);
        return { drill, spawnX: x, spawnZ: z, spawnYaw: yaw, lastFeedBlock };
    }
    const continuous = continuousDrills[drill];
    const isStill = isStillShot(drill, held?.shotIndex ?? 0);
    const isFixed = continuous !== undefined || isStill;
    const customSpawn = !isFixed && held?.hasOwnSpawn ? held : null;
    const court =
        readArena(world) ?? readArenaNumbers(readAppliedTuning(world));
    const { footprintRadius } = readCarStance(readAppliedTuning(world));
    //  Free play's car stands where its ball's fit puts it, in front of it.
    const freePlay =
        drill === DrillKind.FreePlay && !customSpawn
            ? fitFreePlay(court, readAppliedTuning(world), footprintRadius).car
            : null;
    const digCar = drill === DrillKind.Dig ? readDigFit(world).car : null;
    const requested = {
        x:
            continuous?.spawnX ??
            digCar?.x ??
            (drill === DrillKind.WallRead
                ? -Math.min(
                      wallReadRunUp - wallReadLine,
                      readFloorEnd(
                          court,
                          footprintRadius,
                          readAppliedKey(world, "drillWallReadLaneZ"),
                      ),
                  )
                : null) ??
            (isStill ? readHangFit(world).car.x : null) ??
            freePlay?.x ??
            customSpawn?.spawnX ??
            readAppliedKey(world, "practiceSpawnX"),
        z: isFixed
            ? drill === DrillKind.WallRead
                ? readMirrorSign(world) *
                  readAppliedKey(world, "drillWallReadLaneZ")
                : 0
            : (freePlay?.z ??
              customSpawn?.spawnZ ??
              readAppliedKey(world, "practiceSpawnZ")),
    };
    const nearNet = court.netThickness / 2 + footprintRadius;
    const spot =
        Math.abs(requested.x) >= nearNet &&
        isInsideCourt(court, requested.x, requested.z, footprintRadius)
            ? requested
            : findCourtSpot(court, requested, [], {
                  radius: footprintRadius,
                  spacing: carSpacing,
              });
    if (!spot) throw new Error("No practice spawn fits the applied court.");
    return {
        drill,
        spawnX: spot.x,
        spawnZ: spot.z,
        spawnYaw: customSpawn?.spawnYaw ?? facingNet(spot.x),
        lastFeedBlock,
    };
}

/** The shot under way, and -1 where Mirror moves it to the other side. */
function readShot(world: World) {
    const held = findInActiveCourt(world, drillRecords)?.get(DrillTrait);
    return {
        shot: readDrillShot(
            held?.drill ?? DrillKind.FreePlay,
            held?.shotIndex ?? 0,
        ),
        sign: held?.isMirrored ? -1 : 1,
    };
}

/** Whether the shot under way of `drill`, the record's by default, hangs
 *  its ball still until a touch. */
function isStillNow(world: World, drill?: DrillKind) {
    const held = findInActiveCourt(world, drillRecords)?.get(DrillTrait);
    const kind = drill ?? held?.drill ?? DrillKind.FreePlay;
    return isStillShot(kind, held?.drill === kind ? held.shotIndex : 0);
}

/** -1 where Mirror is on, 1 otherwise. */
function readMirrorSign(world: World) {
    return readShot(world).sign;
}

/** The shot's offset off the centre line, Mirror's side included: 0 for
 *  a shot on it. */
function readShotSide(world: World) {
    const { shot, sign } = readShot(world);
    return shot.sideKey ? sign * readAppliedKey(world, shot.sideKey) : 0;
}

/** `feed` reflected across the centre line, for a mirrored shot. */
function mirrorFeed(feed: MachineFeed): MachineFeed {
    const position = { ...feed.position, z: -feed.position.z };
    return feed.blockedBy
        ? { ...feed, position }
        : {
              ...feed,
              position,
              velocity: { ...feed.velocity, z: -feed.velocity.z },
              targetZ: -feed.targetZ,
          };
}

/** The machine feed a continuous drill launches, or null for another
 *  drill: the Dig's pace picks the Easy lob or the Match drive. No screen
 *  sends a pace, so every Dig rep feeds the Easy lob. */
function readContinuousFeed(world: World, drill: DrillKind) {
    const continuous = continuousDrills[drill];
    if (!continuous) return null;
    if (drill !== DrillKind.Dig) return continuous.feed;
    const pace = findInActiveCourt(world, drillRecords)?.get(DrillTrait)?.pace;
    return pace === DrillPace.Match
        ? MachineFeedKind.FastDrive
        : MachineFeedKind.EasyLob;
}

/** The next continuous feed, as the room and the panel read it. */
export function readDrillMachineFeed(
    world: World,
    { drill, spawnX } = readDrill(world),
) {
    const kind = readContinuousFeed(world, drill);
    if (!kind) return null;
    const court = readArena(world);
    if (!court) return null;
    const tuning = readTuning(world);
    const tickSeconds = 1 / readTickRate(world);
    const dig =
        drill === DrillKind.Dig
            ? fitDigDrill({
                  court,
                  tuning,
                  footprintRadius: readCarStance(tuning).footprintRadius,
                  tickSeconds,
                  kind,
                  askedZ: readDigAsk(world, kind),
              })
            : null;
    //  The wall read aims at its lane and banks where its shot asks, off
    //  the wall on the lane's side, so Mirror reflects the whole feed.
    const { shot, sign } = readShot(world);
    const wallRead =
        drill === DrillKind.WallRead && shot.bankKey
            ? {
                  laneZ: tuning.drillWallReadLaneZ,
                  bankFromNet: tuning[shot.bankKey],
              }
            : null;
    const aimed = readMachineFeed({
        kind,
        //  The dig aims where its drive comes down, and the wall read at
        //  its line, nearer the net only where a short floor leaves its
        //  car less than the least run-up behind it.
        aimX:
            dig?.aimX ??
            (wallRead ? Math.max(wallReadLine, spawnX + leastRunUp) : spawnX),
        ...(dig ? { aimZ: dig.landing.z } : {}),
        ...wallRead,
        court,
        tuning,
        tickSeconds,
    });
    const feed = wallRead && sign < 0 ? mirrorFeed(aimed) : aimed;
    //  The preview names what moved the dig's side target too.
    const sideLimit = dig?.sideLimit ?? null;
    return {
        ...feed,
        isWidestDrive: sideLimit === "widest-angle",
        limits:
            sideLimit &&
            sideLimit !== "widest-angle" &&
            !feed.limits.includes(sideLimit)
                ? [...feed.limits, sideLimit]
                : feed.limits,
    };
}

/** The drill under way: free play before the room stands its record. */
export function readDrillKind(world: World): DrillKind {
    return (
        findInActiveCourt(world, drillRecords)?.get(DrillTrait)?.drill ??
        DrillKind.FreePlay
    );
}

/** The player whose press last started or reset the drill, and the room
 *  second of it; null before any press. The room's own resets, such as a
 *  smash's after its landing, name nobody. */
export function readDrillReset(
    world: World,
): { playerId: string; name: string; atSeconds: number } | null {
    const held = findInActiveCourt(world, drillRecords)?.get(DrillTrait);
    if (!held || held.resetBy === "") return null;
    return {
        playerId: held.resetBy,
        name: held.resetByName,
        atSeconds: held.resetAtSeconds,
    };
}

/** How many times the drill was reset. */
export function readDrillResets(world: World) {
    return findInActiveCourt(world, drillRecords)?.get(DrillTrait)?.resets ?? 0;
}

/** Metres between cars the drill's spawn stands side by side. */
const carSpacing = 4;
const cars = createQuery(CarTrait, TransformTrait);

/** Leaves the held ball clear for a late join, and in Serve the tee too. */
export function readJoinObstacles(world: World, court: ArenaNumbers) {
    if (isProductionMatch(world) || isMatchActive(world)) return [];
    const obstacles =
        findInActiveCourt(world, drillRecords)?.get(DrillTrait)?.drill ===
        DrillKind.Serve
            ? readPracticeServe(world, court).obstacles
            : [];
    const ball = findBall(world);
    if (!ball) return obstacles;
    const state = ball.get(BallTrait);
    const flown = readFlight(world, ball, {
        atSeconds: readGameSeconds(world),
    });
    if (!state || !flown?.isHeld) return obstacles;
    const obstacle = readHoldObstacle(
        flown.position,
        state.radius,
        readAppliedTuning(world),
    );
    return obstacle ? [...obstacles, obstacle] : obstacles;
}

/** Finds the car still on the last Serve spawn, if that spot moved. */
function findServeCarRefit(world: World, fitted: SeatSpot): Entity | null {
    const held = findInActiveCourt(world, drillRecords)?.get(DrillTrait);
    if (held?.drill !== DrillKind.Serve || held.serveSpawnX === null)
        return null;
    const previous = { x: held.serveSpawnX, z: held.serveSpawnZ };
    const { rideHeight } = readCarStance(readAppliedTuning(world));
    let parked: Entity | null = null;
    readEach(world, cars, ([motion, { position }], car) => {
        if (!isInActiveCourt(world, car)) return;
        if (readServeCarRefit(previous, fitted, position, motion, rideHeight))
            parked = car;
    });
    return parked;
}

/** Leaves a parked server for the drill to move with its ball after the rebuild. */
export function prepareServeRebuild(
    step: AuthoritativeStep,
    court: ArenaNumbers,
) {
    const { world } = step;
    const record = findInActiveCourt(world, drillRecords);
    if (
        readPracticeActivity(world).activity !== PracticeActivity.Open ||
        !record ||
        record.get(DrillTrait)?.drill !== DrillKind.Serve
    )
        return null;
    const { server, obstacles } = readPracticeServe(world, court);
    const parked = findServeCarRefit(world, server);
    // Setting cars down can put one back on the old spot. Classify it before that.
    if (!parked) setTrait(step, record, DrillTrait, { serveSpawnX: null });
    return { parked, obstacles };
}

/** Places or launches the ball for the active drill. */
function feedDrillBall(step: AuthoritativeStep, record: Entity) {
    const spawn = readDrill(step.world);
    const { drill, spawnX } = spawn;
    const ball = findBall(step.world);
    if (!ball) return;
    advanceRepEpoch(step, record);
    const feed = readDrillMachineFeed(step.world, spawn);
    if (feed?.blockedBy) holdBall(step, feed.position);
    setTrait(step, ball, BallTrait, {
        returnsToHold: drill === DrillKind.FreePlay,
        launcherHoldRadius: feed?.blockedBy
            ? readAppliedKey(step.world, "ballRadius")
            : 0,
    });
    if (feed) {
        if (!feed.blockedBy) holdShot(step, record, feed.position);
        setTrait(step, record, DrillTrait, {
            //  A blocked feed's retry counts from this attempt, and a held
            //  shot's kickoff hold from its placement.
            ...(feed.blockedBy ? { fedAtSeconds: readGameSeconds(step) } : {}),
            lastFeedBlock: feed.blockedBy,
            appliedFeedId: feed.blockedBy ? "" : readShotId(record),
        });
        return;
    }
    setTrait(step, record, DrillTrait, {
        lastFeedBlock: null,
        appliedFeedId: readShotId(record),
    });
    if (drill === DrillKind.Smash && !isStillNow(step.world)) {
        const { set, isClear } = readSmashSet(step.world, spawnX);
        if (isClear) holdShot(step, record, set.position);
        else {
            holdBall(step, set.centre);
            setTrait(step, record, DrillTrait, {
                lastFeedBlock: MachineFeedLimit.SideWall,
                appliedFeedId: "",
            });
        }
    } else {
        const hold = readDrillHold(step.world, drill);
        if (hold) holdBall(step, hold);
    }
}

/** Metres a placed ball comes down at least ahead of its car where the
 *  court leaves no more: the smash's set, and the wall read's line on a
 *  short floor. */
export const leastRunUp = 3.25;

/** How far from the net the smash's set rises for the shot under way,
 *  with its car's spawn at `spawnX`, before the court bounds it: the
 *  centre's `drillSetFromNet`, or a deep shot's own distance, kept at
 *  least `leastRunUp` ahead of the car. So a short court, a moved spawn
 *  or a long distance never sets the ball on top of the car or behind
 *  it. The Drills panel reads the same. */
export function readSmashSetFromNet(world: World, spawnX: number) {
    const { fromNetKey } = readShot(world).shot;
    const tuning = readTuning(world);
    return fromNetKey
        ? Math.min(tuning[fromNetKey], Math.abs(spawnX) - leastRunUp)
        : tuning.drillSetFromNet;
}

/** The smash's set from the machine at the net on the far side from
 *  `spawnX`, and whether it fits: a deep shot rises its own distance from
 *  the net, and a wide shot off the centre line, held on it where the side
 *  wall leaves it no room. */
function readSmashSet(world: World, spawnX: number) {
    const tuning = {
        ...readTuning(world),
        drillSetFromNet: readSmashSetFromNet(world, spawnX),
    };
    const court = readArena(world) ?? readArenaNumbers(tuning);
    const centred = readMachineSet(
        tuning,
        spawnX <= 0 ? -1 : 1,
        court,
        1 / readTickRate(world),
    );
    const position = { ...centred.position, z: readShotSide(world) };
    return {
        set: { ...centred, position, centre: centred.position },
        isClear: isBallClear(court, position, tuning.ballRadius),
    };
}

/** Holds the ball still at the start of `record`'s shot, which waits for
 *  the first input past its kickoff hold, as a Rocket League training
 *  shot does: the player sees the whole feed from its start. The hold
 *  counts from `fedAtSeconds`, written here. */
function holdShot(
    step: AuthoritativeStep,
    record: Entity,
    position: Vector3Like,
) {
    holdBall(step, position);
    setTrait(step, record, DrillTrait, {
        fedAtSeconds: readGameSeconds(step),
    });
    writeSession(step, {
        record,
        change: { heldShotEpoch: record.get(DrillTrait)?.repEpoch ?? -1 },
    });
}

/** Seconds a launched shot holds its car and ball at their start from
 *  its placement, as a kickoff's count does, so the player reads where
 *  the ball comes from before any input can launch it. */
export const kickoffHoldSeconds = 1;

/** Whether the active court's launched shot holds its kickoff at
 *  `sinceSeconds` from `held`'s placement: a machine feed or the smash's
 *  set that is not blocked. The room and the driver's page read the same
 *  replicated record, so the page's car lets go on the room's tick. */
function isKickoffHeldAt(
    held: Pick<
        TraitRecord<typeof DrillTrait>,
        "drill" | "shotIndex" | "lastFeedBlock" | "fedAtSeconds"
    >,
    sinceSeconds: number,
) {
    return (
        sinceSeconds < kickoffHoldSeconds &&
        held.lastFeedBlock === null &&
        (continuousDrills[held.drill] !== undefined ||
            (held.drill === DrillKind.Smash &&
                !isStillShot(held.drill, held.shotIndex)))
    );
}

/** Whether open practice's shot on the active court holds its kickoff
 *  now, at `source`'s tick: the room's step, or a page's predicted step,
 *  which a page's world reads too, so its cue shows as its car moves. */
export function isKickoffHeld(source: TickSource) {
    return wasKickoffHeld(source, 0);
}

/** The room can still receive a tap made before kickoff ended. A held
 *  control can start the shot immediately, but a press alone must wait. */
export function isKickoffPressHeld(source: TickSource) {
    return wasKickoffHeld(source, lateEdgeSeconds);
}

function wasKickoffHeld(source: TickSource, agoSeconds: number) {
    const world = "tick" in source ? source.world : source;
    if (readPracticeActivity(world).activity !== PracticeActivity.Open)
        return false;
    const held = findInActiveCourt(world, drillRecords)?.get(DrillTrait);
    return (
        held !== undefined &&
        isKickoffHeldAt(
            held,
            readSecondsSince(source, held.fedAtSeconds) - agoSeconds,
        )
    );
}

/** Launches the shot that waited for the first input: the machine's feed
 *  or the smash's set. */
function launchHeldShot(step: AuthoritativeStep, record: Entity) {
    writeSession(step, {
        record,
        change: { heldShotEpoch: -1 },
    });
    const spawn = readDrill(step.world);
    const feed = readDrillMachineFeed(step.world, spawn);
    if (feed) {
        if (!feed.blockedBy) launchBall(step, feed);
        return;
    }
    if (spawn.drill !== DrillKind.Smash) return;
    const { set, isClear } = readSmashSet(step.world, spawn.spawnX);
    if (isClear) launchBall(step, set);
}

/** Where the fed drill's shot starts as tuned, or null where it cannot
 *  start: its machine feed is blocked, or the smash's set leaves the court. */
function readShotStart(world: World): Vector3Like | null {
    const spawn = readDrill(world);
    const feed = readDrillMachineFeed(world, spawn);
    if (feed) return feed.blockedBy ? null : feed.position;
    if (spawn.drill !== DrillKind.Smash || isStillNow(world)) return null;
    const { set, isClear } = readSmashSet(world, spawn.spawnX);
    return isClear ? set.position : null;
}

/** Whether a waiting ball at `position` no longer stands at its shot's
 *  start, which a tuning edit moved or blocked. */
function isShotMoved(world: World, position: Vector3Like | undefined) {
    const start = readShotStart(world);
    return (
        !start ||
        !position ||
        Math.abs(position.x - start.x) > heldAtHold ||
        Math.abs(position.y - start.y) > heldAtHold ||
        Math.abs(position.z - start.z) > heldAtHold
    );
}

/** The search for a driver's input, written in place each tick a shot
 *  waits, so the read makes no closure. */
const inputSearch: {
    world: World | null;
    isPressed: boolean;
    isPressHeld: boolean;
} = {
    world: null,
    isPressed: false,
    isPressHeld: false,
};

function noteDriverInput(_traits: unknown, car: Entity) {
    const { world } = inputSearch;
    if (!world || inputSearch.isPressed || !isInActiveCourt(world, car)) return;
    const driver = findController(world, car);
    if (isPlayer(driver) && readTrait(driver, PlayerTrait)?.role === Role.Bot)
        return;
    inputSearch.isPressed = isDriving(car, inputSearch.isPressHeld);
}

/** Whether a player's car in the active court holds an input: a bot's
 *  never starts a shot. */
function hasDriverInput(world: World, isPressHeld: boolean) {
    inputSearch.world = world;
    inputSearch.isPressHeld = isPressHeld;
    inputSearch.isPressed = false;
    readEach(world, cars, noteDriverInput);
    inputSearch.world = null;
    return inputSearch.isPressed;
}

/** Moves the pack on to its next shot after a made one, wrapping after the
 *  last: a missed shot plays again. */
function advancePack(step: AuthoritativeStep, record: Entity) {
    const held = record.get(DrillTrait);
    const session = record.get(PracticeSessionTrait);
    if (
        !held ||
        session?.terminalEpoch !== held.repEpoch ||
        session.terminalOutcome !== RepOutcome.Clear
    )
        return;
    const next = readSteppedPackShot(
        held.drill,
        readPackIndex(held.drill, held),
        1,
    );
    setTrait(step, record, DrillTrait, {
        shotIndex: next.shotIndex,
        isMirrored: next.isMirrored,
    });
}

/** Puts every car at rest on the spawn or the nearest free spot. */
function resetDrillCars(
    step: AuthoritativeStep,
    spawn: SeatSpot,
    court: ArenaNumbers,
    obstacles?: readonly CourtSpotObstacle[],
) {
    const placed: Entity[] = [];
    readEach(step.world, cars, (_traits, car) => {
        if (isInActiveCourt(step.world, car)) placed.push(car);
    });
    const taken: { x: number; z: number }[] = [];
    for (const car of placed) {
        const spot = findCourtSpot(court, spawn, taken, {
            radius: readCarStance(readAppliedTuning(step.world))
                .footprintRadius,
            spacing: carSpacing,
            obstacles,
        });
        //  A half too full for one more car leaves it where it is.
        if (!spot) continue;
        taken.push(spot);
        resetCar(step, car, { ...spot, yaw: spawn.yaw });
    }
}

/** Refits the parked server around cars that have since moved. */
function moveParkedServer(
    step: AuthoritativeStep,
    { court, server, obstacles }: ReturnType<typeof readPracticeServe>,
) {
    const parked = findServeCarRefit(step.world, server);
    if (!parked) return server;
    const taken: { x: number; z: number }[] = [];
    readEach(step.world, cars, ([, { position }], car) => {
        if (car !== parked && isInActiveCourt(step.world, car))
            taken.push({ x: position.x, z: position.z });
    });
    const spot = findCourtSpot(court, server, taken, {
        radius: readCarStance(readAppliedTuning(step.world)).footprintRadius,
        spacing: carSpacing,
        obstacles,
    });
    if (!spot) return server;
    resetCar(step, parked, { ...spot, yaw: server.yaw });
    return spot;
}

/** Applies one fit to the car and held ball. An edit moves only a parked server. */
function applyServeSetup(
    step: AuthoritativeStep,
    record: Entity,
    mode: "reset" | "refit",
) {
    advanceRepEpoch(step, record);
    const setup = readPracticeServe(step.world);
    const { server, court, hold, obstacles } = setup;
    if (mode === "reset") resetDrillCars(step, server, court, obstacles);
    const parkedAt = mode === "refit" ? moveParkedServer(step, setup) : server;
    const ball = holdBall(step, hold);
    if (ball) setTrait(step, ball, BallTrait, { returnsToHold: false });
    setTrait(step, record, DrillTrait, {
        appliedFeedId: readShotId(record),
        serveSpawnX: parkedAt.x,
        serveSpawnZ: parkedAt.z,
        lastFeedBlock: null,
    });
}

/** Resets the drill and records the applied arena and tuning revisions. */
export function resetDrill(
    step: AuthoritativeStep,
    record: Entity,
    mode: "reset" | "refit" = "reset",
) {
    const held = record.get(DrillTrait);
    if (held?.drill === DrillKind.Serve) applyServeSetup(step, record, mode);
    else {
        const { spawnX: x, spawnZ: z, spawnYaw: yaw } = readDrill(step.world);
        const court =
            readArena(step.world) ?? readArenaNumbers(readTuning(step.world));
        //  Every car stands clear of the drill's held ball.
        const tuning = readAppliedTuning(step.world);
        const hold = held && readDrillHold(step.world, held.drill);
        const obstacle =
            hold && readHoldObstacle(hold, tuning.ballRadius, tuning);
        resetDrillCars(step, { x, z, yaw }, court, obstacle ? [obstacle] : []);
        feedDrillBall(step, record);
    }
    setTrait(step, record, DrillTrait, {
        arenaVersion: readArena(step.world)?.version ?? 0,
        resetRevision: readTuningRevision(step.world).resetRevision,
        resets: (held?.resets ?? 0) + 1,
    });
}

/** The yaw of `car`'s heading, radians about +y from -z. */
function readCarYaw(car: Entity) {
    const rotation = car.get(TransformTrait)?.rotation;
    return rotation ? quaternionToYaw(rotation) : 0;
}

/** Refuses every drill command of this step, while a match owns the court
 *  or before the record stands: each with its own refusal where
 *  `readCourtRefusal` gives one, so a stale press reads as stale and a leave
 *  from the shared court as `no-private-court`, and every other with
 *  `reason`. */
function refuseDrillCommands(step: AuthoritativeStep, reason: DrillRefusal) {
    const stamps = findPracticeActivity(step.world)
        ? readPracticeActivity(step.world)
        : null;
    const court = readActiveCourt(step.world);
    for (const command of readDrillCommands(step))
        command.refuse(readCourtRefusal(command, { stamps, court }) ?? reason);
}

interface PracticeStamps {
    activityId: number;
    repEpoch: number;
}

interface CourtCommand {
    key: string;
    payload: object;
}

interface CourtRefusalOptions {
    /** The court's stamps, or null where no record stands to read. */
    stamps: PracticeStamps | null;
    /** The sender's court. */
    court: number;
}

/** The refusal every path gives a court command before its own checks,
 *  or null. A command stamped for an earlier rep or activity is stale, the
 *  rep epoch read first, when the court has stamps to read. A leave from
 *  the shared court is refused `no-private-court`. */
export function readCourtRefusal(
    { key, payload }: CourtCommand,
    { stamps, court }: CourtRefusalOptions,
): DrillRefusal | null {
    if (stamps) {
        if (
            "expectedEpoch" in payload &&
            payload.expectedEpoch !== stamps.repEpoch
        )
            return DrillRefusal.StaleEpoch;
        if (
            "expectedActivityId" in payload &&
            payload.expectedActivityId !== stamps.activityId
        )
            return DrillRefusal.StaleActivity;
    }
    if (key === "leavePrivateCourt" && court === sharedCourt)
        return DrillRefusal.NoPrivateCourt;
    return null;
}

/** This step's drill commands, in the order sent. */
function readDrillCommands(step: AuthoritativeStep) {
    return readCourtCommands(step.world, readEveryDrillCommand(step));
}

/** Every drill command open this tick, whatever its sender's court. */
function readEveryDrillCommand(step: AuthoritativeStep) {
    const {
        stepShot,
        practiceBall,
        resetOwnCar,
        startLesson,
        lessonAction,
        startFlightCourse,
        courseAction,
        startDrill,
        resetDrill: reset,
        setDrillSpawn,
        nextDrill,
        previousDrill,
        freePlay,
        launchLitBall: litBall,
        leavePrivateCourt,
    } = drills.commands;
    return readCommands(step, [
        stepShot,
        practiceBall,
        resetOwnCar,
        startLesson,
        lessonAction,
        startFlightCourse,
        courseAction,
        startDrill,
        reset,
        setDrillSpawn,
        nextDrill,
        previousDrill,
        freePlay,
        litBall,
        leavePrivateCourt,
    ]);
}

/** Answers each drill command no court's pass answered, on its sender's
 *  court now: an entry or a leave moved the sender after that court's
 *  pass. The command meets that court's fence, so a press stamped for the
 *  court its sender left is refused. */
function takeMovedSenders(step: AuthoritativeStep) {
    let courts: Set<number> | null = null;
    for (const command of readEveryDrillCommand(step))
        (courts ??= new Set()).add(readEntityCourt(command.player));
    if (!courts) return;
    for (const court of courts)
        runInCourt(step.world, court, () => {
            const record = isMatchHeld(step.world)
                ? null
                : standDrillRecord(step);
            if (record) takeDrillCommands(step, record);
            else
                refuseDrillCommands(
                    step,
                    isMatchHeld(step.world)
                        ? DrillRefusal.InMatch
                        : DrillRefusal.NoRecord,
                );
        });
    //  A sender one of these moved again is refused rather than followed,
    //  by its stamps on the court it now stands on first.
    for (const command of readEveryDrillCommand(step)) {
        const court = readEntityCourt(command.player);
        const refusal = runInCourt(step.world, court, () =>
            readCourtRefusal(command, {
                stamps: findPracticeActivity(step.world)
                    ? readPracticeActivity(step.world)
                    : null,
                court,
            }),
        );
        command.refuse(refusal ?? DrillRefusal.StaleActivity);
    }
}

/** The drill a picker's command starts, or null for a reset in place or
 *  the spawn's move. */
function readPickedDrill(
    key: string,
    current: DrillKind,
    { isOwnCourt }: { isOwnCourt: boolean },
) {
    switch (key) {
        case "nextDrill":
        case "previousDrill": {
            const direction = key === "nextDrill" ? 1 : -1;
            const stepped = readSteppedDrill(current, direction);
            //  Stepping on a practice court of one's own passes over Free
            //  play, the shared court's, rather than leaving the court.
            return isOwnCourt && stepped === DrillKind.FreePlay
                ? readSteppedDrill(stepped, direction)
                : stepped;
        }
        case "freePlay":
            return DrillKind.FreePlay;
        default:
            return null;
    }
}

/** One drill command of a step, as `readDrillCommands` yields it. */
type DrillCommand =
    ReturnType<typeof readDrillCommands> extends Iterable<infer Command>
        ? Command
        : never;

/** The switch for the kind of activity `command` starts on a court whose
 *  drill is `current`: a lesson's, Rally's, the flight course's, or the
 *  drills' for a drill other than Free play. Null for a command that
 *  starts none. `isOwnCourt` says the court is private, whose rotation
 *  skips Free play. */
function readEntrySwitch(
    command: DrillCommand,
    current: DrillKind,
    { isOwnCourt }: { isOwnCourt: boolean },
): CourtSwitch | null {
    switch (command.key) {
        case "startLesson":
            return CourtSwitch.Lesson;
        case "startFlightCourse":
            return CourtSwitch.FlightCourse;
        case "startDrill":
        case "nextDrill":
        case "previousDrill": {
            const picked =
                command.key === "startDrill"
                    ? command.payload.drill
                    : readPickedDrill(command.key, current, { isOwnCourt });
            return picked !== null && picked !== DrillKind.FreePlay
                ? CourtSwitch.Drill
                : null;
        }
        default:
            return null;
    }
}

function resetOwnCar(
    step: AuthoritativeStep,
    player: Entity,
): DrillRefusal | null {
    const [car] = readControlled(step.world, player, CarTrait);
    if (!car) return DrillRefusal.NoCar;
    const tuning = readAppliedTuning(step.world);
    const court = readArena(step.world) ?? readArenaNumbers(tuning);
    const taken: { x: number; z: number }[] = [];
    readEach(step.world, cars, ([, { position }], other) => {
        if (other !== car && isInActiveCourt(step.world, other))
            taken.push({ x: position.x, z: position.z });
    });
    const ball = findBall(step.world);
    const ballPosition = ball ? readFlight(step, ball)?.position : undefined;
    const obstacle =
        ballPosition &&
        readHoldObstacle(ballPosition, tuning.ballRadius, tuning);
    const { spawnX: x, spawnZ: z, spawnYaw: yaw } = readDrill(step.world);
    const spot = findCourtSpot(court, { x, z }, taken, {
        radius: readCarStance(tuning).footprintRadius,
        spacing: carSpacing,
        obstacles: obstacle ? [obstacle] : [],
    });
    if (!spot) return DrillRefusal.NoClearSpawn;
    resetCar(step, car, { ...spot, yaw });
    return null;
}

interface PracticeBallPress {
    record: Entity;
    player: Entity;
    kind: PracticeBallKind;
}

function placePracticeBall(
    step: AuthoritativeStep,
    { record, player, kind }: PracticeBallPress,
): DrillRefusal | null {
    const [car] = readControlled(step.world, player, CarTrait);
    const pose = car?.get(TransformTrait);
    if (!car || !pose) return DrillRefusal.NoCar;
    const ball = findBall(step.world);
    if (!ball) return DrillRefusal.NoBall;
    const tuning = readAppliedTuning(step.world);
    const court = readArena(step.world) ?? readArenaNumbers(tuning);
    const forward = new Vector3(0, 0, -1)
        .applyQuaternion(pose.rotation)
        .setY(0);
    if (forward.lengthSq() < 1e-9) return DrillRefusal.NoClearStart;
    forward.normalize();
    const position = new Vector3();
    let place: () => void;
    if (kind === PracticeBallKind.FeedToMe) {
        const feed = readSlowFeed(
            pose.position,
            pose.position.x < 0 ? -1 : 1,
            tuning,
            pose.rotation,
        );
        if (!feed) return DrillRefusal.NoClearStart;
        place = () => launchBall(step, feed);
    } else {
        const nearest =
            readCarStance(tuning).footprintRadius + tuning.ballRadius;
        let fits = false;
        for (let distance = 7; distance >= nearest; distance -= 0.25) {
            position
                .copy(pose.position)
                .addScaledVector(forward, distance)
                .setY(tuning.ballRadius + 0.4);
            if (isBallClear(court, position, tuning.ballRadius)) {
                fits = true;
                break;
            }
        }
        if (!fits) return DrillRefusal.NoClearStart;
        if (kind === PracticeBallKind.HoldAhead)
            place = () => holdBall(step, position);
        else {
            const height = Math.min(
                4,
                court.roofHeight - tuning.ballRadius - position.y,
            );
            if (height <= 0) return DrillRefusal.NoClearStart;
            const velocity = new Vector3(
                0,
                Math.sqrt(2 * tuning.ballGravity * height),
                0,
            );
            place = () => launchBall(step, { position, velocity });
        }
    }
    //  The attempt ends, judged on the flight it had, before the ball moves.
    advanceRepEpoch(step, record);
    place();
    setTrait(step, ball, BallTrait, { returnsToHold: false });
    setTrait(step, record, DrillTrait, { appliedFeedId: kind });
    return null;
}

/** The active court's practice record, standing it the first time once
 *  the arena and the court's ball stand: a record lives as long as the
 *  room, so the epochs its delayed commands carry never repeat. */
function standDrillRecord(step: AuthoritativeStep): Entity | null {
    const found = findInActiveCourt(step.world, drillRecords);
    if (found) return found;
    if (!readArena(step.world) || !findBall(step.world)) return null;
    const record = spawnInCourt(step, {
        traits: [
            DrillTrait,
            PracticeActivityTrait,
            PracticeSessionTrait,
            LessonTrait,
            FlightCourseTrait,
        ],
    });
    //  A practice court's first epoch follows every record's in the room,
    //  so a delayed command from another court never matches this one's.
    if (readActiveCourt(step.world) !== sharedCourt)
        advanceRepEpoch(step, record);
    if (!isUnderLobbyMenu(step.world)) resetDrill(step, record);
    return record;
}

/** Whether the world is a lobby whose pass is the shared court's: there a
 *  lesson, a drill or the flight course opens a practice court of the
 *  sender's own. */
function isOnSharedLobbyCourt(
    world: World,
    lobby: TraitRecord<typeof LobbyTrait> | undefined,
): boolean {
    return lobby !== undefined && readActiveCourt(world) === sharedCourt;
}

interface CourtEntry {
    player: PlayerEntity;
    kind: CourtKind;
    /** Starts the activity on the court's record. */
    start: (record: Entity) => void;
}

/** Moves `player` to a practice court of their own and runs `start` on its
 *  record there: the court's ball and record stand at once, so the
 *  activity starts on this tick. Answers false, with the player and the
 *  shared court as they were, where the court could not stand. */
function enterOwnCourt(
    step: AuthoritativeStep,
    { player, kind, start }: CourtEntry,
): boolean {
    const [car] = readControlled(step.world, player, CarTrait);
    const shared = findBall(step.world);
    const court = takePracticeCourt(step, { player, car, kind });
    const isStood = runInCourt(step.world, court, () => {
        keepBall(step);
        const record = standDrillRecord(step);
        if (!record) return false;
        //  A court stood again keeps its record, so its last occupant's
        //  activity ends before the new one begins.
        readyCourtRecord(step, record);
        start(record);
        return true;
    });
    if (!isStood) {
        moveToSharedCourt(step, { player, car });
        return false;
    }
    //  The car's grant to predict the shared ball ends once its court
    //  stands, so a refused entry keeps it.
    if (car && shared) removePredictedTarget(step, shared, { source: car });
    //  Bots fill a court for the people on it, so the last one out takes
    //  them home.
    runInCourt(step.world, sharedCourt, () => {
        if (readCourtPeople(step.world).length === 0) clearBots(step);
    });
    return true;
}

/** Whether a found match's claim names `player`: Found ends practice for
 *  its named roster alone. `queuedFor` holds the ids its ticket was made
 *  for, one a line. */
function isClaimedByFound(world: World, player: Entity): boolean {
    const lobby = findLobby(world)?.get(LobbyTrait);
    return (
        lobby?.search === SearchState.Found &&
        isPlayer(player) &&
        lobby.queuedFor.split("\n").includes(readPlayerId(player))
    );
}

/** Whether a found match takes someone on the active court. */
function isCourtClaimedByFound(world: World): boolean {
    return readCourtPeople(world).some((player) =>
        isClaimedByFound(world, player),
    );
}

/** What `readEntryRefusal` takes beside the player. */
export interface EntryRefusalOptions {
    /** A circuit going on to another, or a lesson to another step, which
     *  the activity under way does not refuse. */
    isSwitch?: boolean;
    /** The entry opens a court of the player's own, which needs neither the
     *  party's leader nor a party of one. Only the room reads the switch
     *  that decides it. */
    opensOwnCourt?: boolean;
}

/** Why the room refuses `player` the lesson or the course now, or null
 *  where it starts one: the party's leader alone, in the home or in
 *  Practice, with no activity and no search under way. A player entering
 *  a court of their own, or already on one, needs no leader, and an entry
 *  to a court of their own needs no party of one. */
export function readEntryRefusal(
    world: World,
    player: Entity | null,
    { isSwitch = false, opensOwnCourt = false }: EntryRefusalOptions = {},
): DrillRefusal | null {
    const lobby = findLobby(world)?.get(LobbyTrait);
    //  A private court holds its one person, so the party's leader speaks
    //  for the shared court alone.
    const isLeaderFree =
        opensOwnCourt ||
        (player !== null && readEntityCourt(player) !== sharedCourt);
    if (lobby && !isLeaderFree && (!player || !isLobbyLeader(world, player)))
        return DrillRefusal.NotLeader;
    //  A pending search ends the shared court's activity, and a court of
    //  the player's own survives it until Found names the player.
    const isSearchHeld =
        player !== null &&
        (isLeaderFree
            ? isClaimedByFound(world, player)
            : lobby !== undefined && isSearching(lobby.search));
    if (
        (readPracticeActivity(world).activity !== PracticeActivity.Open &&
            !isSwitch) ||
        isSearchHeld ||
        (lobby &&
            lobby.view !== LobbyView.Menu &&
            lobby.view !== LobbyView.Practice)
    )
        return DrillRefusal.Busy;
    if (!opensOwnCourt && !isSolo(world)) return DrillRefusal.NotAlone;
    return null;
}

/** Whether a course or lesson action `press` leaves the activity under
 *  way from an epoch since it was entered: an Exit sent before a restart
 *  the page had not seen, such as the sand's or a lesson's automatic
 *  retry, still leaves. So does one sent before a lesson's switch to
 *  another step, which keeps the entry: the player asked to leave. One
 *  sent before a course's switch or another entry does not. */
function isExitOfEntry(
    record: Entity,
    press: { action: CourseAction | LessonAction; expectedEpoch: number },
) {
    if (
        press.action !== CourseAction.Exit &&
        press.action !== LessonAction.Exit
    )
        return false;
    const entryEpoch = record.get(PracticeSessionTrait)?.entryEpoch ?? -1;
    const repEpoch = record.get(PracticeActivityTrait)?.repEpoch ?? -1;
    return (
        entryEpoch >= 0 &&
        press.expectedEpoch >= entryEpoch &&
        press.expectedEpoch <= repEpoch
    );
}

/** Answers each drill command of this step, in the order sent. */
function takeDrillCommands(step: AuthoritativeStep, record: Entity) {
    for (const command of readDrillCommands(step)) {
        const { activity, activityId, repEpoch } = readPracticeActivity(
            step.world,
        );
        const lobby = findLobby(step.world)?.get(LobbyTrait);
        const isEntry =
            command.key === "startLesson" ||
            command.key === "startFlightCourse";
        const gate = readPracticeGate(step.world, command.player);
        // Open a personal court even for the first player. A friend can
        // then join Home without interrupting the activity in progress.
        const isOnShared = readActiveCourt(step.world) === sharedCourt;
        const isTraining = lobby?.view === LobbyView.Menu;
        const entrySwitch = readEntrySwitch(
            command,
            record.get(DrillTrait)?.drill ?? DrillKind.FreePlay,
            { isOwnCourt: !isOnShared && !isTraining },
        );
        const opensOwnCourt =
            isOnSharedLobbyCourt(step.world, lobby) &&
            (isTraining
                ? isEntry || command.key === "startDrill"
                : entrySwitch !== null &&
                  isCourtSwitchOn(step.world, entrySwitch));
        //  A private court holds its one person, so the party's leader
        //  speaks for the shared court alone.
        const isLeaderFree =
            opensOwnCourt || readEntityCourt(command.player) !== sharedCourt;
        //  An exit sent since the circuit or the lesson was entered still
        //  leaves after a restart the page had not seen, so its epoch is
        //  read as current. Its activity is checked as any command's is.
        const isEntryExit =
            (command.key === "courseAction" ||
                command.key === "lessonAction") &&
            isExitOfEntry(record, command.payload);
        const refusal = readCourtRefusal(command, {
            stamps: {
                activityId,
                repEpoch: isEntryExit
                    ? command.payload.expectedEpoch
                    : repEpoch,
            },
            court: readActiveCourt(step.world),
        });
        if (refusal) {
            command.refuse(refusal);
            continue;
        }
        //  A private court starts no kind whose switch is off.
        if (entrySwitch !== null && !isKindOpen(step.world, entrySwitch)) {
            command.refuse(DrillRefusal.NotOpen);
            continue;
        }
        //  A found match takes its named roster out of practice, so a press
        //  that lands on its tick loses to it, and a private match's setup
        //  takes the party, so a drill's entry, by Start or a picker step
        //  that lands on a drill, loses to it as a lesson's and a course's
        //  do.
        if (
            (command.key !== "leavePrivateCourt" &&
                isClaimedByFound(step.world, command.player)) ||
            ((command.key === "startDrill" ||
                entrySwitch === CourtSwitch.Drill) &&
                lobby &&
                lobby.view !== LobbyView.Menu &&
                lobby.view !== LobbyView.Practice)
        ) {
            command.refuse(DrillRefusal.Busy);
            continue;
        }
        if (command.key === "leavePrivateCourt") {
            if (activity !== PracticeActivity.Open)
                leaveActivity(step, {
                    record,
                    reason: ActivityEndReason.Exit,
                });
            returnToSharedCourt(step);
            command.accept();
            continue;
        }
        if (isEntry) {
            //  A circuit goes on to another, as its Next and the picker do,
            //  without leaving the course, so a refused switch leaves the
            //  circuit under way as it was. A start of the circuit under way
            //  before its result is a late copy, and stays refused.
            const course = record.get(FlightCourseTrait);
            const isCourseSwitch =
                command.key === "startFlightCourse" &&
                activity === PracticeActivity.FlightCourse &&
                readActivityOwner(record) === command.player &&
                (course?.phase === PracticePhase.Result ||
                    course?.courseId !== command.payload.courseId);
            //  A playtest switch keeps the lesson's start. Starting the
            //  current step is a late copy and stays refused.
            const isLessonSwitch =
                command.key === "startLesson" &&
                activity === PracticeActivity.Lesson &&
                readActivityOwner(record) === command.player &&
                record.get(LessonTrait)?.lessonId !== command.payload.lessonId;
            const refusal = readEntryRefusal(step.world, command.player, {
                isSwitch: isCourseSwitch || isLessonSwitch,
                opensOwnCourt,
            });
            if (refusal) {
                command.refuse(refusal);
                continue;
            }
            if (
                command.key === "startFlightCourse"
                    ? !isBuiltCourse(command.payload.courseId)
                    : !isLessonInSequence(command.payload.lessonId)
            ) {
                command.refuse(DrillRefusal.BadOption);
                continue;
            }
            //  The circuits are drawn for the default court: a rebuilt one
            //  that no longer holds a circuit refuses it.
            const courseLayout =
                command.key === "startFlightCourse"
                    ? findCourse(command.payload.courseId)
                    : null;
            if (
                courseLayout &&
                findCourtCourseBlock(step.world, courseLayout) !== null
            ) {
                command.refuse(DrillRefusal.NoClearSpawn);
                continue;
            }
            if (command.key === "startLesson" && isLessonSwitch) {
                switchLesson(step, {
                    record,
                    lessonId: command.payload.lessonId,
                });
                command.accept();
                continue;
            }
            const { player } = command;
            const begin =
                command.key === "startLesson"
                    ? (own: Entity) =>
                          startLesson(step, {
                              record: own,
                              player,
                              lessonId: command.payload.lessonId,
                          })
                    : (own: Entity) => {
                          //  An entry's circuit is built: read above.
                          if (courseLayout)
                              startFlightCourse(step, {
                                  record: own,
                                  player,
                                  courseId: courseLayout.id,
                              });
                      };
            if (opensOwnCourt) {
                const kind =
                    command.key === "startFlightCourse"
                        ? CourtKind.FlightCourse
                        : CourtKind.Lesson;
                if (enterOwnCourt(step, { player, kind, start: begin }))
                    command.accept();
                else command.refuse(DrillRefusal.NoRecord);
                continue;
            }
            begin(record);
            command.accept();
            continue;
        }
        // Home opens a court only for an explicit pick, never a picker step.
        const isMenuStart =
            command.key === "startDrill" &&
            isOnShared &&
            lobby?.view === LobbyView.Menu;
        if (
            (gate === PracticeGate.NotPractice && !isMenuStart) ||
            (gate === PracticeGate.NotLeader &&
                !isLeaderFree &&
                (command.key !== "resetOwnCar" ||
                    !isLobbyMember(step.world, command.player)))
        ) {
            command.refuse(
                gate === PracticeGate.NotPractice
                    ? DrillRefusal.NotPractice
                    : DrillRefusal.NotLeader,
            );
            continue;
        }
        if (command.key === "lessonAction" || command.key === "courseAction") {
            if (readActivityOwner(record) !== command.player) {
                command.refuse(DrillRefusal.NotLeader);
                continue;
            }
            const refusal =
                command.key === "lessonAction"
                    ? takeLessonAction(step, {
                          record,
                          action: command.payload.action,
                      })
                    : takeCourseAction(step, {
                          record,
                          action: command.payload.action,
                      });
            if (refusal) command.refuse(refusal);
            else command.accept();
            continue;
        }
        if (activity !== PracticeActivity.Open) {
            command.refuse(DrillRefusal.NotOpen);
            continue;
        }
        const drill = record.get(DrillTrait);
        if (command.key === "resetOwnCar") {
            const refusal = resetOwnCar(step, command.player);
            if (refusal) command.refuse(refusal);
            else command.accept();
            continue;
        }
        if (command.key === "practiceBall") {
            if (drill?.drill !== DrillKind.FreePlay) {
                command.refuse(DrillRefusal.NotOpen);
                continue;
            }
            const refusal = placePracticeBall(step, {
                record,
                player: command.player,
                kind: command.payload.kind,
            });
            if (refusal) command.refuse(refusal);
            else command.accept();
            continue;
        }
        if (command.key === "stepShot") {
            if (!drill || readPackShots(drill.drill).length < 2) {
                command.refuse(DrillRefusal.BadOption);
                continue;
            }
            const next = readSteppedPackShot(
                drill.drill,
                readPackIndex(drill.drill, drill),
                command.payload.direction === "next" ? 1 : -1,
            );
            setTrait(step, record, DrillTrait, {
                shotIndex: next.shotIndex,
                isMirrored: next.isMirrored,
            });
            resetDrill(step, record);
            command.accept();
            continue;
        }
        if (command.key === "launchLitBall") {
            const [car] = readControlled(step.world, command.player, CarTrait);
            const miss = car
                ? launchLitBall(step, car, {
                      strength: command.payload.strength,
                      endAttempt: () => advanceRepEpoch(step, record),
                  })
                : DrillRefusal.NoCar;
            if (miss) command.refuse(litBallRefusals[miss]);
            else {
                setTrait(step, record, DrillTrait, {
                    appliedFeedId: "lit-ball",
                });
                command.accept();
            }
            continue;
        }
        const isOwnCourt = readActiveCourt(step.world) !== sharedCourt;
        const picked =
            command.key === "startDrill"
                ? command.payload.drill
                : readPickedDrill(
                      command.key,
                      record.get(DrillTrait)?.drill ?? DrillKind.FreePlay,
                      { isOwnCourt: isOwnCourt && !isTraining },
                  );
        // Only the shared practice session uses Free play to rejoin friends.
        if (isOwnCourt && !isTraining && picked === DrillKind.FreePlay) {
            returnToSharedCourt(step);
            command.accept();
            continue;
        }
        if (picked !== null || command.key === "resetDrill") {
            //  A drill picked on the shared court opens a practice court of
            //  the sender's own, once drills open one.
            if (
                !opensOwnCourt &&
                lobby &&
                picked !== null &&
                picked !== DrillKind.FreePlay &&
                !isSolo(step.world)
            ) {
                command.refuse(DrillRefusal.NotAlone);
                continue;
            }
            const { player } = command;
            const pick = (own: Entity) => {
                if (picked !== null) {
                    setTrait(step, own, DrillTrait, {
                        drill: picked,
                        shotIndex: 0,
                        isMirrored: false,
                        pace: DrillPace.Easy,
                    });
                    writePracticeProgress(step, {
                        player,
                        change: { lastDrill: picked },
                    });
                }
                resetDrill(step, own);
                setTrait(step, own, DrillTrait, {
                    resetBy: readPlayerId(player),
                    resetByName: readTrait(player, PlayerTrait)?.name ?? "",
                    resetAtSeconds: readRoomSeconds(step.world),
                });
            };
            if (opensOwnCourt) {
                const kind = CourtKind.Drill;
                if (enterOwnCourt(step, { player, kind, start: pick }))
                    command.accept();
                else command.refuse(DrillRefusal.NoRecord);
                continue;
            }
            pick(record);
        } else {
            if (
                !isDrillSpawnEditable(readDrill(step.world).drill) ||
                isStillNow(step.world)
            ) {
                command.refuse(DrillRefusal.FixedSpawn);
                continue;
            }
            const [car] = readControlled(step.world, command.player, CarTrait);
            const at = car?.get(TransformTrait)?.position;
            if (!car || !at) {
                command.refuse(DrillRefusal.NoCar);
                continue;
            }
            setTrait(step, record, DrillTrait, {
                hasOwnSpawn: true,
                spawnX: at.x,
                spawnZ: at.z,
                spawnYaw: readCarYaw(car),
            });
        }
        command.accept();
    }
}

/** The replacement arrives held at the old centre. Move it into bounds
 *  for the new size while keeping the last attempt and its retry time. */
function moveResizedHeldFeed(
    step: AuthoritativeStep,
    ball: Entity,
    previousRadius: number,
) {
    const radius = ball.get(BallTrait)?.radius;
    if (radius === undefined || radius === previousRadius) return;
    const feed = readDrillMachineFeed(step.world);
    if (!feed) return;
    holdBall(step, feed.position);
    setTrait(step, ball, BallTrait, {
        returnsToHold: false,
        launcherHoldRadius: radius,
    });
}

/** The hanging-ball drill's fit on the applied court and tuning, at the
 *  height and distance from the net its shot names. */
function readHangFit(world: World) {
    const tuning = readAppliedTuning(world);
    const court = readArena(world) ?? readArenaNumbers(tuning);
    const { heightKey, fromNetKey } = readShot(world).shot;
    return fitHangDrill({
        court,
        tuning: {
            ...tuning,
            drillHangHeight: tuning[heightKey ?? "drillHangHeight"],
            drillHangFromNet: tuning[fromNetKey ?? "drillHangFromNet"],
        },
        footprintRadius: readCarStance(tuning).footprintRadius,
        askedZ: readShotSide(world),
    });
}

/** The side target the dig's shot asks for: the feed's slider, moved by
 *  a wide shot, all of it reflected by Mirror. */
function readDigAsk(world: World, kind: MachineFeedKind) {
    const { sign } = readShot(world);
    return (
        sign * readMachineFeedTargetZ(kind, readAppliedTuning(world)) +
        readShotSide(world)
    );
}

/** The dig drill's fit on the applied court and tuning. */
function readDigFit(world: World) {
    const tuning = readAppliedTuning(world);
    const kind =
        readContinuousFeed(world, DrillKind.Dig) ?? MachineFeedKind.FastDrive;
    return fitDigDrill({
        court: readArena(world) ?? readArenaNumbers(tuning),
        tuning,
        footprintRadius: readCarStance(tuning).footprintRadius,
        tickSeconds: 1 / readTickRate(world),
        kind,
        askedZ: readDigAsk(world, kind),
    });
}

/** Where the hanging-ball drill hangs its ball, by `fitHangDrill`. */
export function readHangSpot(world: World) {
    return readHangFit(world).ball;
}

/** Where Free play, Serve and the hanging ball hold the ball, using the
 *  applied arena keys. */
function readDrillHold(world: World, drill: DrillKind): Vector3Like | null {
    if (drill === DrillKind.FreePlay)
        return readBallHold(readAppliedTuning(world));
    if (drill === DrillKind.Serve) return readPracticeServe(world).hold;
    if (isStillNow(world, drill)) return readHangSpot(world);
    return null;
}

/** Resolves a symbolic hold or keeps explicit coordinates within the
 *  precision of the drill's own ball position. */
function readKeptDrillHold(
    world: World,
    drill: DrillKind,
    position?: Vector3Like,
) {
    const hold = readDrillHold(world, drill);
    if (!hold || !position) return hold;
    const { x, y, z } = position;
    return Math.abs(x - hold.x) <= heldAtHold &&
        Math.abs(y - hold.y) <= heldAtHold &&
        Math.abs(z - hold.z) <= heldAtHold
        ? hold
        : null;
}

/** Resolves a creator's hold. Omit the position to use the active hold.
 *  Explicit positions must fit the drill's hold. */
export function readKeptHold(world: World, position?: Vector3Like) {
    if (isMatchRoom(world))
        return position
            ? new Vector3().copy(position)
            : readBallHold(readAppliedTuning(world));
    const drill =
        findInActiveCourt(world, drillRecords)?.get(DrillTrait)?.drill ??
        DrillKind.FreePlay;
    return readKeptDrillHold(world, drill, position);
}

/** Metres from the hold within which a held ball stands at it. */
const heldAtHold = 1e-3;

/** The lesson's judge of its rep's tick, whose clear keeps the lesson in
 *  the player's progress. */
function judgeLessonAttempt(step: AuthoritativeStep, record: Entity) {
    const verdict = judgeLesson(step, {
        record,
        player: readActivityOwner(record),
    });
    if (verdict)
        resolveLessonRep(step, {
            expectedEpoch: readPracticeActivity(step.world).repEpoch,
            ...verdict,
        });
}

/** Whether the drill's ball is dead: it landed, which stands it still on
 *  the sand, and has lain the drill's reset time. A ball in the air, set
 *  or carried is still in play, however long. */
function hasBallLain(step: AuthoritativeStep) {
    const ball = findBall(step.world);
    const landedAt = ball ? readFlight(step, ball)?.landedAtSeconds : null;
    if (landedAt === null || landedAt === undefined) return false;
    const { drillResetAfterLanding } = readTuning(step.world);
    return readGameSeconds(step) >= landedAt + drillResetAfterLanding;
}

/** Whether free play's attempt under way has ended on the sand, a return
 *  on the far half or a ball down on the player's own, which lies where it
 *  came down until the next serve is placed. */
export function isFreePlayLanded(world: World) {
    const record = findInActiveCourt(world, drillRecords);
    const outcome = record?.get(PracticeSessionTrait)?.terminalOutcome;
    return (
        record?.get(DrillTrait)?.drill === DrillKind.FreePlay &&
        (outcome === RepOutcome.Clear || outcome === RepOutcome.Miss)
    );
}

/** Whether a match owns the active court's ball and cars, in a match room
 *  or on the court, so free play and the drills wait for its end. A
 *  lesson's own match leaves the drills' commands to the lesson. */
function isMatchHeld(world: World): boolean {
    return (
        isProductionMatch(world) ||
        (isMatchActive(world) &&
            readPracticeActivity(world).activity !== PracticeActivity.Lesson)
    );
}

/** The drills' room system: stands the record, answers the commands, and
 *  resets the drill on a rebuilt arena, a reset key's write, and a pack
 *  shot's landing. A drill never resets or feeds under a ball in play. */
function runDrills(step: AuthoritativeStep) {
    if (isMatchHeld(step.world)) {
        refuseDrillCommands(step, DrillRefusal.InMatch);
        return;
    }
    const isOwnCourt = readActiveCourt(step.world) !== sharedCourt;
    //  A practice court whose people left, or dropped, closes.
    if (isOwnCourt && readCourtPeople(step.world).length === 0) {
        refuseDrillCommands(step, DrillRefusal.NotOpen);
        returnToSharedCourt(step);
        return;
    }
    const record = standDrillRecord(step);
    if (!record) {
        refuseDrillCommands(step, DrillRefusal.NoRecord);
        return;
    }
    //  A result shown on this tick starts its beat on the next.
    const wasResult = record.get(LessonTrait)?.phase === PracticePhase.Result;
    //  The open rep and the lesson are judged before this tick's commands,
    //  so a Retry that lands on the tick of a landing keeps its result.
    judgeAttempt(step, record);
    const activity = readPracticeActivity(step.world).activity;
    const lobby = findLobby(step.world)?.get(LobbyTrait);
    //  A pending search ends the shared court's lesson or course. A court
    //  of a player's own survives it, and its activity, a drill included,
    //  ends at Found for the claim's roster.
    const searchEnd = isOwnCourt
        ? isCourtClaimedByFound(step.world)
            ? ActivityEndReason.MatchFound
            : null
        : lobby && isSearching(lobby.search)
          ? lobby.search === SearchState.Found
              ? ActivityEndReason.MatchFound
              : ActivityEndReason.Searching
          : null;
    if (
        activity === PracticeActivity.Lesson ||
        activity === PracticeActivity.FlightCourse
    ) {
        if (!isSolo(step.world) || !readActivityOwner(record))
            leaveActivity(step, {
                record,
                reason: ActivityEndReason.PartyChanged,
            });
        else if (searchEnd) leaveActivity(step, { record, reason: searchEnd });
        else if (isUnderLobbyMenu(step.world))
            leaveActivity(step, { record, reason: ActivityEndReason.Exit });
    } else if (isOwnCourt && searchEnd)
        leaveActivity(step, { record, reason: searchEnd });
    if (
        lobby &&
        activity === PracticeActivity.Open &&
        record.get(DrillTrait)?.drill !== DrillKind.FreePlay &&
        !isSolo(step.world) &&
        !isUnderLobbyMenu(step.world)
    )
        leaveActivity(step, { record, reason: ActivityEndReason.PartyChanged });
    takeDrillCommands(step, record);
    //  After this tick's commands, so a menu press stamped for the result
    //  acts before the result moves on by itself.
    if (wasResult) advanceLessonResult(step, record);
    // Free play is a full activity when entered from Home. A lesson or
    // course that ends also resets to Free play, with a reason to leave.
    if (
        isOwnCourt &&
        readCourtPeople(step.world).length > 0 &&
        readPracticeActivity(step.world).activity === PracticeActivity.Open &&
        record.get(DrillTrait)?.drill === DrillKind.FreePlay &&
        (lobby?.view !== LobbyView.Menu ||
            readPracticeActivity(step.world).endReason !==
                ActivityEndReason.None)
    ) {
        const { endReason } = readPracticeActivity(step.world);
        returnToSharedCourt(
            step,
            endReason === ActivityEndReason.None
                ? ActivityEndReason.Exit
                : endReason,
        );
        return;
    }
    if (isUnderLobbyMenu(step.world) || !findBall(step.world)) return;
    const held = record.get(DrillTrait);
    if (!held) return;
    if (readPracticeActivity(step.world).activity !== PracticeActivity.Open)
        return;
    const arenaVersion = readArena(step.world)?.version ?? 0;
    const { resetRevision } = readTuningRevision(step.world);
    if (
        held.arenaVersion !== arenaVersion ||
        held.resetRevision !== resetRevision
    ) {
        resetDrill(
            step,
            record,
            held.arenaVersion !== arenaVersion &&
                held.resetRevision === resetRevision
                ? "refit"
                : "reset",
        );
        return;
    }
    //  The result beat over, the pack places its next attempt by itself:
    //  the next shot after a made one, the same after a miss. Free play
    //  places its next serve after either, as Rocket League's Free Play
    //  puts the car on a kickoff spot after a goal at either end.
    if (isPack(held.drill) && hasBallLain(step)) {
        advancePack(step, record);
        resetDrill(step, record);
        return;
    }
    if (isFreePlayLanded(step.world) && hasBallLain(step)) {
        //  Players warming up together keep their places, on both sides of
        //  the net: the ball alone comes back.
        if (isSolo(step.world)) resetDrill(step, record);
        else feedDrillBall(step, record);
        return;
    }
    const ball = findBall(step.world);
    const ballState = ball?.get(BallTrait);
    const flown = ball ? readFlight(step, ball) : null;
    const session = record.get(PracticeSessionTrait);
    if (session?.heldShotEpoch === held.repEpoch) {
        //  A replacement ball arrives at free play's hold, and a tuning
        //  edit can move or block the shot: either places it again before an
        //  input launches it. An edit that leaves it standing is noted.
        const { revision } = readTuningRevision(step.world);
        if (ballState?.returnsToHold) resetDrill(step, record);
        else if (session.tuningRevision !== revision) {
            if (isShotMoved(step.world, flown?.position))
                resetDrill(step, record);
            else
                writeSession(step, {
                    record,
                    change: { tuningRevision: revision },
                });
        } else if (
            !isKickoffHeld(step) &&
            hasDriverInput(step.world, isKickoffPressHeld(step))
        )
            launchHeldShot(step, record);
        return;
    }
    if (held.drill === DrillKind.Serve) {
        // A replacement arrives held with Free play's return enabled.
        if (flown?.isHeld && ballState?.returnsToHold)
            applyServeSetup(step, record, "refit");
        return;
    }
    const continuous = continuousDrills[held.drill];
    const launcherHoldRadius = continuous
        ? (ballState?.launcherHoldRadius ?? 0)
        : 0;
    const heldAtLauncher = launcherHoldRadius > 0 && flown?.isHeld === true;
    if (ball && launcherHoldRadius > 0 && !heldAtLauncher)
        setTrait(step, ball, BallTrait, { launcherHoldRadius: 0 });
    //  A replacement ball arrives held with Free play's return on, which
    //  a drill's feed turns off, even at the drill's own hold.
    const needsHeldBallFeed =
        flown?.isHeld &&
        !heldAtLauncher &&
        !(
            held.appliedFeedId === PracticeBallKind.HoldAhead &&
            !ballState?.returnsToHold
        ) &&
        (!readKeptDrillHold(step.world, held.drill, flown.position) ||
            (held.drill !== DrillKind.FreePlay &&
                ballState?.returnsToHold === true));
    //  A moved hang spot starts the rep over, so the car's run-up stays
    //  behind the ball.
    if (needsHeldBallFeed && isStillShot(held.drill, held.shotIndex)) {
        resetDrill(step, record);
        return;
    }
    //  A blocked feed tries again once the machine's interval has passed.
    const isRetryDue =
        continuous !== undefined &&
        heldAtLauncher &&
        readSecondsSince(step, held.fedAtSeconds) >=
            readMachineFeedInterval(
                readContinuousFeed(step.world, held.drill) ?? continuous.feed,
                readTuning(step.world),
            );
    if (needsHeldBallFeed || isRetryDue) {
        //  A pack's shot that can start now is placed whole, the car on its
        //  start. A feed still blocked only tries again.
        if (isPack(held.drill) && readShotStart(step.world))
            resetDrill(step, record);
        else feedDrillBall(step, record);
    } else if (ball && heldAtLauncher) {
        moveResizedHeldFeed(step, ball, launcherHoldRadius);
    }
}

/** The picker's tap rate: a player skips through every drill in about a
 *  second, past the engine's default of 4 a second and 2 at once. */
const pickerPace = { perSecond: 8, burst: 6 };

/** Practice: free play and the drills, their commands, and their resets.
 *  Listed after the ball and the cars, so a reset lands after their own
 *  systems in the same tick. */
export const drills = definePlugin(() => ({
    name: "drills",
    setup: (world) => {
        const removeOpen = judgeAttemptsWith(
            world,
            PracticeActivity.Open,
            resolveOpenRep,
        );
        const removeLesson = judgeAttemptsWith(
            world,
            PracticeActivity.Lesson,
            judgeLessonAttempt,
        );
        return () => {
            removeOpen();
            removeLesson();
        };
    },
    //  A player who drops off a practice court of their own comes back on
    //  the shared court, so the court closes now rather than on the leave
    //  the reconnect hold would delay.
    onPlayerDisconnect: ({ step, player }) => {
        const court = readEntityCourt(player);
        if (court !== sharedCourt)
            runInPlayerHook(step, () =>
                runInCourt(step.world, court, () =>
                    endPracticeCourt(step, ActivityEndReason.Exit),
                ),
            );
    },
    //  A player who leaves the room from a court of their own closes it,
    //  since the courts in use are read from the players on them. A leave
    //  from the shared court ends the leaver's lesson or course there, so
    //  its last tick is judged while the leaver is still a player.
    //  Kai leaves between Set and Smash. Only the owner closes the court.
    onPlayerLeave: ({ step, player }) => {
        if (readTrait(player, PlayerTrait)?.role === Role.Bot) return;
        const court = readEntityCourt(player);
        runInPlayerHook(step, () =>
            runInCourt(step.world, court, () => {
                if (court !== sharedCourt) {
                    endPracticeCourt(step, ActivityEndReason.Exit, {
                        leaving: player,
                    });
                    return;
                }
                const record = findPracticeActivity(step.world);
                if (record && readActivityOwner(record) === player)
                    leaveActivity(step, {
                        record,
                        reason: ActivityEndReason.PartyChanged,
                    });
            }),
        );
    },
    commands: {
        stepShot: defineCommand(
            {
                direction: oneOf(["next", "previous"] as const),
                expectedEpoch: integer(0, Number.MAX_SAFE_INTEGER),
                expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals, ...pickerPace },
        ),
        practiceBall: defineCommand(
            {
                kind: oneOf(PracticeBallKind),
                expectedEpoch: integer(0, Number.MAX_SAFE_INTEGER),
                expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals },
        ),
        resetOwnCar: defineCommand(
            {
                expectedEpoch: integer(0, Number.MAX_SAFE_INTEGER),
                expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals },
        ),
        startLesson: defineCommand(
            {
                lessonId: oneOf(LessonId),
                expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals },
        ),
        lessonAction: defineCommand(
            {
                action: oneOf(LessonAction),
                expectedEpoch: integer(0, Number.MAX_SAFE_INTEGER),
                expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals, ...pickerPace },
        ),
        startFlightCourse: defineCommand(
            {
                courseId: oneOf(CourseId),
                expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals },
        ),
        courseAction: defineCommand(
            {
                action: oneOf(CourseAction),
                expectedEpoch: integer(0, Number.MAX_SAFE_INTEGER),
                expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals, ...pickerPace },
        ),
        /** Starts a drill: the cars on its spawn, the ball on its feed. */
        startDrill: defineCommand(
            {
                drill: oneOf(DrillKind),
                expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals },
        ),
        /** Resets the drill in play. */
        resetDrill: defineCommand(
            { expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER) },
            { refusals },
        ),
        /** Moves the drill's spawn to where the sender's car stands, facing
         *  where it faces. */
        setDrillSpawn: defineCommand(
            { expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER) },
            { refusals },
        ),
        /** Launches the ball past the sender's car as its own hit, lit at
         *  a medium or a heavy strength, to look at the hit's effect. */
        launchLitBall: defineCommand(
            {
                strength: oneOf(LitBallStrength),
                expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals },
        ),
        /** The picker's step to the next drill, wrapping to free play. */
        nextDrill: defineCommand(
            { expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER) },
            { refusals, ...pickerPace },
        ),
        /** The picker's step to the last drill, wrapping from free play. */
        previousDrill: defineCommand(
            { expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER) },
            { refusals, ...pickerPace },
        ),
        /** The way back to free play from any drill. No screen sends it:
         *  the training menu's Free play tile starts the free play
         *  drill. */
        freePlay: defineCommand(
            { expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER) },
            { refusals, ...pickerPace },
        ),
        /** Leaves the sender's own court, ending its lesson, drill or
         *  flight course, for the shared one. */
        leavePrivateCourt: defineCommand(
            { expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER) },
            { refusals },
        ),
    },
    //  The drill picker's keys: page actions its leader's picker listens
    //  to while it is on screen, so a key in a match or under the lobby's
    //  menu sends nothing.
    actions: {
        /** The game's one reset: the lesson's Retry, the drill's rep
         *  again, and the flight course's restart. Backspace is Rocket
         *  League's Reset Shot key. Its pad button there, the right
         *  bumper, is this game's lift, so the pad takes the d-pad down. */
        resetDrill: pageAction({
            keys: ["Backspace", "ArrowDown"],
            gamepad: [GamepadButton.DpadDown],
            displayName: "Reset",
        }),
        /** Advances to the pack's next shot or skips a lesson step when offered. */
        nextDrill: pageAction({
            keys: ["ArrowRight"],
            gamepad: [GamepadButton.DpadRight],
            displayName: "Next shot / Skip step",
        }),
        /** Steps to the pack's previous shot. */
        previousDrill: pageAction({
            keys: ["ArrowLeft"],
            gamepad: [GamepadButton.DpadLeft],
            displayName: "Previous shot",
        }),
        /** Takes the party's leader back to the lobby's Practice page
         *  between drills. A lesson draws its own screen with its exit on
         *  the engine's menu, so this action, which keeps its earlier
         *  name, does nothing during a lesson. In a match the same key,
         *  held, shows the scoreboard (hud/match/HeldBoard.tsx), as
         *  Rocket League's Tab and View do: a key is bound once. */
        lessonMenu: pageAction({
            keys: ["Tab"],
            gamepad: [GamepadButton.Select],
            displayName: "Scoreboard / Practice menu",
        }),
        /** Cancels the lobby's search from practice on the home's own X,
         *  which driving leaves free on the keys. The pad's X is the
         *  powerslide here, so a pad cancels from the practice menu. */
        cancelSearch: pageAction({
            keys: ["KeyX"],
            displayName: "Cancel search",
        }),
    },
    systems: [
        defineSystem({
            name: "drills",
            phase: Phase.Rules,
            answers: [
                "stepShot",
                "practiceBall",
                "resetOwnCar",
                "startLesson",
                "lessonAction",
                "startFlightCourse",
                "courseAction",
                "startDrill",
                "resetDrill",
                "setDrillSpawn",
                "launchLitBall",
                "nextDrill",
                "previousDrill",
                "freePlay",
                "leavePrivateCourt",
            ],
            run: (step) => {
                runCourtSystem(step, runDrills);
                if (step.authoritative) takeMovedSenders(step);
            },
        }),
    ],
}));
