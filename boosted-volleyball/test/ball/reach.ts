import {
    readSceneGravity,
    simulateFlight,
    type World,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { readArena } from "../../src/arena/arena";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { measureNet } from "../../src/arena/surface";
import { measureCarGap, readCarBox } from "../../src/ball/contact";
import { findBall } from "../../src/ball/ball";
import { computeHit, type TickHit } from "../../src/ball/hitRule";
import { readSetCourt, type SetCourt } from "../../src/ball/set";
import { readRollWorldDirection } from "../../src/car/air";
import { JumpPhase, noRoll } from "../../src/car/car";
import type { CarControls } from "../../src/car/inputs";
import { measureHullOffNet } from "../../src/car/sprung";
import { readServeFlight, shapeServe } from "../../src/rules/serve";
import { readAppliedTuning } from "../../src/tuning/tuning";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";
import {
    runSprung,
    startSprung,
    tickSeconds,
    type SprungDrive,
} from "../car/sprungDrive";

//  How far and how fast a hit sends the ball, read off the real sprung car
//  and the real hit rule on the court: the car drives or flies a script at
//  a ball held still where it waits, the first touch launches it, and the
//  engine's flight carries the launch through a room's arena, its net, roof
//  and walls, to the sand. A serve, a full-boost drive and the two spikes
//  each run it.

/** One strike: where the car starts and how it moves, the ball's centre,
 *  held still until the touch, and the script the car holds. */
export interface Strike {
    car: Vector3;
    /** The car's nose along +x, toward the far half, unless it says. */
    yaw?: number;
    velocity?: Vector3;
    /** The car starts in the air with its jump just spent, so its flip is
     *  in hand for the second action's window. */
    isAirborne?: boolean;
    ball: Vector3;
    /** The touch is a serve's, so its launch takes the serve's cap and
     *  raise, as the live serve does. */
    isServe?: boolean;
    press: (tick: number, drive: SprungDrive) => Partial<CarControls>;
    ticks?: number;
    tuning?: Partial<Tuning>;
}

/** A surface of the arena a flight meets. */
export type Surface = "net" | "roof" | "end" | "side";

/** Where a launch goes, flown by the engine's flight in the room's arena
 *  to its first landing. */
export interface Reach {
    hit: TickHit;
    /** The velocity the ball leaves with: the hit's, or a serve's shaped
     *  by its cap and raise. */
    launch: Vector3;
    /** Metres a second the car's body and the ball closed at the touch. */
    closingSpeed: number;
    /** The launch's degrees above level, below 0 for down. */
    elevation: number;
    peak: number;
    /** Seconds from the launch to the net's plane, and the height the
     *  ball's centre crosses it at, or null for a ball that never does. */
    net: { seconds: number; height: number } | null;
    /** The first surface that turned the flight before its landing, and
     *  the seconds from the launch, or null for a clean flight. The surface
     *  is the one nearest the ball's centre at the end of the tick that
     *  turned it, an estimate that holds for a flight down the court's
     *  middle, and a bounce in the tick that lands is not seen. */
    touched: { surface: Surface; seconds: number } | null;
    /** Seconds from the launch to the far end's wall, or null. */
    wallSeconds: number | null;
    /** Seconds from the launch to the first landing on the sand. */
    seconds: number;
    landing: Vector3;
}

/** The car's yaw whose nose points along +x. */
export const towardFar = -Math.PI / 2;

/** The keys the room's flight and arena read, which a strike's tuning
 *  must share with the room it flies in. */
const flightKeys = [
    "ballGravity",
    "ballDrag",
    "ballBounce",
    "ballRadius",
    "arenaLength",
    "arenaWidth",
    "cornerCut",
    "curveRadius",
    "topEdge",
    "roofHeight",
    "netHeight",
    "netThickness",
] as const satisfies readonly (keyof Tuning)[];

/** Runs `strike` and flies the first touch's launch: null where the car
 *  never touches the ball. The launch flies under the room's tuning, so a
 *  strike that tunes the flight or the arena needs the room tuned the same
 *  first. */
export function measureStrike(strike: Strike, world: World): Reach | null {
    const tuning = { ...tuningDefaults, ...strike.tuning };
    const applied = readAppliedTuning(world);
    const differs = flightKeys.filter((key) => applied[key] !== tuning[key]);
    if (differs.length > 0)
        throw new Error(
            `The strike tunes ${differs.join(", ")} apart from the room it flies in: set the room's tuning record to match first.`,
        );
    const drive = startSprung(tuning, {
        at: strike.car,
        yaw: strike.yaw ?? towardFar,
    });
    const { car, court } = drive;
    if (strike.velocity) car.velocity.copy(strike.velocity);
    if (strike.isAirborne) {
        car.isGrounded = false;
        car.jumpPhase = JumpPhase.Airborne;
        car.hasRoll = true;
        car.hasSecondJump = true;
        car.floorTicks = 0;
        car.airSubstepsSinceJump = 0;
    }
    const ball = strike.ball.clone();
    court.ball = {
        radius: tuning.ballRadius,
        isBarred: () => false,
        readAt(_seconds, position, velocity) {
            position.copy(ball);
            velocity.set(0, 0, 0);
            return true;
        },
        measureGap: (at, turn) =>
            measureCarGap(at, turn, ball, tuning.ballRadius, readCarBox()),
        measureLanding: () => Infinity,
        measureNetDepth: (position) =>
            measureNet(court.surface, court.side, position).clearance,
        measureBarrier: (at, turn, normal) =>
            measureHullOffNet(court, at, turn, normal),
    };
    const from = new Vector3();
    const turnFrom = new Quaternion();
    const way = new Vector3();
    let hit: TickHit | null = null;
    let rollAge = -1;
    from.copy(car.centre);
    turnFrom.copy(car.rotation);
    runSprung(
        drive,
        strike.ticks ?? 180,
        (tick) => (hit ? {} : strike.press(tick, drive)),
        (moved) => {
            if (hit) return;
            const isRolling = moved.car.rollStartSeconds !== noRoll;
            hit = computeHit(
                {
                    carFrom: from,
                    carTo: moved.car.centre,
                    carRotationFrom: turnFrom,
                    carRotationTo: moved.car.rotation,
                    ballFrom: ball,
                    ballTo: ball,
                    tickSeconds,
                    roll:
                        isRolling && rollAge >= 0
                            ? {
                                  ageAtStartSeconds: rollAge,
                                  direction: readRollWorldDirection(
                                      moved.car,
                                      way,
                                  ),
                              }
                            : null,
                    carMotion: {
                        velocity: moved.car.velocity,
                        spin: new Vector3()
                            .copy(moved.car.angularVelocity)
                            .applyQuaternion(moved.car.rotation),
                    },
                    carBox: readCarBox(),
                },
                tuning,
            );
            rollAge = isRolling
                ? moved.seconds - moved.car.rollStartSeconds
                : -1;
            from.copy(moved.car.centre);
            turnFrom.copy(moved.car.rotation);
        },
    );
    if (!hit) return null;
    const launched: TickHit = hit;
    const launch = strike.isServe
        ? shapeServe(
              launched.velocity,
              launched.position,
              tuning,
              readServeFlight(
                  tuning,
                  readArena(world) ?? readArenaNumbers(tuning),
                  tickSeconds,
              ),
          )
        : launched.velocity.clone();
    return {
        hit: launched,
        launch,
        closingSpeed: launched.closingSpeed,
        ...fly(launched, launch, world),
    };
}

/** Flies `launch` from where `hit` starts, through the rest of the
 *  touch's tick and then a tick at a time, through the engine's flight in
 *  `arena`, to its first landing. A tick where the flight's end differs
 *  from the free move under the ball's gravity and drag is one a surface
 *  turned. */
function fly(hit: TickHit, launch: Vector3, world: World) {
    //  The ball the room holds now: a new radius spawns a new one.
    const ball = findBall(world);
    if (!ball) throw new Error("The room has no ball.");
    const court = readSetCourt(world, ball, tickSeconds);
    //  The pull the flight steps under, the scene's, which a held ball's
    //  own record may not have taken yet.
    const gravity = -readSceneGravity(world).y;
    const netTop = readAppliedTuning(world).netHeight + court.radius;
    const at = hit.start.clone();
    const velocity = launch.clone();
    const free = new Vector3();
    const freeEnd = new Vector3();
    const level = Math.hypot(velocity.x, velocity.z);
    const elevation = (Math.atan2(velocity.y, level) * 180) / Math.PI;
    let peak = at.y;
    let net: Reach["net"] = null;
    let touched: Reach["touched"] = null;
    let wallSeconds: number | null = null;
    let seconds = 0;
    for (let step = 0; step < 60 * 20; step++) {
        const span =
            step === 0 ? (1 - hit.fraction) * tickSeconds : tickSeconds;
        if (span <= 0) continue;
        free.copy(velocity);
        free.y -= gravity * span;
        free.multiplyScalar(1 / (1 + court.drag * free.length() * span));
        freeEnd.copy(at).addScaledVector(free, span);
        const x = at.x;
        const flown = simulateFlight(world, ball, {
            position: at,
            velocity,
            seconds: span,
        });
        at.copy(flown.position);
        velocity.copy(flown.velocity);
        seconds += span;
        peak = Math.max(peak, at.y);
        if (!net && x < 0 && at.x >= 0)
            net = {
                seconds: seconds - (at.x / (at.x - x)) * span,
                height: at.y,
            };
        if (flown.isLanded) break;
        if (at.distanceTo(freeEnd) <= 1e-6) continue;
        const surface = readNearest(at, court, netTop);
        touched ??= { surface, seconds };
        if (surface === "end" && at.x > 0) wallSeconds ??= seconds;
    }
    return {
        elevation,
        peak,
        net,
        touched,
        wallSeconds,
        seconds,
        landing: at,
    };
}

/** The arena's surface nearest `at`, the sand aside: the net only below
 *  the height where the ball's centre clears its top. */
function readNearest(at: Vector3, court: SetCourt, netTop: number): Surface {
    const gaps: [Surface, number][] = [
        ["net", at.y <= netTop + 0.25 ? Math.abs(at.x) : Infinity],
        ["roof", court.roofHeight - at.y],
        ["end", court.halfLength - Math.abs(at.x)],
        ["side", court.halfWidth - Math.abs(at.z)],
    ];
    gaps.sort((a, b) => a[1] - b[1]);
    return gaps[0]?.[0] ?? "net";
}
