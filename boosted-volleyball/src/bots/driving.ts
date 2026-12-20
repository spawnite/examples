import { arcCosine, measureLength } from "@spawnite/engine/core";
import { MathUtils, Quaternion, Vector3, type Vector3Like } from "three";
import type { CarState } from "../car/car";
import {
    clampToFlatFloor,
    isInsideCourt,
    readArenaNumbers,
    type ArenaNumbers,
} from "../arena/dimensions";
import { readCurveRadius } from "../arena/surface";
import { readFlatFrame } from "../car/drive";
import { restingControls, type CarControls } from "../car/inputs";
import type { Tuning } from "../tuning/defaults";

//  The bots' driving primitives: each reads a car and a goal and writes the
//  inputs a page could press for the next tick, never the car's state.
//  Pure, so a test steps them against the real car's move.

/** The spot at `x`, `z` moved off the court's corner walls along their
 *  faces' normal, so it keeps `clear` metres from them. */
export function holdOffCorners(
    x: number,
    z: number,
    clear: number,
    arena: Readonly<ArenaNumbers>,
) {
    const short =
        clear -
        (arena.length / 2 +
            arena.width / 2 -
            arena.cornerCut -
            Math.abs(x) -
            Math.abs(z)) /
            Math.SQRT2;
    if (arena.cornerCut <= 0 || short <= 0) return { x, z };
    return {
        x: x - (Math.sign(x) * short) / Math.SQRT2,
        z: z - (Math.sign(z) * short) / Math.SQRT2,
    };
}

/** The nearest point to `x`, `z` on a curved court's flat floor, `clear`
 *  metres in from each wall and corner wall's curve, on the half `sign`
 *  plays on, `clear` from the net's plane: where two corner cuts meet too,
 *  which `holdOffCorners` alone misses. */
export function clampToFlatHalf(
    x: number,
    z: number,
    sign: -1 | 1,
    clear: number,
    arena: Readonly<ArenaNumbers>,
) {
    return clampToFlatFloor(arena, x, z, clear, { sign, clear });
}

/** Where a car `distance` metres from `goal` aims to come in along the
 *  goal's facing: a point behind the goal, closing on it as the car nears,
 *  so the car curves in. On a curved court it stays on the flat floor,
 *  off the walls, the corner walls and their curves. On a flat court it
 *  keeps off the walls alone. */
export function readApproachAim(
    goal: { x: number; z: number; faceX?: number; faceZ?: number },
    distance: number,
    tuning: Readonly<Tuning>,
) {
    const lead = Math.min(distance * 0.6, approachLead);
    const x = goal.x - (goal.faceX ?? 0) * lead;
    const z = goal.z - (goal.faceZ ?? 0) * lead;
    const arena = readArenaNumbers(tuning);
    //  A curved court's flat floor, its corner cuts included.
    if (readCurveRadius(arena) > 0)
        return clampToFlatFloor(arena, x, z, approachClear);
    const limitX = tuning.arenaLength / 2 - approachClear;
    const limitZ = tuning.arenaWidth / 2 - approachClear;
    return {
        x: MathUtils.clamp(x, -limitX, limitX),
        z: MathUtils.clamp(z, -limitZ, limitZ),
    };
}

/** Metres an approach's aim keeps off the walls. */
const approachClear = 1.5;

/** Where a bot drives to, and how it arrives. */
export interface DriveGoal {
    x: number;
    z: number;
    /** How far off the goal a setter can stop and still reach the ball. */
    slack?: number;
    /** The level way the nose should point on arrival, 1 long; left out
     *  for any. */
    faceX?: number;
    faceZ?: number;
}

/** Inside this a car drives straight at a goal, whatever its facing. */
const lineUpReach = 3;
/** Inside this the car has arrived and stops, whatever its heading: the
 *  planner reads where it really stands and which way it faces. */
export const arriveRadius = 0.45;
/** The most the planner trusts a car to brake at, under the brake's own
 *  35 m/s², so it never overshoots a stop. */
const plannedBrake = 22;
/** How far behind the goal, along its facing, a car swings round to when
 *  it is not yet behind the goal. */
const approachLead = 4;
/** The cosine off straight back within which a car backs up: 45°. */
const backCosine = Math.SQRT1_2;
/** The farthest a car lined up with its goal's facing backs up to it. */
export const reverseReach = 12;

//  Scratch, written before every read.
const forward = new Vector3();
const right = new Vector3();

/** Writes into `into` the inputs that drive `car`, its centre at
 *  `position`, to `goal` and stop there: along the goal's facing where it
 *  has one, coming in on the line behind it. Answers the level distance
 *  left. */
