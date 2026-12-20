// @vitest-environment node
import {
    definePlugin,
    defineSystem,
    Phase,
    readControlled,
    readLocalPlayer,
    readTickIndex,
    readTrait,
    setTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import {
    findBall,
    holdBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import { readLocalHitGuess } from "../../src/ball/hits";
import { CarTrait, JumpPhase } from "../../src/car/car";
import { FlipMode } from "../../src/car/flipAssist";
import { game } from "../../src/game";
import {
    findTuningEntity,
    readTuning,
    TuningTrait,
} from "../../src/tuning/tuning";
import { holdControls } from "../car/driving";
import { startPracticeRoom } from "../practice/practiceRoom";
import { drillsOff, heard, hitLog, placeCar, timeout } from "./hitRoom";

//  The assisted flip in a real room: the driver's page and the room read
//  the same ball at the press and latch the same aimed kick, so the page's
//  own hit is the room's. A correction whose re-run steps the press again
//  reads the ball's flight as the room's snapshot holds it, not the page's
//  newer guess of the hit, and the room's word that carries the press
//  brings the room's own latched kick.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
    heard.length = 0;
    nudge.car = null;
    nudge.atTick = -1;
    move.ball = null;
    move.atTick = -1;
    move.velocity = null;
    record.car = null;
    record.centres.clear();
});

/** A change on the room alone to the car's lift bar at one tick, which
 *  the page cannot predict, so the room's word corrects the page from that
 *  tick and the page steps every tick after it again. The bar's rest
 *  starts over, so it stays short until the word reaches the page. */
const nudge = { car: null as Entity | null, atTick: -1 };
const nudger = definePlugin(() => ({
    name: "nudge",
    systems: [
        defineSystem({
            name: "nudgeLift",
            phase: Phase.Rules,
            run: (step) => {
                const { car } = nudge;
                if (!car || readTickIndex(step.tick) !== nudge.atTick) return;
                const state = readTrait(car, CarTrait);
                if (!state) return;
                setTrait(step, car, CarTrait, {
                    liftLeftSeconds: state.liftLeftSeconds - 0.05,
                    liftRestSeconds: 0,
                });
            },
        }),
    ],
}));

/** A move on the room alone of the held ball, at one tick, to `to`:
 *  held there, or launched from there at `velocity`, as another car's
 *  touch launches it. */
const move = {
    ball: null as Entity | null,
    atTick: -1,
    to: new Vector3(),
    velocity: null as Vector3 | null,
};
const mover = definePlugin(() => ({
    name: "move",
    systems: [
        defineSystem({
            name: "moveBall",
            phase: Phase.Rules,
            run: (step) => {
                if (readTickIndex(step.tick) !== move.atTick) return;
                if (!move.ball || findBall(step.world) !== move.ball) return;
                if (move.velocity)
                    launchBall(step, {
                        position: move.to,
                        velocity: move.velocity,
                    });
                else holdBall(step, move.to);
            },
        }),
    ],
}));

/** The car's place in the air, facing +x, its flip in hand, and the ball
 *  held 2 m ahead of it, 1 m to its right and 1 m under its centre: 27°
 *  off the nose, inside the assist's cone and outside a straight flip's
 *  path. */
const carAt = new Vector3(-10, 6, 0);
const ballAt = new Vector3(-8, 5, 1);

/** The room's car each tick, by the tick's index, while `car` is set. */
const record = {
    car: null as Entity | null,
    centres: new Map<number, Vector3>(),
};
const recorder = definePlugin(() => ({
    name: "record",
    systems: [
        defineSystem({
            name: "recordCar",
            phase: Phase.Rules,
            run: (step) => {
                if (!step.authoritative || !record.car) return;
                const centre = readTrait(record.car, CarTrait)?.centre;
                if (centre)
                    record.centres.set(
                        readTickIndex(step.tick),
                        centre.clone(),
                    );
            },
        }),
    ],
}));

/** A flip at speed: the car's velocity along its nose, where the ball
 *  is held, and the velocity the room alone launches it at from there the
 *  tick before the press. */
