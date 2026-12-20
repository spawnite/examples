import { measureLength } from "@spawnite/engine/core";
import type { OpenGround, SolidBox } from "../arena/surface";
import type { Tuning } from "../tuning/defaults";
import { ease, islet, seaLevel, seaSide, waterline } from "../arena/coast";
import type { CourseDecks, CoursePad } from "./activity";

//  The flight course's ground outdoors, which the cars step against while
//  a circuit runs in place of the court: the sea, the beach and the
//  lighthouse's islet under the car, and the running circuit's two
//  platforms and the next circuit's end platform as solid boxes from the
//  sea's floor up to their decks. The view draws those alone, so no deck
//  stands unseen. The arena stands on it as one more box.
//  Venue facts: the pier runs from the shore at (115, -41) out to its end
//  at (192, -199), its wheel standing across it about 5 m seaward of its
//  middle, (161, -136), its rim reaching 25 m either side; the
//  lighthouse's tower stands about (-112, -82).

/** The sea's floor, metres under the court's: a platform's box reaches
 *  down to it, so nothing passes under a deck. */
const platformFoot = -12;

/** The floor's height at (x, z): the land flat beside the court, the
 *  water's surface past the waterline, and the islet where it stands
 *  higher. The waterline's slow swings are left out, so a touch of the
 *  beach and of the sea read alike. */
export function measureCourseFloor(x: number, z: number) {
    if (z * seaSide < waterline.out) return 0;
    const away = measureLength(x - islet.x, z - islet.z) / islet.radius;
    const rock = islet.height - (islet.height + 12) * ease(0.35, 1, away);
    return Math.max(seaLevel, rock);
}

/** How close over the sea's surface a car's centre comes before the
 *  course takes it back, metres: its wheels still clear of the water when
 *  level, and a car skimming the sea higher flies on. The page pilot
 *  skims the bay at 1.4 m. */
export const seaReach = 1;

/** The floor at (x, z) while the sea takes a car back: the sand and the
 *  rock as they stand, and none where the sea's surface is, down to the
 *  sea's floor, so neither a wheel nor the hull ever meets the water. */
function measureOpenSeaFloor(x: number, z: number) {
    const floor = measureCourseFloor(x, z);
    return floor <= seaLevel ? platformFoot : floor;
}

/** The course's platforms, from the beach out over the bay: each circuit
 *  runs from one to the next. Decks of 14 to 16 m, two to three times the
 *  court's pads, so a landing is forgiving. */
export const coursePlatforms = Object.freeze({
    /** In the shallows off the beach, seaward of the court's corner. */
    beach: { center: [-36, 1, -62], size: [16, 16] },
    /** Out on the water toward the lighthouse. */
    pontoon: { center: [-77, 3, -55], size: [14, 14] },
    /** High beside the lighthouse, past its rock. */
    lighthouse: { center: [-104, 16, -100], size: [14, 14] },
    /** On the water west of the pier, by the wheel. */
    wheel: { center: [128, 3, -150], size: [16, 16] },
    /** On the water east of the pier, toward the shore, short of the
     *  mole. */
    pier: { center: [188, 2, -101], size: [16, 16] },
} as const satisfies Record<string, CoursePad>);

/** A platform's solid box: its deck's footprint, from the sea's floor up
 *  to the deck. */
export function readPlatformBox({ center, size }: CoursePad): SolidBox {
    return {
        min: [center[0] - size[0] / 2, platformFoot, center[2] - size[1] / 2],
        max: [center[0] + size[0] / 2, center[1], center[2] + size[1] / 2],
    };
}

/** The ground outdoors with every platform on it, which a circuit's fit
 *  is checked against, so each circuit fits whichever decks stand. */
export const courseGround: OpenGround = Object.freeze({
    floorAt: measureCourseFloor,
    floorTop: Math.max(0, islet.height),
    boxes: Object.freeze(Object.values(coursePlatforms).map(readPlatformBox)),
});

/** Each circuit's ground, its sea solid and open, kept for the layout. */
const circuitGrounds = new WeakMap<
    CourseDecks,
    Partial<Record<"solid" | "open", OpenGround>>
>();

/** The ground a circuit flies over: the floor, the two decks it starts
 *  and ends on, and the next circuit's end deck, solid as it is drawn.
 *  With `isSeaOpen`, as while the sea takes a car back, the sea's surface
 *  is no floor. */