export function driveTo(
    car: CarState,
    position: Vector3Like,
    goal: DriveGoal,
    tuning: Readonly<Tuning>,
    into: CarControls,
): number {
    readFlatFrame(car.rotation, forward, right);
    const toX = goal.x - position.x;
    const toZ = goal.z - position.z;
    const distance = measureLength(toX, toZ);
    if (isOffFloor(car)) {
        driveDown(car, position, goal, into);
        return distance;
    }
    const speed = car.velocity.dot(forward);
    if (distance > arriveRadius && isNoseBlocked(position, speed, tuning)) {
        //  A wall or the net wall ahead: back off it, the wheel turned so
        //  the nose swings toward the goal.
        into.throttle = -1;
        into.steer = toX * right.x + toZ * right.z > 0 ? -1 : 1;
        return distance;
    }
    //  Close by, a car that is not lined up yet would circle the goal.
    const hasFace =
        goal.faceX !== undefined &&
        goal.faceZ !== undefined &&
        distance > lineUpReach;
    const faceX = goal.faceX ?? 0;
    const faceZ = goal.faceZ ?? 0;
    const heading = hasFace ? forward.x * faceX + forward.z * faceZ : 1;
    //  Close, or with the goal close by its side: a car cannot step
    //  sideways, so it stops, and the planner plans from where it stands.
    const ahead = toX * forward.x + toZ * forward.z;
    const beside = toX * right.x + toZ * right.z;
    if (
        distance < arriveRadius ||
        (!hasFace && shouldStopBeside(ahead, beside, distance, goal.slack))
    ) {
        stop(car, tuning, into);
        return distance;
    }
    //  Facing about the way asked and the goal behind: back onto it, as a
    //  player steps back under a ball.
    if (heading > 0.5 && isBackingOnto(ahead, distance)) {
        const wanted = Math.min(
            tuning.reverseTopSpeed,
            Math.sqrt(2 * plannedBrake * distance),
        );
        into.throttle =
            -speed > wanted + 0.6 ? 1 : -speed < wanted - 0.3 ? -1 : -0.35;
        //  Backing up, the wheel turned to a side swings the tail to the
        //  other: toward the goal's side.
        into.steer = MathUtils.clamp(
            readTurnAngle(beside, -ahead) * 2.5,
            -1,
            1,
        );
        return distance;
    }
    let aimX = goal.x;
    let aimZ = goal.z;
    if (hasFace) {
        ({ x: aimX, z: aimZ } = readApproachAim(goal, distance, tuning));
    } else if (distance < lineUpReach && ahead < 0) {
        //  A point just behind: back onto it.
        into.throttle = speed < -3 ? 0 : -1;
        into.steer = MathUtils.clamp(beside * 2, -1, 1);
        return distance;
    }
    const aimForward =
        (aimX - position.x) * forward.x + (aimZ - position.z) * forward.z;
    const aimRight =
        (aimX - position.x) * right.x + (aimZ - position.z) * right.z;
    const angle = readTurnAngle(aimRight, aimForward);
    into.steer = MathUtils.clamp(angle * 2.5, -1, 1);
    //  The speed that still stops at the goal.
    let wanted = Math.sqrt(2 * plannedBrake * distance);
    //  A tight turn wants a slow car, whose turn radius is small.
    const turn = Math.abs(angle);
    if (turn > 1.4) wanted = Math.min(wanted, 3.5);
    else if (turn > 0.7) wanted = Math.min(wanted, 7);
    //  Near the goal, slow until the nose lines up with the facing.
    if (hasFace && distance < 8)
        wanted = Math.min(wanted, 3 + 12 * Math.max(0, heading - 0.75));
    wanted = Math.min(wanted, tuning.boostTopSpeed);
    holdSpeed(speed, wanted, turn, tuning, into);
    return distance;
}

/** Whether a car on its wheels leans on a wall or its curve: its roof more
 *  than about 15° off the world's up. */
export function isOffFloor(car: CarState) {
    return worldUp.set(0, 1, 0).applyQuaternion(car.rotation).y < floorCosine;
}

const floorCosine = 0.966;
/** The speed a car comes down a wall at, m/s: slow enough to turn on it. */
const downSpeed = 9;

/** Writes the inputs that bring a car on a wall or a curve back down: along
 *  the wall toward `goal` on the floor, steered in the car's own frame,
 *  since its level heading says nothing there. */
