// @vitest-environment node
import {
    definePlugin,
    defineSystem,
    emitEvent,
    findController,
    FlightTrait,
    Phase,
    readEvents,
    readFlight,
    readGameSeconds,
    readTrait,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestRoom } from "@spawnite/room/testing";
import { afterEach, describe, expect, it } from "vitest";
import { rememberTouchPlace } from "../../src/ball/accepted";
import { BallTrait, findBall, holdBall, launchBall } from "../../src/ball/ball";
import { readCarBox } from "../../src/ball/contact";
import { BallHitEvent } from "../../src/ball/hits";
import { HitGrade } from "../../src/ball/hitRule";
import {
    BotRole,
    BotTrait,
    playWithBots,
    readBotMind,
} from "../../src/bots/botDrivers";
import { findBotCar } from "../../src/bots/court";
import { readRestHeight } from "../../src/bots/moves";
import type { BallPath } from "../../src/bots/path";
import {
    isStandReachable,
    keepSetStand,
    loosePreviewSteps,
    previewSetLanding,
    readSetStand,
    teamSetFromNet,
} from "../../src/bots/setter";
import {
    readStepsLeft,
    runUnshared,
    spendSteps,
    startPlanTick,
    tickSteps,
} from "../../src/bots/share";
import {
    readSetTier,
    SetTier,
    solveWholeSet,
    type SetCandidate,
    type SetCourt,
} from "../../src/ball/set";
import {
    readArenaNumbers,
    readBallFacetPlanes,
} from "../../src/arena/dimensions";
import { buildArenaSurface } from "../../src/arena/surface";
import { Side } from "../../src/rules/sides";
import { Vector3 } from "three";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { holdControls } from "../car/driving";
import { playedTuning, startSprungRoom } from "./sprungRoom";

//  A person's 2v2 against bots in a real room, with the rules piece's
//  referee not yet running: the bots count the touches themselves. The
//  partner leaves a first ball to the person and takes the second after
//  the person's dig, and the pair never takes its side's fourth touch.

const timeout = 240_000;

const log = {
    touchers: [] as Entity[],
    grades: [] as HitGrade[],
    hasLanded: false,
};
/** The revision a staged hit carries, which the watcher leaves out. */
const staging = -1;

const watcher = definePlugin(() => ({
    name: "test-two-versus-two-watch",
    systems: [
        defineSystem({
            name: "watch",
            phase: Phase.Rules,
            run: (step: AuthoritativeStep) => {
                for (const { record } of readEvents(step, BallHitEvent))
                    if (record.car && record.tuningRevision !== staging) {
                        log.touchers.push(record.car);
                        log.grades.push(record.grade);
                    }
                const ball = findBall(step.world);
                const flight = ball ? readFlight(step, ball) : null;
                if (flight?.landedAtSeconds != null) log.hasLanded = true;
            },
        }),
    ],
}));

let room: TestRoom | undefined;
afterEach(() => room?.close());

/** Seconds a lob launched 9 m/s up from 3 m takes to come down to a
 *  centre 0.2 m over the ball's radius, where it meets a car's roof. */
const lobSeconds =
    (9 +
        Math.sqrt(
            81 +
                2 *
                    tuningDefaults.ballGravity *
                    (3 - 0.2 - tuningDefaults.ballRadius),
        )) /
    tuningDefaults.ballGravity;

/** The lob's seconds on the numbers a person plays with, as the rows that
 *  open with them were measured. */
const playedLobSeconds = 3.8;

/** A room with a person on the court and a 2v2 against bots started:
 *  the person's car and each bot's car by role. */
async function startTwoVersusTwo(tuning?: Partial<Tuning>) {
    room = await startSprungRoom({
        seed: 9,
        tuning,
        testPlugins: [watcher()],
    });
    const started = room;
    const page = await started.joinPage();
    await started.play(0.5);
    const person = page.player as unknown as Entity;
    await started.runAuthoritativeSystem((step) => {
        const ball = findBall(step.world);
        if (ball) setTrait(step, ball, BallTrait, { returnsToHold: false });
        expect(playWithBots(step, person)).toBeNull();
    });
    await started.play(2);
    const cars = new Map<BotRole, Entity>();
    for (const bot of started.world.query(BotTrait)) {
        const car = findBotCar(started.world, bot);
        if (car) cars.set(bot.get(BotTrait)!.role, car);
    }
    const personCar = findBotCar(started.world, person)!;
    const at = personCar.get(TransformTrait)!.position.clone();
    return { started, page, cars, personCar, at, sign: at.x < 0 ? -1 : 1 };
}

