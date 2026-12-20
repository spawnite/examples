// @vitest-environment node
import {
    CommandStatus,
    defineCommand,
    integer,
    oneOf,
    readControlled,
    readTickIndex,
    readWorldTick,
    sendCommand,
    setTrait,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { afterEach, expect, it } from "vitest";
import { rebuildArena } from "../../src/arena/arena";
import { readEntityCourt, runInCourt } from "../../src/arena/courts";
import { CarTrait, setCarFromRoom } from "../../src/car/car";
import { game } from "../../src/game";
import {
    CourseAction,
    CourseId,
    FlightCourseTrait,
    PracticeActivity,
    PracticePhase,
    readPracticeActivity,
    readActivityStamp,
} from "../../src/practice/activity";
import {
    builtCourses,
    courseLayouts,
    readCourseGround,
    readCourseSpawn,
    type BuiltCourseId,
} from "../../src/practice/courses";
import {
    coursePlatforms,
    readPlatformBox,
    seaReach,
} from "../../src/practice/courseGround";
import { drills } from "../../src/practice/drills";
import { resultBeatSeconds } from "../../src/practice/flightCourses";
import { seaLevel } from "../../src/arena/coast";
import { PracticeProgressTrait } from "../../src/practice/progress";
import { tuningDefaults } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { holdControls } from "../car/driving";
import { startPracticeRoom } from "./practiceRoom";

const timeout = 90_000;

/** The last circuit, after which the result stays. */
const lastCourse = builtCourses[builtCourses.length - 1];

async function openCourse() {
    const room = await startPracticeRoom({ game, scene: () => null, seed: 1 });
    const ada = await room.joinPage({
        name: "Ada",
        seed: 1,
        link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
    });
    await room.play(1);
    const [car] = readControlled(room.world, ada.player, CarTrait);
    if (!car) throw new Error("The page has no car.");
    return { room, ada, car };
}

type Opened = Awaited<ReturnType<typeof openCourse>>;

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
});

function readCourse({ room }: Opened) {
    const course = room.world
        .queryFirst(FlightCourseTrait)
        ?.get(FlightCourseTrait);
    if (!course) throw new Error("No course record.");
    return course;
}

function readCar({ car }: Opened) {
    const state = car.get(CarTrait);
    if (!state) throw new Error("The car has no state.");
    return state;
}

async function startCourse(opened: Opened, courseId: CourseId) {
    const sent = sendCommand(
        opened.ada.world,
        drills.commands.startFlightCourse,
        {
            ...readActivityStamp(opened.ada.world),
            courseId,
        },
    );
    await opened.room.play(0.2);
    return sent;
}

async function courseAction(opened: Opened, action: CourseAction) {
    const sent = sendCommand(opened.ada.world, drills.commands.courseAction, {
        ...readActivityStamp(opened.ada.world),
        action,
        expectedEpoch: readPracticeActivity(opened.room.world).repEpoch,
    });
    await opened.room.play(0.2);
    return sent;
}

function expectRestingAtSpawn(opened: Opened, id: BuiltCourseId) {
    const spawn = readCourseSpawn(courseLayouts[id]);
    const car = readCar(opened);
    //  The centre of mass stands a little off the spot the car is put on.
    expect(Math.abs(car.centre.x - spawn.x)).toBeLessThan(1);
    expect(Math.abs(car.centre.z - spawn.z)).toBeLessThan(1);
    //  Facing along the first leg, as the pad's yaw sets it.
    const facing = new Vector3(0, 0, -1).applyQuaternion(car.rotation);
    expect(facing.x).toBeCloseTo(-Math.sin(spawn.yaw), 1);
    expect(facing.z).toBeCloseTo(-Math.cos(spawn.yaw), 1);
    //  At rest on its deck: its springs may still settle it up and down.
    expect(car.centre.y).toBeGreaterThan(readCourseSpawn(courseLayouts[id]).y);
    expect(Math.hypot(car.velocity.x, car.velocity.z)).toBeLessThan(0.3);
    expect(car.boostLeftSeconds).toBeCloseTo(tuningDefaults.boostSeconds, 1);
    expect(car.liftLeftSeconds).toBeCloseTo(tuningDefaults.liftSeconds, 1);
}

