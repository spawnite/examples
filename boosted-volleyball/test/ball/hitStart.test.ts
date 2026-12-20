// @vitest-environment node
import {
    addOrSetTrait,
    simulateFlight,
    FlightTrait,
    readControlled,
    readFlight,
    readLocalPlayer,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestPage, type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import {
    findBall,
    holdBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import { balls } from "../../src/ball/balls";
import { findTouch, measureCarGap, readCarBox } from "../../src/ball/contact";
import {
    moveToSurface,
    placeHitLaunch,
    readLocalHitGuess,
} from "../../src/ball/hits";
import { readSetApex, readSetCourt, SetTier } from "../../src/ball/set";
import { CarTrait, resetCar } from "../../src/car/car";
import { Side, SideTrait } from "../../src/rules/sides";
import { holdControls } from "../car/driving";
import { rebuildArena } from "../../src/arena/arena";
import { game } from "../../src/game";
import { readCountdownSeconds } from "../../src/rules/match";
import { startMatch } from "../../src/rules/rally";
import { Court } from "../../src/scenes/Court";
import {
    tuningDefaults,
    tuningEntries,
    type Tuning,
} from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import {
    drillsOff,
    facingBlue,
    heard,
    hitLog,
    placeCar,
    readCarStart,
    readDeepest,
    stubDriver,
    stubYaw,
    timeout,
} from "./hitRoom";
import { startPracticeRoom } from "../practice/practiceRoom";

//  Where a hit starts the ball, read at the end of each tick: the ball
//  stays clear of the hitter's box, inside the arena and over the sand,
//  whatever the moment of the touch inside its tick.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
    heard.length = 0;
    stubYaw.rate = 0;
});

const radius = tuningDefaults.ballRadius;
const wallClear = tuningDefaults.arenaLength / 2 - radius;
//  The gate: a ball may sit no deeper than this in the hitter's box, the
//  wall or the sand at a tick's end, metres.
const gate = 0.002;

/** One strike: the car's start, given as the gap from its box to the ball
 *  along `toward`, its velocity, and what else the row sets. */
interface Row {
    name: string;
    ballAt: Vector3;
    /** Launches the ball at this velocity as the car starts, in place of
     *  holding it. */
    ballVelocity?: Vector3;
    /** The way the car moves to meet the ball, from the car to the ball. */
    toward: Vector3;
    /** The gap between the car's box and the ball at the start, metres. */
    gap: number;
    speed: number;
    /** Places the car this far off the line through the ball, metres. */
    offset?: Vector3;
    yawRate?: number;
    /** A sprung car on its own drive, reset this far behind the ball
     *  facing it, at full throttle and boost, jumping at the start where
     *  `isJump` says. */
    sprung?: { distance: number; isJump: boolean };
    isPushSpent?: boolean;
    isServe?: boolean;
    isSetPress?: boolean;
    /** The touch comes at the very end of its tick. */
    isTickEnd?: boolean;
    /** Stops the car on the room's first hit, as a car that brakes. */
    isStopOnHit?: boolean;
    /** A pinch of the ball between the hitter and the arena, where no
     *  flight fits: the arena wins, and the car may overlap the ball by up
     *  to this many metres while it presses on. */
    pinchDepth?: number;
    /** A touch a wall sends back into the hitter: the page, which knows
     *  the hitter as the room does, launches each hit where the room
     *  does. */
    isPageAsRoom?: boolean;
    /** Whether the ball should be down on the sand by the run's end. */
    isLanding?: boolean;
    tuning?: Partial<Record<keyof Tuning, number>>;
    ticks?: number;
}

/** Holds the ball and drives the sprung `car` at it on its own drive. */
async function placeSprung(
    started: TestRoom,
    page: TestPage,
    car: Entity,
    row: Row,
    { distance, isJump }: { distance: number; isJump: boolean },
) {
    await started.runAuthoritativeSystem((step) => {
        resetCar(step, car, {
            x: row.ballAt.x,
            z: row.ballAt.z + distance,
            yaw: 0,
        });
        holdBall(step, row.ballAt);
    });
    await started.play(1);
    holdControls(page, { throttle: 1, boost: true, jump: isJump, pitch: 0 });
    await started.play(0.1);
    holdControls(page, { throttle: 1, boost: true, pitch: 0 });
}