/** Launches the ball, with the hits `staged` counted as just made on it,
 *  and plays until it lands or `most` more touches are made. */
async function playBall(
    started: TestRoom,
    launch: Parameters<typeof launchBall>[1],
    { staged = [], most = Infinity }: { staged?: Entity[]; most?: number } = {},
) {
    await started.runAuthoritativeSystem((step) => {
        log.touchers = [];
        log.grades = [];
        log.hasLanded = false;
        const ball = findBall(step.world)!;
        launchBall(step, launch);
        //  Each staged hit made the launch now in the air, at its car.
        const made = readTrait(ball, FlightTrait)?.launches ?? 0;
        for (const car of staged) {
            rememberTouchPlace(step, ball, {
                launch: made,
                x: car.get(TransformTrait)?.position.x ?? 0,
            });
            emitEvent(
                step,
                BallHitEvent,
                { car, tuningRevision: staging, launch: made },
                { entity: ball },
            );
        }
    });
    await started.playUntil(
        () => log.hasLanded || log.touchers.length >= most,
        { maxSeconds: 12 },
    );
    return [...log.touchers];
}

/** Where the ball now in flight comes down, and its apex, read from the
 *  room's own flight ahead. */
function readSetLanding(started: TestRoom) {
    const ball = findBall(started.world)!;
    const seconds = readGameSeconds(started.world);
    let apex = readFlight(started.world, ball, { atSeconds: seconds })!.position
        .y;
    for (let tick = 1; tick < 600; tick++) {
        const state = readFlight(started.world, ball, {
            atSeconds: seconds + tick / 60,
        });
        if (!state) break;
        apex = Math.max(apex, state.position.y);
        if (state.landedAtSeconds !== null)
            return { x: state.position.x, z: state.position.z, apex };
    }
    return { x: Infinity, z: Infinity, apex };
}

it(
    "leaves the person's first ball and sets the second after the dig",
    async () => {
        const { started, page, cars, personCar, at, sign } =
            await startTwoVersusTwo();
        //  A person at the wheel, whose car stands still.
        holdControls(page, { steer: 0.5 });
        const partner = cars.get(BotRole.Partner)!;
        //  A lob from across the net that comes down on the person.
        const seconds = lobSeconds;
        const fromX = -sign * 12;
        const first = await playBall(
            started,
            {
                position: { x: fromX, y: 3, z: at.z },
                velocity: { x: (at.x - fromX) / seconds, y: 9, z: 0 },
            },
            { most: 1 },
        );
        expect(first[0]).toBe(personCar);
        //  Held between feeds, as a new ball starts, so the touches count
        //  afresh: over the person's car, which the first hit's recoil
        //  still moves.
        await started.runAuthoritativeSystem((step) => {
            holdBall(step, { x: at.x, y: 3, z: at.z });
        });
        await started.play(1);
        //  The person digs a ball up on their half: the partner takes the
        //  second touch, and no car touches twice in a row.
        const second = await playBall(
            started,
            {
                position: { x: at.x, y: 3, z: at.z },
                velocity: { x: -sign * 2, y: 10, z: -at.z * 0.2 },
            },
            { staged: [personCar], most: 1 },
        );
        expect(second[0]).toBe(partner);
        expect(log.grades[0]).toBe(HitGrade.Set);
        //  A set the person can play: down on their half near the net,
        //  from an arc they can wait under.
        const set = readSetLanding(started);
        console.info(
            `The partner's set: down at x ${set.x.toFixed(1)}, z ${set.z.toFixed(1)}, apex ${set.apex.toFixed(1)} m.`,
        );
        expect(set.x * sign).toBeGreaterThan(0);
        expect(Math.abs(set.x)).toBeLessThan(10);
        expect(set.apex).toBeGreaterThan(6);
        expect(set.apex).toBeLessThan(13);
    },
    timeout,
);