export function readCircuitGround(
    layout: CourseDecks,
    isSeaOpen = false,
): OpenGround {
    const kept = circuitGrounds.get(layout) ?? {};
    circuitGrounds.set(layout, kept);
    const kind = isSeaOpen ? "open" : "solid";
    const known = kept[kind];
    if (known) return known;
    const { startPad, endPad, nextPad } = layout;
    const decks = nextPad ? [startPad, endPad, nextPad] : [startPad, endPad];
    const ground: OpenGround = Object.freeze({
        ...courseGround,
        floorAt: isSeaOpen ? measureOpenSeaFloor : measureCourseFloor,
        boxes: Object.freeze(decks.map(readPlatformBox)),
    });
    kept[kind] = ground;
    return ground;
}

/** A car's centre and velocity, which the sea's hold writes. */
interface HeldCar {
    centre: { x: number; y: number; z: number };
    velocity: { y: number };
}

/** Holds `car` at the sea's reach over open water on a ground whose sea
 *  is open, its fall stopped and its way along kept, until the room takes
 *  it back: in the room the next tick, and in a page's prediction, which
 *  runs ahead of the room, until the room's word arrives. So a car never
 *  sinks out of sight first. Leaves it over a deck, the sand or the rock,
 *  and on a ground whose sea is solid. */
export function holdOverSea(car: HeldCar, ground: OpenGround) {
    const { centre } = car;
    if (
        centre.y - seaLevel >= seaReach ||
        ground.floorAt(centre.x, centre.z) >= seaLevel
    )
        return;
    for (const { min, max } of ground.boxes)
        if (
            centre.x >= min[0] &&
            centre.x <= max[0] &&
            centre.z >= min[2] &&
            centre.z <= max[2]
        )
            return;
    centre.y = seaLevel + seaReach;
    if (car.velocity.y < 0) car.velocity.y = 0;
}

/** The bars a car flies the course on, as its record holds them. */
interface CourseBars {
    isGrounded: boolean;
    boostLeftSeconds: number;
    liftLeftSeconds: number;
}

/** One wheel's contact at the car step's last substep. */
interface WheelTouch {
    isTouching: boolean;
    point: { x: number; y: number; z: number };
    normal: { y: number };
}

/** The least up share of a contact's normal that reads as a deck's top:
 *  a top is level, a side upright. */
const levelNormal = 0.99;

/** How far a contact's point may lie from a deck's top and still be on
 *  it, metres: the trace ends on the face to a rounding. */
const topReach = 0.001;

/** Whether a wheel of `contacts` rests on a deck's level top, so a
 *  deck's edge holds a car as its wheels do, and a wheel on a wall or a
 *  deck's side never does. A wheel meets a top only while the car's up
 *  faces it, so a car on its side or its roof is never on one. */
function isOnDeck(contacts: readonly WheelTouch[], ground: OpenGround) {
    for (const { isTouching, point, normal } of contacts) {
        if (!isTouching || normal.y < levelNormal) continue;
        for (const { min, max } of ground.boxes)
            if (
                Math.abs(point.y - max[1]) <= topReach &&
                point.x >= min[0] - topReach &&
                point.x <= max[0] + topReach &&
                point.z >= min[2] - topReach &&
                point.z <= max[2] + topReach
            )
                return true;
    }
    return false;
}

/** Outdoors on the course, keeps `car`'s boost full, so it never runs
 *  out, and fills its lift where a wheel of its step's `contacts` rests on
 *  a deck's top, the one ground a car flies on from, or anywhere with the
 *  tuning's `courseUnlimitedBars`. Leaves both on the court. The lift
 *  stays the circuit's one limit: a climb is spent from the deck it
 *  starts on. */
export function fillCourseBars(
    car: CourseBars,
    tuning: Pick<
        Tuning,
        "boostSeconds" | "liftSeconds" | "courseUnlimitedBars"
    >,
    ground: OpenGround | null,
    contacts: readonly WheelTouch[],
) {
    if (!ground) return;
    car.boostLeftSeconds = tuning.boostSeconds;
    if (
        tuning.courseUnlimitedBars === 1 ||
        (car.isGrounded && isOnDeck(contacts, ground))
    )
        car.liftLeftSeconds = tuning.liftSeconds;
}