/** Holds the ball and starts the stubbed `car` at it at the row's speed. */
async function placeStubbed(started: TestRoom, car: Entity, row: Row) {
    const carAt = readCarStart(car, row);
    await started.runAuthoritativeSystem((step) => {
        holdBall(step, row.ballAt);
        placeCar(car, carAt)(step);
    });
    await started.play(0.5);
    const velocity = row.toward.clone().normalize().multiplyScalar(row.speed);
    await started.runAuthoritativeSystem((step) => {
        placeCar(car, carAt, { velocity })(step);
        if (row.ballVelocity)
            launchBall(step, {
                position: row.ballAt,
                velocity: row.ballVelocity,
            });
        if (row.isPushSpent)
            setTrait(step, car, CarTrait, { isPushSpent: true });
        const ball = findBall(step.world);
        if (row.isServe && ball) {
            addOrSetTrait(step, car, SideTrait, {
                side: Side.Blue,
                seat: 0,
                isFiller: false,
            });
            setTrait(step, ball, RallyTrait, {
                phase: RallyPhase.Serving,
                server: car,
            });
        }
    });
}

interface Struck {
    deepest: number;
    /** The least gap on the tick the room's first hit lands. */
    atLaunch: number;
    furthestX: number;
    lowestY: number;
    hits: number;
    isLanded: boolean;
    corrections: number;
    /** The most metres a launch the page guessed stood off the room's
     *  launch of the same number. */
    pageMiss: number;
    /** Metres between a set's apex and its tier's apex for where it
     *  launched. */
    apexMiss: number;
    /** Ticks a surface turned the set's flight before its first landing. */
    setTurns: number;
    /** Metres inside the flat floor's edge that the set first landed,
     *  below 0 on a curve's foot. */
    setLandInset: number;
}