it(
    "steps a circuit against its own two decks and the next one's end deck alone, in the room and on the page",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        expect(readCourseGround(opened.room.world)).toBeNull();
        expect(
            await startCourse(opened, CourseId.BayFirstFlight),
        ).toMatchObject({ status: CommandStatus.Accepted });
        await opened.room.play(0.3);
        //  The lighthouse's deck, where the next circuit ends, stands from
        //  the start. The wheel's belongs to a later circuit: the view
        //  hides it, so it holds no car either.
        const decks = [
            readPlatformBox(coursePlatforms.beach),
            readPlatformBox(coursePlatforms.pontoon),
            readPlatformBox(coursePlatforms.lighthouse),
        ];
        for (const world of [opened.room.world, opened.ada.world])
            expect(readCourseGround(world)?.boxes).toEqual(decks);
        expect(await startCourse(opened, CourseId.BayLongReach)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        await opened.room.play(0.3);
        for (const world of [opened.room.world, opened.ada.world])
            expect(readCourseGround(world)?.boxes).toEqual([
                readPlatformBox(coursePlatforms.lighthouse),
                readPlatformBox(coursePlatforms.wheel),
                readPlatformBox(coursePlatforms.pier),
            ]);
        //  Long reach starts on that deck, and it holds the car.
        expectRestingAtSpawn(opened, CourseId.BayLongReach);
        //  A car set over the pontoon's deck, which no circuit in view
        //  stands, falls through it.
        const [x, top, z] = coursePlatforms.pontoon.center;
        const over = new Vector3(x, top + 1.5, z);
        await flyAt(opened, { at: over, along: new Vector3() });
        await opened.room.play(1.2);
        expect(readCar(opened).centre.y).toBeLessThan(top - 2);
    },
    timeout,
);

/** Puts the car in the air `before` metres behind `gate`'s plane, flying
 *  through its middle along its normal. */
function flyAt(opened: Opened, { at, along }: { at: Vector3; along: Vector3 }) {
    return opened.room.runAuthoritativeSystem((step) =>
        setCarFromRoom(step, opened.car, {
            centre: at.clone(),
            previousPosition: at.clone(),
            velocity: along.clone(),
            angularVelocity: new Vector3(),
            isGrounded: false,
        }),
    );
}

it(
    "enters a circuit running, the car at rest on its start pad, the bars full and the clock waiting",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        holdControls(opened.ada, { throttle: 1, boost: true });
        await opened.room.play(1);
        holdControls(opened.ada, {});
        await opened.room.play(0.2);
        expect(
            await startCourse(opened, CourseId.BayFirstFlight),
        ).toMatchObject({
            status: CommandStatus.Accepted,
        });
        await opened.room.play(0.3);
        expect(readCourse(opened)).toMatchObject({
            phase: PracticePhase.Running,
            startTick: null,
            retries: 0,
        });
        expectRestingAtSpawn(opened, CourseId.BayFirstFlight);
    },
    timeout,
);

/** Turns the restart off the decks off. */
function stopSandRestarts({ room }: Opened) {
    return room.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("The room has no tuning record.");
        setTrait(step, record, TuningTrait, { courseSandRestarts: 0 });
    });
}

/** Sets the car down at rest at `at` and lets it settle there. */
async function settleAt(opened: Opened, at: Vector3) {
    await flyAt(opened, { at, along: new Vector3() });
    await opened.room.play(2.5);
}

it(
    "starts a circuit from where the car stands only on its start deck, never under it",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        await stopSandRestarts(opened);
        //  Under Long reach's start deck, hidden in First flight, the car
        //  settles on what lies below: starting Long reach sets it on top.
        const spawn = readCourseSpawn(courseLayouts[CourseId.BayLongReach]);
        const top = courseLayouts[CourseId.BayLongReach].startPad.center[1];
        await settleAt(opened, new Vector3(spawn.x, 6, spawn.z));
        expect(readCar(opened).centre.y).toBeLessThan(top - 2);
        await startCourse(opened, CourseId.BayLongReach);
        await opened.room.play(0.3);
        expectRestingAtSpawn(opened, CourseId.BayLongReach);
        //  Settled on that deck after Steps, it stays where it stands.
        await startCourse(opened, CourseId.BaySteps);
        await stopSandRestarts(opened);
        const kept = new Vector3(spawn.x + 3, top + 1.5, spawn.z + 3);
        await settleAt(opened, kept);
        await startCourse(opened, CourseId.BayLongReach);
        await opened.room.play(0.3);
        const { centre } = readCar(opened);
        expect(Math.abs(centre.x - kept.x)).toBeLessThan(0.5);
        expect(Math.abs(centre.z - kept.z)).toBeLessThan(0.5);
        expect(centre.y).toBeGreaterThan(top);
    },
    timeout,
);

