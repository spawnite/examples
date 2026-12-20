// @vitest-environment node
import {
    addBotPlayer,
    writeInput,
    definePlugin,
    defineSystem,
    Phase,
    readEvents,
    readFlight,
    readGameSeconds,
    setTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, expect, it } from "vitest";
import { isInsideCourt, readArenaNumbers } from "../../src/arena/dimensions";
import { BallTrait, findBall, launchBall } from "../../src/ball/ball";
import { BallHitEvent } from "../../src/ball/hits";
import { addBot, BotRole } from "../../src/bots/botDrivers";
import { findBotCar } from "../../src/bots/court";
import { createMeeting, findMeeting, Sweep } from "../../src/bots/meet";
import {
    keepMoves,
    originStand,
    recordMove,
    shapeMove,
} from "../../src/bots/moves";
import {
    readBallPath,
    readPathIndex,
    type BallPath,
} from "../../src/bots/path";
import {
    Aim,
    clampToHalf,
    continueSearch,
    finishSearch,
    hasRoom,
    idleSeconds,
    readFirstIndex,
    scoreOutcome,
    startLateSearch,
    startPlaySearch,
    startStandSearch,
    Technique,
    writePlanControls,
    type PlanFrom,
    type TouchGoal,
    type TouchPlan,
} from "../../src/bots/plan";
import {
    readPlanSteps,
    readStepsLeft,
    runUnshared,
    spendSteps,
    startPlanTick,
    tickSteps,
} from "../../src/bots/share";
import { buildArenaSurface } from "../../src/arena/surface";
import { readRollWorldDirection } from "../../src/car/air";
import {
    createCarState,
    facingBlueYaw,
    noRoll,
    resetCar,
} from "../../src/car/car";
import { driving, restingControls } from "../../src/car/inputs";
import { placeAtRest, stepSprungCar } from "../../src/car/sprung";
import { computeHit } from "../../src/ball/hitRule";
import { readCarBox } from "../../src/ball/contact";
import { Side } from "../../src/rules/sides";
import { tuningDefaults } from "../../src/tuning/defaults";
import type { Tuning } from "../../src/tuning/defaults";
import { pinnedCourtTuning } from "../arena/pinnedCourt";
import { readAppliedTuning } from "../../src/tuning/tuning";
import { readBotSkill } from "../../src/bots/skill";
import { playedTuning, startSprungRoom } from "./sprungRoom";

//  The Casual bot against a table of feeds, in a real room: a lob to
//  mid-court, a fast drive, a ball off the side wall and a ball at the net,
//  each into the blue half where one bot of the returning pair plays
//  alone, so every touch it makes is a return over the net. The test counts
//  the feeds it touches before they land and the returns that come down
//  in the far half, and holds each share at the floor measured when it was
//  written.

const timeout = 240_000;

interface Feed {
    name: string;
    /** From the orange half into the blue half. */
    position: [number, number, number];
    velocity: [number, number, number];
}

/** Each feed at three places across, so the bot meets it from different
 *  stands: the machine's presets mirrored onto the blue half. */
const feeds: Feed[] = [-5, 0, 5].flatMap((z): Feed[] => [
    {
        name: `lob to mid-court at z ${z}`,
        position: [-12, 3, z],
        velocity: [7.7, 9.2, 0],
    },
    {
        name: `fast drive at z ${z}`,
        position: [-12, 8, z],
        velocity: [23.6, -2, z * 0.3],
    },
    {
        name: `off the side wall at z ${z}`,
        position: [-10, 6, z],
        velocity: [10, 6, 14],
    },
    {
        name: `at the net at z ${z}`,
        position: [-3, 9, z],
        velocity: [2.2, 3, 0],
    },
]);

/** What the room did with one feed. */
interface Outcome {
    touchedAtSeconds: number | null;
    landedX: number | null;
}

const record = {
    bot: null as Entity | null,
    car: null as Entity | null,
    launchAtSeconds: Infinity,
    outcome: { touchedAtSeconds: null, landedX: null } as Outcome,
};

/** Notes the bot's hits and where the ball comes down. */
const recorder = definePlugin(() => ({
    name: "test-recorder",
    systems: [
        defineSystem({
            name: "record",
            phase: Phase.Rules,
            run: (step: AuthoritativeStep) => {
                const seconds = readGameSeconds(step);
                for (const { record: hit } of readEvents(step, BallHitEvent))
                    if (hit.car !== null && hit.car === record.car)
                        record.outcome.touchedAtSeconds ??= seconds;
                const ball = findBall(step.world);
                const flight = ball ? readFlight(step, ball) : null;
                if (
                    flight?.landedAtSeconds !== null &&
                    flight?.landedAtSeconds !== undefined &&
                    flight.landedAtSeconds > record.launchAtSeconds &&
                    record.outcome.landedX === null
                )
                    record.outcome.landedX = flight.position.x;
            },
        }),
    ],
}));