async function strike(row: Row): Promise<Struck> {
    room = await startPracticeRoom({
        game,
        seed: 1,
        testPlugins: [
            drillsOff(),
            ...(row.sprung ? [] : [stubDriver()]),
            hitLog(),
        ],
    });
    const started = room;
    await started.play(0.1);
    await started.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("The room has no tuning record.");
        setTrait(step, record, TuningTrait, { ...row.tuning });
        if (row.tuning?.curveRadius !== undefined) rebuildArena(step);
    });
    const page = await started.joinPage({
        name: "Ada",
        link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
        seed: 1,
    });
    await started.play(1);
    const [car] = readControlled(started.world, page.player, CarTrait);
    if (!car) throw new Error("No car.");
    if (row.sprung) await placeSprung(started, page, car, row, row.sprung);
    else await placeStubbed(started, car, row);
    const before = page.corrections.count;
    if (row.yawRate) stubYaw.rate = row.yawRate;
    if (row.isSetPress) {
        const player = readLocalPlayer(page.world);
        const [pageCar] = player
            ? readControlled(page.world, player, CarTrait)
            : [];
        const pageBall = findBall(page.world);
        if (!pageCar || !pageBall) throw new Error("No page ball.");
        void sendCommand(
            page.world,
            balls.commands.set,
            { ball: pageBall },
            { entity: pageCar },
        );
    }
    const struck: Struck = {
        deepest: Infinity,
        atLaunch: Infinity,
        furthestX: -Infinity,
        lowestY: Infinity,
        hits: 0,
        isLanded: false,
        corrections: 0,
        pageMiss: 0,
        apexMiss: 0,
        setTurns: 0,
        setLandInset: -Infinity,
    };
    //  Each launch the page guessed for its own car, where its guess put
    //  the ball.
    const pageLaunches = new Map<number, Vector3>();
    const probe = page.onStep(() => {
        const guess = readLocalHitGuess(page.world);
        const pageBall = findBall(page.world);
        const guessed = pageBall && readTrait(pageBall, FlightTrait);
        if (
            guess &&
            guessed?.launches === guess.launch &&
            !pageLaunches.has(guess.launch)
        )
            pageLaunches.set(guess.launch, guessed.position.clone());
    });
    for (let tick = 0; tick < (row.ticks ?? 40); tick++) {
        await started.play(1 / 60);
        if (row.isStopOnHit && heard.length > 0)
            await started.runAuthoritativeSystem((step) => {
                setTrait(step, car, CarTrait, { velocity: new Vector3() });
            });
        const gap = readDeepest(started.world, [car]);
        struck.deepest = Math.min(struck.deepest, gap);
        if (heard.length > 0 && struck.atLaunch === Infinity)
            struck.atLaunch = gap;
        const ball = findBall(started.world);
        const at = ball && readTrait(ball, TransformTrait)?.position;
        if (at) {
            struck.furthestX = Math.max(struck.furthestX, at.x);
            struck.lowestY = Math.min(struck.lowestY, at.y);
        }
    }
    const ball = findBall(started.world);
    const launched = ball && readTrait(ball, FlightTrait);
    struck.isLanded =
        !!launched &&
        readFlight(started.world, ball, { atSeconds: launched.atSeconds + 1 })
            ?.landedAtSeconds != null;
    probe();
    struck.hits = heard.length;
    //  Each car hit the room made, against the page's guess of it: none
    //  guessed, or no car hit to compare, counts as a miss without end.
    let compared = 0;
    for (const hit of heard) {
        if (hit.setTier || !hit.launched) continue;
        const guessed = pageLaunches.get(hit.launch);
        compared++;
        struck.pageMiss = Math.max(
            struck.pageMiss,
            guessed ? guessed.distanceTo(hit.launched.position) : Infinity,
        );
    }
    if (compared === 0) struck.pageMiss = Infinity;
    struck.corrections = page.corrections.count - before;
    //  The set's own launch, flown by the engine from where it left to its
    //  first landing: its top against its tier's apex for that start, any
    //  tick a surface turned it, and where it came down.
    struck.apexMiss = 0;
    const set = heard.find((hit) => hit.setTier);
    if (ball && set?.launched) {
        const tick = 1 / 60;
        const court = readSetCourt(started.world, ball, tick);
        const at = set.launched.position.clone();
        const moving = set.launched.velocity.clone();
        const free = new Vector3();
        let apex = at.y;
        const freeEnd = new Vector3();
        for (let step = 0; step < 600; step++) {
            free.copy(moving);
            free.y -= court.gravity * tick;
            free.multiplyScalar(1 / (1 + court.drag * free.length() * tick));
            freeEnd.copy(at).addScaledVector(free, tick);
            const flown = simulateFlight(started.world, ball, {
                position: at,
                velocity: moving,
                seconds: tick,
            });
            at.copy(flown.position);
            apex = Math.max(apex, at.y);
            if (flown.isLanded) {
                //  The free move clipped where the centre crosses its
                //  radius's height: a bounce on the way lands elsewhere.
                if (free.y < 0)
                    freeEnd.addScaledVector(
                        free,
                        Math.max((court.radius - freeEnd.y) / free.y, -tick),
                    );
                if (at.distanceTo(freeEnd) > 1e-6) struck.setTurns++;
                //  Inside the flat floor's edge, a curve's radius in from
                //  each wall and corner wall.
                const flat = Math.max(court.radius, court.surface?.radius ?? 0);
                const along = Math.abs(at.x);
                const across = Math.abs(at.z);
                struck.setLandInset =
                    Math.min(
                        court.halfLength - along,
                        court.halfWidth - across,
                        court.cornerCut > 0
                            ? (court.halfLength +
                                  court.halfWidth -
                                  court.cornerCut -
                                  along -
                                  across) /
                                  Math.SQRT2
                            : Infinity,
                    ) - flat;
                break;
            }
            if (flown.velocity.distanceTo(free) > 1e-6) struck.setTurns++;
            moving.copy(flown.velocity);
        }
        struck.apexMiss = Math.abs(
            apex -
                readSetApex(
                    set.launched.position.y,
                    set.setTier as SetTier,
                    tuningDefaults,
                    court.roofHeight,
                ),
        );
    }
    console.info(
        `start gap | ${row.name} | apex miss ${(struck.apexMiss * 1000).toFixed(1)} mm | set turns ${struck.setTurns} | set lands ${struck.setLandInset.toFixed(3)} m in | hits ${struck.hits} | deepest ${(struck.deepest * 1000).toFixed(1)} mm | at launch ${(struck.atLaunch * 1000).toFixed(1)} mm | furthest x ${struck.furthestX.toFixed(3)} | lowest y ${struck.lowestY.toFixed(3)} | corrections ${struck.corrections} | page miss ${(struck.pageMiss * 1000).toFixed(1)} mm`,
    );
    return struck;
}

const minusX = new Vector3(-1, 0, 0);
const plusX = new Vector3(1, 0, 0);
const down = new Vector3(0, -1, 0);
const up = new Vector3(0, 1, 0);
const ballMid = new Vector3(-12, 2.6, 0);