/** Rebuilds the arena with the floor `length` metres long. */
function rebuildFloor({ room }: Opened, width: number) {
    return room.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("The room has no tuning record.");
        setTrait(step, record, TuningTrait, { arenaWidth: width });
        rebuildArena(step);
    });
}

it(
    "refuses a circuit a rebuilt arena grows into, and ends one a rebuild cuts off",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        //  Wider than the tuning allows, which reaches the start deck: every
        //  floor it allows leaves the circuits clear (courses.test.ts).
        await rebuildFloor(opened, 130);
        await opened.room.play(0.3);
        expect(readPracticeActivity(opened.room.world).activity).toBe(
            PracticeActivity.Open,
        );
        expect(
            await startCourse(opened, CourseId.BayFirstFlight),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: "no-clear-spawn",
        });
        await rebuildFloor(opened, tuningDefaults.arenaWidth);
        await opened.room.play(0.3);
        expect(
            await startCourse(opened, CourseId.BayFirstFlight),
        ).toMatchObject({
            status: CommandStatus.Accepted,
        });
    },
    timeout,
);

it(
    "switches circuit from a running one, and keeps it on a refusal",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        expect(await startCourse(opened, CourseId.BaySteps)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        await opened.room.play(0.3);
        expect(readCourse(opened)).toMatchObject({
            courseId: CourseId.BaySteps,
            phase: PracticePhase.Running,
        });
        expectRestingAtSpawn(opened, CourseId.BaySteps);
        expect(await startCourse(opened, CourseId.BayLongReach)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readCourse(opened)).toMatchObject({
            courseId: CourseId.BayLongReach,
            phase: PracticePhase.Running,
        });
        //  A circuit the court refuses leaves the one under way as it was.
        expect(await startCourse(opened, CourseId.FullFlight)).toMatchObject({
            status: CommandStatus.Refused,
        });
        expect(readCourse(opened).courseId).toBe(CourseId.BayLongReach);
    },
    timeout,
);

it(
    "keeps a circuit whose clock waits on its pad, with no retry, through a rebuild that still fits",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BaySteps);
        await opened.room.play(0.3);
        await rebuildFloor(opened, tuningDefaults.arenaWidth);
        await opened.room.play(0.5);
        expect(readCourse(opened)).toMatchObject({
            phase: PracticePhase.Running,
            startTick: null,
            retries: 0,
        });
        expectRestingAtSpawn(opened, CourseId.BaySteps);
    },
    timeout,
);

it.each([CourseId.FullFlight])(
    "refuses %s, an id reserved and not built",
    async (id) => {
        const opened = await openCourse();
        close = () => opened.room.close();
        expect(await startCourse(opened, id)).toMatchObject({
            status: CommandStatus.Refused,
            reason: "bad-option",
        });
    },
    timeout,
);

it(
    "starts the clock on the first input and restarts on the sea",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        await opened.room.play(0.3);
        expect(readCourse(opened)).toMatchObject({
            phase: PracticePhase.Running,
            startTick: null,
        });
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(1);
        expect(readCourse(opened).startTick).not.toBeNull();
        expect(readCourse(opened).retries).toBe(0);
        holdControls(opened.ada, {});
        //  In the air over the sea, and down onto it.
        await flyAt(opened, {
            at: new Vector3(-60, 4, -62),
            along: new Vector3(0, -2, 0),
        });
        let waited = 0;
        while (readCourse(opened).retries === 0 && waited < 6) {
            await opened.room.play(0.05);
            waited += 0.05;
        }
        expect(readCourse(opened)).toMatchObject({
            phase: PracticePhase.Running,
            retries: 1,
            gateIndex: 0,
            startTick: null,
        });
        expectRestingAtSpawn(opened, CourseId.BayFirstFlight);
    },
    timeout,
);