it.each([
    { name: "the defaults", tuning: {} },
    { name: "a big ball and a high net", tuning: playedTuning },
])(
    "returns a ball a person never goes for alone, under $name",
    async ({ tuning }) => {
        const { started, cars, at, sign } = await startTwoVersusTwo(tuning);
        //  Long enough that the person is away.
        await started.play(6);
        //  A lob that comes down 5 m beside the still person, nearer them
        //  than the partner.
        const fromX = -sign * 12;
        const toX = at.x;
        const seconds = lobSeconds;
        const touches = await playBall(
            started,
            {
                position: { x: fromX, y: 3, z: at.z + 5 },
                velocity: { x: (toX - fromX) / seconds, y: 9, z: 0 },
            },
            { most: 1 },
        );
        expect(touches).toEqual([cars.get(BotRole.Partner)]);
        expect(readSetLanding(started).x * sign).toBeLessThan(0);
    },
    timeout,
);

it(
    "plans again when a number it plays by changes",
    async () => {
        const { started, cars, at, sign } = await startTwoVersusTwo();
        await started.play(6);
        const partner = cars.get(BotRole.Partner)!;
        const bot = findController(started.world, partner)!;
        const readPlan = () => readBotMind(started.world, bot)?.plan ?? null;
        const write = (part: Partial<Tuning>) =>
            started.runAuthoritativeSystem((step) => {
                setTrait(
                    step,
                    findTuningEntity(step.world)!,
                    TuningTrait,
                    part,
                );
            });
        await started.runAuthoritativeSystem((step) => {
            launchBall(step, {
                position: { x: -sign * 12, y: 3, z: at.z + 5 },
                velocity: { x: (at.x + sign * 12) / lobSeconds, y: 9, z: 0 },
            });
        });
        await started.playUntil(() => readPlan() !== null, { maxSeconds: 2 });
        const planned = readPlan();
        expect(planned?.outcome.landSign).toBe(-sign);
        //  One the page alone draws with changes nothing.
        await write({ courtSandTone: 0.6 });
        await started.play(2 / 60);
        expect(readPlan()).toBe(planned);
        await write({ throttleTopSpeed: 22 });
        await started.play(2 / 60);
        expect(readPlan()).not.toBe(planned);
        await started.playUntil(() => readPlan() !== null, { maxSeconds: 2 });
        expect(readPlan()?.outcome.landSign).toBe(-sign);
    },
    timeout,
);

it.each([
    { name: "5 m from them", off: 5 },
    { name: "on them", off: 0 },
])(
    "finishes a ball it started for when its person comes back, $name",
    async ({ off }) => {
        const { started, page, cars, at, sign } =
            await startTwoVersusTwo(playedTuning);
        await started.play(6);
        const partner = cars.get(BotRole.Partner)!;
        const bot = findController(started.world, partner)!;
        const readPlan = () => readBotMind(started.world, bot)?.plan ?? null;
        await started.runAuthoritativeSystem((step) => {
            log.touchers = [];
            log.hasLanded = false;
            launchBall(step, {
                position: { x: -sign * 12, y: 3, z: at.z + off },
                velocity: {
                    x: (at.x + sign * 12) / playedLobSeconds,
                    y: 9,
                    z: 0,
                },
            });
        });
        const launchedAt = readGameSeconds(started.world);
        await started.playUntil(() => readPlan() !== null, { maxSeconds: 1 });
        const planned = readPlan();
        expect(planned).not.toBeNull();
        //  Within the second a person has for a ball of their own.
        expect(readGameSeconds(started.world) - launchedAt).toBeLessThan(0.9);
        //  A stick barely off its rest: the car stays where it is.
        holdControls(page, { steer: 0.1 });
        await started.play(0.2);
        expect(readPlan()).toBe(planned);
        await started.playUntil(
            () => log.hasLanded || log.touchers.length > 0,
            { maxSeconds: 12 },
        );
        expect(log.touchers[0]).toBe(partner);
    },
    timeout,
);

