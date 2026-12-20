/*! The sprung car follows RocketSim's Car.cpp and btVehicleRL.cpp,
 * https://github.com/ZealanL/RocketSim at c2baacb. MIT License, Copyright (c)
 * 2022 ZealanL. Permission is hereby granted, free of charge, to any person
 * obtaining a copy of this software and associated documentation files (the
 * "Software"), to deal in the Software without restriction, including without
 * limitation the rights to use, copy, modify, merge, publish, distribute,
 * sublicense, and/or sell copies of the Software, and to permit persons to whom
 * the Software is furnished to do so, subject to the following conditions: The
 * above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS
 * IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
 * LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
 * PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
 * HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN
 * ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
 * WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * The wheel routines here are an altered TypeScript adaptation, by way of
 * RocketSim's btVehicleRL.cpp, of the Bullet Physics Library 3.24, and are not
 * the original software: the trace's start, direction and reach (traceWheel)
 * from btRaycastVehicle.cpp's rayCast, with the travel and the shortening
 * btVehicleRL::rayCast adds; the spring and its damper (traceWheels) from
 * btRaycastVehicle.cpp's rayCast and updateSuspension; their application,
 * the force and the stop together (pushSprings), from
 * btVehicleRL::updateSuspension; the steered axle (readWheelAxle) from
 * btRaycastVehicle.cpp's updateWheelTransform; the tyres' axle on the contact
 * plane, side impulse and rolling brake (pushTyres) from its updateFriction
 * and calcRollingFriction; the stop and the side impulse's effective mass
 * (traceWheels, readEffectiveMass) from btContactConstraint.cpp's
 * resolveSingleCollision and resolveSingleBilateral. The trace's meeting with
 * the court (the projection steps in traceWheel) and the hull's solve
 * (solveHull) are the game's own. The notices below are Bullet's, with
 * trailing spaces removed; public/THIRD-PARTY-NOTICES holds them byte for
 * byte.
 *
 * btRaycastVehicle.cpp, btRaycastVehicle.h, btWheelInfo.cpp, btWheelInfo.h:
 * Copyright (c) 2005 Erwin Coumans https://bulletphysics.org
 *
 * Permission to use, copy, modify, distribute and sell this software
 * and its documentation for any purpose is hereby granted without fee,
 * provided that the above copyright notice appear in all copies.
 * Erwin Coumans makes no representations about the suitability
 * of this software for any purpose.
 * It is provided "as is" without express or implied warranty.
 *
 * btContactConstraint.cpp, btContactConstraint.h:
 * Bullet Continuous Collision Detection and Physics Library
 * Copyright (c) 2003-2006 Erwin Coumans  https://bulletphysics.org
 *
 * This software is provided 'as-is', without any express or implied warranty.
 * In no event will the authors be held liable for any damages arising from the use of this software.
 * Permission is granted to anyone to use this software for any purpose,
 * including commercial applications, and to alter it and redistribute it freely,
 * subject to the following restrictions:
 *
 * 1. The origin of this software must not be misrepresented; you must not claim that you wrote the original software. If you use this software in a product, an acknowledgment in the product documentation would be appreciated but is not required.
 * 2. Altered source versions must be plainly marked as such, and must not be misrepresented as being the original software.
 * 3. This notice may not be removed or altered from any source distribution.
 */
import { arcCosine, roundTo } from "@spawnite/engine/core";
import {
    MathUtils,
    Quaternion,
    Vector2,
    Vector3,
    type QuaternionLike,
    type Vector3Like,
} from "three";
import { readArenaNumbers } from "../arena/dimensions";
import {
    buildArenaSurface,
    makeSurfaceHit,
    measureNet,
    measureShell,
    traceOpen,
    type ArenaSurface,
    type SurfaceHit,
} from "../arena/surface";
import { Side } from "../rules/sides";
import { tuningDefaults, type Tuning } from "../tuning/defaults";
import {
    airSubstepsPerSecond,
    capSpin,
    clampAxis,
    holdLiftLean,
    holdPitchBack,
    jump,
    pushAir,
    turnBySpin,
} from "./air";
import {
    capSpeed,
    drainBoosters,
    pushBoosters,
    readBoosterShares,
} from "./boosters";
import { createCarState, JumpPhase, noRoll, type CarState } from "./car";
import { sprungSpawnHeight } from "./rideHeight";
import type { FlipBall } from "./flipAssist";
import { restingControls, type CarControls } from "./inputs";
import { land, leaveGround } from "./step";

//  The sprung car: one rigid body on four wheel traces with spring and
//  damper impulses, the tyres' impulses and the hull's contacts, in
//  RocketSim's order at 120 substeps a second. The body's origin is its
//  centre of mass. Pure, so the room, the driver's
//  page and a test step it alike.

//  ponytail: a vehicle the engine does not have, stepped in game code
//  against the arena's analytic surface, since the engine's mover is a
//  yaw-only box and Rapier's vehicle steps inside a world the page cannot
//  roll back. An engine vehicle that supports rollback and the arena's
//  surface would replace this step.

/** The court a car meets: the arena's surface and the half it plays. */
export interface CarCourt {
    surface: ArenaSurface;
    side: Side;
    /** The ball a flip may aim at, which the cars' drive reads from the
     *  world: none for a bot's plan. */
    ball?: FlipBall | null;
}

/** Rocket League's car mass, in RocketSim's units: the tyres' side impulse
 *  scales by it. */
const carMass = 180;
/** The car's inertia over its mass, m², about its own x (pitch), y (yaw)
 *  and z (roll): Octane's strike box about its centre, as Bullet computes
 *  it. */
export const inverseInertia = new Vector3(
    180 / 24.02,
    180 / 33.06,
    180 / 13.52,
);
/** How far a spring moves either side of its rest, m. */
export const springTravel = 0.12;
/** How much shorter a wheel's trace is than its spring's full reach, and
 *  how far past rest the stop engages, m. */
const traceShortening = 0.025;
/** The tyres' slip is read only past this side speed, m/s. */
const slipSpeed = 0.05;
/** Under this forward speed the coast brakes fully, m/s. */
const stoppingSpeed = 0.25;
/** Over this forward speed a throttle against the motion drives nothing,
 *  m/s. */
const brakingSpeed = 1e-4;
/** A throttle under this is none. */
const throttleDeadZone = 0.001;
/** A hull corner within this of the court is in contact, m: Bullet's box
 *  margin. */