it(
    "passes the rings in order, keeps the best on the end pad, and goes on from where the car landed",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        const layout = courseLayouts[CourseId.BayFirstFlight];
        await startCourse(opened, CourseId.BayFirstFlight);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(0.2);
        holdControls(opened.ada, {});
        expect(readCourse(opened).startTick).not.toBeNull();
        //  The second ring first counts for nothing.
        const second = layout.gates[1];
        const secondNormal = new Vector3().fromArray(second.normal);
        await flyAt(opened, {
            at: new Vector3()
                .fromArray(second.center)
                .addScaledVector(secondNormal, -1),
            along: secondNormal.clone().multiplyScalar(10),
        });
        await opened.room.play(0.3);
        expect(readCourse(opened).gateIndex).toBe(0);
        for (const [index, gate] of layout.gates.entries()) {
            const normal = new Vector3().fromArray(gate.normal);
            await flyAt(opened, {
                at: new Vector3()
                    .fromArray(gate.center)
                    .addScaledVector(normal, -1),
                along: normal.clone().multiplyScalar(10),
            });
            await opened.room.play(0.3);
            expect(readCourse(opened).gateIndex).toBe(index + 1);
        }
        const end = layout.endPad.center;
        await flyAt(opened, {
            at: new Vector3(end[0], end[1] + 1.2, end[2]),
            along: new Vector3(0, -1, 0),
        });
        await opened.room.play(1);
        const course = readCourse(opened);
        expect(course.phase).toBe(PracticePhase.Result);
        expect(course.finishTick).not.toBeNull();
        expect(
            opened.ada.player.get(PracticeProgressTrait)?.courses[
                CourseId.BayFirstFlight
            ],
        ).toMatchObject({ isCleared: true, bestTicks: expect.any(Number) });
        //  Next: the end pad is the next circuit's start pad.
        const landed = readCar(opened).centre.clone();
        expect(await startCourse(opened, CourseId.BaySteps)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readCourse(opened)).toMatchObject({
            courseId: CourseId.BaySteps,
            phase: PracticePhase.Running,
            startTick: null,
            retries: 0,
        });
        expect(readCar(opened).centre.distanceTo(landed)).toBeLessThan(0.3);
    },
    timeout,
);

/** How high a car's centre rests over what it stands on, metres, read
 *  from the car at rest on its start deck. */
function readRestHeight(opened: Opened, id: BuiltCourseId) {
    return readCar(opened).centre.y - courseLayouts[id].startPad.center[1];
}

/** Sets the car down at `at`, still and turned by `rotation`, with no
 *  tick in the air between, as a car rolled off a deck's edge meets the
 *  sea or the deck's side. */
function setDownAt(
    opened: Opened,
    { at, rotation = new Quaternion() }: { at: Vector3; rotation?: Quaternion },
) {
    return opened.room.runAuthoritativeSystem((step) =>
        setCarFromRoom(step, opened.car, {
            centre: at.clone(),
            previousPosition: at.clone(),
            rotation: rotation.clone(),
            velocity: new Vector3(),
            angularVelocity: new Vector3(),
            isGrounded: true,
        }),
    );
}

/** Plays until the circuit counts a retry, at most `seconds`. */
async function playUntilRetry(opened: Opened, seconds: number) {
    for (
        let waited = 0;
        readCourse(opened).retries === 0 && waited < seconds;
        waited += 0.05
    )
        await opened.room.play(0.05);
}

it.each([
    {
        case: "resting on the sea",
        place: (rest: number) => ({
            at: new Vector3(-60, seaLevel + rest, -62),
        }),
    },
    {
        //  On its side, its wheels on the end deck's west face.
        case: "on a deck's side",
        place: (rest: number) => {
            const [x, , z] = coursePlatforms.pontoon.center;
            const west = x - coursePlatforms.pontoon.size[0] / 2;
            return {
                at: new Vector3(west - rest, 1, z),
                rotation: new Quaternion().setFromUnitVectors(
                    new Vector3(0, 1, 0),
                    new Vector3(-1, 0, 0),
                ),
            };
        },
    },
    {
        case: "far past the circuit's bounds",
        place: () => ({ at: new Vector3(-60, 12, 200) }),
    },
])(
    "takes the car back to its start deck from $case, with no take-off first",
    async ({ place }) => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        await opened.room.play(0.3);
        const rest = readRestHeight(opened, CourseId.BayFirstFlight);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(0.3);
        //  Let go first: an input held through the restart starts its clock.
        holdControls(opened.ada, {});
        await opened.room.play(0.2);
        expect(readCourse(opened).startTick).not.toBeNull();
        await setDownAt(opened, place(rest));
        await playUntilRetry(opened, 1);
        expect(readCourse(opened)).toMatchObject({
            phase: PracticePhase.Running,
            retries: 1,
            gateIndex: 0,
            startTick: null,
        });
        await opened.room.play(0.3);
        expectRestingAtSpawn(opened, CourseId.BayFirstFlight);
    },
    timeout,
);

