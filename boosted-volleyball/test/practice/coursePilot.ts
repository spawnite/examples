import { Vector3 } from "three";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { buildOpenSurface } from "../../src/arena/surface";
import { createCarState, type CarState } from "../../src/car/car";
import { restingControls, type CarControls } from "../../src/car/inputs";
import {
    placeAtRest,
    readWheelContacts,
    stepSprungCar,
    type CarCourt,
} from "../../src/car/sprung";
import { CourseCall, refereeCourse } from "../../src/practice/courseRun";
import {
    fillCourseBars,
    readCircuitGround,
} from "../../src/practice/courseGround";
import { CourseId } from "../../src/practice/activity";
import {
    readCourseSpawn,
    type BuiltCourseId,
    type CourseLayout,
} from "../../src/practice/courses";
import { Side } from "../../src/rules/sides";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";

//  A scripted pilot that flies a circuit on the car's own step, the one the
//  room and the page run, with the bars' real limits and the course's own
//  referee: the course's proof that each circuit can be flown, and how
//  fast. It holds the car level, yaws its nose toward where its speed must
//  change, boosts along the nose, and lifts to hold the height it wants.

/** How a pilot flies: its cruising speed, and how hard it pushes. */
export interface PilotStyle {
    name: string;
    /** The speed it cruises at between rings, metres a second. */
    cruiseSpeed: number;
    /** The most it climbs or sinks on purpose, metres a second. */
    climbSpeed: number;
    /** How far before a ring it lines up on the ring's axis, metres. */
    lineUp: number;
    /** The most it tilts the nose to aim the boost up or down, radians. */
    noseTilt: number;
    /** How far off a ring's axis, as a share of its radius, sends it back
     *  to line up. */
    lineUpShare: number;
    /** How far the climb drifts either way before it presses or lets go
     *  of the lift, metres a second. */
    liftBand: number;
    /** The most speed it carries into a ring for each metre of its hole,
     *  so it takes a small ring slower. */
    holeSpeed: number;
}

/** A player in their first minutes: slow and careful, slower still into
 *  a small ring, the nose held level. */
export const newcomer: PilotStyle = {
    name: "newcomer",
    cruiseSpeed: 6,
    climbSpeed: 3,
    lineUp: 4,
    noseTilt: 0,
    lineUpShare: 0.45,
    liftBand: 1.2,
    holeSpeed: 1.1,
};

/** A careful line in place of the newcomer's where the newcomer's script
 *  loses its line: on Long reach's 64 to 70 m legs at the newcomer's
 *  6 m/s it misses the second ring and circles. The slowest clean line a
 *  search of 200 styles under 9 m/s found, 2 of them clean (seed 7). */
const carefulLongReach: PilotStyle = {
    name: "careful long reach",
    cruiseSpeed: 8.934590378776193,
    climbSpeed: 3.8674434585263953,
    lineUp: 4.053690680768341,
    noseTilt: 0.1621996133821085,
    lineUpShare: 0.6228963729925454,
    liftBand: 0.567240500706248,
    holeSpeed: 2.4384426951408384,
};

export const carefulStyles: Partial<Record<BuiltCourseId, PilotStyle>> = {
    [CourseId.BayLongReach]: carefulLongReach,
    //  Steps' climb from the pontoon, set clear of the lighthouse's rocks,
    //  brings the newcomer's script to the high deck too fast: it lands on
    //  the edge. Long reach's careful line flies it clean in 11.5 s.
    [CourseId.BaySteps]: carefulLongReach,
    //  The shoreline's weave of 25 m legs loses the newcomer's script the
    //  same way: it misses the fifth ring at 6 m/s. Long reach's careful
    //  line flies it clean in 31 s.
    [CourseId.BayShoreline]: carefulLongReach,
};