it(
    "leaves a person their ball, covers it while they pause, and leaves the next",
    async () => {
        const { started, page, cars, at, sign } =
            await startTwoVersusTwo(playedTuning);
        const partner = cars.get(BotRole.Partner)!;
        const feed = async () => {
            await started.runAuthoritativeSystem((step) => {
                holdBall(step, { x: -sign * 12, y: 3, z: at.z + 5 });
            });
            await started.play(1.5);
            return await playBall(
                started,
                {
                    position: { x: -sign * 12, y: 3, z: at.z + 5 },
                    velocity: {
                        x: (at.x + sign * 12) / playedLobSeconds,
                        y: 9,
                        z: 0,
                    },
                },
                { most: 1 },
            );
        };
        holdControls(page, { steer: 0.1 });
        expect(await feed()).not.toContain(partner);
        holdControls(page, {});
        expect(await feed()).toEqual([partner]);
        holdControls(page, { steer: 0.1 });
        expect(await feed()).not.toContain(partner);
    },
    timeout,
);

it(
    "never takes its side's fourth touch",
    async () => {
        const { started, cars, sign } = await startTwoVersusTwo();
        const front = cars.get(BotRole.Front)!;
        const back = cars.get(BotRole.Back)!;
        //  A soft ball over the pair's half after its three touches.
        const landed = await playBall(
            started,
            {
                position: { x: -sign * 12, y: 4, z: 0 },
                velocity: { x: -sign * 1.5, y: 6, z: 0 },
            },
            { staged: [front, back, front] },
        );
        expect(landed).not.toContain(front);
        expect(landed).not.toContain(back);
    },
    timeout,
);