let room: TestRoom | undefined;
afterEach(() => room?.close());

it(
    "touches most feeds before they land, and sends most returns into the far half",
    async () => {
        room = await startSprungRoom({
            seed: 3,
            testPlugins: [recorder()],
        });
        const started = room;
        await started.play(0.5);
        record.bot = await started.runAuthoritativeSystem((step) => {
            const ball = findBall(step.world);
            if (ball) setTrait(step, ball, BallTrait, { returnsToHold: false });
            return addBot(step, { role: BotRole.Front, sign: 1 });
        });
        await started.play(0.5);
        record.car = record.bot
            ? (findBotCar(started.world, record.bot) ?? null)
            : null;
        const outcomes: (Outcome & { name: string })[] = [];
        for (const feed of feeds) {
            //  The bot back in the middle of its half, where a lone defender
            //  waits, at rest, then the feed.
            await started.runAuthoritativeSystem((step) => {
                const car = record.bot && findBotCar(step.world, record.bot);
                if (car)
                    resetCar(step, car, { x: 16, z: 0, yaw: -facingBlueYaw });
            });
            await started.play(0.3);
            await started.runAuthoritativeSystem((step) => {
                const [x, y, z] = feed.position;
                const [vx, vy, vz] = feed.velocity;
                launchBall(step, {
                    position: { x, y, z },
                    velocity: { x: vx, y: vy, z: vz },
                });
                record.launchAtSeconds = readGameSeconds(step);
                record.outcome = { touchedAtSeconds: null, landedX: null };
            });
            //  The first landing after the feed: the feed's own, or the
            //  return's, since a touch launches the ball again.
            await started.playUntil(() => record.outcome.landedX !== null, {
                maxSeconds: 12,
            });
            outcomes.push({ name: feed.name, ...record.outcome });
        }
        const touched = outcomes.filter(
            (each) => each.touchedAtSeconds !== null,
        );
        const returned = touched.filter(
            (each) => each.landedX !== null && each.landedX < 0,
        );
        const touchShare = touched.length / outcomes.length;
        const returnShare =
            touched.length > 0 ? returned.length / touched.length : 0;
        console.info(
            `Casual bot, ${outcomes.length} feeds: touched ${touched.length} (${(touchShare * 100).toFixed(0)}%), returned to the far half ${returned.length} of those (${(returnShare * 100).toFixed(0)}%).\n` +
                outcomes
                    .map(
                        (each) =>
                            `  ${each.name}: ${each.touchedAtSeconds === null ? "missed" : "touched"}, landed at x ${each.landedX?.toFixed(1) ?? "-"}`,
                    )
                    .join("\n"),
        );
        expect(touchShare).toBeGreaterThanOrEqual(0.6);
        expect(returnShare).toBeGreaterThanOrEqual(0.5);
    },
    timeout,
);

/** A lob into the blue half as a path, sampled every tick under the
 *  ball's gravity alone, to its landing. */
function readLobPath(
    from = new Vector3(-3, 6, 0),
    toward = new Vector3(4, 5, 0),
    gravity = tuningDefaults.ballGravity,
    radius = tuningDefaults.ballRadius,
): BallPath {
    const tickSeconds = 1 / 60;
    const count = 400;
    const positions = new Float64Array(count * 3);
    const velocities = new Float64Array(count * 3);
    const at = from.clone();
    const velocity = toward.clone();
    let landIndex = -1;
    for (let index = 0; index < count; index++) {
        positions.set([at.x, at.y, at.z], index * 3);
        velocities.set([velocity.x, velocity.y, velocity.z], index * 3);
        if (at.y <= radius) {
            landIndex = index;
            break;
        }
        velocity.y -= gravity * tickSeconds;
        at.addScaledVector(velocity, tickSeconds);
    }
    return {
        startSeconds: 0,
        tickSeconds,
        count: landIndex + 1,
        positions,
        velocities,
        landIndex,
        isHeld: false,
        launchAtSeconds: 0,
        launches: 0,
        gravityY: -gravity,
        drag: 0,
        version: 1,
        isWhole: true,
    };
}

/** A sprung car at rest on the blue half, its nose at the net. */
function standCar(x: number, z: number, tuning: Tuning): PlanFrom {
    const position = new Vector3(x, 0.17, z);
    const car = createCarState(-facingBlueYaw, {
        bars: tuning,
        at: position,
        isSprung: true,
    });
    placeAtRest(car, tuning);
    return { position: car.centre.clone(), car, nowSeconds: 0 };
}

/** A return over the net to the middle of the far half, but for `part`. */
function makeGoal(part: Partial<TouchGoal> = {}): TouchGoal {
    return {
        aim: Aim.Over,
        x: -16,
        z: 0,
        overX: -16,
        overZ: 0,
        leastSeconds: 2.2,
        mate: null,
        sign: 1,
        techniques: [
            Technique.Still,
            Technique.Drive,
            Technique.Jump,
            Technique.Flip,
        ],
        readySeconds: 0,
        errorAlong: 0,
        errorAcross: 0,
        crossings: 0,
        isCrossingCounted: false,
        ...part,
    };
}