const rows: Row[] = [
    //  A touch on the first substep, a few centimetres deep.
    {
        name: "ground hit at 20 m/s",
        ballAt: ballMid,
        toward: minusX,
        gap: 0.3,
        speed: 20,
    },
    //  The touch in the tick's last thousandth: no time is left in the
    //  tick to carry the ball out.
    {
        name: "touch at f = 1, 36 m/s",
        ballAt: ballMid,
        toward: minusX,
        gap: 36 / 60 - 0.0005,
        speed: 36,
        isTickEnd: true,
    },
    {
        name: "touch at f = 1, 20 m/s",
        ballAt: ballMid,
        toward: minusX,
        gap: 20 / 60 - 0.0003,
        speed: 20,
        ticks: 40,
        isTickEnd: true,
    },
    //  The car's side sweeps a grazing ball as it turns.
    {
        name: "a turning car's side",
        ballAt: ballMid,
        toward: new Vector3(0, 0, -1),
        gap: 0.002,
        speed: 0.5,
        yawRate: 4,
    },
    //  A ball sliding along the nose of a car that turns under it: the
    //  face turns while the ball slides to another part of it.
    {
        name: "a ball sliding along a turning nose",
        ballAt: ballMid,
        ballVelocity: new Vector3(-1, 0, 12),
        toward: plusX,
        offset: new Vector3(0, 0, -0.2),
        gap: 0.003,
        speed: 0,
        yawRate: 4,
        isPushSpent: true,
    },
    //  A ball settling on a still roof under a strong pull, with no
    //  bounce: the floor gives it no speed off the roof, and the rest of
    //  the tick pulls it back down.
    {
        name: "a ball settling on a still roof",
        ballAt: new Vector3(-12, 4.4, 0),
        ballVelocity: new Vector3(0, -0.5, 0),
        toward: up,
        gap: 0.001,
        speed: 0,
        isPushSpent: true,
        tuning: { hitRestitution: 0, ballGravity: 15 },
    },
    //  A spent contact at the cap: the bounce is capped under the car's
    //  speed, so the separation alone keeps the ball ahead of the face.
    {
        name: "plain bounce at the cap, 16 m/s",
        ballAt: ballMid,
        toward: minusX,
        gap: -0.01,
        speed: 16,
        isPushSpent: true,
        tuning: { ballSpeedCap: 10 },
    },
    {
        name: "timed rule at 20 m/s",
        ballAt: ballMid,
        toward: minusX,
        gap: 0.3,
        speed: 20,
        tuning: { hitResponse: 1 },
    },
    {
        //  The serve leaves at its cap, slower than the car, which passes
        //  through it until it crosses: it starts at the box's surface, and
        //  the face gains on it by less than a tick's travel.
        name: "a capped serve at 20 m/s",
        ballAt: ballMid,
        toward: minusX,
        gap: 0.3,
        speed: 20,
        isServe: true,
    },
    //  A set pressed as the roof rises into a ball resting on it.
    {
        name: "a set from a rising roof",
        ballAt: new Vector3(-12, 4.4, 0),
        toward: up,
        gap: 0.01,
        speed: 3,
        isSetPress: true,
    },
    //  The same press with the roof placed 8 cm into the ball. The roof's
    //  touches part the two before the press runs.
    {
        name: "a set pressed as a rising roof drives into the ball",
        ballAt: new Vector3(-12, 4.4, 0),
        toward: up,
        gap: -0.08,
        speed: 3,
        isSetPress: true,
    },
    //  On the default court the ball stands over the end wall's curve,
    //  and the set drifts in to the flat floor. On a flat court it rises
    //  straight.
    ...[undefined, 0].map((curveRadius): Row => ({
        name: `a set pressed by the end wall, ${curveRadius === 0 ? "flat" : "curved"}`,
        ballAt: new Vector3(-wallClear + 0.1, 4.4, 0),
        toward: up,
        gap: -0.08,
        speed: 3,
        isSetPress: true,
        ...(curveRadius === undefined ? {} : { tuning: { curveRadius } }),
    })),
    //  A set pressed with the ball 3 cm into the setter's net side, a
    //  centimetre past the net's margin on each side, which counts the
    //  set's 5 cm clearance: the ball cleared of the car would cross the
    //  margin, so the set leaves from the press.
    ...[1, -1].map((sign): Row => ({
        name: `a set pressed with the ball in the setter's net side, ${sign > 0 ? "blue" : "orange"}`,
        ballAt: new Vector3(
            sign * (tuningDefaults.netThickness / 2 + radius + 0.06),
            4.5,
            0,
        ),
        toward: new Vector3(-sign, 0, 0),
        //  Keep the center just above the 0.401 m roof as it pinches.
        offset: new Vector3(0, -0.41, 0),
        gap: -0.03,
        speed: 0,
        isSetPress: true,
        //  The ball is held 3 cm in before the press.
        pinchDepth: 0.031,
    })),
    //  The same press with the ball in the setter's wall side, 1 cm off
    //  the end wall: the clearing move of 3 cm stops at the wall, and a
    //  touch the wall sends back into the car leaves it no deeper.
    {
        name: "a set pressed with the ball in the setter's wall side",
        ballAt: new Vector3(wallClear - 0.01, 4.5, 0),
        toward: plusX,
        //  Keep the center just above the 0.401 m roof as it pinches.
        offset: new Vector3(0, -0.41, 0),
        gap: -0.03,
        speed: 0,
        isSetPress: true,
        pinchDepth: 0.031,
        isPageAsRoom: true,
    },
    //  The nose drives the ball into the end wall and stops there.
    {
        name: "end wall at 20 m/s",
        ballAt: new Vector3(wallClear - 0.3, 2.6, 0),
        toward: plusX,
        gap: 0.3,
        speed: 20,
        isStopOnHit: true,
        pinchDepth: 0.02,
    },
    //  The roof drives the ball into the sand inside the partial tick.
    {
        name: "spike into the sand",
        isLanding: true,
        ballAt: new Vector3(-12, radius + 0.3, 0),
        toward: down,
        gap: 0.2,
        speed: 12,
        isStopOnHit: true,
        pinchDepth: 0.06,
        ticks: 30,
    },
    {
        name: "sprung car at full boost",
        ballAt: new Vector3(-12, radius + 0.1, 0),
        toward: new Vector3(0, 0, -1),
        gap: 0,
        speed: 0,
        sprung: { distance: 8, isJump: false },
        ticks: 90,
    },
    ...[6, 8].map((distance): Row => ({
        name: `sprung car landing from a jump, ${distance} m out`,
        ballAt: new Vector3(-12, 1.6, 0),
        toward: new Vector3(0, 0, -1),
        gap: 0,
        speed: 0,
        sprung: { distance, isJump: true },
        ticks: 90,
    })),
    //  The car comes down on the ball and drives it into the sand.
    {
        name: "sprung car landing on the ball",
        ballAt: new Vector3(-12, radius + 0.7, 0),
        toward: new Vector3(0, 0, -1),
        gap: 0,
        speed: 0,
        sprung: { distance: 4, isJump: true },
        pinchDepth: 0.5,
        ticks: 90,
    },
];