describe("the set's stand", () => {
    //  The rows are worked by hand for a 0.9 m ball at 5 m/s², with a set
    //  of 3 m reach, 1.5 m clean, rising 6 m and 4 m, so to 8.5 m and 6.5 m
    //  from 2.5 m, whose loose tier keeps 30% of its speed across.
    const tuning = {
        ...tuningDefaults,
        ballRadius: 0.9,
        ballGravity: 5,
        setHeightFactor: 1,
        setReach: 3,
        setCleanReach: 1.5,
        setRise: 6,
        setLooseRise: 4,
        setLooseKeep: 0.3,
    };
    /** A ball dropped still from 8 m over `x`, sampled each tick to the
     *  floor, as a path reads the room's flight. */
    function dropAt(x: number): BallPath {
        const tickSeconds = 1 / 60;
        const positions: number[] = [];
        const velocities: number[] = [];
        for (let y = 8, vy = 0; y > tuning.ballRadius;) {
            positions.push(x, y, 0);
            velocities.push(0, vy, 0);
            vy -= tuning.ballGravity * tickSeconds;
            y += vy * tickSeconds;
        }
        const count = positions.length / 3;
        return {
            startSeconds: 0,
            tickSeconds,
            count,
            positions: Float64Array.from(positions),
            velocities: Float64Array.from(velocities),
            landIndex: -1,
            isHeld: false,
            launchAtSeconds: 0,
            launches: 1,
            gravityY: -tuning.ballGravity,
            drag: 0,
            version: 1,
            isWhole: true,
        };
    }
    const net = tuning.netThickness;
    /** A car at `x`, `z` on the blue half, its nose along `faceX`, its set
     *  ready from `setReadyAtSeconds`. */
    function carAt(x: number, z = 0, faceX = -1, setReadyAtSeconds = 0) {
        return {
            x,
            z,
            faceX,
            faceZ: 0,
            sign: 1 as const,
            nowIndex: 0,
            nowSeconds: 0,
            setReadyAtSeconds,
        };
    }

    it("stands under the ball where it comes down within the clean reach", () => {
        const path = dropAt(5);
        const stand = readSetStand(path, carAt(4), tuning, net);
        expect(stand?.x).toBe(5);
        const height = path.positions[(stand?.index ?? 0) * 3 + 1];
        expect(height).toBeLessThan(4);
        expect(height).toBeGreaterThan(1.5);
    });

    it("allows only the clean cross-section at the sampled height, even on a small dome", () => {
        const path = dropAt(5);
        const small = { ...tuning, setCleanReach: 0.3 };
        const stand = readSetStand(path, carAt(5), small, net);
        if (!stand) throw new Error("No stand.");
        const box = readCarBox();
        const height =
            (path.positions[stand.index * 3 + 1] ?? 0) -
            readRestHeight(small) -
            box.centre.y -
            box.halves[1];
        expect(stand.slack).toBeCloseTo(Math.sqrt(1.2 ** 2 - height ** 2));
        const now = {
            ...carAt(5 + stand.slack - 0.005),
            nowSeconds: stand.atSeconds,
        };
        expect(isStandReachable(now, stand, small)).toBe(true);
        expect(
            isStandReachable({ ...now, x: now.x + 0.01 }, stand, small),
        ).toBe(false);
    });

    it("reaches from its stand exactly as far as a press there is clean", () => {
        const path = dropAt(5);
        const stand = readSetStand(path, carAt(5), tuningDefaults, net);
        if (!stand) throw new Error("No stand.");
        const box = readCarBox();
        const height =
            (path.positions[stand.index * 3 + 1] ?? 0) -
            readRestHeight(tuningDefaults) -
            box.centre.y -
            box.halves[1];
        const tierAt = (across: number) =>
            readSetTier(across, height, tuningDefaults);
        expect(tierAt(stand.slack - 0.001)).toBe(SetTier.Clean);
        expect(tierAt(stand.slack + 0.001)).toBe(SetTier.Loose);
    });

    it("measures from the height the car's springs settle it at", () => {
        //  Soft springs under a strong pull settle the car 3 cm lower than
        //  it spawns. The path's one sample in reach is clean for that car
        //  alone, too near for one that stands higher.
        const soft = { ...tuning, springStiffness: 50, carGravity: 20 };
        const path = dropAt(5);
        const positions = path.positions.map((each, at) =>
            at % 3 === 1 ? 8 : each,
        );
        const last = path.count - 1;
        positions[last * 3 + 1] = 1.65;
        const low = { ...path, positions };
        expect(readSetStand(low, carAt(5), soft, net)?.index).toBe(last);
        expect(readSetStand(low, carAt(5), tuning, net)).toBeNull();
    });

    it("finds none where the car cannot run under the ball in time", () => {
        expect(readSetStand(dropAt(5), carAt(25, 12), tuning, net)).toBeNull();
    });

    it("reckons a stand behind the car at its reverse or a turn about", () => {
        //  At 6 m even reversing reaches the widening cross-section late
        //  in the fall. At 7.8 m only a forward run reaches it.
        const path = dropAt(7.5);
        expect(readSetStand(path, carAt(1.5), tuning, net)?.x).toBe(7.5);
        expect(readSetStand(path, carAt(1.5, 5), tuning, net)).toBeNull();
        expect(readSetStand(path, carAt(1.5, 5, 1), tuning, net)?.x).toBe(7.5);
    });

    it("finds none for a ball coming down over the net or far from it", () => {
        expect(readSetStand(dropAt(0.6), carAt(2), tuning, net)).toBeNull();
        expect(readSetStand(dropAt(12), carAt(12), tuning, net)).toBeNull();
    });

    it("stands only where the set comes down within its teammate's reach", () => {
        //  A clean set comes down where it is pressed, at 5 m.
        const aim = (x: number, z: number) => ({
            fromNet: teamSetFromNet,
            mate: { x, z },
        });
        expect(
            readSetStand(dropAt(5), carAt(4), tuning, net, aim(18, 0))?.x,
        ).toBe(5);
        expect(
            readSetStand(dropAt(5), carAt(4), tuning, net, aim(5, 15)),
        ).toBeNull();
        expect(
            readSetStand(dropAt(5), carAt(4), tuning, net, aim(20, 0)),
        ).toBeNull();
    });

    it("takes the first point the set is ready for", () => {
        const late = readSetStand(dropAt(5), carAt(5, 0, -1, 1.5), tuning, net);
        expect(late?.atSeconds).toBeGreaterThanOrEqual(1.5);
        expect(
            readSetStand(dropAt(5), carAt(5, 0, -1, 2.5), tuning, net),
        ).toBeNull();
    });

    it("presses only a set that comes down within 10 m of the net", () => {
        const court = {
            gravity: tuning.ballGravity,
            drag: tuning.ballDrag,
            radius: tuning.ballRadius,
            halfLength: tuning.arenaLength / 2,
            halfWidth: tuning.arenaWidth / 2,
            cornerCut: tuning.cornerCut,
            topEdge: tuning.topEdge,
            netThickness: tuning.netThickness,
            roofHeight: tuning.roofHeight,
            tickSeconds: 1 / 60,
        };
        const press = (
            tier: SetTier,
            at: [number, number],
            velocity: [number, number],
        ): SetCandidate => ({
            car: 1 as unknown as Entity,
            tier,
            gap: 0.5,
            position: new Vector3(at[0], at[1], 0),
            velocity: new Vector3(velocity[0], velocity[1], 0),
            fraction: 1,
            side: Side.Blue,
            fromLaunch: 0,
            fromLaunchSeconds: 0,
        });
        //  With the whole share's room, given back after.
        const near = (candidate: SetCandidate) =>
            runUnshared(() => previewSetLanding(candidate, court, tuning));
        expect(near(press(SetTier.Clean, [6, 2.5], [-3.5, 1.8]))).toBe(true);
        //  A clean press caught early at 10.4 m comes down there, and one
        //  eight ticks later, at 10 m, is near.
        expect(near(press(SetTier.Clean, [10.39, 2.45], [-3.5, 1.8]))).toBe(
            false,
        );
        expect(near(press(SetTier.Clean, [9.98, 2.6], [-3.5, 1.4]))).toBe(true);
        //  A loose press keeps a share of the ball's speed away from the net.
        expect(near(press(SetTier.Loose, [7.95, 2.5], [6, -5]))).toBe(false);
        //  Under the least gravity and the highest loose set, a flight
        //  longer than 8 s: its landing is read at the floor, past 10 m by
        //  its drift, and within it with less.
        const slow = {
            ...tuning,
            ballGravity: 1,
            setLooseRise: 15.5,
        };
        const floaty = { ...court, gravity: 1 };
        const landing = (vx: number) =>
            solveWholeSet(
                {
                    position: { x: 7.95, y: 2.5, z: 0 },
                    velocity: { x: vx, y: -5, z: 0 },
                    tier: SetTier.Loose,
                    sideSign: 1,
                },
                floaty,
                slow,
            )?.landFromNet ?? NaN;
        expect(landing(0.75)).toBeGreaterThan(10);
        expect(landing(0.25)).toBeLessThan(10);
    });

    it("presses only a set that comes down within its teammate's reach", () => {
        const court = {
            gravity: tuning.ballGravity,
            drag: tuning.ballDrag,
            radius: tuning.ballRadius,
            halfLength: tuning.arenaLength / 2,
            halfWidth: tuning.arenaWidth / 2,
            cornerCut: tuning.cornerCut,
            topEdge: tuning.topEdge,
            netThickness: tuning.netThickness,
            roofHeight: tuning.roofHeight,
            tickSeconds: 1 / 60,
        };
        const press = (
            tier: SetTier,
            velocity: [number, number, number],
        ): SetCandidate => ({
            car: 1 as unknown as Entity,
            tier,
            gap: 0.5,
            position: new Vector3(8, 2.5, 0),
            velocity: new Vector3(...velocity),
            fraction: 1,
            side: Side.Blue,
            fromLaunch: 0,
            fromLaunchSeconds: 0,
        });
        const isNear = (candidate: SetCandidate, x: number, z: number) =>
            runUnshared(() =>
                previewSetLanding(candidate, court, tuning, {
                    fromNet: teamSetFromNet,
                    mate: { x, z },
                }),
            );
        //  A clean set on a moving ball comes down where it was pressed.
        const clean = press(SetTier.Clean, [-3.5, -1.8, 4]);
        expect(isNear(clean, 8, 13)).toBe(true);
        expect(isNear(clean, 8, 15)).toBe(false);
        //  A loose one keeps part of the ball's speed and drifts across.
        const loose = press(SetTier.Loose, [0, -5, 8]);
        const across =
            solveWholeSet(
                {
                    position: loose.position,
                    velocity: loose.velocity,
                    tier: SetTier.Loose,
                    sideSign: 1,
                },
                court,
                tuning,
            )?.landAcross ?? NaN;
        expect(across).toBeGreaterThan(2);
        expect(isNear(loose, 8, across + 13)).toBe(true);
        expect(isNear(loose, 8, -13)).toBe(false);
    });

    it("reads a loose set that keeps no speed across as a clean one, at no cost", () => {
        //  The defaults: a loose set rises straight up, to 9 m, and lands
        //  where it was pressed, 6 m from the net.
        const record = tuningDefaults;
        const court = {
            gravity: record.ballGravity,
            drag: record.ballDrag,
            radius: record.ballRadius,
            halfLength: record.arenaLength / 2,
            halfWidth: record.arenaWidth / 2,
            cornerCut: record.cornerCut,
            topEdge: record.topEdge,
            netThickness: record.netThickness,
            roofHeight: record.roofHeight,
            tickSeconds: 1 / 60,
        };
        const press = (x: number): SetCandidate => ({
            car: 1 as unknown as Entity,
            tier: SetTier.Loose,
            gap: 4,
            position: new Vector3(x, 2, 0),
            velocity: new Vector3(0, 1, 0),
            fraction: 1,
            side: Side.Orange,
            fromLaunch: 0,
            fromLaunchSeconds: 0,
        });
        runUnshared(() => {
            startPlanTick();
            expect(previewSetLanding(press(-6), court, record)).toBe(true);
            expect(previewSetLanding(press(-12), court, record)).toBe(false);
            expect(readStepsLeft()).toBe(tickSteps);
            //  A loose set that keeps a share of no speed across rises
            //  straight too.
            const keeping = { ...record, setLooseKeep: 0.05 };
            expect(previewSetLanding(press(-6), court, keeping)).toBe(true);
            expect(readStepsLeft()).toBe(tickSteps);
        });
    });

    it("reads a straight set over a curve where its drift lands it, at no cost", () => {
        //  A 32 by 30 m court with 4 m curves: a loose press over the side
        //  wall's curve drifts in, from 10.2 m off the net to 8.4 m.
        const record = {
            ...tuningDefaults,
            arenaLength: 32,
            arenaWidth: 30,
            curveRadius: 4,
        };
        const numbers = readArenaNumbers(record);
        const court: SetCourt = {
            gravity: record.ballGravity,
            drag: record.ballDrag,
            radius: record.ballRadius,
            halfLength: record.arenaLength / 2,
            halfWidth: record.arenaWidth / 2,
            cornerCut: record.cornerCut,
            topEdge: record.topEdge,
            netThickness: record.netThickness,
            roofHeight: record.roofHeight,
            tickSeconds: 1 / 60,
            surface: buildArenaSurface(numbers),
            facets: readBallFacetPlanes(numbers),
        };
        const press = (tier: SetTier): SetCandidate => ({
            car: 1 as unknown as Entity,
            tier,
            gap: 1,
            position: new Vector3(-10.2, 5, 10.6),
            velocity: new Vector3(0, 1, 0),
            fraction: 1,
            side: Side.Orange,
            fromLaunch: 0,
            fromLaunchSeconds: 0,
        });
        for (const tier of [SetTier.Clean, SetTier.Loose])
            runUnshared(() => {
                startPlanTick();
                expect(
                    previewSetLanding(press(tier), court, record),
                    tier,
                ).toBe(true);
                expect(readStepsLeft()).toBe(tickSteps);
                //  Where the room's own solve lands it.
                const solved = solveWholeSet(
                    {
                        position: press(tier).position,
                        velocity: press(tier).velocity,
                        tier,
                        sideSign: -1,
                    },
                    court,
                    record,
                );
                expect(solved?.landFromNet).toBeCloseTo(8.44, 1);
            });
    });

    it("weighs a loose set only with room in the tick's share, and counts it", () => {
        const court = {
            gravity: tuning.ballGravity,
            drag: tuning.ballDrag,
            radius: tuning.ballRadius,
            halfLength: tuning.arenaLength / 2,
            halfWidth: tuning.arenaWidth / 2,
            cornerCut: tuning.cornerCut,
            topEdge: tuning.topEdge,
            netThickness: tuning.netThickness,
            roofHeight: tuning.roofHeight,
            tickSeconds: 1 / 60,
        };
        //  A loose set beside the side wall, whose drift the room's solve
        //  would cut, the solve's costliest case.
        const loose: SetCandidate = {
            car: 1 as unknown as Entity,
            tier: SetTier.Loose,
            gap: 2,
            position: new Vector3(7.95, 2.5, 17),
            velocity: new Vector3(6, -1, 5),
            fraction: 1,
            side: Side.Blue,
            fromLaunch: 0,
            fromLaunchSeconds: 0,
        };
        //  In a tick's share of its own, given back after.
        runUnshared(() => {
            startPlanTick();
            expect(previewSetLanding(loose, court, tuning)).toBe(false);
            const spent = tickSteps - readStepsLeft();
            expect(spent).toBeGreaterThan(0);
            expect(spent).toBeLessThanOrEqual(loosePreviewSteps);
            //  Short of room: deferred, and nothing spent.
            startPlanTick();
            spendSteps(tickSteps - loosePreviewSteps + 1);
            const left = readStepsLeft();
            expect(previewSetLanding(loose, court, tuning)).toBeNull();
            expect(readStepsLeft()).toBe(left);
            //  Under the least pull and no drag, a preview that would take a
            //  whole share stops at its own, in a fresh tick and in one with
            //  just its room left, and the set is not pressed.
            const slow = {
                ...tuning,
                ballGravity: 1,
                ballDrag: 0,
                setLooseRise: 16.4,
            };
            const floaty = { ...court, gravity: 1, drag: 0 };
            const drop: SetCandidate = {
                ...loose,
                position: new Vector3(7.95, 1.6, 0),
                velocity: new Vector3(0.25, -5, 0),
            };
            for (const spent of [0, tickSteps - loosePreviewSteps]) {
                startPlanTick();
                spendSteps(spent);
                expect(previewSetLanding(drop, floaty, slow)).toBe(false);
                expect(readStepsLeft()).toBeGreaterThanOrEqual(
                    tickSteps - spent - loosePreviewSteps,
                );
                expect(readStepsLeft()).toBeGreaterThanOrEqual(0);
            }
        });
    });

    it("presses a set that is due before it lets an unreachable stand go", () => {
        //  A stand 2 m off, its moment one tick away: past the run's
        //  reach, but a press due this tick is made and keeps it.
        const at = carAt(7);
        const stand = { slack: 1.5, x: 5, z: 0, index: 1, atSeconds: 1 / 60 };
        expect(isStandReachable(at, stand, tuning)).toBe(false);
        const keep = (isPressed: boolean) => {
            const hold = { setStand: { ...stand }, hasPressedSet: false };
            const kept = keepSetStand(hold, at, tuning, () => isPressed);
            return { kept: kept !== null, pressed: hold.hasPressedSet };
        };
        expect(keep(true)).toEqual({ kept: true, pressed: true });
        expect(keep(false)).toEqual({ kept: false, pressed: false });
        //  Once pressed, the stand is not pressed again.
        let tries = 0;
        const hold = { setStand: { ...stand }, hasPressedSet: true };
        keepSetStand(hold, at, tuning, () => {
            tries++;
            return true;
        });
        expect(tries).toBe(0);
    });

    it("waits past a deep press for a later one, until the stand's moment", () => {
        //  A reachable stand 0.7 s off, whose first presses land deep.
        const stand = { slack: 1.5, x: 7.95, z: 0, index: 40, atSeconds: 0.7 };
        const hold = { setStand: { ...stand }, hasPressedSet: false };
        const at = (nowSeconds: number) => ({ ...carAt(8.9), nowSeconds });
        expect(keepSetStand(hold, at(0), tuning, () => false)).not.toBeNull();
        //  It improves: pressed eight ticks on.
        expect(
            keepSetStand(hold, at(8 / 60), tuning, () => true),
        ).not.toBeNull();
        expect(hold.hasPressedSet).toBe(true);
        //  It stays deep: let go once the moment passes.
        const deep = { setStand: { ...stand }, hasPressedSet: false };
        expect(
            keepSetStand(deep, at(0.65), tuning, () => false),
        ).not.toBeNull();
        expect(keepSetStand(deep, at(0.75), tuning, () => false)).toBeNull();
    });

    it("lets a stand go once the car cannot reach it by its moment", () => {
        //  6.5 m behind a car that faces the net, which backs up to it.
        const stand = { slack: 1.5, x: 8, z: 0, index: 0, atSeconds: 0.6 };
        expect(isStandReachable(carAt(1.5), stand, tuning)).toBe(false);
        expect(
            isStandReachable(carAt(1.5), { ...stand, atSeconds: 2 }, tuning),
        ).toBe(true);
    });
});
