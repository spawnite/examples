import { Vector3, type QuaternionLike, type Vector3Like } from "three";
import type { ArenaSurface } from "../arena/surface";
import { traceWheel, wheels, type CarCourt, type Wheel } from "../car/sprung";
import { Side } from "../rules/sides";
import { seaLevel } from "../arena/coast";
import type {
    CircuitLayout,
    CourseDecks,
    CourseGate,
    CoursePad,
} from "./activity";
import { measureCourseFloor, seaReach } from "./courseGround";

//  The flight course's referee, pure so the room and a flown test read the
//  same rules: a ring passed, a deck under the car, a touch of anything
//  else, the sea close under it, and the circuit's bounds. A deck's top is
//  the only ground: the sand, the rock and a deck's side send the car back
//  on a touch, and the sea before one, so it never reads as a floor.

/** How far past a pad's edge a wheel or the car's centre still stands
 *  on it, metres: about half the car's length, so a car that comes down
 *  across the edge is spared. The finish takes a wheel on the pad itself. */
export const padEdgeAllowance = 0.6;
/** How near level a touch must be to be a deck's top and not its side:
 *  the least upward part of the normal where the car meets it. */
const levelUpright = 0.7;
/** How far under a deck's top a wheel's touch still counts as on it,
 *  metres: its rounded edge, and no further down its side. */
const deckTopReach = 0.5;

/** What the referee reads of a car: its record's fields as the room's
 *  trait and a test's stepped state both hold them. */
export interface CourseCar {
    centre: Vector3Like;
    previousPosition: Vector3Like;
    rotation: QuaternionLike;
    isHullTouching: boolean;
    hullNormal: Vector3Like;
}

//  Scratch, written before every read.
const towardFrom = new Vector3();
const towardTo = new Vector3();
const crossing = new Vector3();
const contact = { point: new Vector3(), normal: new Vector3() };
let traceCourt: CarCourt | null = null;

/** The court a wheel's trace reads, `surface` written into one record. */
function readTraceCourt(surface: ArenaSurface) {
    traceCourt ??= { surface, side: Side.Orange };
    traceCourt.surface = surface;
    return traceCourt;
}

/** Whether `wheel` of `car` reaches the court, its contact in `contact`. */
function isWheelDown(car: CourseCar, wheel: Wheel, surface: ArenaSurface) {
    return (
        traceWheel(car, car.centre, wheel, readTraceCourt(surface), contact) >=
        0
    );
}

/** Whether the car's centre, moving from `from` to `to` this tick, crossed
 *  `gate`'s hole along its normal: its plane from behind to in front,
 *  inside its clear radius. A ring never collides, so a crossing outside
 *  the hole or the wrong way counts for nothing. */
export function isThroughGate(
    from: Vector3Like,
    to: Vector3Like,
    gate: CourseGate,
): boolean {
    const [nx, ny, nz] = gate.normal;
    towardFrom.set(from.x, from.y, from.z).sub(readCenter(gate));
    towardTo.set(to.x, to.y, to.z).sub(readCenter(gate));
    const before = towardFrom.x * nx + towardFrom.y * ny + towardFrom.z * nz;
    const after = towardTo.x * nx + towardTo.y * ny + towardTo.z * nz;
    if (!(before < 0 && after >= 0)) return false;
    const share = before / (before - after);
    crossing.copy(towardFrom).lerp(towardTo, share);
    const radius = gate.aperture / 2;
    return crossing.lengthSq() <= radius * radius;
}

const center = new Vector3();

function readCenter(gate: CourseGate) {
    return center.fromArray(gate.center);
}

/** Whether `point` lies on `pad` from above, its edge allowance in. */
export function isOverPad(pad: CoursePad, point: Vector3Like): boolean {
    return isWithinPad(pad, point, padEdgeAllowance);
}

/** How far over a deck's top a car's centre stands at rest on it, at
 *  most, metres: a car's height with its springs out. */
const padStandReach = 2;

/** Whether a car whose centre is at `point` stands on `pad`'s top: over
 *  it and at its height, not on the sea, the rock or the sand under or
 *  beside it. */
export function isStandingOnPad(pad: CoursePad, point: Vector3Like): boolean {
    const height = point.y - pad.center[1];
    return isOverPad(pad, point) && height >= 0 && height <= padStandReach;
}

/** How far under a deck's top a landing car's centre may come for a
 *  tick, metres: a fall at the most speed the air gives, 23 m/s, presses
 *  it about 0.01 m under before the car's step lifts it, and one tick's
 *  fall at that speed is 0.38 m. */
const landingSink = 0.5;