const netward = { faceX: -1, faceZ: 0 };

/** The best touch from a car at rest at `x`, `z`, the whole search at
 *  once. */
function planPlay(
    path: BallPath,
    x: number,
    z: number,
    goal: TouchGoal,
    tuning: Tuning = tuningDefaults,
) {
    return finishSearch(
        startPlaySearch(
            path,
            { x, z, ...netward },
            goal,
            tuning,
            readArenaNumbers(tuning),
            0,
        ),
        tuning,
    );
}

/** Plays `plan` on the sprung car `from`, whose input reaches it a tick
 *  after it is sent, and answers the launch its first touch gives. */
function playPlan(
    plan: TouchPlan,
    path: BallPath,
    from: PlanFrom,
    tuning: Tuning,
) {
    const court = {
        surface: buildArenaSurface(readArenaNumbers(tuning)),
        side: Side.Blue,
    };
    const car = from.car as ReturnType<typeof createCarState>;
    const controls = { ...restingControls };
    for (let index = 0; index + 1 < path.count; index++) {
        writePlanControls(plan, index, controls);
        const carFrom = car.centre.clone();
        const carRotationFrom = car.rotation.clone();
        stepSprungCar(car, controls, court, tuning, index / 60, 1 / 60);
        const at = (sample: number) =>
            new Vector3().fromArray(path.positions, sample * 3);
        const direction =
            car.rollStartSeconds === noRoll
                ? null
                : readRollWorldDirection(car, new Vector3());
        const hit = computeHit(
            {
                carFrom,
                carTo: car.centre,
                carRotationFrom,
                carRotationTo: car.rotation,
                ballFrom: at(index),
                ballTo: at(index + 1),
                tickSeconds: 1 / 60,
                roll: direction && {
                    ageAtStartSeconds: index / 60 - car.rollStartSeconds,
                    direction,
                },
                carMotion: {
                    velocity: car.velocity,
                    spin: car.angularVelocity
                        .clone()
                        .applyQuaternion(car.rotation),
                },
                carBox: readCarBox(car),
            },
            tuning,
        );
        if (hit) return { index, velocity: hit.velocity };
    }
    return null;
}

it("plays the launch it planned, from a car at rest", () => {
    const path = readLobPath();
    const plan = planPlay(path, 15, 1, makeGoal());
    expect(plan).not.toBeNull();
    if (!plan) return;
    expect(plan.outcome.landSign).toBe(-1);
    const played = playPlan(
        plan,
        path,
        standCar(15, 1, tuningDefaults),
        tuningDefaults,
    );
    expect(played?.index).toBe(plan.contactIndex);
    expect(played?.velocity.distanceTo(plan.launch)).toBeLessThan(0.3);
});

it.each([
    { name: "under the collision", part: {} },
    { name: "with the slam on", part: { flipHitGain: 1.5 } },
    { name: "under the timed rule", part: { hitResponse: 1 } },
])("plays the launch a flip was planned to give, $name", ({ part }) => {
    const tuning = { ...tuningDefaults, ...part };
    const path = readLobPath();
    const landX = path.positions[path.landIndex * 3] ?? 0;
    let flips = 0;
    for (const off of [-1, 0.5, 1.5, 2.5]) {
        const goal = makeGoal({ techniques: [Technique.Flip] });
        const plan = planPlay(path, landX + off, 0.3, goal, tuning);
        if (!plan) continue;
        flips++;
        const played = playPlan(
            plan,
            path,
            standCar(landX + off, 0.3, tuning),
            tuning,
        );
        expect(played?.index).toBe(plan.contactIndex);
        expect(played?.velocity.distanceTo(plan.launch)).toBeLessThan(0.4);
    }
    expect(flips).toBeGreaterThan(1);
});

it("hits with no flip where the car takes the press as a second jump", () => {
    //  A press forward under the flip's dead zone is a second jump, which
    //  the slam does not read.
    const shape = shapeMove({
        holdTicks: 11,
        flip: { tick: 13, steer: 0, throttle: 1 },
    });
    const path: BallPath = {
        ...readLobPath(),
        count: 2,
        //  The ball's bottom 1.5 m up, whatever its radius.
        positions: Float64Array.from([
            15,
            1.5 + tuningDefaults.ballRadius,
            0,
            15,
            1.5 + tuningDefaults.ballRadius,
            0,
        ]),
        velocities: new Float64Array(6),
        landIndex: -1,
        isHeld: true,
    };
    const launchAt = (flipHitGain: number) => {
        const tuning = {
            ...tuningDefaults,
            rollDirectionThreshold: 1.5,
            flipHitGain,
        };
        const into = createMeeting();
        const move = runUnshared(() => recordMove(shape, tuning));
        expect(
            findMeeting(
                move,
                { x: 15, z: 0, ...netward },
                0,
                0,
                {
                    path,
                    crossings: new Int32Array(1),
                    sign: 1,
                    tuning,
                    arena: readArenaNumbers(tuning),
                },
                into,
            ),
        ).toBe(Sweep.Met);
        return into;
    };
    expect(launchAt(1).index).toBeGreaterThan(13);
    expect(launchAt(1.5).velocity.distanceTo(launchAt(1).velocity)).toBe(0);
});

