// @vitest-environment node
import {
    FlightLaunchedEvent,
    FlightTrait,
    readControlled,
    readFlight,
    readGameSeconds,
    readTickRate,
    readTrait,
    setTrait,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { readHeldEvents } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { findBall, holdBall } from "../../../src/ball/ball";
import {
    BallHitEvent,
    readLocalHitGuess,
    readLocalHitGuessBall,
} from "../../../src/ball/hits";
import { CarTrait } from "../../../src/car/car";
import { game } from "../../../src/game";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { readTuning } from "../../../src/tuning/tuning";
import { readLauncher, FlashKind } from "../../../src/views/ball/hitFlashes";
import {
    createFlameScan,
    createHitWatch,
    isContested,
    readFlame,
    scanFlameWindow,
    readHitLook,
    readHitterSide,
    watchGuess,
    watchRoomHit,
    watchRoomLaunch,
    type HitWatch,
} from "../../../src/views/ball/hitWatch";
import { startPracticeRoom } from "../../practice/practiceRoom";
import {
    drillsOff,
    heard,
    hitLog,
    placeCar,
    stubDriver,
    timeout,
} from "../../ball/hitRoom";

//  A hit's look on the hitter's page at 150 ms, as the ball's views decide
//  it from what the page hears: its contact plays once, from the page's
//  guess, and its flame burns on the room's flight with the room's heat,
//  the corrected one where the room's launch corrects the guess. The page's
//  guess, the room's hit and the room's launch go through the same watch
//  the hit's flash calls, and the flame is read as the ball's marks read
//  it, before each tick the page steps.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
    heard.length = 0;
});

/** What the page's hit flash did over the case. */
interface Watched {
    watch: HitWatch;
    /** Full contacts played, from the guess or the room's word. */
    contacts: number;
    /** The page's guess of the hit's speed as it first played. */
    guessedSpeed: number | null;
    /** The flame at the last tick it burned: its launch, heat, and the
     *  speed of the flight record it burned on. */
    burned: { launch: number; heat: number; speed: number } | null;
}

/** A watch of `world`'s hits into `watched`, to call before each tick the
 *  page steps, as the hit's flash calls it. An event stays held for two
 *  steps, so each is taken once. */
function watchPage(world: World, watched: Watched) {
    const { watch } = watched;
    const cars = world.query(CarTrait, TransformTrait);
    const taken = new WeakSet<object>();
    const scan = createFlameScan();
    const takeNew = <Record extends object>(records: Record[]) =>
        records.filter((record) => {
            if (taken.has(record)) return false;
            taken.add(record);
            return true;
        });
    return () => {
        const ball = findBall(world);
        const tuning = readTuning(world);
        const hit = readLocalHitGuess(world);
        const guessed = readLocalHitGuessBall(world);
        if (hit && guessed) {
            const kind = watchGuess(watch, guessed, hit, {
                courtBall: ball,
                flight: readTrait(guessed, FlightTrait),
                tuning,
                side: readHitterSide(hit.car),
                isContested: () =>
                    isContested(
                        guessed,
                        hit,
                        cars,
                        readLauncher(watch.history, guessed, hit.fromLaunch),
                    ),
            });
            if (kind === FlashKind.Full) {
                watched.contacts += 1;
                watched.guessedSpeed ??= hit.speed;
            }
        }
        if (!ball) return;
        for (const record of takeNew(
            readHeldEvents(world, FlightLaunchedEvent, { entity: ball }),
        ))
            watchRoomLaunch(watch, ball, record);
        for (const record of takeNew(
            readHeldEvents(world, BallHitEvent, { entity: ball }),
        ))
            if (
                watchRoomHit(watch, ball, record, {
                    courtBall: ball,
                    flight: readTrait(ball, FlightTrait),
                    tuning,
                    side: readHitterSide(record.car),
                })
            )
                watched.contacts += 1;
        const record = readTrait(ball, FlightTrait);
        if (!record) return;
        const flame = readFlame(
            watch,
            ball,
            record,
            scanFlameWindow(
                scan,
                record,
                (seconds) => readFlight(world, ball, { atSeconds: seconds }),
                {
                    trailSpeed: tuning.ballTrailSpeed,
                    tickSeconds: 1 / readTickRate(world),
                },
                readGameSeconds(world),
            ),
            readGameSeconds(world),
        );
        if (flame)
            watched.burned = {
                launch: flame.launch,
                heat: flame.heat,
                speed: record.velocity.length(),
            };
    };
}