interface AtSpeed {
    car: Vector3;
    carVelocity: Vector3;
    ball: Vector3;
    /** None: the ball stays held. */
    launch?: Vector3;
}

/** How a case stages the ball: held after a point, moved across the tick
 *  before the press, or launched away from a flip at speed. */
interface FlipOptions {
    isDead?: boolean;
    isMoved?: boolean;
    atSpeed?: AtSpeed;
    /** The room's `flipAssistCorridor`, written with the car's place. */
    corridor?: number;
}

/** Steps a page's assisted flip at `latency`: the room nudges the car
 *  `nudgeTicks` after the press, before it where negative, or never where
 *  null, holds the ball after a point where `isDead`, and moves it across
 *  to the car's left the tick before the press where `isMoved`, or
 *  launches it as `atSpeed` says. */
async function flip(
    latency: number,
    nudgeTicks: number | null,
    {
        isDead = false,
        isMoved = false,
        atSpeed,
        corridor = 0,
    }: FlipOptions = {},
) {
    room = await startPracticeRoom({
        game,
        seed: 1,
        testPlugins: [drillsOff(), hitLog(), nudger(), mover(), recorder()],
    });
    const started = room;
    const ada = await started.joinPage({
        name: "Ada",
        link: {
            latencyMilliseconds: latency,
            jitterMilliseconds: latency > 0 ? 20 : 0,
        },
        seed: 1,
    });
    await started.play(1);
    const [car] = readControlled(started.world, ada.player, CarTrait);
    if (!car) throw new Error("Ada has no car.");
    const adaPlayer = readLocalPlayer(ada.world);
    const [pageCar] = adaPlayer
        ? readControlled(ada.world, adaPlayer, CarTrait)
        : [];
    if (!pageCar) throw new Error("Ada's page has no car.");
    let pressTick = -1;
    let before = 0;
    let pageFirst: Vector3 | undefined;
    //  The page's car each tick from the press on, by the tick's index,
    //  and its speed along +x at the press.
    const pageCentres = new Map<number, Vector3>();
    let pressSpeed = 0;
    let pressCorridor = -1;
    const heldAt = atSpeed?.ball ?? ballAt;
    ada.onStep((tick) => {
        const state = readTrait(pageCar, CarTrait);

        if (pressTick < 0 && state && !state.isGrounded && state.hasRoll) {
            pressTick = tick + 4;
            before = ada.corrections.fields.length;
            if (nudgeTicks !== null) {
                nudge.car = car;
                nudge.atTick = pressTick + nudgeTicks;
            }
            if (isMoved) {
                move.ball = findBall(started.world) ?? null;
                move.atTick = pressTick - 1;
                move.to.set(ballAt.x, ballAt.y, -ballAt.z);
            }
            if (atSpeed?.launch) {
                record.car = car;
                move.ball = findBall(started.world) ?? null;
                move.atTick = pressTick - 1;
                move.to.copy(atSpeed.ball);
                move.velocity = atSpeed.launch ?? null;
            }
        }
        if (state && pressTick >= 0 && tick >= pressTick)
            pageCentres.set(tick, state.centre.clone());
        if (state && tick === pressTick) {
            pressSpeed = state.velocity.x;
            pressCorridor = readTuning(ada.world).flipAssistCorridor;
        }
        if (pressTick >= 0 && tick > pressTick && !pageFirst)
            pageFirst = state?.rollWorldDirection.clone();
        holdControls(ada, {
            flipMode: FlipMode.Assisted,
            jump: tick === pressTick,
            pitch: pressTick >= 0 && tick >= pressTick ? 1 : 0,
        });
    });
    await started.runAuthoritativeSystem((step) => {
        const tuningRecord = findTuningEntity(step.world);
        if (tuningRecord && corridor > 0)
            setTrait(step, tuningRecord, TuningTrait, {
                ...readTuning(step.world),
                flipAssistCorridor: corridor,
            });
        holdBall(step, heldAt);
        const ball = findBall(step.world);
        if (isDead && ball)
            setTrait(step, ball, RallyTrait, { phase: RallyPhase.Dead });
        placeCar(car, atSpeed?.car ?? carAt, {
            velocity: atSpeed?.carVelocity,
        })(step);
        setTrait(step, car, CarTrait, {
            isGrounded: false,
            jumpPhase: JumpPhase.Airborne,
            jumpSubsteps: 30,
            airSubstepsSinceJump: 0,
            hasRoll: true,
            hasSecondJump: true,
            flipsSpent: 0,
            floorTicks: 0,
        });
    });
    //  A dead ball takes no hit, and a ball launched away may take none,
    //  so their cases play the flip out.
    if (isDead || atSpeed) await started.play(1.5);
    else await started.playUntil(() => heard.length > 0, { maxSeconds: 3 });
    const guess = readLocalHitGuess(ada.world);
    await started.play(0.3);
    return {
        hit: heard[0],
        car,
        guess,
        roomDirection: readTrait(car, CarTrait)?.rollWorldDirection.clone(),
        pageDirection: readTrait(pageCar, CarTrait)?.rollWorldDirection.clone(),
        pageFirst,
        pageCentres,
        pressTick,
        pressSpeed,
        pressCorridor,
        corrected: ada.corrections.fields.slice(before),
    };
}