it("finds the touch of a ball that falls slowly onto the car, within the tick's share", () => {
    //  Half a second near the roof before it meets it, its bottom 1.26 m
    //  up.
    const tuning = { ...tuningDefaults, ballGravity: 5 };
    const path = readLobPath(
        new Vector3(15, 1.26 + tuning.ballRadius, 0),
        new Vector3(),
        5,
    );
    const goal = makeGoal({ techniques: [Technique.Still] });
    const whole = planPlay(path, 15, 0, goal, tuning);
    expect(whole?.contactIndex).toBeGreaterThan(24);
    const played = playPlan(
        whole as TouchPlan,
        path,
        standCar(15, 0, tuning),
        tuning,
    );
    expect(played?.index).toBe(whole?.contactIndex);
    //  The same touch a little of each tick's share at a time.
    const search = startPlaySearch(
        path,
        { x: 15, z: 0, ...netward },
        goal,
        tuning,
        readArenaNumbers(tuning),
        0,
    );
    for (let tick = 0, isDone = false; !isDone && tick < 30; tick++) {
        startPlanTick();
        spendSteps(tickSteps - 60);
        isDone = continueSearch(search, tuning);
        expect(readStepsLeft()).toBeGreaterThanOrEqual(0);
    }
    expect(search.plan?.contactIndex).toBe(whole?.contactIndex);
});

it("keeps a late drive's steps, contacts and launch each within the tick's share", () => {
    const tuning = tuningDefaults;
    const arena = readArenaNumbers(tuning);
    const court = { surface: buildArenaSurface(arena), side: Side.Blue };
    const path = readLobPath(new Vector3(15, 3, 0), new Vector3());
    let plans = 0;
    let tightest = Infinity;
    //  Shares the other bots can leave it: across the tick every 40 steps,
    //  and the last twelve the sprung car's unit of 8 leaves, where a short
    //  share runs out, so the case stays well inside its time on a loaded
    //  machine.
    const shares = [
        ...Array.from({ length: tickSteps / 40 }, (_, each) => each * 40),
        ...Array.from({ length: 12 }, (_, each) => tickSteps - 8 * (each + 1)),
        tickSteps - 1,
    ];
    for (const used of shares) {
        const from = standCar(18, 0, tuning);
        const car = from.car as ReturnType<typeof createCarState>;
        car.velocity.set(-2, 0, 0);
        const search = startLateSearch(
            path,
            from,
            {
                held: { ...restingControls },
                chased: { x: 15, z: 0 },
                misread: { x: 0, z: 0 },
            },
            makeGoal(),
            court,
            tuning,
            arena,
            0,
        );
        for (let tick = 0, isDone = false; !isDone; tick++) {
            startPlanTick();
            if (tick === 0) spendSteps(used);
            isDone = continueSearch(search, tuning);
            tightest = Math.min(tightest, readStepsLeft());
        }
        if (search.plan) plans++;
    }
    expect(tightest).toBeGreaterThanOrEqual(0);
    expect(plans).toBeGreaterThan(0);
});

it("plays the launch it planned, from a car still driving at the ball", () => {
    const tuning = tuningDefaults;
    const arena = readArenaNumbers(tuning);
    const court = { surface: buildArenaSurface(arena), side: Side.Blue };
    const path = readLobPath();
    const from = standCar(26, 3, tuning);
    const car = from.car as ReturnType<typeof createCarState>;
    const held = { ...restingControls, throttle: 1, pitch: 1 };
    //  Driving for the ball's fall, an input already on its way.
    for (let tick = 0; tick < 60; tick++)
        stepSprungCar(car, held, court, tuning, tick / 60, 1 / 60);
    const nowIndex = 80;
    const search = startLateSearch(
        path,
        { position: car.centre.clone(), car, nowSeconds: nowIndex / 60 },
        { held, chased: { x: 14, z: 0 }, misread: { x: 0, z: 0 } },
        makeGoal(),
        court,
        tuning,
        arena,
        nowIndex,
    );
    const plan = finishSearch(search, tuning);
    expect(plan).not.toBeNull();
    if (!plan) return;
    expect(plan.stand).toEqual(originStand);
    //  The car's own ticks from now on: the path's first sample is `now`.
    const later: BallPath = {
        ...path,
        positions: path.positions.slice(nowIndex * 3),
        count: path.count - nowIndex,
        landIndex: path.landIndex - nowIndex,
    };
    const played = playPlan(
        { ...plan, startIndex: plan.startIndex - nowIndex },
        later,
        { position: car.centre, car, nowSeconds: 0 },
        tuning,
    );
    expect((played?.index ?? 0) + nowIndex).toBe(plan.contactIndex);
    expect(played?.velocity.distanceTo(plan.launch)).toBeLessThan(0.3);
});