function driveDown(
    car: CarState,
    position: Vector3Like,
    goal: { x: number; z: number },
    into: CarControls,
) {
    forward.set(0, 0, -1).applyQuaternion(car.rotation);
    right.set(1, 0, 0).applyQuaternion(car.rotation);
    down.set(goal.x - position.x, 0, goal.z - position.z);
    //  Down first: a far goal would lead it along the wall.
    if (down.length() > 1) down.normalize();
    down.y = -downShare;
    const side = down.dot(right);
    const ahead = down.dot(forward);
    const angle = readTurnAngle(side, ahead);
    into.steer = MathUtils.clamp(angle * 2.5, -1, 1);
    const speed = car.velocity.dot(forward);
    into.throttle = speed < downSpeed ? 1 : -0.2;
}

const downShare = 1.5;
const down = new Vector3();

/** Metres ahead of a car's centre a wall blocks its way, and, once it backs
 *  off one, the room it makes before it drives on. */
const blockedReach = 1.4;
const backOffReach = 4;

/** Whether a wall, its curve or the net wall stands close ahead of the car
 *  at `position` whose nose points along `forward`. */
function isNoseBlocked(
    position: Vector3Like,
    speed: number,
    tuning: Readonly<Tuning>,
) {
    if (speed > blockedSpeed) return false;
    const reach = speed < -0.3 ? backOffReach : blockedReach;
    const x = position.x + forward.x * reach;
    const z = position.z + forward.z * reach;
    const net = tuning.netThickness / 2;
    if (
        Math.abs(x) < net ||
        (x < 0 !== position.x < 0 && Math.abs(position.x) > net)
    )
        return true;
    const arena = readArenaNumbers(tuning);
    return !isInsideCourt(arena, x, z, 0.1);
}

/** Over this a car still rolls at a wall it may be turning off, m/s. */
const blockedSpeed = 1.5;

/** Inside this a goal off the car's side is as near as it comes: a car
 *  cannot step sideways, and would circle the goal. */
export const abeamRadius = 1.7;

/** Stop beside a close goal unless the setter can still edge forward
 *  or back into the ball's clean reach along its heading. */
function shouldStopBeside(
    ahead: number,
    beside: number,
    distance: number,
    slack: number | undefined,
) {
    if (distance >= abeamRadius || Math.abs(ahead) >= backCosine * distance)
        return false;
    return (
        slack === undefined || distance <= slack || Math.abs(beside) >= slack
    );
}

/** Whether `driveTo` with no facing has `car` where it wants it. */
export function isArrived(
    car: CarState,
    position: Vector3Like,
    goal: DriveGoal,
) {
    readFlatFrame(car.rotation, forward, right);
    const toX = goal.x - position.x;
    const toZ = goal.z - position.z;
    const distance = measureLength(toX, toZ);
    return (
        distance < arriveRadius ||
        shouldStopBeside(
            toX * forward.x + toZ * forward.z,
            toX * right.x + toZ * right.z,
            distance,
            goal.slack,
        )
    );
}

/** Whether a car backs up onto a goal `distance` away and `ahead` metres
 *  in front of its nose: one close behind it, within about 45° of
 *  straight back. A goal more to the side it drives round to. */
export function isBackingOnto(ahead: number, distance: number) {
    return distance < reverseReach && ahead < -backCosine * distance;
}

/** The steering that turns `car`, its centre at `position`, toward the
 *  level point `x`, `z`: full lock past about 23 degrees. */
export function readSteerToward(
    car: CarState,
    position: Vector3Like,
    x: number,
    z: number,
) {
    readFlatFrame(car.rotation, forward, right);
    const toX = x - position.x;
    const toZ = z - position.z;
    const angle = readTurnAngle(
        toX * right.x + toZ * right.z,
        toX * forward.x + toZ * forward.z,
    );
    return MathUtils.clamp(angle * 2.5, -1, 1);
}

/** The signed angle, radians, from straight ahead to a point `side` to
 *  the right and `ahead` in front: positive to the right. */
function readTurnAngle(side: number, ahead: number) {
    const length = measureLength(side, ahead);
    if (length < 1e-9) return 0;
    const angle = arcCosine(MathUtils.clamp(ahead / length, -1, 1));
    return side < 0 ? -angle : angle;
}

/** Writes the throttle and boost that bring the forward `speed` toward
 *  `wanted`. */
function holdSpeed(
    speed: number,
    wanted: number,
    turn: number,
    tuning: Readonly<Tuning>,
    into: CarControls,
) {
    if (speed > wanted + 0.6) {
        into.throttle = -1;
        return;
    }
    if (speed < wanted - 0.3) {
        into.throttle = 1;
        into.boost =
            wanted > tuning.throttleTopSpeed - 1 && turn < 0.35 && speed > 4;
        return;
    }
    //  Near the speed asked: enough throttle to hold it against the coast.
    into.throttle = wanted > 0.5 ? 0.35 : 0;
}