describe("where a hit starts the ball, at the end of each tick", () => {
    const isClear = async (row: Row) => {
        const struck = await strike(row);
        expect(struck.hits).toBeGreaterThan(0);
        if (row.isServe)
            expect(struck.atLaunch).toBeGreaterThanOrEqual(-row.speed / 60);
        else {
            expect(struck.deepest).toBeGreaterThanOrEqual(
                -(row.pinchDepth ?? gate),
            );
        }
        expect(struck.furthestX).toBeLessThanOrEqual(wallClear + gate);
        expect(struck.lowestY).toBeGreaterThanOrEqual(radius - gate);
        if (row.isLanding) expect(struck.isLanded).toBe(true);
        if (row.isPageAsRoom) expect(struck.pageMiss).toBeLessThan(1e-3);
        //  A set solved from where it launches tops out at its tier's
        //  apex for that start and comes down on the flat floor, touching
        //  nothing on the way.
        if (row.isSetPress) {
            expect(heard.some((hit) => hit.setTier)).toBe(true);
            expect(struck.apexMiss).toBeLessThan(0.02);
            expect(struck.setTurns).toBe(0);
            expect(struck.setLandInset).toBeGreaterThanOrEqual(0);
        }
    };
    it.each(rows)(
        "$name: clear of the hitter's box, the wall and the sand",
        isClear,
        timeout,
    );

    it.each(rows.filter((row) => row.isTickEnd))(
        "$name: the touch comes in the tick's last hundredth",
        (row) => {
            const back = row.toward.clone().normalize().negate();
            const gapAt = (distance: number) =>
                measureCarGap(
                    row.ballAt.clone().addScaledVector(back, distance),
                    facingBlue,
                    row.ballAt,
                    radius,
                );
            let low = 0;
            let high = 8;
            for (let pass = 0; pass < 60; pass++) {
                const middle = (low + high) / 2;
                if (gapAt(middle) < row.gap) low = middle;
                else high = middle;
            }
            const carFrom = row.ballAt.clone().addScaledVector(back, high);
            const touch = findTouch({
                carFrom,
                carTo: carFrom
                    .clone()
                    .addScaledVector(row.toward, row.speed / 60),
                carRotationFrom: facingBlue,
                carRotationTo: facingBlue,
                ballFrom: row.ballAt,
                ballTo: row.ballAt,
                ballRadius: radius,
                tickSeconds: 1 / 60,
                substeps: tuningDefaults.hitSubsteps,
                carBox: readCarBox(),
            });
            expect(touch?.fraction).toBeGreaterThan(0.99);
        },
    );
});