const played: Tuning = { ...tuningDefaults, ...playedTuning };

it.each([
    { name: "the defaults", tuning: tuningDefaults },
    { name: "a big ball and a high net", tuning: played },
    {
        name: "the biggest ball and a strong jump",
        tuning: { ...played, ballRadius: 1.5, jumpSpeed: 6 },
    },
])(
    "plays a planned touch over the net under $name, from rest and late",
    ({ tuning }) => {
        const arena = readArenaNumbers(tuning);
        const court = { surface: buildArenaSurface(arena), side: Side.Blue };
        const path = readLobPath(
            new Vector3(-3, 7, 0),
            new Vector3(4, 5, 0),
            tuning.ballGravity,
            tuning.ballRadius,
        );
        const landX = path.positions[path.landIndex * 3] ?? 0;
        const placed = planPlay(path, landX + 0.6, 0.3, makeGoal(), tuning);
        expect(placed?.outcome.landSign).toBe(-1);
        const played = playPlan(
            placed as TouchPlan,
            path,
            standCar(landX + 0.6, 0.3, tuning),
            tuning,
        );
        expect(played?.velocity.distanceTo(placed!.launch)).toBeLessThan(0.4);
        //  From 11 m off with a second and a quarter left.
        const nowIndex = path.landIndex - 75;
        const from = standCar(landX + 11, 0, tuning);
        const late = finishSearch(
            startLateSearch(
                path,
                { ...from, nowSeconds: nowIndex / 60 },
                {
                    held: { ...restingControls, throttle: 1, pitch: 1 },
                    chased: { x: landX, z: 0 },
                    misread: { x: 0, z: 0 },
                },
                makeGoal(),
                court,
                tuning,
                arena,
                nowIndex,
            ),
            tuning,
        );
        expect(late?.outcome.landSign).toBe(-1);
        const driven = playPlan(
            { ...late!, startIndex: late!.startIndex - nowIndex },
            {
                ...path,
                positions: path.positions.slice(nowIndex * 3),
                count: path.count - nowIndex,
                landIndex: path.landIndex - nowIndex,
            },
            from,
            tuning,
        );
        expect((driven?.index ?? 0) + nowIndex).toBe(late?.contactIndex);
        expect(driven?.velocity.distanceTo(late!.launch)).toBeLessThan(0.4);
    },
);

it("misreads a late touch by the bot's error, as one from rest", () => {
    const tuning = tuningDefaults;
    const arena = readArenaNumbers(tuning);
    const court = { surface: buildArenaSurface(arena), side: Side.Blue };
    const path = readLobPath();
    const landX = path.positions[path.landIndex * 3] ?? 0;
    const nowIndex = path.landIndex - 75;
    const planLate = (misread: { x: number; z: number }) =>
        finishSearch(
            startLateSearch(
                path,
                {
                    ...standCar(landX + 11, 0, tuning),
                    nowSeconds: nowIndex / 60,
                },
                {
                    held: { ...restingControls, throttle: 1, pitch: 1 },
                    chased: { x: landX, z: 0 },
                    misread,
                },
                makeGoal(),
                court,
                tuning,
                arena,
                nowIndex,
            ),
            tuning,
        );
    const exact = planLate({ x: 0, z: 0 });
    const off = planLate({ x: 0.1, z: 0.3 });
    expect(exact).not.toBeNull();
    expect(off).not.toBeNull();
    //  About 1 m/s at the whole share across the sand, and 0.8 of it at
    //  the default share.
    expect(off!.launch.distanceTo(exact!.launch)).toBeGreaterThan(0.6);
});

it("finds a stand it drives to in time, and a touch over the net there", () => {
    const path = readLobPath();
    const plan = finishSearch(
        startStandSearch(
            path,
            standCar(24, 6, tuningDefaults),
            makeGoal(),
            tuningDefaults,
            readArenaNumbers(tuningDefaults),
        ),
        tuningDefaults,
    );
    expect(plan?.isPlaced).toBe(false);
    expect(plan?.outcome.landSign).toBe(-1);
    //  Near where the ball comes down, off it by no more than a run.
    const landX = path.positions[path.landIndex * 3] ?? 0;
    expect(Math.abs((plan?.stand.x ?? 0) - landX)).toBeLessThan(6);
});