const contactMargin = 0.02;
/** Under this closing speed a hull contact does not bounce, m/s. */
const bounceSpeed = 0.1;
/** The share of a hull corner's depth the position repair takes back in
 *  one substep: Bullet's split impulse. */
const repairShare = 0.8;
/** The hull solver's passes over its contacts. */
const hullPasses = 4;
/** The roof recovery's least roll from upright, radians. */
const roofRoll = 2.8;

/** One wheel's place and spring. */
export interface Wheel {
    /** Where its trace starts, in the car's frame from the centre of mass. */
    hardpoint: Vector3;
    radius: number;
    /** The spring's rest length, m. */
    rest: number;
    /** The axle's scale over the car's mass: its share of the weight. */
    share: number;
    isFront: boolean;
}

/** Octane's wheels: front left, front right, rear left, rear right. */
export const wheels: readonly Wheel[] = [
    [-0.259, -0.5125, true],
    [0.259, -0.5125, true],
    [-0.295, 0.3375, false],
    [0.295, 0.3375, false],
].map(([x, z, isFront]) => ({
    hardpoint: new Vector3(x as number, 0.20755, z as number),
    radius: isFront ? 0.125 : 0.15,
    rest: isFront ? 0.26755 : 0.25055,
    share: (isFront ? 35.75 : 54.265) / carMass,
    isFront: isFront as boolean,
}));

/** Octane's strike box: its half sizes and its centre from the centre of
 *  mass, in the car's frame. */
export const strikeBoxHalf: Readonly<Vector3> = new Vector3(
    0.433497,
    0.193296,
    0.602535,
);
export const strikeBoxCentre: Readonly<Vector3> = new Vector3(
    0,
    0.20755,
    -0.138757,
);
/** The strike box's eight corners in the car's frame, read only, so a
 *  reader cannot move the solver's box. */
export const strikeBoxCorners: readonly Readonly<Vector3Like>[] = [
    -1, 1,
].flatMap((x) =>
    [-1, 1].flatMap((y) =>
        [-1, 1].map((z) =>
            new Vector3(x, y, z).multiply(strikeBoxHalf).add(strikeBoxCentre),
        ),
    ),
);

const barrierHit = makeSurfaceHit();
const hullAxis = new Vector3();
/** The strike box's axes in the car's frame, each with its half size. */
const hullAxes: readonly (readonly [number, number, number, number])[] = [
    [1, 0, 0, strikeBoxHalf.x],
    [0, 1, 0, strikeBoxHalf.y],
    [0, 0, 1, strikeBoxHalf.z],
];

/** Metres the hull of a car at `centre` turned by `rotation` stands off
 *  `court`'s net barrier, negative into it: the strike box's corner
 *  nearest it. Writes the barrier's normal into the half to `normal`. */
export function measureHullOffNet(
    court: Readonly<CarCourt>,
    centre: Vector3Like,
    rotation: QuaternionLike,
    normal: Vector3,
) {
    measureNet(court.surface, court.side, centre, barrierHit);
    normal.fromArray(barrierHit.normal);
    let clearance =
        barrierHit.clearance +
        hullAxis.copy(strikeBoxCentre).applyQuaternion(rotation).dot(normal);
    for (const [x, y, z, half] of hullAxes)
        clearance -=
            Math.abs(
                hullAxis.set(x, y, z).applyQuaternion(rotation).dot(normal),
            ) * half;
    return clearance;
}

/** A curve through `points`, [input, output] pairs in order, flat past
 *  either end: RocketSim's linear piece curve. */