/** The page's car's largest step back toward the room's straight path
 *  in one tick, metres: the most negative change of its sideways, +z,
 *  move from one tick to the next, over the ticks from `from` in
 *  `centres`. */
function readStepBack(centres: ReadonlyMap<number, Vector3>, from: number) {
    let most = 0;
    let at = -1;
    for (let tick = from + 2; centres.has(tick); tick++) {
        const [a, b, c] = [tick - 2, tick - 1, tick].map(
            (each) => centres.get(each)?.z ?? 0,
        ) as [number, number, number];
        const change = c - b - (b - a);
        if (change < most) {
            most = change;
            at = tick;
        }
    }
    return { most, at };
}

describe.each([0, 80, 150])("at %i ms", (latency) => {
    it(
        "a page's assisted flip latches the room's kick and makes the room's hit, with no correction",
        async () => {
            const { hit, car, guess, roomDirection, pageDirection, corrected } =
                await flip(latency, null);
            expect(hit?.car).toBe(car);
            //  Turned toward the ball on the car's right, +z, and down.
            expect(roomDirection?.z).toBeGreaterThan(0.2);
            expect(roomDirection?.y).toBeLessThan(0);
            expect(pageDirection?.toArray()).toEqual(roomDirection?.toArray());
            expect(guess?.speed).toBe(hit?.speed);
            expect(guess?.launch).toBe(hit?.launch);
            expect(corrected).toEqual([]);
        },
        timeout,
    );

    it.each([
        ["two ticks before, which steps it again,", -2],
        ["two ticks after", 2],
    ] as const)(
        "a correction %s the press latches the same kick and makes the same hit",
        async (_, nudgeTicks) => {
            const { hit, car, guess, roomDirection, pageDirection, corrected } =
                await flip(latency, nudgeTicks);
            expect(hit?.car).toBe(car);
            expect(pageDirection?.toArray()).toEqual(roomDirection?.toArray());
            //  A guess made across a correction's re-run differs from the
            //  room's hit past the fifth digit, as an unassisted flip's does.
            expect(guess?.speed).toBeCloseTo(hit?.speed ?? 0, 4);
            expect(guess?.launch).toBe(hit?.launch);
            //  The lift bar alone, the room's own change: a press stepped
            //  again from a newer ball would correct the kick too.
            expect(corrected.length).toBeGreaterThan(0);
            expect(
                corrected.every((field) => field.includes("courtCar.lift")),
            ).toBe(true);
        },
        timeout,
    );
});

it(
    "a flip near a ball held after a point keeps today's level kick",
    async () => {
        const { hit, roomDirection } = await flip(0, null, { isDead: true });
        expect(hit).toBeUndefined();
        expect(roomDirection?.y).toBe(0);
        expect(Math.abs(roomDirection?.z ?? 1)).toBeLessThan(1e-4);
    },
    timeout,
);

