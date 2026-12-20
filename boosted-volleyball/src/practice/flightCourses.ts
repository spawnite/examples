import {
    addTrait,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    findController,
    Phase,
    readEach,
    readTickIndex,
    readTickRate,
    Reach,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { runCourtSystem } from "../arena/courts";
import { CarTrait } from "../car/car";
import { readCarCourt } from "../car/court";
import { arenas } from "../arena/arena";
import { lobbies } from "../lobby/lobby";
import { readAppliedKey, tuning } from "../tuning/tuning";
import {
    ActivityEndReason,
    FlightCourseTrait,
    PracticeActivity,
    PracticePhase,
    findPracticeActivity,
    readPracticeActivity,
} from "./activity";
import {
    beginFlightCourseRun,
    leaveActivity,
    placeCourseCarAgain,
    placeCourseCarOnEnd,
    readActivityOwner,
    resolveFlightCourse,
    judgeAttempt,
    judgeAttemptsWith,
    restartFlightCourse,
    startFlightCourse,
} from "./activityRoom";
import { findCourtCourseBlock, readArenaVersion } from "./courseFit";
import { CourseCall, isOffCourse, refereeCourse } from "./courseRun";
import {
    findCourse,
    findNextCourse,
    isBuiltCourse,
    readCourseGround,
} from "./courses";
import { isDriving } from "./driverInput";
import { drills } from "./drills";

//  The flight course's referee on the room: the clock from the first input,
//  each ring in order, the restart off the decks or the bounds, the finish
//  on the end pad, and the next circuit after the result's beat. The
//  commands that enter, retry and leave a circuit are the drills'.

/** How long a circuit's result shows before the next circuit starts by
 *  itself, seconds: long enough to read the time and the stars, and short
 *  enough to fly on, as the ring maps run on with no pause. The next deck
 *  already stands. */
export const resultBeatSeconds = 1.5;

/** What the room keeps of a run beside its record: the arena's version
 *  the circuit was flown on, so a rebuild that cuts it off ends it. The
 *  room alone reads it. */
export const FlightRunTrait = defineTrait(
    "courtFlightRun",
    { arenaVersion: -1 },
    { reach: Reach.Authority },
);

const cars = createQuery(CarTrait);

/** The search for the owner's car, written in place each tick: the
 *  engine's list of what a player controls is a new list each call. */
const search: {
    world: World | null;
    owner: Entity | null;
    car: Entity | null;
} = { world: null, owner: null, car: null };

function noteOwnersCar(_traits: unknown, car: Entity) {
    if (search.world && findController(search.world, car) === search.owner)
        search.car = car;
}

/** The car `owner` drives on `world`, or null. */
function findOwnersCar(world: World, owner: Entity): Entity | null {
    search.world = world;
    search.owner = owner;
    search.car = null;
    readEach(world, cars, noteOwnersCar);
    search.world = null;
    search.owner = null;
    return search.car;
}

/** Ends the circuit a rebuild of the arena cut off, or puts the car back
 *  on its pad, the rebuild having set it down facing the net: a circuit
 *  under way starts again, and one whose clock waits keeps waiting with no
 *  retry counted. The run keeps the arena it was flown on until then, so
 *  the end judges nothing on the rebuilt one. Whether it followed a
 *  rebuild this tick. */
function followArena(step: AuthoritativeStep, record: Entity) {
    const course = record.get(FlightCourseTrait);
    const layout = course ? findCourse(course.courseId) : null;
    const kept = record.get(FlightRunTrait);
    const arenaVersion = readArenaVersion(step.world);
    if (!course || !layout) return false;
    if (!kept) {
        addTrait(step, record, FlightRunTrait, { arenaVersion });
        return false;
    }
    if (kept.arenaVersion === arenaVersion) return false;
    if (findCourtCourseBlock(step.world, layout) !== null)
        leaveActivity(step, { record, reason: ActivityEndReason.Exit });
    //  A result keeps its card: the car goes back to the end deck, which
    //  the rebuild left inside the arena's solid box outdoors.
    else if (course.phase !== PracticePhase.Running)
        placeCourseCarOnEnd(step, record);
    //  A clock still waiting has nothing to count as a retry.
    else if (course.startTick === null) placeCourseCarAgain(step, record);
    else restartFlightCourse(step, record);
    setTrait(step, record, FlightRunTrait, { arenaVersion });
    return true;
}

function refereeFlightCourse(step: AuthoritativeStep) {
    if (
        readPracticeActivity(step.world).activity !==
        PracticeActivity.FlightCourse
    )
        return;
    const record = findPracticeActivity(step.world);
    if (!record) return;
    //  A checkpoint taken before a circuit left the game lays its id back:
    //  that circuit ends, as an Exit ends it.
    const held = record.get(FlightCourseTrait)?.courseId;
    if (held !== undefined && !isBuiltCourse(held)) {
        leaveActivity(step, { record, reason: ActivityEndReason.Exit });
        return;
    }
    if (followArena(step, record)) return;
    judgeAttempt(step, record);
}

/** The course's judge of its run's tick, on the arena the run was flown
 *  on: a rebuilt arena's tick records nothing, since the rebuild set the
 *  car down elsewhere. */
function judgeCourseAttempt(step: AuthoritativeStep, record: Entity) {
    if (
        record.get(FlightRunTrait)?.arenaVersion !==
        readArenaVersion(step.world)
    )
        return;
    judgeCourseRun(step, record);
}

/** Judges the run's tick: the clock's start on the first input, a ring
 *  passed, a restart off the course and the finish on the end pad; after
 *  the finish, the car kept on the end deck and the next circuit started
 *  once the result has shown. */
function judgeCourseRun(step: AuthoritativeStep, record: Entity) {
    const course = record.get(FlightCourseTrait);
    if (!course) return;
    const layout = findCourse(course.courseId);
    const owner = readActivityOwner(record);
    const car = owner ? findOwnersCar(step.world, owner) : null;
    const state = car?.get(CarTrait);
    //  The surface of this court's own ground, whatever court the room's
    //  cars last stepped on.
    const court = state
        ? readCarCourt(step.world, state.centre.x, readCourseGround(step.world))
        : null;
    if (!layout || !owner || !car || !state || !court) return;
    const isSandRestart =
        readAppliedKey(step.world, "courseSandRestarts") === 1;
    if (course.phase === PracticePhase.Result) {
        if (isSandRestart && isOffCourse(state, layout, court.surface))
            placeCourseCarOnEnd(step, record);
        return;
    }
    if (course.startTick === null) {
        if (!isDriving(car)) return;
        beginFlightCourseRun(step, course.repEpoch);
    }
    const call = refereeCourse(state, {
        layout,
        run: { gateIndex: course.gateIndex, isSandRestart },
        surface: court.surface,
    });
    if (call === CourseCall.Passed)
        setTrait(step, record, FlightCourseTrait, {
            gateIndex: course.gateIndex + 1,
        });
    else if (call === CourseCall.Restart) restartFlightCourse(step, record);
    else if (call === CourseCall.Finish)
        resolveFlightCourse(step, course.repEpoch);
}

/** Whether a result reached at `finishTick` has shown its beat. */
function isResultShown(step: AuthoritativeStep, finishTick: number | null) {
    if (finishTick === null) return false;
    // oxlint-disable-next-line engine/tick-count -- the record keeps its finish as the room's tick, read at the room's own rate
    const shown = readTickIndex(step.tick) - finishTick;
    return shown >= resultBeatSeconds * readTickRate(step.world);
}

/** Once a result has shown its beat, starts the circuit after the one
 *  just cleared, from where the car stands on its deck, where there is one
 *  and the court holds it, as the same visit. After the last, the result
 *  stays until a Retry, a pick or the way out. It runs after the tick's
 *  commands, so a Retry, a pick or a Leave pressed on the result and
 *  reaching the room on the beat's last tick is taken first. */
function advanceFlightCourse(step: AuthoritativeStep) {
    if (
        readPracticeActivity(step.world).activity !==
        PracticeActivity.FlightCourse
    )
        return;
    const record = findPracticeActivity(step.world);
    const course = record?.get(FlightCourseTrait);
    const player = record ? readActivityOwner(record) : null;
    if (
        !record ||
        !course ||
        !player ||
        course.phase !== PracticePhase.Result ||
        !isResultShown(step, course.finishTick)
    )
        return;
    const next = findNextCourse(course.courseId);
    const layout = next ? findCourse(next) : null;
    if (!next || !layout || findCourtCourseBlock(step.world, layout) !== null)
        return;
    startFlightCourse(step, { record, player, courseId: next, isRunOn: true });
}

/** The flight course's referee. It judges before every command of the
 *  tick, as the drills' referees do, so a finish stands before a Retry, a
 *  switch or a rebuild replaces the run; a run a command enters or retries
 *  is judged from the next tick. */
export const flightCourses = definePlugin(() => ({
    name: "flight-courses",
    setup: (world) =>
        judgeAttemptsWith(
            world,
            PracticeActivity.FlightCourse,
            judgeCourseAttempt,
        ),
    systems: [
        defineSystem({
            name: "refereeFlightCourse",
            phase: Phase.Rules,
            before: [
                tuning.systems.tuningCommands,
                arenas.systems.rebuildCommands,
                lobbies.systems.lobby,
                lobbies.systems.privateMatchCommands,
                drills.systems.drills,
            ],
            run: (step) => runCourtSystem(step, refereeFlightCourse),
        }),
        defineSystem({
            name: "advanceFlightCourse",
            phase: Phase.Rules,
            after: [
                tuning.systems.tuningCommands,
                arenas.systems.rebuildCommands,
                lobbies.systems.lobby,
                lobbies.systems.privateMatchCommands,
                drills.systems.drills,
            ],
            description:
                "Starts the next circuit once a clear's result has shown, after the tick's commands.",
            run: (step) => runCourtSystem(step, advanceFlightCourse),
        }),
    ],
}));