it.each([
    { case: "a slow level drop", along: new Vector3(4, -3, 0) },
    { case: "a dive at top speed", along: new Vector3(8, -21, 4) },
])(
    "takes a car falling to the sea back to its deck from $case, held over the water until then",
    async ({ along }) => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        await opened.room.play(0.3);
        const rest = readRestHeight(opened, CourseId.BayFirstFlight);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(0.3);
        holdControls(opened.ada, {});
        await opened.room.play(0.2);
        await flyAt(opened, {
            at: new Vector3(-60, seaLevel + 4, -62),
            along,
        });
        //  Each tick until the restart, the car's lowest over the water.
        let lowest = Infinity;
        for (
            let waited = 0;
            readCourse(opened).retries === 0 && waited < 3;
            waited += 1 / 60
        ) {
            lowest = Math.min(lowest, readCar(opened).centre.y);
            await opened.room.play(1 / 60);
        }
        expect(readCourse(opened).retries).toBe(1);
        //  Never down to a wheel on the water: the sea is never ground.
        expect(lowest - seaLevel).toBeGreaterThan(rest + 0.3);
        //  Never under the reset's height either, however fast it falls,
        //  so a page's prediction that runs ahead of the room meets no
        //  water before the room's reset reaches it.
        expect(lowest - seaLevel).toBeGreaterThanOrEqual(seaReach - 1e-4);
    },
    timeout,
);

it(
    "keeps the car on the end deck through the result, then starts the next circuit by itself",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        await opened.room.play(0.3);
        const rest = readRestHeight(opened, CourseId.BayFirstFlight);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(0.2);
        holdControls(opened.ada, {});
        await flyCircuit(opened, CourseId.BayFirstFlight);
        expect(readCourse(opened).phase).toBe(PracticePhase.Result);
        //  Off the deck into the sea while the result shows: back on it.
        await setDownAt(opened, { at: new Vector3(-60, seaLevel + rest, -62) });
        await opened.room.play(0.2);
        expect(readCourse(opened)).toMatchObject({
            courseId: CourseId.BayFirstFlight,
            phase: PracticePhase.Result,
        });
        const { center, size } = courseLayouts[CourseId.BayFirstFlight].endPad;
        const { centre } = readCar(opened);
        expect(Math.abs(centre.x - center[0])).toBeLessThan(size[0] / 2);
        expect(Math.abs(centre.z - center[2])).toBeLessThan(size[1] / 2);
        //  The beat over, the next circuit runs, its clock waiting.
        await opened.room.play(resultBeatSeconds);
        expect(readCourse(opened)).toMatchObject({
            courseId: CourseId.BaySteps,
            phase: PracticePhase.Running,
            startTick: null,
            retries: 0,
        });
        expectRestingAtSpawn(opened, CourseId.BaySteps);
    },
    timeout,
);

it(
    "shows a clear's result for 1.5 s, then starts the next circuit",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(0.2);
        holdControls(opened.ada, {});
        await flyCircuit(opened, CourseId.BayFirstFlight);
        const { finishTick } = readCourse(opened);
        if (finishTick === null) throw new Error("No finish.");
        //  The tick the room steps next.
        const readNextTick = () =>
            readTickIndex(readWorldTick(opened.room.world));
        //  1.5 s at the room's 60 ticks a second, written out, so a beat of
        //  a tick less or of 3 s fails here.
        const beatEnd = finishTick + 90;
        while (readNextTick() < beatEnd) await opened.room.play(1 / 60);
        expect(readNextTick()).toBe(beatEnd);
        expect(readCourse(opened)).toMatchObject({
            courseId: CourseId.BayFirstFlight,
            phase: PracticePhase.Result,
        });
        await opened.room.play(1 / 60);
        expect(readNextTick()).toBe(beatEnd + 1);
        expect(readCourse(opened)).toMatchObject({
            courseId: CourseId.BaySteps,
            phase: PracticePhase.Running,
        });
    },
    timeout,
);

it(
    "keeps the last circuit's result until the player moves on",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, lastCourse);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(0.2);
        holdControls(opened.ada, {});
        await flyCircuit(opened, lastCourse);
        await opened.room.play(resultBeatSeconds + 0.5);
        expect(readCourse(opened)).toMatchObject({
            courseId: lastCourse,
            phase: PracticePhase.Result,
        });
        expect(await courseAction(opened, CourseAction.Retry)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readCourse(opened)).toMatchObject({
            courseId: lastCourse,
            phase: PracticePhase.Running,
            retries: 1,
        });
    },
    timeout,
);