it(
    "a page that presses before the room's move of the ball reaches it takes the room's kick when the room's word for the press arrives",
    async () => {
        //  At 150 ms the room moves the ball to the car's left the tick
        //  before the press. The page's own press, stepped before the move
        //  reaches it, turns toward the ball's old place on the right, and
        //  the room's word brings the room's kick to the left. A page's
        //  step hook sees new ticks alone, so the kick of a re-run is not
        //  read here.
        const { car, hit, roomDirection, pageDirection, pageFirst } =
            await flip(150, -2, { isMoved: true });
        expect(pageFirst?.z).toBeGreaterThan(0.2);
        expect(roomDirection?.z).toBeLessThan(-0.2);
        expect(pageDirection?.toArray()).toEqual(roomDirection?.toArray());
        expect(hit?.car).toBe(car);
    },
    timeout,
);

it(
    "a flip at speed pressed as another touch launches the ball away takes the room's level kick, and the page's car steps back onto the room's path",
    async () => {
        //  At 150 ms Ada flies at 23 m/s on her own half, the ball about
        //  12 m ahead at her press and 1.5 m to her right. The tick before
        //  her press the room alone launches it to her right at 12 m/s, as
        //  a touch she cannot see yet would. Her page, still holding the
        //  ball, turns her kick toward it. The room, whose ball has left,
        //  gives her no assist and a level kick ahead. When the room's word
        //  arrives, her page takes the room's kick, and her car steps back
        //  onto the room's path.
        const {
            roomDirection,
            pageDirection,
            pageFirst,
            pageCentres,
            pressTick,
            pressSpeed,
        } = await flip(150, null, {
            atSpeed: {
                car: new Vector3(-34, 6, 0),
                carVelocity: new Vector3(23, 0, 0),
                ball: new Vector3(-20, 6, 1.5),
                launch: new Vector3(0, 2, 12),
            },
        });
        expect(pressSpeed).toBeGreaterThan(20);
        expect(pageFirst?.z).toBeGreaterThan(0.2);
        expect(roomDirection?.toArray()).toEqual([1, 0, 0]);
        expect(pageDirection?.toArray()).toEqual(roomDirection?.toArray());
        //  The room's straight path keeps the car on z 0.
        const roomAt = record.centres.get(pressTick + 10);
        expect(Math.abs(roomAt?.z ?? 1)).toBeLessThan(1e-3);
        //  One tick's step back sideways, measured at 1.1 m, 15 ticks after
        //  the press: the round trip and a little more.
        const back = readStepBack(pageCentres, pressTick);
        expect(back.most).toBeLessThan(-0.5);
        expect(back.at - pressTick).toBeLessThan(30);
        //  From that tick on, the page's car is where the room's was at the
        //  same tick.
        let compared = 0;
        for (let tick = back.at; tick < back.at + 10; tick++) {
            const [page, room] = [
                pageCentres.get(tick),
                record.centres.get(tick),
            ];
            if (!page || !room) continue;
            expect(page.distanceTo(room)).toBeLessThan(1e-3);
            compared++;
        }
        expect(compared).toBeGreaterThan(5);
    },
    timeout,
);

describe("the corridor in a room at 150 ms", () => {
    it.each([
        [0, true],
        [3, false],
    ] as const)(
        "at %d m, a page's flip at speed past a ball about 18 m ahead and 13° off takes the room's kick to the bit, turned: %s",
        async (corridor, isTurned) => {
            const {
                roomDirection,
                pageDirection,
                pageFirst,
                pressCorridor,
                pressSpeed,
            } = await flip(150, null, {
                atSpeed: {
                    car: new Vector3(-34, 6, 0),
                    carVelocity: new Vector3(23, 0, 0),
                    ball: new Vector3(-14, 6, 4.3),
                },
                corridor,
            });
            //  The page holds the room's key at its press, and its own first
            //  kick is the room's, before any word of the press returns.
            expect(pressCorridor).toBe(corridor);
            expect(pressSpeed).toBeGreaterThan(20);
            expect(pageFirst?.toArray()).toEqual(roomDirection?.toArray());
            expect(pageDirection?.toArray()).toEqual(roomDirection?.toArray());
            if (isTurned) expect(roomDirection?.z).toBeGreaterThan(0.2);
            else expect(roomDirection?.toArray()).toEqual([1, 0, 0]);
        },
        timeout,
    );
});