export interface FlownRun {
    isFinished: boolean;
    seconds: number;
    restarts: number;
    gatesPassed: number;
    /** The least lift bar left at any time, seconds. */
    leastLiftLeft: number;
    leastBoostLeft: number;
    /** Every tick's centre, for a plan of the flown line. */
    path: Vector3[];
    /** The run's seconds at each ring passed. */
    gateSeconds: number[];
}

const tickSeconds = 1 / 60;

/** What the pilot keeps from one tick to the next. */
interface PilotHold {
    isLifting: boolean;
    /** The ring the car went past without passing, -1 for none. */
    missedGate: number;
}

//  Scratch, written in place.
const nose = new Vector3();
const right = new Vector3();
const up = new Vector3();
const toCarrot = new Vector3();
const carrot = new Vector3();
const wanted = new Vector3();
const push = new Vector3();
const offset = new Vector3();
const normal = new Vector3();
const center = new Vector3();
const lateral = new Vector3();
const beyond = new Vector3();

/** The court a circuit flies over: its floor and its own two decks, as
 *  the room steps it. */
function readCourt(tuning: Tuning, layout: CourseLayout): CarCourt {
    return {
        surface: buildOpenSurface(
            readArenaNumbers(tuning),
            readCircuitGround(layout),
        ),
        side: Side.Orange,
    };
}

/** Where the pilot heads now, written into `carrot`, and the level speed
 *  it holds there: a point on the ring's axis just ahead of the car while
 *  it is lined up, the axis's line-up point while it is not, back round
 *  after a miss, and the end pad once every ring is behind. */
function placeCarrot(
    car: CarState,
    layout: CourseLayout,
    {
        gateIndex,
        style,
        hold,
    }: { gateIndex: number; style: PilotStyle; hold: PilotHold },
) {
    const gate = layout.gates[gateIndex];
    if (!gate) {
        const [x, , z] = layout.endPad.center;
        const level = Math.hypot(car.centre.x - x, car.centre.z - z);
        //  Hold some height until over the pad, then come down on it.
        carrot.set(x, level > 2 ? 2.5 : -1, z);
        return Math.min(style.cruiseSpeed, 0.7 * level + 0.3);
    }
    normal.fromArray(gate.normal);
    center.fromArray(gate.center);
    offset.copy(car.centre).sub(center);
    const along = offset.dot(normal);
    const radius = gate.aperture / 2;
    //  Past the plane without passing: back round to line up again.
    if (along > 0.3) hold.missedGate = gateIndex;
    if (hold.missedGate === gateIndex && along < -style.lineUp * 0.8)
        hold.missedGate = -1;
    const across = lateral
        .copy(offset)
        .addScaledVector(normal, -along)
        .length();
    if (
        hold.missedGate === gateIndex ||
        (across > style.lineUpShare * radius && along > -style.lineUp)
    ) {
        carrot.copy(center).addScaledVector(normal, -style.lineUp * 1.2);
        const level = Math.hypot(
            carrot.x - car.centre.x,
            carrot.z - car.centre.z,
        );
        return Math.min(style.cruiseSpeed, 0.8 * level + 0.5);
    }
    //  A look-ahead that grows on a long leg, so a small drift far from
    //  the ring asks for a gentle turn rather than a push sideways.
    const lookAhead = Math.max(4, -along * 0.3);
    carrot.copy(center).addScaledVector(normal, Math.min(along + lookAhead, 3));
    if (Math.abs(normal.y) > 0.9) {
        const level = Math.hypot(
            center.x - car.centre.x,
            center.z - car.centre.z,
        );
        return Math.min(style.cruiseSpeed, 0.6 * level + 0.3);
    }
    //  Slower into a ring the line turns hard after, faster where it runs on.
    const after = layout.gates[gateIndex + 1]?.center ?? layout.endPad.center;
    beyond.fromArray(after).sub(center).normalize();
    const share = 0.35 + 0.65 * Math.max(0, beyond.dot(normal));
    return Math.min(
        style.cruiseSpeed,
        style.holeSpeed * gate.aperture + 0.8 * Math.max(0, -along - 2),
        style.cruiseSpeed * share + 0.8 * Math.max(0, -along),
    );
}