it.each([
    {
        action: CourseAction.Retry,
        expected: {
            courseId: CourseId.BayFirstFlight,
            phase: PracticePhase.Running,
            retries: 1,
        },
    },
    { action: CourseAction.Exit, expected: null },
])(
    "takes a $action sent from the result that reaches the room on the tick its beat ends",
    async ({ action, expected }) => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(0.2);
        holdControls(opened.ada, {});
        await flyCircuit(opened, CourseId.BayFirstFlight);
        const { finishTick } = readCourse(opened);
        if (finishTick === null) throw new Error("No finish.");
        const epoch = readPracticeActivity(opened.room.world).repEpoch;
        const beatEnd = finishTick + resultBeatSeconds * 60;
        //  The room about to step the beat's last tick, so the press lands
        //  on it.
        while (readTickIndex(readWorldTick(opened.room.world)) < beatEnd)
            await opened.room.play(1 / 60);
        const sent = sendCommand(
            opened.ada.world,
            drills.commands.courseAction,
            {
                ...readActivityStamp(opened.ada.world),
                action,
                expectedEpoch: epoch,
            },
        );
        await opened.room.play(0.2);
        expect(await sent).toMatchObject({ status: CommandStatus.Accepted });
        if (expected) expect(readCourse(opened)).toMatchObject(expected);
        else
            expect(readPracticeActivity(opened.room.world).activity).toBe(
                PracticeActivity.Open,
            );
    },
    timeout,
);

it(
    "leaves on a Leave sent from the result that reaches the room after the next circuit started, and refuses a late Retry",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(0.2);
        holdControls(opened.ada, {});
        await flyCircuit(opened, CourseId.BayFirstFlight);
        const epoch = readPracticeActivity(opened.room.world).repEpoch;
        await opened.room.play(resultBeatSeconds);
        expect(readCourse(opened)).toMatchObject({
            courseId: CourseId.BaySteps,
            phase: PracticePhase.Running,
        });
        const late = (pressed: CourseAction) =>
            sendCommand(opened.ada.world, drills.commands.courseAction, {
                ...readActivityStamp(opened.ada.world),
                action: pressed,
                expectedEpoch: epoch,
            });
        //  Pressed on First flight's result: it never restarts Steps.
        const retry = late(CourseAction.Retry);
        await opened.room.play(0.2);
        expect(await retry).toMatchObject({
            status: CommandStatus.Refused,
            reason: "stale-epoch",
        });
        expect(readCourse(opened)).toMatchObject({
            courseId: CourseId.BaySteps,
            retries: 0,
        });
        //  The circuit that started by itself is the same visit, so the
        //  way out still leaves.
        const exit = late(CourseAction.Exit);
        await opened.room.play(0.2);
        expect(await exit).toMatchObject({ status: CommandStatus.Accepted });
        expect(readPracticeActivity(opened.room.world).activity).toBe(
            PracticeActivity.Open,
        );
    },
    timeout,
);

/** Flies `id`'s rings in order and sets the car down on its end pad. */
async function flyCircuit(opened: Opened, id: BuiltCourseId) {
    const layout = courseLayouts[id];
    for (const gate of layout.gates) {
        const normal = new Vector3().fromArray(gate.normal);
        await flyAt(opened, {
            at: new Vector3()
                .fromArray(gate.center)
                .addScaledVector(normal, -1),
            along: normal.clone().multiplyScalar(10),
        });
        await opened.room.play(0.3);
    }
    const end = layout.endPad.center;
    await flyAt(opened, {
        at: new Vector3(end[0], end[1] + 1.2, end[2]),
        along: new Vector3(0, -1, 0),
    });
    await opened.room.play(1);
}

it.each([CourseId.BayFirstFlight, CourseId.BayLongReach] as const)(
    "keeps the car on %s's end deck, the result kept, through a rebuild that still fits",
    async (id) => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, id);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(0.2);
        holdControls(opened.ada, {});
        await flyCircuit(opened, id);
        expect(readCourse(opened).phase).toBe(PracticePhase.Result);
        await rebuildFloor(opened, tuningDefaults.arenaWidth);
        await opened.room.play(0.5);
        expect(readCourse(opened).phase).toBe(PracticePhase.Result);
        const { center, size } = courseLayouts[id].endPad;
        const { centre } = readCar(opened);
        expect(Math.abs(centre.x - center[0])).toBeLessThan(size[0] / 2);
        expect(Math.abs(centre.z - center[2])).toBeLessThan(size[1] / 2);
        expect(centre.y).toBeGreaterThan(center[1]);
        expect(centre.y).toBeLessThan(center[1] + 2);
    },
    timeout,
);