function readCurve(points: readonly (readonly [number, number])[], x: number) {
    const first = points[0];
    if (!first || x <= first[0]) return first?.[1] ?? 1;
    for (let index = 1; index < points.length; index++) {
        const [x1, y1] = points[index] ?? first;
        const [x0, y0] = points[index - 1] ?? first;
        if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
    return points[points.length - 1]?.[1] ?? 1;
}

/** The front wheels' steer angle by forward speed, rad over m/s. */
const steerCurve = [
    [0, 0.5336],
    [5, 0.3193],
    [10, 0.182],
    [15, 0.1057],
    [17.5, 0.0851],
    [30, 0.0345],
] as const;
const powerslideSteerCurve = [
    [0, 0.39235],
    [25, 0.1261],
] as const;
/** Side grip by slip, the side speed's share of the two. */
const sideGripCurve = [
    [0, 1],
    [1, 0.2],
] as const;
/** The powerslide's forward grip factor by slip. */
const powerslideForwardCurve = [
    [0, 0.5],
    [1, 0.9],
] as const;
/** The powerslide's side grip factor. */
const powerslideSideFactor = 0.1;
/** Grip with no throttle, by the court normal's up share. */
const coastGripCurve = [
    [0, 0.1],
    [0.7075, 0.5],
    [1, 1],
] as const;

/** What one wheel found this substep. */
interface WheelContact {
    isTouching: boolean;
    /** The trace's end on the court, and the court's normal there. */
    point: Vector3;
    normal: Vector3;
    /** From the centre of mass to `point`. */
    arm: Vector3;
    /** The spring's force over the car's mass, m/s², and the stop's
     *  impulse over it, m/s. */
    force: number;
    stop: number;
    /** The tyre's impulse over the car's mass for this substep, m/s. */
    friction: Vector3;
}

const contacts: WheelContact[] = wheels.map(() => ({
    isTouching: false,
    point: new Vector3(),
    normal: new Vector3(),
    arm: new Vector3(),
    force: 0,
    stop: 0,
    friction: new Vector3(),
}));

/** What each wheel touched at the last substep of the car stepped last,
 *  in `wheels`' order: read it right after `stepSprungCar`, before the
 *  next car's step writes over it. */
export function readWheelContacts(): readonly Readonly<
    Pick<WheelContact, "isTouching" | "point" | "normal">
>[] {
    return contacts;
}

/** One hull corner's contact with the court in the solve. */
interface HullContact {
    arm: Vector3;
    normal: Vector3;
    /** Metres clear of the court, negative inside it. */
    clearance: number;
    /** The closing speed the solve holds the corner to, m/s. */
    target: number;
    tangent: Vector3;
    bitangent: Vector3;
    normalMass: number;
    tangentMass: number;
    bitangentMass: number;
    /** What the solve has applied so far, over the car's mass. */
    normalImpulse: number;
    tangentImpulse: number;
    bitangentImpulse: number;
    repairImpulse: number;
}

const hullContacts: HullContact[] = Array.from(
    { length: strikeBoxCorners.length * 2 },
    () => ({
        arm: new Vector3(),
        normal: new Vector3(),
        clearance: 0,
        target: 0,
        tangent: new Vector3(),
        bitangent: new Vector3(),
        normalMass: 0,
        tangentMass: 0,
        bitangentMass: 0,
        normalImpulse: 0,
        tangentImpulse: 0,
        bitangentImpulse: 0,
        repairImpulse: 0,
    }),
);

//  Scratch, written before every read.
const hit: SurfaceHit = {
    clearance: 0,
    normal: [0, 1, 0],
    point: [0, 0, 0],
    feature: 0,
    tag: "floor" as SurfaceHit["tag"],
    holds: true,
};
const right = new Vector3();
const up = new Vector3();
const forward = new Vector3();
const start = new Vector3();
const at = new Vector3();
/** The wheel's trace direction outdoors, the car's down, scratch. */
const down = new Vector3();
const axle = new Vector3();
const rolling = new Vector3();
const pointVelocity = new Vector3();
const spinWorld = new Vector3();
const lever = new Vector3();
const impulse = new Vector3();
const groundUp = new Vector3();
const away = new Vector3();
const pull = new Vector3();
const repairVelocity = new Vector3();
const repairSpin = new Vector3();
const crossRight = new Vector3();
const crossForward = new Vector3();
const turn = new Vector3();
const inverse = new Quaternion();
const steer = new Quaternion();

/** The grip record of wheel `index`. */
function readGrip(car: CarState, index: number): Vector2 {
    if (index === 0) return car.frontLeftGrip;
    if (index === 1) return car.frontRightGrip;
    if (index === 2) return car.rearLeftGrip;
    return car.rearRightGrip;
}

/** The car's axes in the world, into `right`, `up` and `forward`. */
function readAxes(car: CarState) {
    right.set(1, 0, 0).applyQuaternion(car.rotation);
    up.set(0, 1, 0).applyQuaternion(car.rotation);
    forward.set(0, 0, -1).applyQuaternion(car.rotation);
}

/** The world speed of the car's point `arm` from its centre, into
 *  `into`, with its spin `spin` in the car's frame added to its own. */
function readPointVelocity(
    car: CarState,
    arm: Vector3,
    into: Vector3,
    linear: Readonly<Vector3> = car.velocity,
    spin: Readonly<Vector3> = car.angularVelocity,
) {
    spinWorld.copy(spin).applyQuaternion(car.rotation);
    return into.crossVectors(spinWorld, arm).add(linear);
}

/** The spin, in the car's frame, a unit impulse over the car's mass at
 *  `arm` along `direction` adds, into `into`. */
function readSpinPerImpulse(
    car: CarState,
    arm: Vector3,
    direction: Vector3,
    into: Vector3,
) {
    inverse.copy(car.rotation).invert();
    return into
        .crossVectors(arm, direction)
        .applyQuaternion(inverse)
        .multiply(inverseInertia);
}

/** The effective mass over the car's mass at `arm` along `direction`: how
 *  much of a unit impulse there goes into the point's own speed along it,
 *  inverted. */
function readEffectiveMass(car: CarState, arm: Vector3, direction: Vector3) {
    readSpinPerImpulse(car, arm, direction, turn);
    turn.applyQuaternion(car.rotation);
    lever.crossVectors(turn, arm);
    return 1 / (1 + lever.dot(direction));
}

/** Applies `push`, an impulse over the car's mass, at `arm` from the
 *  centre: to `linear` whole and to `spin` by its lever. */
function applyImpulse(
    car: CarState,
    arm: Vector3,
    push: Vector3,
    linear: Vector3 = car.velocity,
    spin: Vector3 = car.angularVelocity,
) {
    linear.add(push);
    spin.add(readSpinPerImpulse(car, arm, push, turn));
}

/** Traces wheel `wheel` from its hardpoint along the car's down onto the
 *  court, in four fixed projection steps on the shell's clearance from the
 *  trace's end.
 *  Writes the contact into `contact` and answers the trace's length, or
 *  -1 where it meets no court that holds a car. */
export function traceWheel(
    car: { readonly rotation: QuaternionLike },
    position: Vector3Like,
    wheel: Readonly<Wheel>,
    court: CarCourt,
    contact: { point: Vector3; normal: Vector3 },
) {
    start.copy(wheel.hardpoint).applyQuaternion(car.rotation).add(position);
    up.set(0, 1, 0).applyQuaternion(car.rotation);
    const reach = wheel.rest + springTravel + wheel.radius - traceShortening;
    const { open } = court.surface;
    if (open) {
        down.copy(up).negate();
        const length = traceOpen(open, start, down, reach, hit);
        if (length < 0 || !hit.holds) return -1;
        const facing =
            hit.normal[0] * up.x + hit.normal[1] * up.y + hit.normal[2] * up.z;
        if (facing <= 1e-6) return -1;
        contact.point.copy(start).addScaledVector(up, -length);
        contact.normal.fromArray(hit.normal);
        return length;
    }
    //  The court's clear space is convex, so its clearance along the
    //  trace falls once at most: a trace whose end is clear meets nothing,
    //  and projection steps from the end converge on the crossing without
    //  passing it.
    let length = reach;
    at.copy(start).addScaledVector(up, -length);
    measureShell(court.surface, at, hit);
    if (hit.clearance > 0) return -1;
    for (let step = 0; step < 4; step++) {
        const facing =
            hit.normal[0] * up.x + hit.normal[1] * up.y + hit.normal[2] * up.z;
        if (facing <= 1e-6) return -1;
        length += hit.clearance / facing;
        //  The hardpoints sit inside the strike box, which the hull keeps
        //  in the court, so the trace starts clear of it.
        if (length <= 0) return -1;
        at.copy(start).addScaledVector(up, -length);
        measureShell(court.surface, at, hit);
    }
    if (!hit.holds) return -1;
    contact.point.copy(at);
    contact.normal.fromArray(hit.normal);
    return length;
}

/** Each wheel's spring length at the car's pose, m, into `into` in
 *  `wheels`' order (front left, front right, rear left, rear right): where
 *  its trace meets a court that holds a car, within the spring's travel
 *  either side of its rest, and its full droop where none. The step's own
 *  traces at the tick's end, for the drawn wheels and suspension. */
export function readWheelTravel(
    car: { readonly centre: Vector3Like; readonly rotation: QuaternionLike },
    court: CarCourt,
    into: number[],
) {
    for (let index = 0; index < wheels.length; index++) {
        const wheel = wheels[index];
        if (!wheel) continue;
        const trace = traceWheel(car, car.centre, wheel, court, viewContact);
        into[index] =
            trace < 0
                ? wheel.rest + springTravel
                : MathUtils.clamp(
                      trace - wheel.radius,
                      wheel.rest - springTravel,
                      wheel.rest + springTravel,
                  );
    }
    return into;
}

/** Each wheel's spring length with the car at rest on a flat floor at the
 *  defaults' tuning, m, in `wheels`' order: where a drawn body built on
 *  that stance holds its wheels. Built on first use. */
let restTravel: readonly number[] | undefined;

/** Each wheel's spring length at the defaults' rest, the drawn wheels'
 *  zero. */
export function readRestTravel(): readonly number[] {
    if (!restTravel) {
        const rest = readRest(tuningDefaults);
        const car = {
            centre: new Vector3(
                -tuningDefaults.arenaLength / 4,
                rest.height,
                0,
            ),
            rotation: rest.attitude,
        };
        const floor: CarCourt = {
            surface: buildArenaSurface(readArenaNumbers(tuningDefaults)),
            side: Side.Orange,
        };
        restTravel = readWheelTravel(car, floor, []);
    }
    return restTravel;
}

const viewContact = { point: new Vector3(), normal: new Vector3() };

/** Steps the sprung car one tick on `controls`, moving its centre of
 *  mass against `court`, then settles its record on the stream's grid.
 *  Answers the hardest closing speed a hull corner met the court or the
 *  net's barrier at in the tick, m/s, for the page's rumble. */
export function stepSprungCar(
    car: CarState,
    controls: CarControls,
    court: CarCourt,
    tuning: Tuning,
    nowSeconds: number,
    deltaSeconds: number,
) {
    const position = car.centre;
    car.rotation.normalize();
    tickStart.copy(position);
    tickTurn.copy(car.rotation);
    //  Jump's rise, or its press alone: a tap that reached the room late,
    //  whose held state reads up. Both on one tick are one press.
    const isJumpPress =
        (controls.jump && !car.isJumpDown) || controls.wasJumpPressed;
    car.isJumpDown = controls.jump;
    if (!car.isGrounded) holdPitchBack(car, controls, false);
    readBoosterShares(car, controls, tuning, nowSeconds, deltaSeconds);
    tickStrike = 0;
    const substeps = Math.max(
        1,
        Math.round(deltaSeconds * airSubstepsPerSecond),
    );
    for (let substep = 0; substep < substeps; substep++)
        stepSubstep(
            car,
            position,
            controls,
            isJumpPress && substep === 0,
            court,
            tuning,
            nowSeconds,
            deltaSeconds / substeps,
        );
    drainBoosters(car, controls, tuning, deltaSeconds);
    settleRecord(car, controls);
    return tickStrike;
}

/** The tick's hardest hull strike so far, the closing speed, m/s. */
let tickStrike = 0;

//  The pose at the tick's start, which a car at rest keeps.
const tickStart = new Vector3();
const tickTurn = new Quaternion();

/** Speeds under which a car on its four wheels with no key that moves it
 *  is at rest, m/s and rad/s: far under what shows, a sixth of a
 *  millimetre a tick, and over what the record's 0.0001 rounding leaves on
 *  the springs and the stops, up to 0.005 at the stiffness range's ends
 *  and some headings (measured, test/car/sprung.test.ts). One tick of
 *  gravity along a wall is 0.11. */
const restSpeed = 0.01;

/** Settles the record at the tick's end, on the page and in the room
 *  alike: a car at rest keeps its pose and holds still, and every number
 *  the step reads goes onto the stream's grid, 0.0001, so the room's word
 *  and the page's prediction start the next tick from the same record. */
function settleRecord(car: CarState, controls: CarControls) {
    const isIdle =
        controls.throttle === 0 &&
        !controls.boost &&
        !controls.jump &&
        !controls.wasBoostPressed &&
        !controls.wasJumpPressed &&
        !controls.lift &&
        car.isGrounded &&
        contacts.every((contact) => contact.isTouching);
    if (
        isIdle &&
        car.velocity.lengthSq() < restSpeed * restSpeed &&
        car.angularVelocity.lengthSq() < restSpeed * restSpeed
    ) {
        car.centre.copy(tickStart);
        car.rotation.copy(tickTurn);
        car.velocity.set(0, 0, 0);
        car.angularVelocity.set(0, 0, 0);
    }
    roundVector(car.centre);
    roundVector(car.velocity);
    roundVector(car.angularVelocity);
    roundVector(car.hullNormal);
    roundVector(car.rollWorldDirection);
    car.rollHoldSpeed = roundTo(car.rollHoldSpeed, 4);
    car.rotation.normalize();
    car.rotation.set(
        roundTo(car.rotation.x, 4),
        roundTo(car.rotation.y, 4),
        roundTo(car.rotation.z, 4),
        roundTo(car.rotation.w, 4),
    );
    car.wheelSteer = roundTo(car.wheelSteer, 4);
    car.wheelDrive = roundTo(car.wheelDrive, 4);
    car.wheelBrake = roundTo(car.wheelBrake, 4);
    car.slide = roundTo(car.slide, 4);
    for (let index = 0; index < wheels.length; index++) {
        const grip = readGrip(car, index);
        grip.set(roundTo(grip.x, 4), roundTo(grip.y, 4));
    }
}

/** Rounds each part of `vector` to the stream's 0.0001. */
function roundVector(vector: Vector3) {
    vector.set(
        roundTo(vector.x, 4),
        roundTo(vector.y, 4),
        roundTo(vector.z, 4),
    );
}

/** One substep of `seconds`, in RocketSim's order. */
function stepSubstep(
    car: CarState,
    position: Vector3,
    controls: CarControls,
    isPress: boolean,
    court: CarCourt,
    tuning: Tuning,
    nowSeconds: number,
    seconds: number,
) {
    readAxes(car);
    //  1. The wheels' traces, springs and stops, and the tyres on the
    //  previous substep's settings.
    const wheelsDown = traceWheels(car, position, court, tuning, seconds);
    pushTyres(car, tuning, seconds);
    //  2. Grounded on three wheels, no streak. A car the lift raises off
    //  the court stays in the air while its wheels still reach it, so a
    //  press there is the air's.
    const isOnGround = wheelsDown >= 3;
    const isLiftingOff = isLiftRaising(car, wheelsDown);
    if (
        isOnGround &&
        !car.isGrounded &&
        !isLiftingOff &&
        isLanding(car, tuning)
    )
        land(car, true);
    else if (!isOnGround && car.isGrounded) leaveGround(car);
    //  3. The next substep's wheel settings and the pull.
    pull.set(0, 0, 0);
    const forwardSpeed = car.velocity.dot(forward);
    setWheels(car, controls, tuning, seconds, wheelsDown, forwardSpeed);
    //  4 and 5. The air, the jump, the roof's recovery, the second action.
    //  A jump from the floor needs the landing: wheels that reach the court
    //  inside the jump's pad leave it spent, as RocketSim's do.
    let hasJumped = false;
    if (car.isGrounded && isPress && car.jumpPhase !== JumpPhase.Held) {
        jump(car, tuning, nowSeconds);
        holdPitchBack(car, controls, true);
        hasJumped = true;
    }
    recoverFromRoof(car, isPress && !hasJumped, tuning, seconds);
    pushAir(car, controls, tuning, nowSeconds, seconds, pull, {
        isPress: isPress && !hasJumped && (!isOnGround || isLiftingOff),
        //  A flip off the lift turns as in the air; the lift alone keeps
        //  its wheels' drive.
        wheelsDown:
            isLiftingOff && car.rollStartSeconds !== noRoll ? 0 : wheelsDown,
        isRecovering: car.roofRecoverySubsteps > 0,
        ball: court.ball,
    });
    //  6. The side's recovery.
    if (
        controls.throttle !== 0 &&
        ((wheelsDown > 0 && wheelsDown < 4) || car.isHullTouching)
    )
        recoverFromSide(car, tuning, seconds, wheelsDown);
    //  7. The springs' and stops' impulses, then the tyres'.
    pushSprings(car, seconds);
    for (const contact of contacts)
        if (contact.isTouching && contact.friction.lengthSq() > 0) {
            lever.copy(contact.arm).addScaledVector(up, -up.dot(contact.arm));
            applyImpulse(car, lever, contact.friction);
        }
    //  8. The boost.
    pushBoosters(
        car,
        tuning,
        seconds,
        isOnGround ? tuning.boostAcceleration : tuning.airBoostAcceleration,
    );
    //  9. Gravity and the pushes into the speeds, the hull's contacts on
    //  the speeds, then the pose.
    pull.y -= tuning.carGravity;
    car.velocity.addScaledVector(pull, seconds);
    solveHull(car, position, court, tuning, seconds);
    position.addScaledVector(car.velocity, seconds);
    position.addScaledVector(repairVelocity, seconds);
    turn.copy(car.angularVelocity).add(repairSpin);
    turnBySpin(car.rotation, turn, seconds);
    if (car.rollStartSeconds === noRoll && wheelsDown === 0)
        holdLiftLean(car, controls, tuning);
    //  10. The caps.
    capSpin(car, tuning);
    capSpeed(car, tuning);
}

/** How fast a car must move away from the court its wheels reach, m/s,
 *  for the lift to be raising it off. */
const liftOffSpeed = 0.1;

/** Whether the lift has raised a car off the court with no jump, and it
 *  still moves away from the court its wheels reach: the slowest way off
 *  the sand, where each substep would otherwise land it again and read a
 *  press as a jump from the floor. The take-off decides, not the lift's
 *  key or bar now, so a press as the thrust stops is the air's too. */
function isLiftRaising(car: CarState, wheelsDown: number) {
    if (!car.isLiftedOff || car.isGrounded || car.jumpSubsteps > 0)
        return false;
    if (wheelsDown === 0) return false;
    return car.velocity.dot(away.copy(groundUp).normalize()) > liftOffSpeed;
}

/** Whether a car whose wheels have come down lands: not while its jump's
 *  hold runs, nor in the moment after a short jump while its wheels still
 *  reach the court. */
function isLanding(car: CarState, tuning: Tuning) {
    if (car.jumpPhase === JumpPhase.Held) return false;
    const pad =
        (tuning.jumpMinSeconds + tuning.jumpResetPadSeconds) *
        airSubstepsPerSecond;
    return car.jumpSubsteps === 0 || car.jumpSubsteps >= pad - 1e-3;
}

/** Traces every wheel and works out its spring and its stop. Answers how
 *  many touch a court that holds a car, and writes their summed normal
 *  into `groundUp`. */
function traceWheels(
    car: CarState,
    position: Readonly<Vector3>,
    court: CarCourt,
    tuning: Tuning,
    seconds: number,
) {
    groundUp.set(0, 0, 0);
    let wheelsDown = 0;
    for (let index = 0; index < wheels.length; index++) {
        const wheel = wheels[index];
        const contact = contacts[index];
        if (!wheel || !contact) continue;
        const trace = traceWheel(car, position, wheel, court, contact);
        contact.isTouching = trace >= 0;
        contact.force = 0;
        contact.stop = 0;
        contact.friction.set(0, 0, 0);
        if (!contact.isTouching) continue;
        wheelsDown++;
        groundUp.add(contact.normal);
        contact.arm.copy(contact.point).sub(position);
        const length = MathUtils.clamp(
            trace - wheel.radius,
            wheel.rest - springTravel,
            wheel.rest + springTravel,
        );
        readPointVelocity(car, contact.arm, pointVelocity);
        const closing = contact.normal.dot(pointVelocity);
        const facing = contact.normal.dot(up);
        const isFacing = facing > tuning.tiltGainCutoff;
        const gain = isFacing ? 1 / facing : 1 / tuning.tiltGainCutoff;
        const speed = isFacing ? closing * gain : 0;
        const damping =
            speed < 0
                ? tuning.springCompressionDamping
                : tuning.springReboundDamping;
        contact.force = Math.max(
            0,
            ((wheel.rest - length) * tuning.springStiffness * gain -
                damping * speed) *
                wheel.share,
        );
        //  The stop, past rest by the trace's shortening: an impulse through
        //  the body's effective mass, shared over the four wheels.
        const stopAt = wheel.rest + wheel.radius - traceShortening;
        if (trace < stopAt)
            contact.stop =
                Math.max(
                    0,
                    ((tuning.stopDepthBias * (stopAt - trace)) / seconds -
                        closing) *
                        readEffectiveMass(car, contact.arm, contact.normal),
                ) / wheels.length;
    }
    return wheelsDown;
}

/** Works out each touching wheel's tyre impulse for this substep, from the
 *  previous substep's steer angle, drive, brake and grip. */
function pushTyres(car: CarState, tuning: Tuning, seconds: number) {
    for (let index = 0; index < wheels.length; index++) {
        const wheel = wheels[index];
        const contact = contacts[index];
        if (!wheel || !contact?.isTouching) continue;
        readWheelAxle(car, wheel, axle);
        axle.addScaledVector(contact.normal, -axle.dot(contact.normal));
        if (axle.lengthSq() < 1e-12) continue;
        axle.normalize();
        rolling.crossVectors(contact.normal, axle).normalize();
        readPointVelocity(car, contact.arm, pointVelocity);
        const grip = readGrip(car, index);
        const side =
            -tuning.tyreSideDamping *
            pointVelocity.dot(axle) *
            readEffectiveMass(car, contact.arm, axle);
        let drive = 0;
        if (car.wheelDrive !== 0) drive = car.wheelDrive * seconds;
        else if (car.wheelBrake !== 0)
            drive =
                (MathUtils.clamp(
                    -pointVelocity.dot(rolling) * tuning.rollingBrakeGain,
                    -car.wheelBrake,
                    car.wheelBrake,
                ) *
                    seconds) /
                3;
        contact.friction
            .copy(rolling)
            .multiplyScalar(drive * grip.y)
            .addScaledVector(axle, ((side * grip.x * carMass) / 3) * seconds);
    }
}

/** The wheel's axle in the world, turned by the front wheels' steer
 *  angle, into `into`. */
function readWheelAxle(car: CarState, wheel: Readonly<Wheel>, into: Vector3) {
    into.copy(right);
    if (wheel.isFront && car.wheelSteer !== 0) {
        //  A right steer turns the axle about the car's down.
        steer.setFromAxisAngle(up, -car.wheelSteer);
        into.applyQuaternion(steer);
    }
    return into;
}

/** The next substep's powerslide, drive, brake, steer angle and grips,
 *  then the pull toward the court. */
function setWheels(
    car: CarState,
    controls: CarControls,
    tuning: Tuning,
    seconds: number,
    wheelsDown: number,
    forwardSpeed: number,
) {
    const speed = Math.abs(forwardSpeed);
    car.slide = MathUtils.clamp(
        car.slide +
            (controls.slide
                ? tuning.powerslideRampIn
                : -tuning.powerslideRampOut) *
                seconds,
        0,
        1,
    );
    const throttle = car.isBoosting ? 1 : clampAxis(controls.throttle);
    let drive = throttle;
    let brake = 0;
    if (!controls.slide) {
        if (Math.abs(throttle) >= throttleDeadZone) {
            if (
                speed > stoppingSpeed &&
                Math.sign(throttle) !== Math.sign(forwardSpeed)
            ) {
                brake = 1;
                if (speed > brakingSpeed) drive = 0;
            }
        } else {
            drive = 0;
            brake = speed < stoppingSpeed ? 1 : tuning.coastBrakeShare;
        }
    }
    let driveShare = readDriveShare(speed, tuning);
    if (wheelsDown < 3) driveShare /= 4;
    car.wheelDrive = (drive * tuning.throttleAcceleration * driveShare) / 4;
    car.wheelBrake = (brake * tuning.brakeDeceleration * 3) / 4;
    //  The grips read the wheels as the previous substep turned them.
    for (let index = 0; index < wheels.length; index++) {
        const wheel = wheels[index];
        const contact = contacts[index];
        if (!wheel || !contact?.isTouching) continue;
        readWheelAxle(car, wheel, axle);
        rolling.crossVectors(axle, contact.normal);
        lever.copy(wheel.hardpoint).applyQuaternion(car.rotation);
        readPointVelocity(car, lever, pointVelocity);
        const sideSpeed = Math.abs(pointVelocity.dot(axle));
        const slip =
            sideSpeed > slipSpeed
                ? sideSpeed / (Math.abs(pointVelocity.dot(rolling)) + sideSpeed)
                : 0;
        let sideGrip = readCurve(sideGripCurve, slip);
        let forwardGrip = 1;
        if (car.slide > 0) {
            sideGrip *= (powerslideSideFactor - 1) * car.slide + 1;
            forwardGrip *=
                (readCurve(powerslideForwardCurve, slip) - 1) * car.slide + 1;
        }
        if (throttle === 0) {
            const coast = readCurve(coastGripCurve, contact.normal.y);
            sideGrip *= coast;
            forwardGrip *= coast;
        }
        readGrip(car, index).set(sideGrip, forwardGrip);
    }
    let angle = readCurve(steerCurve, speed);
    if (car.slide > 0)
        angle += (readCurve(powerslideSteerCurve, speed) - angle) * car.slide;
    car.wheelSteer = angle * clampAxis(controls.steer);
    if (groundUp.lengthSq() === 0) return;
    //  The pull toward the court, more on a wall while the car drives.
    impulse.copy(groundUp).normalize();
    const isDriving = throttle !== 0 || speed > stoppingSpeed;
    const share =
        tuning.surfacePull +
        (isDriving ? tuning.wallPull * (1 - Math.abs(impulse.y)) : 0);
    pull.addScaledVector(impulse, -share);
}

/** The drive's share by forward speed: full at rest, tapering to its
 *  taper's share at the taper speed, and none past the drive's top. */
function readDriveShare(speed: number, tuning: Tuning) {
    const taper =
        tuning.throttleTaperAcceleration / tuning.throttleAcceleration;
    if (speed <= tuning.throttleTaperSpeed)
        return 1 + ((taper - 1) * speed) / tuning.throttleTaperSpeed;
    if (speed >= tuning.throttleTopSpeed) return 0;
    return (
        (taper * (tuning.throttleTopSpeed - speed)) /
        (tuning.throttleTopSpeed - tuning.throttleTaperSpeed)
    );
}

/** The roof's recovery: a press while the hull lies on a court facing up
 *  and the car is rolled past `roofRoll` pushes the car toward its roof's
 *  side and spins it about its nose back onto its wheels. */
function recoverFromRoof(
    car: CarState,
    isPress: boolean,
    tuning: Tuning,
    seconds: number,
) {
    if (isPress && car.isHullTouching && car.hullNormal.y > Math.SQRT1_2) {
        //  The roll about the nose from upright, by the roof's and the
        //  right side's heights: the engine's own arc cosine, the same to
        //  the bit on every page.
        const across = Math.sqrt(right.y * right.y + up.y * up.y);
        const roll =
            across > 0 ? arcCosine(MathUtils.clamp(up.y / across, -1, 1)) : 0;
        if (roll > roofRoll) {
            car.roofRecoverySubsteps = Math.ceil(
                ((tuning.roofRecoverySeconds * roll) / Math.PI) *
                    airSubstepsPerSecond -
                    1e-6,
            );
            car.roofRecoverySign = right.y < 0 ? 1 : -1;
            car.velocity.addScaledVector(up, -tuning.roofRecoverySpeed);
        }
    }
    if (car.roofRecoverySubsteps <= 0) return;
    //  About the nose, -z in the car's frame.
    car.angularVelocity.z -=
        car.roofRecoverySign * tuning.roofRecoveryTorque * seconds;
    car.roofRecoverySubsteps -= 1;
}

/** The side's recovery: with throttle on a car on some wheels or its
 *  hull, a pull toward the court and a turn of each of the roll and pitch
 *  axes toward the court's plane. */
function recoverFromSide(
    car: CarState,
    tuning: Tuning,
    seconds: number,
    wheelsDown: number,
) {
    if (wheelsDown > 0) impulse.copy(groundUp).normalize();
    else impulse.copy(car.hullNormal);
    if (impulse.lengthSq() === 0) return;
    car.velocity.addScaledVector(impulse, -tuning.sideRecoveryForce * seconds);
    crossRight.crossVectors(forward, impulse);
    crossForward.crossVectors(impulse, crossRight);
    const rightShare = 1 - MathUtils.clamp(right.dot(crossRight), 0, 1);
    const forwardShare = 1 - MathUtils.clamp(forward.dot(crossForward), 0, 1);
    //  Each axis turns its high end down toward the court.
    turn.copy(forward)
        .multiplyScalar((right.dot(impulse) >= 0 ? 1 : -1) * rightShare)
        .addScaledVector(
            right,
            (forward.dot(impulse) >= 0 ? -1 : 1) * forwardShare,
        )
        .multiplyScalar(tuning.sideRecoveryTorque * seconds);
    inverse.copy(car.rotation).invert();
    car.angularVelocity.add(turn.applyQuaternion(inverse));
}

/** Applies each touching wheel's spring and stop at its contact, every
 *  force worked out before any applies. */
function pushSprings(car: CarState, seconds: number) {
    for (const contact of contacts) {
        if (!contact.isTouching || contact.force === 0) continue;
        impulse
            .copy(contact.normal)
            .multiplyScalar(contact.force * seconds + contact.stop);
        applyImpulse(car, contact.arm, impulse);
    }
}

/** Solves the hull's corners against the court's shell and the half's net
 *  on the speeds, in fixed passes: no closing speed but a bounce, and
 *  friction within its cone. The position repair goes into
 *  `repairVelocity` and `repairSpin` apart, which move the pose this
 *  substep alone. Records the hull's contact for the recoveries. */
function solveHull(
    car: CarState,
    position: Readonly<Vector3>,
    court: CarCourt,
    tuning: Tuning,
    seconds: number,
) {
    repairVelocity.set(0, 0, 0);
    repairSpin.set(0, 0, 0);
    let count = 0;
    let deepest = Infinity;
    car.isHullTouching = false;
    for (const corner of strikeBoxCorners)
        for (let surface = 0; surface < 2; surface++) {
            lever.copy(corner).applyQuaternion(car.rotation);
            at.copy(lever).add(position);
            if (surface === 0) measureShell(court.surface, at, hit);
            else measureNet(court.surface, court.side, at, hit);
            if (hit.clearance >= contactMargin) continue;
            const contact = hullContacts[count++];
            if (!contact) continue;
            contact.arm.copy(lever);
            contact.normal.fromArray(hit.normal);
            contact.clearance = hit.clearance;
            if (hit.clearance < deepest) {
                deepest = hit.clearance;
                car.isHullTouching = true;
                car.hullNormal.copy(contact.normal);
            }
            prepareContact(car, contact, tuning, seconds);
        }
    for (let pass = 0; pass < hullPasses; pass++)
        for (let index = 0; index < count; index++) {
            const contact = hullContacts[index];
            if (contact) solveContact(car, contact, tuning, seconds);
        }
}

/** Works out a hull contact's target speed, its friction's axes and its
 *  effective masses before the passes. */
function prepareContact(
    car: CarState,
    contact: HullContact,
    tuning: Tuning,
    seconds: number,
) {
    const { arm, normal } = contact;
    readPointVelocity(car, arm, pointVelocity);
    const closing = pointVelocity.dot(normal);
    tickStrike = Math.max(tickStrike, -closing);
    const bounce = closing < -bounceSpeed ? -tuning.hullBounce * closing : 0;
    //  A corner still clear may close the gap this substep and no more.
    contact.target =
        contact.clearance > 0 ? bounce - contact.clearance / seconds : bounce;
    contact.tangent.copy(pointVelocity).addScaledVector(normal, -closing);
    if (contact.tangent.lengthSq() < 1e-12)
        contact.tangent.set(normal.y, normal.z, normal.x).cross(normal);
    contact.tangent.normalize();
    contact.bitangent.crossVectors(normal, contact.tangent);
    contact.normalMass = readEffectiveMass(car, arm, normal);
    contact.tangentMass = readEffectiveMass(car, arm, contact.tangent);
    contact.bitangentMass = readEffectiveMass(car, arm, contact.bitangent);
    contact.normalImpulse = 0;
    contact.tangentImpulse = 0;
    contact.bitangentImpulse = 0;
    contact.repairImpulse = 0;
}

/** One pass over one hull contact: its normal impulse, its friction, and
 *  its position repair apart. */
function solveContact(
    car: CarState,
    contact: HullContact,
    tuning: Tuning,
    seconds: number,
) {
    const { arm, normal, tangent, bitangent } = contact;
    readPointVelocity(car, arm, pointVelocity);
    const normalImpulse = Math.max(
        0,
        contact.normalImpulse +
            (contact.target - pointVelocity.dot(normal)) * contact.normalMass,
    );
    impulse.copy(normal).multiplyScalar(normalImpulse - contact.normalImpulse);
    contact.normalImpulse = normalImpulse;
    applyImpulse(car, arm, impulse);
    //  Friction within its cone.
    readPointVelocity(car, arm, pointVelocity);
    let tangentImpulse =
        contact.tangentImpulse -
        pointVelocity.dot(tangent) * contact.tangentMass;
    let bitangentImpulse =
        contact.bitangentImpulse -
        pointVelocity.dot(bitangent) * contact.bitangentMass;
    const most = tuning.hullFriction * contact.normalImpulse;
    const size = Math.sqrt(
        tangentImpulse * tangentImpulse + bitangentImpulse * bitangentImpulse,
    );
    if (size > most) {
        tangentImpulse *= most / size;
        bitangentImpulse *= most / size;
    }
    impulse
        .copy(tangent)
        .multiplyScalar(tangentImpulse - contact.tangentImpulse)
        .addScaledVector(
            bitangent,
            bitangentImpulse - contact.bitangentImpulse,
        );
    contact.tangentImpulse = tangentImpulse;
    contact.bitangentImpulse = bitangentImpulse;
    applyImpulse(car, arm, impulse);
    if (contact.clearance >= 0) return;
    //  The repair: the depth's share out this substep, on its own speeds.
    readPointVelocity(car, arm, pointVelocity, repairVelocity, repairSpin);
    const repairImpulse = Math.max(
        0,
        contact.repairImpulse +
            ((-repairShare * contact.clearance) / seconds -
                pointVelocity.dot(normal)) *
                contact.normalMass,
    );
    impulse.copy(normal).multiplyScalar(repairImpulse - contact.repairImpulse);
    contact.repairImpulse = repairImpulse;
    applyImpulse(car, arm, impulse, repairVelocity, repairSpin);
}

/** The sprung car's rest on a flat floor for each set of the numbers it
 *  reads: its centre's height and its attitude facing -z. */
const rests = new Map<string, { height: number; attitude: Quaternion }>();
/** The rests kept: the tuning and headings of the latest resets, so a
 *  long tuning session lets the old ones go. */
const restsMost = 32;
/** A car facing -z, level. */
const noTurn: Readonly<Quaternion> = new Quaternion();

/** Ticks a settled record must hold still for to count as at rest, so a
 *  slow creep under heavy damping is not taken for rest. */
const restHoldTicks = 60;
/** The most ticks a settle may take: 20 s, past any legal tuning's. */
const restMostTicks = 1200;

/** The rest of the sprung car on a flat floor for `tuning`, set down
 *  level at the attitude `level`: its centre's height and its attitude,
 *  worked out once for each set of the numbers it reads. Each heading has
 *  its own, since the record's rounding of the attitude differs by it. */
export function readRest(
    tuning: Readonly<Tuning>,
    level: Readonly<Quaternion> = noTurn,
) {
    const key = [
        tuning.carGravity,
        tuning.springStiffness,
        tuning.springCompressionDamping,
        tuning.springReboundDamping,
        tuning.surfacePull,
        tuning.tiltGainCutoff,
        tuning.stopDepthBias,
        level.x,
        level.y,
        level.z,
        level.w,
    ].join();
    let rest = rests.get(key);
    if (rest) rests.delete(key);
    else rest = findRest(tuning, level, key);
    //  The latest last, the oldest past the bound dropped.
    rests.set(key, rest);
    for (const oldest of rests.keys()) {
        if (rests.size <= restsMost) break;
        rests.delete(oldest);
    }
    return rest;
}

/** Sets the sprung car `car` down at rest where it stands, on a flat floor,
 *  level at the heading it has: the height and the attitude its springs
 *  settle it at, so a car spawns at a fixed point and the page and the
 *  room hold it still from its first tick. */
export function placeAtRest(car: CarState, tuning: Tuning) {
    const rest = readRest(tuning, car.rotation);
    car.centre.y = rest.height;
    car.rotation.copy(rest.attitude);
}

/** The rest of a car on `tuning`'s floor. The springs' damping moves no
 *  rest, so the settle runs at the defaults' damping, which settles every
 *  legal stiffness, until its pose holds. A fresh, still record at that
 *  pose then steps under the tuning's own damping, and from wherever it
 *  holds still again, until a fresh record holds still from its first
 *  tick: the pose a spawned car keeps. */
function findRest(
    tuning: Readonly<Tuning>,
    level: Readonly<Quaternion>,
    key: string,
) {
    const settling: Tuning = {
        ...tuning,
        springCompressionDamping: tuningDefaults.springCompressionDamping,
        springReboundDamping: tuningDefaults.springReboundDamping,
    };
    const floor: CarCourt = {
        surface: buildArenaSurface(readArenaNumbers(tuning)),
        side: Side.Orange,
    };
    const at = new Vector3(-tuning.arenaLength / 4, sprungSpawnHeight, 0);
    let probe = createCarState(0, { bars: tuning, at });
    probe.rotation.copy(level);
    holdStill(probe, floor, settling, false);
    let ticks = 0;
    for (;;) {
        const fresh = createCarState(0, { bars: tuning, at: probe.centre });
        fresh.rotation.copy(probe.rotation);
        const taken = holdStill(fresh, floor, tuning, true);
        probe = fresh;
        if (taken === restHoldTicks) break;
        ticks += taken;
        if (ticks > restMostTicks)
            throw new Error(
                `The sprung car found no rest in ${restMostTicks} ticks at ${key}.`,
            );
    }
    return { height: probe.centre.y, attitude: probe.rotation.clone() };
}

/** Steps `car` with no input until its pose holds still to the bit, and
 *  its speeds at zero where `isStopped` asks, for `restHoldTicks` ticks in
 *  a row, or for `restMostTicks` at most. Answers the ticks it took. */
function holdStill(
    car: CarState,
    floor: CarCourt,
    tuning: Tuning,
    isStopped: boolean,
) {
    let held = 0;
    let ticks = 0;
    while (held < restHoldTicks && ticks <= restMostTicks) {
        const before = JSON.stringify([car.centre, car.rotation]);
        stepSprungCar(car, restingControls, floor, tuning, 0, 1 / 60);
        ticks++;
        const isStill =
            JSON.stringify([car.centre, car.rotation]) === before &&
            (!isStopped ||
                (car.velocity.lengthSq() === 0 &&
                    car.angularVelocity.lengthSq() === 0));
        held = isStill ? held + 1 : 0;
    }
    return ticks;
}