describe("the referee reads the touch, not where the flight starts", () => {
    it(
        "releases a serve touched on the server's side whose start crosses the net",
        async () => {
            room = await startPracticeRoom({
                game,
                scene: Court,
                seed: 1,
                testPlugins: [stubDriver(), hitLog()],
            });
            const started = room;
            const ada = await started.joinPage({
                name: "Ada",
                link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
                seed: 1,
            });
            await started.play(1);
            await started.runAuthoritativeSystem((step) => {
                expect(startMatch(step, { first: Side.Orange })).toBe(true);
            });
            await started.play(
                readCountdownSeconds({ orange: 0, blue: 0 }, tuningDefaults) -
                    0.5,
            );
            const [car] = readControlled(started.world, ada.player, CarTrait);
            const ball = findBall(started.world);
            if (!car || !ball) throw new Error("No car or ball.");
            expect(readTrait(ball, RallyTrait)?.server).toBe(car);
            //  The ball held over the net, 5 cm on orange's side, and the
            //  server's nose 5 cm short of it at 30 m/s: the touch is on
            //  orange's side, and the rest of the tick carries the ball
            //  past the net's plane.
            const ballAt = new Vector3(-0.05, 6, 0);
            const carAt = readCarStart(car, {
                ballAt,
                toward: plusX,
                gap: 0.05,
            });
            await started.runAuthoritativeSystem((step) => {
                holdBall(step, ballAt);
                placeCar(car, carAt)(step);
            });
            await started.play(0.5);
            await started.runAuthoritativeSystem((step) => {
                placeCar(car, carAt, { velocity: new Vector3(30, 0, 0) })(step);
            });
            await started.playUntil(() => heard.length > 0, { maxSeconds: 1 });
            await started.play(0.1);
            const launched = readTrait(ball, FlightTrait);
            const [serve] = heard;
            expect(serve?.car).toBe(car);
            expect(
                readFlight(started.world, ball, {
                    atSeconds: launched?.atSeconds ?? 0,
                })?.position.x,
            ).toBeGreaterThan(0);
            expect(readTrait(ball, RallyTrait)?.phase).toBe(RallyPhase.Rally);
        },
        timeout,
    );
});