it(
    "retries at rest on the start pad, the clock waiting for the first input",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        holdControls(opened.ada, { throttle: 1, boost: true });
        await opened.room.play(1);
        //  Let go first: an input held through the Retry starts its clock.
        holdControls(opened.ada, {});
        await opened.room.play(0.2);
        expect(await courseAction(opened, CourseAction.Retry)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readCourse(opened)).toMatchObject({
            phase: PracticePhase.Running,
            retries: 1,
            startTick: null,
        });
        expectRestingAtSpawn(opened, CourseId.BayFirstFlight);
    },
    timeout,
);

/** Takes off with `held` and lift, then flies on with `held` alone until
 *  the sand restarts the circuit. */
async function restartOnSand(opened: Opened, held: { throttle: number }) {
    holdControls(opened.ada, { ...held, lift: true });
    await opened.room.play(0.5);
    holdControls(opened.ada, held);
    let waited = 0;
    while (readCourse(opened).retries === 0 && waited < 4) {
        await opened.room.play(0.05);
        waited += 0.05;
    }
}

it.each([
    {
        case: "a Retry",
        restart: (opened: Opened) => courseAction(opened, CourseAction.Retry),
    },
    {
        case: "a sand restart",
        restart: (opened: Opened) => restartOnSand(opened, { throttle: 1 }),
    },
])(
    "starts the clock at once on a drive input held through $case",
    async ({ restart }) => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        holdControls(opened.ada, { throttle: 1 });
        await opened.room.play(1);
        await restart(opened);
        await opened.room.play(0.2);
        expect(readCourse(opened).retries).toBe(1);
        expect(readCourse(opened).startTick).not.toBeNull();
    },
    timeout,
);

/** `handle` as a page built before `values` left its field declared it:
 *  the page writes a payload with the fields of the handle it is given, so
 *  what it sends crosses to the room, which reads it with its own. */
function declaredBefore<Handle extends { fields: unknown }>(
    handle: Handle,
    fields: Parameters<typeof defineCommand>[0],
): Handle {
    return { ...handle, fields: defineCommand(fields).fields };
}

const startedBefore = declaredBefore(drills.commands.startFlightCourse, {
    courseId: oneOf({ ...CourseId, Hairpin: "hairpin" }),
    expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
});

it(
    "refuses an old page's start of a court circuit as malformed, and starts its bay circuit after",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        const sendOld = async (courseId: string) => {
            const sent = sendCommand(opened.ada.world, startedBefore, {
                ...readActivityStamp(opened.ada.world),
                courseId: courseId as CourseId,
            });
            await opened.room.play(0.2);
            return sent;
        };
        expect(await sendOld("hairpin")).toMatchObject({
            status: CommandStatus.Refused,
            reason: "malformed",
        });
        expect(readPracticeActivity(opened.room.world).activity).toBe(
            PracticeActivity.Open,
        );
        expect(await sendOld(CourseId.BaySteps)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readCourse(opened).courseId).toBe(CourseId.BaySteps);
    },
    timeout,
);

it(
    "ends a restored circuit of the court's, which no build holds, back in free play",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BaySteps);
        //  As a checkpoint or a world image taken before the court's
        //  circuits left lays the record back: the engine writes a trait's
        //  value as it was kept.
        await opened.room.runAuthoritativeSystem((step) => {
            const record = step.world.queryFirst(FlightCourseTrait);
            if (!record) throw new Error("No course record.");
            setTrait(step, record, FlightCourseTrait, {
                courseId: "hairpin" as CourseId,
            });
        });
        await opened.room.play(0.2);
        expect(readPracticeActivity(opened.room.world).activity).toBe(
            PracticeActivity.Open,
        );
        expect(await courseAction(opened, CourseAction.Retry)).toMatchObject({
            status: CommandStatus.Refused,
        });
    },
    timeout,
);