it("starts no move after the ball has met the car as it stands", () => {
    //  Straight down onto the car: any later start would meet a ball that
    //  is gone.
    const path = readLobPath(new Vector3(15, 8, 0), new Vector3(0, 0, 0));
    const plan = planPlay(path, 15, 0, makeGoal());
    const played = playPlan(
        plan!,
        path,
        standCar(15, 0, tuningDefaults),
        tuningDefaults,
    );
    expect(played?.index).toBe(plan?.contactIndex);
});

it("weighs a touch at the rally's crossings and the one to come, as the room's hit heats it", () => {
    const path = readLobPath();
    const landX = path.positions[path.landIndex * 3] ?? 0;
    const plan = (rallyHeat: number, crossings: number, isCounted = true) =>
        planPlay(
            path,
            landX,
            0,
            makeGoal({
                //  One move with one start, so the heat alone moves it.
                techniques: [Technique.Still],
                aim: Aim.Pass,
                x: landX,
                crossings,
                isCrossingCounted: isCounted,
            }),
            { ...tuningDefaults, rallyHeat, ballSpeedCap: 100 },
        )?.launch.clone();
    //  The lob starts over orange and comes down on blue, so it crosses
    //  once before the blue bot's contact: three made heat it as four.
    const heated = plan(0.1, 3);
    expect(heated).toBeDefined();
    for (const [heat, made] of [
        [0.2, 1],
        [0.4, 0],
    ] as const)
        expect(
            heated?.distanceTo(plan(heat, made) ?? new Vector3()),
        ).toBeLessThan(1e-9);
    expect(heated?.distanceTo(plan(0.1, 0) ?? new Vector3())).toBeGreaterThan(
        0.1,
    );
    //  With no referee counting, as in free practice, the room's count
    //  stays where it is.
    expect(
        plan(0.4, 0, false)?.distanceTo(plan(0, 0) ?? new Vector3()),
    ).toBeLessThan(1e-9);
});

it("holds a stand inside a cut corner, or refuses one far beyond it", () => {
    const arena = readArenaNumbers(pinnedCourtTuning);
    //  The default corner wall's face runs along x + z = 42 on blue's far
    //  corner.
    for (const [x, z] of [
        [29, 13],
        [-29, -13],
    ] as const) {
        const sign = x < 0 ? -1 : 1;
        const spot = clampToHalf(x, z, sign, arena);
        expect(spot).not.toBeNull();
        expect(isInsideCourt(arena, spot!.x, spot!.z, 1)).toBe(true);
    }
    expect(clampToHalf(30, 16, 1, arena)).toBeNull();
});

it("holds a stand on a small curved court where two corner cuts meet on the middle line", () => {
    const arena = readArenaNumbers({
        ...tuningDefaults,
        arenaLength: 32,
        arenaWidth: 30,
        cornerCut: 14,
        curveRadius: 6,
    });
    for (const [x, z] of [
        [10, 0],
        [10, 0.4],
        [-10, -0.4],
    ] as const) {
        const spot = clampToHalf(x, z, x < 0 ? -1 : 1, arena);
        expect(spot).not.toBeNull();
        expect(isInsideCourt(arena, spot!.x, spot!.z, 1)).toBe(true);
    }
});

it("holds a stand on a curved court's flat floor, off the walls' curves", () => {
    const arena = { ...readArenaNumbers(pinnedCourtTuning), curveRadius: 2.5 };
    for (const [x, z] of [
        [29, 13],
        [31, 0],
        [10, 17],
    ] as const) {
        const spot = clampToHalf(x, z, 1, arena);
        expect(spot).not.toBeNull();
        expect(isInsideCourt(arena, spot!.x, spot!.z, 1)).toBe(true);
    }
    expect(clampToHalf(30, 16, 1, arena)).toBeNull();
});

/** Keeps every move for `tuning`, as a room that has played a while has. */
function keepAllMoves(tuning: Tuning) {
    runUnshared(() => keepMoves(tuning, hasRoom));
}

it.each([
    { name: "alone in its room", car: [18, 4], aimX: -16, busy: 0 },
    {
        name: "in a room whose other bots take most of each tick",
        car: [18, 4],
        aimX: -16,
        busy: 900,
    },
    //  An aim behind the car, which no touch meets, so the search tries
    //  every candidate and keeps the least bad.
    { name: "with an aim no touch meets", car: [18, 4], aimX: 34, busy: 0 },
])(
    "ends a search $name with its plan still ahead",
    ({ car: [x = 0, z = 0], aimX, busy }) => {
        keepAllMoves(tuningDefaults);
        const path = readLobPath(new Vector3(3, 10, 0), new Vector3(4, 4, 0));
        const search = startStandSearch(
            path,
            standCar(x, z, tuningDefaults),
            makeGoal({ x: aimX }),
            tuningDefaults,
            readArenaNumbers(tuningDefaults),
        );
        let tick = 0;
        for (; tick < 200; tick++) {
            startPlanTick();
            spendSteps(busy);
            if (continueSearch(search, tuningDefaults)) break;
        }
        //  It ended on tick `tick`, and its plan's first move comes after.
        expect(search.isDone).toBe(true);
        expect(search.plan).not.toBeNull();
        if (search.plan)
            expect(readFirstIndex(search.plan)).toBeGreaterThan(tick);
    },
);