/** The pilot's controls for `car` toward `carrot`, written into `out`. */
function steerToward(
    car: CarState,
    {
        style,
        out,
        hold,
        speed,
    }: {
        style: PilotStyle;
        out: CarControls;
        hold: PilotHold;
        /** The level speed to hold toward the carrot. */
        speed: number;
    },
) {
    Object.assign(out, restingControls);
    toCarrot.copy(carrot).sub(car.centre);
    const levelDistance = Math.hypot(toCarrot.x, toCarrot.z);
    //  The velocity it wants: toward the carrot at its cruise, slowing as
    //  it nears it so it arrives in line.
    const levelSpeed = speed;
    wanted.set(toCarrot.x, 0, toCarrot.z);
    if (levelDistance > 1e-3) wanted.multiplyScalar(levelSpeed / levelDistance);
    const climb = Math.max(
        -style.climbSpeed,
        Math.min(style.climbSpeed, 1.6 * toCarrot.y),
    );
    nose.set(0, 0, -1).applyQuaternion(car.rotation);
    right.set(1, 0, 0).applyQuaternion(car.rotation);
    up.set(0, 1, 0).applyQuaternion(car.rotation);
    //  The level push it needs, and whether the boost along the nose gives it.
    push.set(wanted.x - car.velocity.x, 0, wanted.z - car.velocity.z);
    const needed = push.length();
    //  On its wheels it steers where it means to go, never against its own
    //  speed: a push backward would flip the steer from tick to tick.
    const heading =
        needed > 1.2 && !car.isGrounded
            ? push
            : wanted.lengthSq() > 0.01
              ? wanted
              : nose;
    const headingX = heading.x;
    const headingZ = heading.z;
    const noseLevel = Math.hypot(nose.x, nose.z) || 1;
    const turn = Math.atan2(
        (headingX * right.x + headingZ * right.z) / noseLevel,
        (headingX * nose.x + headingZ * nose.z) / noseLevel,
    );
    if (car.isGrounded) {
        out.throttle = Math.abs(turn) < 1.2 ? 1 : 0.4;
        out.steer = Math.max(-1, Math.min(1, 2 * turn));
        out.lift = climb > 0.2;
        return out;
    }
    out.steer = Math.max(
        -1,
        Math.min(1, 2.4 * turn + 0.5 * car.angularVelocity.y),
    );
    //  The nose tilts toward the climb the boost should help with, at most
    //  `style.noseTilt`, nose down positive on the stick.
    const tilt = Math.asin(Math.max(-1, Math.min(1, nose.y)));
    const aimTilt = Math.max(
        -style.noseTilt,
        Math.min(
            style.noseTilt,
            Math.atan2(climb - car.velocity.y, needed + 2),
        ),
    );
    out.stickPitch = Math.max(
        -1,
        Math.min(1, 3 * (tilt - aimTilt) + 0.6 * car.angularVelocity.x),
    );
    out.boost =
        needed > 0.8 &&
        Math.cos(turn) > 0.9 &&
        car.velocity.length() < style.cruiseSpeed + 2;
    //  The lift in pulses, as a player taps it: on until the climb is
    //  past what it wants, off until it falls under, so the bar rests
    //  long enough between them to refill.
    if (hold.isLifting && car.velocity.y > climb + style.liftBand)
        hold.isLifting = false;
    else if (!hold.isLifting && car.velocity.y < climb - style.liftBand)
        hold.isLifting = true;
    out.lift = up.y > 0.5 && hold.isLifting;
    return out;
}

/** A pilot for `layout` flown with `style`: each call answers the controls
 *  for `car`'s tick toward the ring at `gateIndex`, written into one
 *  record it keeps. */
export function createPilot(layout: CourseLayout, style: PilotStyle) {
    const hold: PilotHold = { isLifting: false, missedGate: -1 };
    const out: CarControls = { ...restingControls };
    return (car: CarState, gateIndex: number) => {
        const speed = placeCarrot(car, layout, { gateIndex, style, hold });
        return steerToward(car, { style, out, hold, speed });
    };
}