describe("a pinch under the roof", () => {
    /** Two cars pinch a held ball `headroom` metres under the roof's
     *  clearance, their centres `drop` metres under the ball's, and the
     *  ball's highest centre and least gap to their boxes after. */
    async function pinchUnderRoof(
        headroom: number,
        drop: number,
        overheadLift?: number,
        tuning?: Partial<Record<keyof Tuning, number>>,
    ) {
        room = await startPracticeRoom({
            game,
            seed: 1,
            testPlugins: [drillsOff(), stubDriver(), hitLog()],
        });
        const started = room;
        if (tuning)
            await started.runAuthoritativeSystem((step) => {
                const record = findTuningEntity(step.world);
                if (!record) throw new Error("The room has no tuning record.");
                setTrait(step, record, TuningTrait, tuning);
            });
        const link = { latencyMilliseconds: 0, jitterMilliseconds: 0 };
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        const bea = await started.joinPage({ name: "Bea", link, seed: 2 });
        const cy = await started.joinPage({ name: "Cy", link, seed: 3 });
        await started.play(1);
        const [adaCar] = readControlled(started.world, ada.player, CarTrait);
        const [beaCar] = readControlled(started.world, bea.player, CarTrait);
        const [cyCar] = readControlled(started.world, cy.player, CarTrait);
        if (!adaCar || !beaCar || !cyCar) throw new Error("No car.");
        //  The contested tick's pinch, up under the roof.
        const top = tuningDefaults.roofHeight - radius - headroom;
        const ballAt = new Vector3(-12, top, 0);
        const adaAt = new Vector3(-12, top - drop, -2.5);
        const beaAt = new Vector3(-12, top - drop, 2.5);
        //  The third car held over the ball, its box's floor `overheadLift`
        //  over the ball's top, under it where that is below 0, or parked
        //  far off.
        const box = readCarBox();
        const cyAt =
            overheadLift === undefined
                ? new Vector3(12, 1, 8)
                : new Vector3(
                      -12,
                      top +
                          radius +
                          overheadLift -
                          box.centre.y +
                          box.halves[1],
                      0,
                  );
        await started.runAuthoritativeSystem((step) => {
            holdBall(step, ballAt);
            placeCar(adaCar, adaAt)(step);
            placeCar(beaCar, beaAt)(step);
            placeCar(cyCar, cyAt)(step);
        });
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            placeCar(adaCar, adaAt, { velocity: new Vector3(0, 0, 8) })(step);
            placeCar(beaCar, beaAt, { velocity: new Vector3(0, 0, -8) })(step);
            placeCar(cyCar, cyAt)(step);
        });
        let highest = -Infinity;
        let deepest = Infinity;
        for (let tick = 0; tick < 60; tick++) {
            await started.runAuthoritativeSystem((step) =>
                placeCar(cyCar, cyAt)(step),
            );
            await started.play(1 / 60);
            const at = readTrait(ball(started.world), TransformTrait);
            highest = Math.max(highest, at?.position.y ?? -Infinity);
            if (heard.length === 0) continue;
            deepest = Math.min(
                deepest,
                readDeepest(started.world, [adaCar, beaCar, cyCar]),
            );
        }
        //  The least gap from the first launch's start to the cars but its
        //  hitter, as they stood when the hit resolved.
        const [first] = heard;
        const others = [...(first?.launchGaps ?? [])]
            .filter(([car]) => car !== first?.car)
            .map(([, gap]) => gap);
        //  Every car but the hitter, so a missing gap cannot pass.
        if (first && (others.length !== 2 || !others.every(Number.isFinite)))
            throw new Error("The first launch has no gap for each other car.");
        const atLaunch = Math.min(...others);
        return { highest, deepest, atLaunch };
    }

    it(
        "launches the ball where the hit put it when no lift clears the other car under the roof",
        async () => {
            const { highest } = await pinchUnderRoof(0.4, 0);
            expect(heard.length).toBeGreaterThan(0);
            expect(highest).toBeLessThanOrEqual(
                tuningDefaults.roofHeight - radius + gate,
            );
        },
        timeout,
    );

    it(
        "lifts the ball over the cars where the roof leaves less room than the squeeze's first try",
        async () => {
            //  The cars ride under the ball so it clears their boxes 15 cm
            //  up, under 20 cm of headroom.
            const box = readCarBox();
            const { highest, deepest } = await pinchUnderRoof(
                0.2,
                radius + box.centre.y + box.halves[1] - 0.15,
            );
            expect(heard.length).toBeGreaterThan(0);
            expect(deepest).toBeGreaterThan(-gate);
            expect(highest).toBeLessThanOrEqual(
                tuningDefaults.roofHeight - radius + gate,
            );
        },
        timeout,
    );

    it(
        "lifts the ball into the room between the cars under it and a car over it",
        async () => {
            //  The cars under the ball leave it clear 0.28 m up, and the
            //  car over it blocks every lift from about 0.39 m to the
            //  roof's 0.59 m: the first launch takes the room between. The
            //  car over it is held there every tick, so the ticks after
            //  pinch the ball between three cars, and only the launch's
            //  start is read.
            const box = readCarBox();
            const { highest, atLaunch } = await pinchUnderRoof(
                0.65,
                radius + box.centre.y + box.halves[1] - 0.28,
                0.45,
            );
            expect(heard.length).toBeGreaterThan(0);
            expect(atLaunch).toBeGreaterThan(-gate);
            expect(highest).toBeLessThanOrEqual(
                tuningDefaults.roofHeight - radius + gate,
            );
        },
        timeout,
    );

    it(
        "lifts the ball its whole clearance over the cars where the lift is over a metre at the most drag",
        async () => {
            //  The third car stands under the ball, its box's floor 1.3 m
            //  under the ball's top, so the ball clears it over a metre
            //  up, where the most drag shortens a lift flown in a
            //  millisecond by about a centimetre.
            const { atLaunch } = await pinchUnderRoof(2.5, 0.6, -1.3, {
                ballDrag: tuningEntries.ballDrag.max,
            });
            expect(heard.length).toBeGreaterThan(0);
            expect(atLaunch).toBeGreaterThan(-gate);
        },
        timeout,
    );
});

/** The ball on `world`. */
function ball(world: Parameters<typeof findBall>[0]) {
    const found = findBall(world);
    if (!found) throw new Error("No ball.");
    return found;
}