it("finds no stand for a ball it cannot reach in time", () => {
    //  Down in half a second, 20 m away.
    const path = readLobPath(new Vector3(6, 4, -10), new Vector3(0, -4, 0));
    const plan = finishSearch(
        startStandSearch(
            path,
            standCar(24, 6, tuningDefaults),
            makeGoal(),
            tuningDefaults,
            readArenaNumbers(tuningDefaults),
        ),
        tuningDefaults,
    );
    expect(plan).toBeNull();
});

it("counts the moves a new tuning keeps and the launches it weighs within each tick's share", () => {
    //  Numbers no search has kept moves for yet.
    const tuning = {
        ...tuningDefaults,
        jumpSpeed: tuningDefaults.jumpSpeed + 0.01,
    };
    const measure = () => {
        let most = 0;
        let total = 0;
        const search = startPlaySearch(
            readLobPath(new Vector3(-10, 10, 0), new Vector3(5, 12, 0)),
            { x: 18, z: 0, ...netward },
            makeGoal(),
            tuning,
            readArenaNumbers(tuning),
            0,
        );
        for (let tick = 0; tick < 300; tick++) {
            startPlanTick();
            const from = readPlanSteps();
            const isDone = continueSearch(search, tuning);
            most = Math.max(most, readPlanSteps() - from);
            total += readPlanSteps() - from;
            if (isDone) break;
        }
        expect(search.plan).not.toBeNull();
        return { most, total };
    };
    const cold = measure();
    const warm = measure();
    expect(cold.most).toBeLessThanOrEqual(tickSteps);
    expect(warm.most).toBeLessThanOrEqual(tickSteps);
    //  The moves were kept once, and counted.
    expect(cold.total).toBeGreaterThan(warm.total + 10 * tickSteps);
});

it.each([
    { name: "a long lob", from: [3, 10, 0], toward: [4, 2, 0], car: 12 },
    //  Down in a quarter second: no time to wait at all.
    { name: "a short drop", from: [14, 2.5, 0], toward: [0, -6, 0], car: 17 },
])(
    "ends a search with no plan on $name in time to chase, however busy the share",
    ({ from, toward, car }) => {
        //  Numbers no search has kept moves for, so they wait too.
        const tuning = {
            ...tuningDefaults,
            jumpSpeed: tuningDefaults.jumpSpeed + 0.02,
        };
        const path = readLobPath(new Vector3(...from), new Vector3(...toward));
        const search = startStandSearch(
            path,
            standCar(car, 0, tuning),
            makeGoal(),
            tuning,
            readArenaNumbers(tuning),
        );
        let tick = 0;
        for (; tick < path.landIndex; tick++) {
            startPlanTick();
            //  Other bots leave less than any candidate or move needs.
            spendSteps(tickSteps - 10);
            if (continueSearch(search, tuning)) break;
        }
        expect(search.isDone).toBe(true);
        //  Within half a second, and half a second before the landing.
        const idle = idleSeconds / path.tickSeconds;
        expect(tick).toBeLessThanOrEqual(
            Math.max(0, Math.min(idle - 1, path.landIndex - idle)),
        );
        if (search.plan)
            expect(readFirstIndex(search.plan)).toBeGreaterThan(tick);
    },
);

const pass = {
    landX: 10,
    landZ: 0,
    landSeconds: 2.5,
    apex: 7,
    landSign: 1 as const,
    isNetted: false,
    clearance: Infinity,
    bounces: 0,
};

it("beats a lone defender to the corner and still leaves the skill's return time", () => {
    const goal = makeGoal({ aim: Aim.OpenCourt });
    const drive = {
        ...pass,
        landX: goal.x,
        landSign: -1 as const,
        landSeconds: goal.leastSeconds,
    };
    const score = scoreOutcome(drive, goal);
    expect(scoreOutcome({ ...drive, landSeconds: 3 }, goal)).toBeLessThan(
        score,
    );
    expect(scoreOutcome({ ...drive, landSeconds: 1 }, goal)).toBeLessThan(
        score,
    );
});

it("weighs no launch into the net wall, a pass or a return", () => {
    const goal = makeGoal({ aim: Aim.Pass, x: 10 });
    //  A rebound off the net wall that lands on the aim.
    const netted = { ...pass, isNetted: true };
    expect(scoreOutcome(netted, goal)).toBe(-Infinity);
    expect(scoreOutcome(netted, { ...goal, aim: Aim.Over })).toBe(-Infinity);
    expect(scoreOutcome(pass, goal)).toBeGreaterThan(0);
});