it(
    "refuses a sent ready as malformed",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        const actedBefore = declaredBefore(drills.commands.courseAction, {
            action: oneOf({ ...CourseAction, Ready: "ready" }),
            expectedEpoch: integer(0, Number.MAX_SAFE_INTEGER),
            expectedActivityId: integer(0, Number.MAX_SAFE_INTEGER),
        });
        const sent = sendCommand(opened.ada.world, actedBefore, {
            ...readActivityStamp(opened.ada.world),
            action: "ready" as CourseAction,
            expectedEpoch: readPracticeActivity(opened.room.world).repEpoch,
        });
        await opened.room.play(0.2);
        expect(await sent).toMatchObject({
            status: CommandStatus.Refused,
            reason: "malformed",
        });
        expect(readCourse(opened)).toMatchObject({
            phase: PracticePhase.Running,
            startTick: null,
        });
    },
    timeout,
);

it(
    "leaves on an Exit sent before a restart, and keeps a stale Retry refused",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        const epoch = readPracticeActivity(opened.room.world).repEpoch;
        //  A restart the page has not seen yet, as the sand's is.
        await courseAction(opened, CourseAction.Retry);
        const stale = (action: CourseAction) =>
            sendCommand(opened.ada.world, drills.commands.courseAction, {
                ...readActivityStamp(opened.ada.world),
                action,
                expectedEpoch: epoch,
            });
        const retry = stale(CourseAction.Retry);
        await opened.room.play(0.2);
        expect(await retry).toMatchObject({
            status: CommandStatus.Refused,
            reason: "stale-epoch",
        });
        const exit = stale(CourseAction.Exit);
        await opened.room.play(0.2);
        expect(await exit).toMatchObject({ status: CommandStatus.Accepted });
        expect(readPracticeActivity(opened.room.world).activity).toBe(
            PracticeActivity.Open,
        );
    },
    timeout,
);

it.each([
    {
        case: "sent before a switch to another circuit",
        enter: (opened: Opened) => startCourse(opened, CourseId.BaySteps),
    },
    {
        case: "carrying an epoch the room has not reached",
        enter: () => Promise.resolve(),
        sentEpoch: (epoch: number) => epoch + 5,
    },
    {
        case: "sent before leaving and entering the circuit again",
        enter: async (opened: Opened) => {
            await courseAction(opened, CourseAction.Exit);
            await startCourse(opened, CourseId.BayFirstFlight);
        },
    },
])(
    "refuses an Exit $case",
    async ({ enter, sentEpoch }) => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        const epoch = readPracticeActivity(opened.room.world).repEpoch;
        await enter(opened);
        const exit = sendCommand(
            opened.ada.world,
            drills.commands.courseAction,
            {
                ...readActivityStamp(opened.ada.world),
                action: CourseAction.Exit,
                expectedEpoch: sentEpoch?.(epoch) ?? epoch,
            },
        );
        await opened.room.play(0.2);
        expect(await exit).toMatchObject({
            status: CommandStatus.Refused,
            reason: "stale-epoch",
        });
        //  Entered again from Home, the circuit runs on Ada's own court.
        const court = readEntityCourt(opened.ada.player);
        expect(
            runInCourt(
                opened.room.world,
                court,
                () => readPracticeActivity(opened.room.world).activity,
            ),
        ).toBe(PracticeActivity.FlightCourse);
    },
    timeout,
);

it(
    "puts the car back on the court as the course is left",
    async () => {
        const opened = await openCourse();
        close = () => opened.room.close();
        await startCourse(opened, CourseId.BayFirstFlight);
        await opened.room.play(0.3);
        //  Out on the beach's platform, outside the cage.
        expect(Math.abs(readCar(opened).centre.z)).toBeGreaterThan(
            tuningDefaults.arenaWidth / 2,
        );
        const exit = sendCommand(
            opened.ada.world,
            drills.commands.courseAction,
            {
                ...readActivityStamp(opened.ada.world),
                action: CourseAction.Exit,
                expectedEpoch: readPracticeActivity(opened.room.world).repEpoch,
            },
        );
        //  The course's end places the car in the same tick, so it already
        //  stands in the court the first time the room reads open.
        for (
            let waited = 0;
            readPracticeActivity(opened.room.world).activity ===
                PracticeActivity.FlightCourse && waited < 2;
            waited += 0.05
        )
            await opened.room.play(0.05);
        expect(readPracticeActivity(opened.room.world).activity).toBe(
            PracticeActivity.Open,
        );
        const { centre } = readCar(opened);
        expect(Math.abs(centre.z)).toBeLessThan(tuningDefaults.arenaWidth / 2);
        expect(Math.abs(centre.x)).toBeLessThan(tuningDefaults.arenaLength / 2);
        expect(await exit).toMatchObject({ status: CommandStatus.Accepted });
    },
    timeout,
);