/** Drives Ada's car at 8 m/s into a held ball over a 150 ms link, the room
 *  changing the car's speed to `change.speed` once it passes `change.atX`,
 *  too late for the page to hear of it before its own contact, or never. */
async function strike(change: { atX: number; speed: number } | null) {
    room = await startPracticeRoom({
        game,
        seed: 1,
        testPlugins: [drillsOff(), stubDriver(), hitLog()],
    });
    const started = room;
    const ada = await started.joinPage({
        name: "Ada",
        link: { latencyMilliseconds: 150, jitterMilliseconds: 20 },
        seed: 1,
    });
    await started.play(1);
    const [car] = readControlled(started.world, ada.player, CarTrait);
    if (!car) throw new Error("No car.");
    await started.runAuthoritativeSystem((step) => {
        holdBall(step, new Vector3(-12, 2.6, 0));
        placeCar(car, new Vector3(-3, 2.6, 0), {
            velocity: new Vector3(-8, 0, 0),
        })(step);
    });
    await started.play(0.5);
    const watched: Watched = {
        watch: createHitWatch(null),
        contacts: 0,
        guessedSpeed: null,
        burned: null,
    };
    const stop = ada.onStep(watchPage(ada.world, watched));
    if (change) {
        await started.playUntil(
            () =>
                (readTrait(car, TransformTrait)?.position.x ?? 0) < change.atX,
            { maxSeconds: 3 },
        );
        await started.runAuthoritativeSystem((step) =>
            setTrait(step, car, CarTrait, {
                velocity: new Vector3(-change.speed, 0, 0),
            }),
        );
    }
    await started.playUntil(() => heard.length > 0, { maxSeconds: 3 });
    await started.play(0.6);
    stop();
    return { watched, hit: heard[0], world: started.world };
}

/** The heat the room's numbers give the case's hit. */
function readRoomHeat(hit: (typeof heard)[number] | undefined, world: World) {
    return hit ? readHitLook(hit, readTuning(world)).heat : null;
}

describe("a hit's look at 150 ms", () => {
    it(
        "plays the contact once and burns the flame with the room's heat where the room accepts the page's guess",
        async () => {
            const { watched, hit, world } = await strike(null);
            expect(heard).toHaveLength(1);
            expect(watched.guessedSpeed).toBe(hit?.speed);
            expect(watched.contacts).toBe(1);
            expect(watched.burned?.launch).toBe(hit?.launch);
            expect(watched.burned?.heat).toBeCloseTo(
                readRoomHeat(hit, world) ?? -1,
            );
        },
        timeout,
    );

    it(
        "plays the contact once and burns the flame on the corrected flight where the room's launch corrects the guess",
        async () => {
            // Change speed 1.85 m from the near face of the ball. With a
            // smaller ball a change at x = -9 reaches the page before contact.
            const { watched, hit, world } = await strike({
                atX: -12 + tuningDefaults.ballRadius + 1.85,
                speed: 11,
            });
            expect(heard).toHaveLength(1);
            expect(watched.guessedSpeed).toBeLessThan((hit?.speed ?? 0) - 2);
            expect(watched.contacts).toBe(1);
            expect(watched.burned?.launch).toBe(hit?.launch);
            expect(watched.burned?.heat).toBeCloseTo(
                readRoomHeat(hit, world) ?? -1,
            );
            //  On the room's corrected flight, not the guessed one.
            expect(watched.burned?.speed).toBeCloseTo(hit?.speed ?? 0, 0);
        },
        timeout,
    );
});