/** Whether a car whose hull touches at `point` sits on `pad`'s top: over
 *  it and at its height, or pressed a little into it on a hard landing. */
function isHullOnPad(pad: CoursePad, point: Vector3Like) {
    const height = point.y - pad.center[1];
    return (
        isOverPad(pad, point) &&
        height >= -landingSink &&
        height <= padStandReach
    );
}

/** Whether `pad` is one of `layout`'s decks whose top `point` reaches by
 *  `isOnTop`. */
function isOnAnyDeck(
    layout: CourseDecks,
    point: Vector3Like,
    isOnTop: (pad: CoursePad, point: Vector3Like) => boolean,
) {
    return (
        isOnTop(layout.startPad, point) ||
        isOnTop(layout.endPad, point) ||
        (!!layout.nextPad && isOnTop(layout.nextPad, point))
    );
}

/** Whether a touch at `point` is on `pad`'s top: over it, edge allowance
 *  in, and at its height, not down its side. */
function isOnPadTop(pad: CoursePad, point: Vector3Like) {
    return (
        isOverPad(pad, point) &&
        Math.abs(point.y - pad.center[1]) <= deckTopReach
    );
}

function isWithinPad(pad: CoursePad, point: Vector3Like, edge: number) {
    return (
        Math.abs(point.x - pad.center[0]) <= pad.size[0] / 2 + edge &&
        Math.abs(point.z - pad.center[2]) <= pad.size[1] / 2 + edge
    );
}

/** What the car touches this tick, from each wheel's own trace and the
 *  hull's contact. */
export interface CourseTouch {
    /** Wheels that reach the ground. */
    wheelsDown: number;
    /** A wheel, or the hull, on anything but a deck's top: the sea, the
     *  sand, the rock, a deck's side or the arena. */
    isOffDeck: boolean;
    /** A wheel on the end pad itself, not on the roof above it. */
    isOnEndPad: boolean;
}

const touch: CourseTouch = {
    wheelsDown: 0,
    isOffDeck: false,
    isOnEndPad: false,
};

/** What `car` touches on `surface`, traced at its pose as the car's own
 *  step traces its wheels, written into one record the next read
 *  overwrites. A roof or a side on the end pad is no finish, nor is a
 *  wheel on the arena's roof above it, and one wheel off the decks is a
 *  touch off them. The next circuit's deck is a deck like the others. */
export function readCourseTouch(
    car: CourseCar,
    layout: CourseDecks,
    surface: ArenaSurface,
): Readonly<CourseTouch> {
    touch.wheelsDown = 0;
    touch.isOffDeck = false;
    touch.isOnEndPad = false;
    for (let index = 0; index < wheels.length; index++) {
        const wheel = wheels[index];
        if (!wheel || !isWheelDown(car, wheel, surface)) continue;
        touch.wheelsDown++;
        const isLevel = contact.normal.y >= levelUpright;
        if (
            isLevel &&
            isWithinPad(layout.endPad, contact.point, 0) &&
            isOnPadTop(layout.endPad, contact.point)
        )
            touch.isOnEndPad = true;
        else if (!isLevel || !isOnAnyDeck(layout, contact.point, isOnPadTop))
            touch.isOffDeck = true;
    }
    if (
        car.isHullTouching &&
        !(
            car.hullNormal.y >= levelUpright &&
            isOnAnyDeck(layout, car.centre, isHullOnPad)
        )
    )
        touch.isOffDeck = true;
    return touch;
}

/** Whether `point` is low over the sea: open water under it, off every
 *  one of `layout`'s decks, and at or within the sea's reach of its
 *  surface, as `holdOverSea` holds a car there. The sand and the rock are
 *  read by their touch. */
export function isOverSea(layout: CourseDecks, point: Vector3Like): boolean {
    return (
        point.y - seaLevel <= seaReach &&
        measureCourseFloor(point.x, point.z) <= seaLevel &&
        !isOnAnyDeck(layout, point, isWithinDeck)
    );
}

/** Whether `point` lies within `pad`'s footprint. */
function isWithinDeck(pad: CoursePad, point: Vector3Like) {
    return isWithinPad(pad, point, 0);
}

/** A circuit's bounds: its decks' and rings' extent and a margin round
 *  them, on the sand's plane, and a ceiling over the highest. */
export interface CourseBounds {
    min: readonly [number, number];
    max: readonly [number, number];
    ceiling: number;
}

/** How far past a circuit's decks and rings its bounds reach, metres: a
 *  car is lost only far out over the bay, never for flying wide of a
 *  ring, as the ring maps send a car back only off the map. */
const boundsMargin = 150;
/** How far over its highest deck or ring a circuit's ceiling stands,
 *  metres: past any climb a ring asks for, with the lift unlimited. */