/** Flies `layout` from its start pad with `style`, up to `limitSeconds`. */
export function flyCourse(
    layout: CourseLayout,
    style: PilotStyle,
    {
        //  The star times and the styles were found with unlimited bars.
        tuning = { ...tuningDefaults, courseUnlimitedBars: 1 },
        limitSeconds = 90,
        isSandRestart = true,
    }: { tuning?: Tuning; limitSeconds?: number; isSandRestart?: boolean } = {},
): FlownRun {
    const court = readCourt(tuning, layout);
    const ground = readCircuitGround(layout);
    const spawn = readCourseSpawn(layout);
    const start = () => {
        const car = createCarState(spawn.yaw, {
            bars: tuning,
            at: new Vector3(spawn.x, spawn.y, spawn.z),
        });
        placeAtRest(car, tuning);
        car.centre.y += spawn.y;
        return car;
    };
    const car = start();
    const pilot = createPilot(layout, style);
    const run: FlownRun = {
        isFinished: false,
        seconds: 0,
        restarts: 0,
        gatesPassed: 0,
        leastLiftLeft: tuning.liftSeconds,
        leastBoostLeft: tuning.boostSeconds,
        path: [],
        gateSeconds: [],
    };
    let gateIndex = 0;
    let runSeconds = 0;
    for (let tick = 0; tick * tickSeconds < limitSeconds; tick++) {
        const now = tick * tickSeconds;
        const controls = pilot(car, gateIndex);
        car.previousPosition.copy(car.centre);
        stepSprungCar(car, controls, court, tuning, now, tickSeconds);
        fillCourseBars(car, tuning, ground, readWheelContacts());
        runSeconds += tickSeconds;
        run.path.push(car.centre.clone());
        run.leastLiftLeft = Math.min(run.leastLiftLeft, car.liftLeftSeconds);
        run.leastBoostLeft = Math.min(run.leastBoostLeft, car.boostLeftSeconds);
        const call = refereeCourse(car, {
            layout,
            run: { gateIndex, isSandRestart },
            surface: court.surface,
        });
        if (call === CourseCall.Passed) {
            gateIndex++;
            run.gateSeconds.push(runSeconds);
            run.gatesPassed = Math.max(run.gatesPassed, gateIndex);
        } else if (call === CourseCall.Restart) {
            run.restarts++;
            //  The script flies the same line again, so one restart ends it.
            break;
        } else if (call === CourseCall.Finish) {
            run.isFinished = true;
            run.seconds = runSeconds;
            return run;
        }
    }
    run.seconds = runSeconds;
    return run;
}

/** A seeded stream of numbers in [0, 1), so a search repeats. */
function makeRandom(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

/** The fastest clean run of `trials` pilots drawn round `start`, each
 *  number of its style drawn within its range: how fast a player who knows
 *  the line flies the circuit, on the car's real step. */
export function searchFastestRun(
    layout: CourseLayout,
    { trials, seed = 1 }: { trials: number; seed?: number },
) {
    const random = makeRandom(seed);
    const draw = (min: number, max: number) => min + (max - min) * random();
    let best: { style: PilotStyle; run: FlownRun } | null = null;
    for (let trial = 0; trial < trials; trial++) {
        const style: PilotStyle = {
            name: `search ${trial}`,
            cruiseSpeed: draw(5, 14),
            climbSpeed: draw(2.5, 8),
            lineUp: draw(1.5, 6),
            noseTilt: draw(0, 0.7),
            lineUpShare: draw(0.3, 0.9),
            liftBand: draw(0.5, 2),
            holeSpeed: draw(0.8, 3),
        };
        const run = flyCourse(layout, style, {
            limitSeconds: best ? best.run.seconds : 60,
        });
        if (run.isFinished && (!best || run.seconds < best.run.seconds))
            best = { style, run };
    }
    return best;
}