/** Writes the inputs that bring `car` to rest on the floor: the brake
 *  against its forward motion, then nothing. */
export function stop(
    car: CarState,
    tuning: Readonly<Tuning>,
    into: CarControls,
) {
    readFlatFrame(car.rotation, forward, right);
    const speed = car.velocity.dot(forward);
    //  Under what the brake takes off in a tick, the coast stops it: the
    //  brake would send it back the other way.
    const brakeStep = tuning.brakeDeceleration / 60;
    into.throttle = Math.abs(speed) > brakeStep ? -Math.sign(speed) : 0;
    into.steer = 0;
    into.boost = false;
}

/** Writes the inputs that bring `car` back onto its wheels: in the air it
 *  turns its roof up, as the sprung car does not level itself. On its roof
 *  it presses the jump, which rolls it over, and on its side it holds the
 *  throttle, which tips it onto its wheels, as a player does. */
export function recover(
    car: CarState,
    tuning: Readonly<Tuning>,
    into: CarControls,
) {
    Object.assign(into, restingControls);
    //  The world's up in the car's own frame: (0, 1, 0) on a level car.
    worldUp.set(0, 1, 0).applyQuaternion(inverse.copy(car.rotation).invert());
    if (car.isHullTouching && worldUp.y < 0.7) {
        //  A press a tick, let go between: one held would not press again.
        if (worldUp.y < -0.7) into.jump = !car.isJumpDown;
        else into.throttle = 1;
        return;
    }
    //  Past a right angle the sines shrink again, so it turns flat out.
    const lean = measureLength(worldUp.x, worldUp.z);
    const grow = worldUp.y > 0 || lean < 1e-6 ? 1 : 1 / lean;
    const spin = car.angularVelocity;
    into.stickPitch = MathUtils.clamp(
        (-levelGain * worldUp.z * grow + levelDamp * spin.x) *
            (1 / tuning.pitchTorque),
        -1,
        1,
    );
    into.slide = true;
    into.steer = MathUtils.clamp(
        (levelGain * worldUp.x * grow + levelDamp * spin.z) *
            (1 / tuning.rollTorque),
        -1,
        1,
    );
}

/** How hard a car in the air levels: radians a second squared a radian
 *  off, and a radian a second of spin. */
const levelGain = 40;
const levelDamp = 9;
const worldUp = new Vector3();
const inverse = new Quaternion();

/** Writes a roll's press toward the level world direction `toward`, read
 *  in the car's own frame, and answers whether the car would take it as
 *  a roll: keys whose sizes add to less than the roll's dead zone would
 *  double jump instead, so none is pressed. The car itself drops a part
 *  under the roll's direction cut, after it reads the dead zone. */
export function rollToward(
    car: CarState,
    toward: { x: number; z: number },
    tuning: Readonly<Tuning>,
    into: CarControls,
): boolean {
    readFlatFrame(car.rotation, forward, right);
    const side = toward.x * right.x + toward.z * right.z;
    const ahead = toward.x * forward.x + toward.z * forward.z;
    const largest = Math.max(Math.abs(side), Math.abs(ahead), 1e-6);
    const steer = side / largest;
    const throttle = ahead / largest;
    const isRoll =
        Math.abs(steer) + Math.abs(throttle) >= tuning.rollDirectionThreshold;
    into.steer = isRoll ? steer : 0;
    into.throttle = isRoll ? throttle : 0;
    //  The roll aims with the pitch, which the keys hold with the throttle.
    into.pitch = into.throttle;
    into.jump = isRoll;
    into.slide = false;
    return isRoll;
}

/** Seconds a car at rest needs to drive `distance` metres and stop, flat
 *  out, with `turn` radians to turn first, or backing up: the planner's
 *  estimate of whether a stand is reachable. */
export function estimateDriveSeconds(
    distance: number,
    { turn = 0, isBacking = false }: { turn?: number; isBacking?: boolean },
) {
    if (distance < arriveRadius) return 0;
    //  About 24 m/s² up with boost, the planned brake down, 23 m/s top, and
    //  a reverse that tops out at 7 m/s: a test holds the estimate against
    //  the car's own drive.
    const up = 24;
    const top = isBacking ? 7 : 23;
    const peak = Math.min(
        top,
        Math.sqrt((2 * distance * up * plannedBrake) / (up + plannedBrake)),
    );
    const ramps = (peak * peak) / (2 * up) + (peak * peak) / (2 * plannedBrake);
    const cruise = Math.max(0, distance - ramps) / top;
    return (
        peak / up + peak / plannedBrake + cruise + Math.abs(turn) * 0.35 + 0.1
    );
}