it("scores a pass by whether the teammate reaches it, and a return over a pass nobody does", () => {
    const goal = makeGoal({ aim: Aim.Pass, x: 10, mate: { x: 12, z: 2 } });
    const near = scoreOutcome(pass, goal);
    //  The same launch, to a teammate across the court.
    const far = scoreOutcome(pass, { ...goal, mate: { x: 34, z: -20 } });
    const quick = scoreOutcome({ ...pass, landSeconds: 1 }, goal);
    const over = scoreOutcome(
        { ...pass, landX: -16, landSign: -1, clearance: 3 },
        goal,
    );
    expect(near).toBeGreaterThan(over);
    expect(over).toBeGreaterThan(far);
    expect(over).toBeGreaterThan(quick);
    //  A wall on the way down makes it harder to read.
    expect(scoreOutcome({ ...pass, bounces: 1 }, goal)).toBeLessThan(near);
});

it("plans no pass into the net wall for a ball driven at the car", () => {
    //  Balls served flat over the net at a car that faces the net, where a
    //  drive or a flip sends them straight back into it, as an orange
    //  serve met blue's first touch.
    const netted: number[] = [];
    let planned = 0;
    for (const speed of [10, 12, 14, 16, 18, 20]) {
        const path = readLobPath(
            new Vector3(-6, 5, 0),
            new Vector3(speed, 2, 0),
        );
        const goal = makeGoal({
            aim: Aim.Pass,
            x: 12,
            mate: { x: 14, z: 4 },
        });
        for (const x of [9, 14, 19]) {
            const plan = planPlay(path, x, 0, goal);
            if (plan) planned++;
            if (plan?.outcome.isNetted) netted.push(speed);
        }
    }
    expect(planned).toBeGreaterThan(0);
    expect(netted).toEqual([]);
});

it(
    "plays a high lift and roll over the net at its planned launch speed",
    async () => {
        const skill = readBotSkill(0.8);
        expect(readBotSkill(0.79).attacks).not.toContain(Technique.LiftRoll);
        expect(skill.passes).not.toContain(Technique.LiftRoll);
        const goal = makeGoal({
            techniques: skill.attacks.filter(
                (move) => move === Technique.LiftRoll,
            ),
            leastSeconds: skill.leastSeconds,
        });
        const controls = { ...restingControls };
        let driver: Entity | null = null;
        let plan: TouchPlan | null = null;
        let launch: Vector3 | null = null;
        let height = 0;
        let hasCrossed = false;
        function playTick(step: AuthoritativeStep) {
            const ball = findBall(step.world);
            if (!driver || !ball) return;
            const flight = readFlight(step, ball);
            if (!flight || flight.isHeld) return;
            for (const { record: hit } of readEvents(step, BallHitEvent)) {
                if (!hit.car || launch) continue;
                launch = flight.velocity.clone();
                height = flight.position.y;
            }
            if (launch) {
                hasCrossed ||= flight.position.x < 0;
                return;
            }
            const now = readGameSeconds(step);
            const path = readBallPath(step.world, ball, now, step.deltaSeconds);
            if (!path?.isWhole) return;
            plan ??= planPlay(path, 8, 0, goal, readAppliedTuning(step.world));
            if (!plan) return;
            //  Inputs written now reach the room on the next tick.
            writePlanControls(plan, readPathIndex(path, now) + 1, controls);
            for (const key of ["jump", "lift", "throttle", "pitch"] as const)
                writeInput(step, driver, {
                    handle: driving.inputs[key],
                    value: controls[key],
                });
        }
        const play = definePlugin(() => ({
            name: "test-aerial",
            systems: [
                defineSystem({
                    name: "play",
                    phase: Phase.Rules,
                    run: playTick,
                }),
            ],
        }));
        room = await startSprungRoom({ seed: 5, testPlugins: [play()] });
        const bot = await room.runAuthoritativeSystem((step) =>
            addBotPlayer(step, { name: "Striker" }),
        );
        await room.play(0.5);
        await room.runAuthoritativeSystem((step) => {
            if (!bot) throw new Error("No striker.");
            const car = findBotCar(step.world, bot);
            if (!car) throw new Error("No car.");
            resetCar(step, car, { x: 8, z: 0, yaw: -facingBlueYaw });
            driver = bot;
            launchBall(step, {
                position: { x: 5.5, y: 11, z: 0 },
                velocity: { x: 0, y: 0, z: 0 },
            });
        });
        await room.play(4);
        expect(plan).not.toBeNull();
        expect(launch).not.toBeNull();
        expect(height).toBeGreaterThan(4);
        expect(launch!.distanceTo(plan!.launch)).toBeLessThan(0.5);
        expect(hasCrossed).toBe(true);
    },
    timeout,
);
