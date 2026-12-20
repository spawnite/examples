import {
    cosine,
    measureLength,
    quaternionToYaw,
    sine,
    type World,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import type { OpenGround } from "../arena/surface";
import {
    CourseId,
    findPracticeActivity,
    FlightCourseTrait,
    PracticeActivity,
    readPracticeActivity,
    type CourseGate,
    type CoursePad,
    type FlightCourse,
} from "./activity";
import {
    courseGround,
    coursePlatforms,
    readCircuitGround,
} from "./courseGround";
import { readAppliedKey } from "../tuning/tuning";
import type { PracticeProgress } from "./progress";

//  The flight course's circuits outdoors, over the beach and the bay: rings
//  to fly through in order from one platform to the next, each end
//  platform the next circuit's start. The layouts are drawn for the
//  outdoor course, then corrected from flown runs as
//  `test/practice/courseFlights.test.ts` records.

/** The circuits built, in the picker's order. The reserved
 *  `CourseId.FullFlight` is not built until its layout exists, so the room
 *  refuses it. Listing an id here builds it: the types then ask for its
 *  plan, its layout, its words and its flown times, so it cannot be listed
 *  without them. */
export const builtCourses = [
    CourseId.BayFirstFlight,
    CourseId.BaySteps,
    CourseId.BayLongReach,
    CourseId.BayPierRun,
    CourseId.BayShoreline,
    CourseId.BayGrandLap,
] as const;

export type BuiltCourseId = (typeof builtCourses)[number];

/** Whether the picker shows stars from the two times below: off, it shows
 *  a clear's tick alone. */
export const isCourseStars = true;

/** The times a circuit's stars are earned under, seconds. A clear earns
 *  one, a time under `targetSeconds` two and under `topSeconds` three.
 *  Estimates, as Trackmania sets its medals from its author's run by ratio:
 *  the top time is 115% of a clean scripted run flown through the page and
 *  the target 160%, each rounded up to a tenth of a second. A play check
 *  corrects them. */
export interface CourseTimes {
    targetSeconds: number;
    topSeconds: number;
}

/** A ring as the layout writes it: its centre, its clear hole and, for a
 *  ring lying flat, the way it is flown through. */
interface RingPlan {
    at: readonly [number, number, number];
    hole: number;
    flat?: FlatRing;
}

/** Which way a ring lying flat is flown through. */
export enum FlatRing {
    Up = "up",
    Down = "down",
}

interface CoursePlan {
    id: BuiltCourseId;
    /** Where the car faces on the start pad, as a direction on the sand. */
    facing: readonly [number, number];
    startPad: CoursePad;
    endPad: CoursePad;
    rings: readonly RingPlan[];
    times: CourseTimes;
}

/** A ring's tube radius as a share of its middle radius, so a larger hole
 *  draws a heavier rim and the rim's weight reads as the ring's size. */
export const ringTubeShare = 0.08;

/** The radius of the middle of `aperture`'s rim: its hole is the clear
 *  diameter inside the tube. */
export function readRingRadius(aperture: number) {
    return aperture / 2 / (1 - ringTubeShare);
}

/** The radius of `aperture`'s rim at its outer edge, where its clearance
 *  from the court is read. */
export function readRingOuterRadius(aperture: number) {
    return readRingRadius(aperture) * (1 + ringTubeShare);
}

/** How far inside its pad's back edge the car's centre starts, metres:
 *  a car's length, so a car facing across a corner stands on the deck. */
const spawnInset = 4;

/** The steepest a standing ring tilts to face the line through it, so a
 *  climb or a dive meets an open hole and a ring never lies near flat:
 *  35°, as the sine and cosine of its angle. */
const steepestTiltSine = sine((35 * Math.PI) / 180);
const steepestTiltCosine = cosine((35 * Math.PI) / 180);

const facingTurn = new Quaternion();
const nose = new Vector3(0, 0, -1);
const facingAt = new Vector3();

/** The car's yaw for a heading on the sand: radians about +y from -z. */
export function readFacingYaw([x, z]: readonly [number, number]) {
    facingAt.set(x, 0, z).normalize();
    return quaternionToYaw(facingTurn.setFromUnitVectors(nose, facingAt));
}

/** A standing ring's normal: halfway between the leg into it and the leg
 *  out of it, so it faces the turn it sits in, its tilt held to 35°. */
function aimRing(
    before: readonly [number, number, number],
    at: readonly [number, number, number],
    after: readonly [number, number, number],
): [number, number, number] {
    const into = readLeg(before, at);
    const out = readLeg(at, after);
    const aim = into.add(out).normalize();
    const level = measureLength(aim.x, aim.z);
    if (Math.abs(aim.y) > steepestTiltSine) {
        const across = steepestTiltCosine / level;
        aim.set(
            aim.x * across,
            Math.sign(aim.y) * steepestTiltSine,
            aim.z * across,
        );
    }
    return [aim.x, aim.y, aim.z];
}

/** The unit direction from `from` to `to`. */
function readLeg(
    from: readonly [number, number, number],
    to: readonly [number, number, number],
) {
    return new Vector3(
        to[0] - from[0],
        to[1] - from[1],
        to[2] - from[2],
    ).normalize();
}

function buildGates(plan: CoursePlan): CourseGate[] {
    const { rings, startPad, endPad } = plan;
    return rings.map((ring, index) => {
        const before =
            index === 0
                ? ([
                      startPad.center[0],
                      ring.at[1],
                      startPad.center[2],
                  ] as const)
                : rings[index - 1].at;
        const after =
            index === rings.length - 1
                ? ([endPad.center[0], ring.at[1], endPad.center[2]] as const)
                : rings[index + 1].at;
        const normal: [number, number, number] = ring.flat
            ? [0, ring.flat === FlatRing.Up ? 1 : -1, 0]
            : aimRing(before, ring.at, after);
        return { center: ring.at, normal, aperture: ring.hole };
    });
}

const { beach, pontoon, lighthouse, wheel, pier } = coursePlatforms;

const plans: Readonly<Record<BuiltCourseId, CoursePlan>> = {
    [CourseId.BayFirstFlight]: {
        //  Off the shallows, a level line over the water, land on the
        //  pontoon.
        id: CourseId.BayFirstFlight,
        facing: [-1, -0.05],
        startPad: beach,
        endPad: pontoon,
        rings: [
            { at: [-46, 8, -63], hole: 10 },
            { at: [-55, 8, -63.5], hole: 10 },
            { at: [-66, 7.5, -64], hole: 10 },
        ],
        //  From the search's fastest line, 4.57 s on the car's own
        //  step, until a run flown through the page sets them.
        times: { targetSeconds: 7.4, topSeconds: 5.3 },
    },
    [CourseId.BaySteps]: {
        //  Climb in steps round the lighthouse's rock to a high deck.
        id: CourseId.BaySteps,
        facing: [-0.2, -1],
        startPad: pontoon,
        endPad: lighthouse,
        rings: [
            { at: [-80, 7, -75], hole: 8 },
            { at: [-83, 10, -84], hole: 8 },
            { at: [-86, 13.5, -93], hole: 8 },
            { at: [-91, 18, -99], hole: 8 },
        ],
        //  From the search's fastest line, 5.33 s on the car's own
        //  step, until a run flown through the page sets them.
        times: { targetSeconds: 8.6, topSeconds: 6.2 },
    },
    [CourseId.BayLongReach]: {
        //  A long open leg over the bay on both bars, then a tight run of
        //  rings past the pier's wheel to a deck beside it.
        id: CourseId.BayLongReach,
        facing: [1, 0],
        startPad: lighthouse,
        endPad: wheel,
        rings: [
            { at: [-30, 15, -104], hole: 10 },
            { at: [40, 13, -110], hole: 10 },
            { at: [104, 10, -118], hole: 8 },
            { at: [112, 10, -127], hole: 7 },
            { at: [117, 8, -138], hole: 7 },
        ],
        //  From the search's fastest line, 18.22 s on the car's own
        //  step, until a run flown through the page sets them.
        times: { targetSeconds: 29.2, topSeconds: 21 },
    },
    [CourseId.BayPierRun]: {
        //  Out along the pier's west side, low past its posts, round its
        //  sea end in one tight turn and back up its east side, past the
        //  wheel's rim, to a deck short of the mole.
        id: CourseId.BayPierRun,
        facing: [0.84, -0.54],
        startPad: wheel,
        endPad: pier,
        rings: [
            { at: [150.2, 6.5, -164.1], hole: 9 },
            { at: [165.6, 6, -186.6], hole: 8 },
            { at: [183.3, 6, -209.2], hole: 8 },
            { at: [206.4, 6, -215.7], hole: 8 },
            { at: [211.1, 6, -193.4], hole: 8 },
            { at: [201.6, 7, -164.7], hole: 8 },
            { at: [193.9, 7, -135.1], hole: 9 },
        ],
        //  From the search's fastest line, 23.22 s on the car's own
        //  step, until a run flown through the page sets them.
        times: { targetSeconds: 37.2, topSeconds: 26.8 },
    },
    [CourseId.BayShoreline]: {
        //  Over the pier where it leaves the beach, then low along the
        //  surf, weaving in and out from the sand, to the beach deck.
        id: CourseId.BayShoreline,
        facing: [-0.92, 0.38],
        startPad: pier,
        endPad: beach,
        rings: [
            { at: [132.7, 16, -78.1], hole: 10 },
            { at: [100, 6.5, -57], hole: 9 },
            { at: [75, 6.5, -67], hole: 9 },
            { at: [50, 6.5, -56], hole: 9 },
            { at: [25, 6.5, -67], hole: 9 },
            { at: [0, 6.5, -58], hole: 9 },
        ],
        //  From the search's fastest line, 28.07 s on the car's own
        //  step, until a run flown through the page sets them.
        times: { targetSeconds: 45, topSeconds: 32.3 },
    },
    [CourseId.BayGrandLap]: {
        //  The bay round: off the beach deck round the lighthouse's
        //  islet, the long leg across the bay, round the pier's end and up
        //  its east side, then high over the beach and the court and down
        //  to the deck it started on.
        id: CourseId.BayGrandLap,
        facing: [-1, -0.15],
        startPad: beach,
        endPad: beach,
        rings: [
            { at: [-62, 7, -66], hole: 10 },
            { at: [-98, 11, -48], hole: 10 },
            { at: [-142, 12, -70], hole: 10 },
            { at: [-124, 10, -118], hole: 10 },
            { at: [-72, 9, -128], hole: 10 },
            { at: [-20, 10, -142], hole: 10 },
            { at: [35, 10, -156], hole: 10 },
            { at: [90, 10, -172], hole: 10 },
            { at: [140, 9, -196], hole: 10 },
            { at: [180.5, 8, -217.2], hole: 10 },
            { at: [209.9, 8, -227.3], hole: 10 },
            { at: [222.7, 9, -198.8], hole: 10 },
            { at: [208.8, 10, -161.1], hole: 10 },
            { at: [193.6, 12, -120.7], hole: 10 },
            { at: [150, 18, -60], hole: 10 },
            { at: [90, 26, -30], hole: 10 },
            { at: [35, 33, -8], hole: 10 },
            { at: [-28, 33, -30], hole: 10 },
            { at: [-38, 13, -52], hole: 10 },
        ],
        //  From the search's fastest line, 89.73 s on the car's own
        //  step, until a run flown through the page sets them.
        times: { targetSeconds: 143.6, topSeconds: 103.2 },
    },
};

/** A built circuit: its layout as the contract types it, its times, and
 *  the next circuit's end deck, which stands while it runs. */
export interface CourseLayout extends FlightCourse {
    id: BuiltCourseId;
    times: CourseTimes;
    nextPad: CoursePad | null;
}

function buildCourse(plan: CoursePlan): CourseLayout {
    const next = findNextCourse(plan.id);
    return {
        id: plan.id,
        startPad: { ...plan.startPad, yaw: readFacingYaw(plan.facing) },
        endPad: plan.endPad,
        gates: buildGates(plan),
        times: plan.times,
        //  Each circuit's end deck is the next one's start, so the deck
        //  after this circuit's end is the next circuit's own end.
        nextPad: next ? plans[next].endPad : null,
    };
}

/** Every built circuit, by id. */
export const courseLayouts: Readonly<Record<BuiltCourseId, CourseLayout>> =
    Object.freeze({
        [CourseId.BayFirstFlight]: buildCourse(plans[CourseId.BayFirstFlight]),
        [CourseId.BaySteps]: buildCourse(plans[CourseId.BaySteps]),
        [CourseId.BayLongReach]: buildCourse(plans[CourseId.BayLongReach]),
        [CourseId.BayPierRun]: buildCourse(plans[CourseId.BayPierRun]),
        [CourseId.BayShoreline]: buildCourse(plans[CourseId.BayShoreline]),
        [CourseId.BayGrandLap]: buildCourse(plans[CourseId.BayGrandLap]),
    });

/** The most rings any built circuit holds, which the view draws room
 *  for. */
export const mostCourseRings = Math.max(
    ...builtCourses.map((id) => courseLayouts[id].gates.length),
);

/** Whether `id` is a circuit the game builds. */
export function isBuiltCourse(id: CourseId): id is BuiltCourseId {
    return (builtCourses as readonly CourseId[]).includes(id);
}

/** `id`'s layout, or null for an id reserved and not built. */
export function findCourse(id: CourseId): CourseLayout | null {
    return isBuiltCourse(id) ? courseLayouts[id] : null;
}

/** The ground the cars of `world` step against while a circuit runs, or
 *  null on the court. While the sea takes a car back, its surface is no
 *  floor. */
export function readCourseGround(world: World): OpenGround | null {
    if (readPracticeActivity(world).activity !== PracticeActivity.FlightCourse)
        return null;
    const course = findPracticeActivity(world)?.get(FlightCourseTrait);
    const layout = course ? findCourse(course.courseId) : null;
    //  The room starts built circuits alone, so a running record names one.
    if (!layout) return courseGround;
    return readCircuitGround(
        layout,
        readAppliedKey(world, "courseSandRestarts") === 1,
    );
}

/** Whether a player whose cleared circuits are `courses` may start `id`:
 *  the first always, and each other once the one before it is cleared or
 *  it was itself. Kept from the saved clears, so a returning player finds
 *  every circuit opened before. */
export function isCourseOpen(
    id: CourseId,
    courses: PracticeProgress["courses"],
): boolean {
    const index = (builtCourses as readonly CourseId[]).indexOf(id);
    if (index < 0) return false;
    if (index === 0 || courses[id]?.isCleared) return true;
    return courses[builtCourses[index - 1]]?.isCleared === true;
}

/** The circuit after `id` in the picker's order, or null after the last. */
export function findNextCourse(id: CourseId): BuiltCourseId | null {
    const index = (builtCourses as readonly CourseId[]).indexOf(id);
    return index < 0 ? null : (builtCourses[index + 1] ?? null);
}

/** Where the car starts on `layout`'s start pad: near its back edge, on
 *  the deck, facing along the pad. */
export function readCourseSpawn({ startPad }: FlightCourse) {
    const facingX = -sine(startPad.yaw);
    const facingZ = -cosine(startPad.yaw);
    //  Where a line back from the middle along the facing leaves the pad.
    const halfExtent = Math.min(
        Math.abs(facingX) > 0
            ? startPad.size[0] / 2 / Math.abs(facingX)
            : Infinity,
        Math.abs(facingZ) > 0
            ? startPad.size[1] / 2 / Math.abs(facingZ)
            : Infinity,
    );
    const back = Math.max(0, halfExtent - spawnInset);
    return {
        x: startPad.center[0] - facingX * back,
        y: startPad.center[1],
        z: startPad.center[2] - facingZ * back,
        yaw: startPad.yaw,
    };
}

/** Stars for a best time, `null` for none yet: 1 for a clear, 2 under the
 *  target and 3 under the top time. */
export function countCourseStars(
    times: CourseTimes,
    bestSeconds: number | null,
): number {
    if (bestSeconds === null) return 0;
    if (bestSeconds < times.topSeconds) return 3;
    if (bestSeconds < times.targetSeconds) return 2;
    return 1;
}

/** The next star a run of `seconds` missed and the time it is under, or
 *  null for a run with every star. */
export function readNextStar(times: CourseTimes, seconds: number) {
    const stars = countCourseStars(times, seconds);
    if (stars >= 3) return null;
    return stars === 2
        ? { stars: 3, seconds: times.topSeconds }
        : { stars: 2, seconds: times.targetSeconds };
}