const ceilingMargin = 100;

const boundsByLayout = new WeakMap<object, CourseBounds>();

/** `layout`'s bounds, kept for the layout. */
export function readCourseBounds(layout: CircuitLayout): CourseBounds {
    const kept = boundsByLayout.get(layout);
    if (kept) return kept;
    const min = [Infinity, Infinity];
    const max = [-Infinity, -Infinity];
    let top = -Infinity;
    //  `half` across the sand's plane, and `highest` up: a deck's top is
    //  its centre's height, whatever its width.
    const reach = (x: number, z: number, half: number, highest: number) => {
        min[0] = Math.min(min[0], x - half);
        min[1] = Math.min(min[1], z - half);
        max[0] = Math.max(max[0], x + half);
        max[1] = Math.max(max[1], z + half);
        top = Math.max(top, highest);
    };
    for (const pad of [layout.startPad, layout.endPad, layout.nextPad]) {
        if (!pad) continue;
        const [x, y, z] = pad.center;
        reach(x, z, Math.max(pad.size[0], pad.size[1]) / 2, y);
    }
    for (const { center, aperture } of layout.gates)
        reach(center[0], center[2], aperture / 2, center[1] + aperture / 2);
    const bounds: CourseBounds = {
        min: [min[0] - boundsMargin, min[1] - boundsMargin],
        max: [max[0] + boundsMargin, max[1] + boundsMargin],
        ceiling: top + ceilingMargin,
    };
    boundsByLayout.set(layout, bounds);
    return bounds;
}

/** Whether `point` has left `layout`'s bounds: past their sides or over
 *  their ceiling. The sea catches a car that drops. */
export function isOutsideCourse(
    layout: CircuitLayout,
    point: Vector3Like,
): boolean {
    const { min, max, ceiling } = readCourseBounds(layout);
    return (
        point.x < min[0] ||
        point.x > max[0] ||
        point.z < min[1] ||
        point.z > max[1] ||
        point.y > ceiling
    );
}

/** Whether `car` is off `layout`'s course: low over the sea, past its
 *  bounds, or touching anything but a deck's top. */
export function isOffCourse(
    car: CourseCar,
    layout: CircuitLayout,
    surface: ArenaSurface,
): boolean {
    return (
        isOverSea(layout, car.centre) ||
        isOutsideCourse(layout, car.centre) ||
        readCourseTouch(car, layout, surface).isOffDeck
    );
}

/** Whether `car` has left the court: no wheel and no hull on it. */
export function isAirborne(car: CourseCar, surface: ArenaSurface): boolean {
    if (car.isHullTouching) return false;
    for (let index = 0; index < wheels.length; index++) {
        const wheel = wheels[index];
        if (wheel && isWheelDown(car, wheel, surface)) return false;
    }
    return true;
}

/** What the referee calls on one tick of a running circuit. */
export enum CourseCall {
    None = "none",
    /** The car went through the ring to take. */
    Passed = "passed",
    /** The car came low over the sea, touched anything but a deck's top,
     *  or left the bounds. */
    Restart = "restart",
    /** The car came down on the end pad after the last ring. */
    Finish = "finish",
}

/** The run so far, as the referee reads it. */
export interface CourseRunRead {
    gateIndex: number;
    /** Whether a touch off the decks, or leaving the bounds, restarts the
     *  run: the tuning's `courseSandRestarts`. */
    isSandRestart: boolean;
}

/** What the referee reads beside the car: the circuit, the run so far
 *  and the court the car steps on. */
export interface CourseRefereeOptions {
    layout: CircuitLayout;
    run: CourseRunRead;
    surface: ArenaSurface;
}

/** The referee's call on `car`'s tick: a ring passed, the finish or a
 *  restart, in that order, so a car that goes through the last ring and
 *  lands in one tick still finishes on the next. A restart takes no
 *  take-off: a car rolled off its deck's edge comes down to the sea or the
 *  deck's side first. */
export function refereeCourse(
    car: CourseCar,
    { layout, run, surface }: CourseRefereeOptions,
): CourseCall {
    const gate = layout.gates[run.gateIndex];
    if (gate && isThroughGate(car.previousPosition, car.centre, gate))
        return CourseCall.Passed;
    const { isOffDeck, isOnEndPad } = readCourseTouch(car, layout, surface);
    if (!gate && isOnEndPad) return CourseCall.Finish;
    if (
        run.isSandRestart &&
        (isOffDeck ||
            isOverSea(layout, car.centre) ||
            isOutsideCourse(layout, car.centre))
    )
        return CourseCall.Restart;
    return CourseCall.None;
}