describe("a clearing move", () => {
    //  A hit's move out of a car, flown over a millisecond: the whole way
    //  in open air, whatever the drag or the way, and no farther than a
    //  wall it meets on the way.
    const open = new Vector3(-12, 2.6, 0);
    const byWall = new Vector3(wallClear - 0.05, 2.6, 0);
    const rows: {
        name: string;
        from: Vector3;
        way: Vector3;
        drag?: number;
        /** Metres the move may stop short of the way asked. */
        short: number;
    }[] = [
        {
            name: "a long clear at the default drag",
            from: open,
            way: new Vector3(0.15, 0, 0),
            short: 1e-4,
        },
        {
            name: "a long clear at the most drag",
            from: open,
            way: new Vector3(0.15, 0, 0),
            drag: 0.01,
            short: 5e-4,
        },
        {
            name: "a clear straight down, with gravity",
            from: open,
            way: new Vector3(0, -0.15, 0),
            short: 1e-4,
        },
        {
            name: "a clear that glances off the end wall half way",
            from: byWall,
            way: new Vector3(0.1, 0, 0.1),
            short: Infinity,
        },
    ];
    it.each(rows)(
        "$name",
        async ({ from, way, drag, short }) => {
            room = await startPracticeRoom({
                game,
                seed: 1,
                testPlugins: [drillsOff()],
            });
            const started = room;
            if (drag !== undefined)
                await started.runAuthoritativeSystem((step) => {
                    const record = findTuningEntity(step.world);
                    if (record)
                        setTrait(step, record, TuningTrait, { ballDrag: drag });
                });
            await started.play(0.1);
            const to = from.clone().add(way);
            const at = from.clone();
            await started.runAuthoritativeSystem((step) => {
                const ball = findBall(step.world);
                if (!ball) throw new Error("No ball.");
                moveToSurface(step.world, ball, at, to);
            });
            //  On the straight line, and as far along it as it may go.
            const along = at.clone().sub(from).dot(way) / way.lengthSq();
            const off = at.clone().sub(from).addScaledVector(way, -along);
            expect(off.length()).toBeLessThan(1e-5);
            expect(at.x).toBeLessThanOrEqual(wallClear + 1e-4);
            if (Number.isFinite(short))
                expect(at.distanceTo(to)).toBeLessThan(short);
            //  Up to the wall: the part of the way short of it.
            else expect(at.x).toBeGreaterThan(wallClear - 1e-3);
        },
        timeout,
    );
});

describe("a hit's launch off the end wall onto the sand", () => {
    //  The rest of the touch's tick sends a low ball off the end wall onto
    //  the sand, still overlapping the hitter: it stays landed there, as
    //  the referee reads it, on the page and the room alike.
    it.each([true, false])(
        "stays down where it landed, the room's squeeze %s",
        async (isOthers) => {
            room = await startPracticeRoom({
                game,
                seed: 1,
                testPlugins: [drillsOff(), stubDriver(), hitLog()],
            });
            const started = room;
            await started.play(0.1);
            //  On a flat court, where the end wall meets the sand square.
            await started.runAuthoritativeSystem((step) => {
                const record = findTuningEntity(step.world);
                if (!record) throw new Error("The room has no tuning record.");
                setTrait(step, record, TuningTrait, { curveRadius: 0 });
                rebuildArena(step);
            });
            const page = await started.joinPage({
                name: "Ada",
                link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
                seed: 1,
            });
            await started.play(1);
            const [car] = readControlled(started.world, page.player, CarTrait);
            if (!car) throw new Error("No car.");
            const ballAt = new Vector3(wallClear - 0.02, radius + 0.05, 0);
            //  The car sunk so its roof stands at 0.8 m, under the ball's
            //  centre where it lands: the box's nearest point is below it.
            const box = readCarBox();
            await placeStubbed(started, car, {
                name: "landing",
                ballAt,
                toward: plusX,
                gap: -0.08,
                speed: 0,
                offset: new Vector3(
                    0,
                    0.8 - ballAt.y - (box.centre.y + box.halves[1]),
                    0,
                ),
            });
            let landed: ReturnType<typeof placeHitLaunch> | undefined;
            const flownLanding = new Vector3();
            await started.runAuthoritativeSystem((step) => {
                const ball = findBall(step.world);
                if (!ball) throw new Error("No ball.");
                flownLanding.copy(
                    simulateFlight(step.world, ball, {
                        position: ballAt,
                        velocity: new Vector3(24, -8, 0),
                        seconds: 0.008,
                    }).position,
                );
                landed = placeHitLaunch(step.world, ball, {
                    car,
                    at: ballAt,
                    start: ballAt,
                    velocity: new Vector3(24, -8, 0),
                    seconds: 0.008,
                    isOthers,
                    tuning: tuningDefaults,
                });
            });
            expect(landed?.isLanded).toBe(true);
            expect(landed?.velocity.length()).toBe(0);
            //  Where the flight itself landed, untouched by a clear.
            expect(landed?.position.distanceTo(flownLanding)).toBe(0);
        },
        timeout,
    );
});
