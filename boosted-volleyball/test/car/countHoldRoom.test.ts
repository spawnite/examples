// @vitest-environment node
import {
    CommandStatus,
    core,
    defineSystem,
    definePlugin,
    Phase,
    readControlled,
    readGameSeconds,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestPage, type TestRoom } from "@spawnite/room/testing";
import { Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { findBall, RallyTrait } from "../../src/ball/ball";
import { balls } from "../../src/ball/balls";
import { SetRefusal } from "../../src/ball/refusals";
import { playWithBots } from "../../src/bots/botDrivers";
import { CarTrait, readLocalCar } from "../../src/car/car";
import { game } from "../../src/game";
import { readTopShown } from "../../src/hud/match/MatchHud";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
} from "../../src/rules/match";
import { readSeatedCars, startMatch } from "../../src/rules/rally";
import { Side } from "../../src/rules/sides";
import { Court } from "../../src/scenes/Court";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { startPracticeRoom } from "../practice/practiceRoom";
import { holdControls } from "./driving";

//  The count's hold in a real room: a page that holds its throttle, boost
//  and steer from before the count, at 150 ms, and the bots beside it
//  stand on their spots from the count's first tick until GO!, then drive
//  from GO!'s tick with no correction on the page, on the first serve, a
//  later serve and for a page that joins mid-count. The page's HUD shows
//  GO! by the frame its own car first moves.

const timeout = 120_000;
const link = { latencyMilliseconds: 150, jitterMilliseconds: 20 };
/** Metres a held car may stray from its spot: its springs settling. */
const stillMetres = 0.05;
/** Radians a held car may turn: the same settling, no steer. */
const stillRadians = 0.02;
/** Metres a car with throttle and boost held has moved 0.1 s after GO!. */
const movedMetres = 0.05;
/** Metres it has moved at the end of GO!'s own tick. */
const releasedMetres = 0.001;

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** Where a car stood. */
interface Pose {
    position: Vector3;
    rotation: Quaternion;
}

/** Each seated car's pose on the room, by car. */
function readPoses(world: World) {
    const poses = new Map<Entity, Pose>();
    for (const { car } of readSeatedCars(world)) {
        const pose = readTrait(car, TransformTrait);
        if (pose)
            poses.set(car, {
                position: new Vector3().copy(pose.position),
                rotation: new Quaternion().copy(pose.rotation).normalize(),
            });
    }
    return poses;
}

/** How far `car` stands from `pose`, in metres and radians. */
function readStray(car: Entity, pose: Pose) {
    const now = readTrait(car, TransformTrait);
    if (!now) return { metres: 0, radians: 0 };
    return {
        metres: pose.position.distanceTo(now.position),
        radians: pose.rotation.angleTo(
            new Quaternion().copy(now.rotation).normalize(),
        ),
    };
}

/** One count as the room stepped it, read at each tick's end. */
interface CountSeen {
    /** Each seated car's pose at the end of the count's first tick. */
    poses: Map<Entity, Pose>;
    /** The most any car strayed from it at the end of a tick the count
     *  held. */
    most: { metres: number; radians: number };
    /** Each car's pose at the end of the last tick the count held. */
    lastHeld: Map<Entity, Pose>;
    /** The metres each car moved from that pose on GO!'s tick, the first
     *  in play, or null before it. */
    released: Map<Entity, number> | null;
}

/** A test plugin that reads every count the room steps into `seen`, each
 *  tick after the physics, so no tick of a count goes unread. */
function watchCounts(seen: CountSeen[]) {
    return definePlugin(() => ({
        name: "test-count-hold",
        systems: [
            defineSystem({
                name: "watchCount",
                phase: Phase.Physics,
                after: [core.systems.physics],
                run: (step: AuthoritativeStep) => {
                    const phase = readMatch(step.world)?.phase;
                    const last = seen.at(-1);
                    if (phase === MatchPhase.Countdown) {
                        if (!last || last.released !== null) {
                            const poses = readPoses(step.world);
                            seen.push({
                                poses,
                                most: { metres: 0, radians: 0 },
                                lastHeld: poses,
                                released: null,
                            });
                            return;
                        }
                        last.lastHeld = readPoses(step.world);
                        for (const [car, pose] of last.poses) {
                            const stray = readStray(car, pose);
                            last.most.metres = Math.max(
                                last.most.metres,
                                stray.metres,
                            );
                            last.most.radians = Math.max(
                                last.most.radians,
                                stray.radians,
                            );
                        }
                    } else if (
                        phase === MatchPhase.Playing &&
                        last &&
                        last.released === null
                    )
                        last.released = new Map(
                            [...last.lastHeld].map(([car, pose]) => [
                                car,
                                readStray(car, pose).metres,
                            ]),
                        );
                },
            }),
        ],
    }));
}

/** Plays the room until its count's GO! is past, and answers the count
 *  as the room stepped it. */
async function playToGo(started: TestRoom, seen: CountSeen[]) {
    await started.playUntil(
        () => readMatch(started.world)?.phase === MatchPhase.Playing,
        { maxSeconds: 10 },
    );
    const count = seen.at(-1);
    if (!count?.released) throw new Error("No count was seen to GO!.");
    return count;
}

/** A room at a serve clock that never runs out and a count of 1 s, its
 *  counts read into `seen`. */
async function openRoom(seen: CountSeen[]) {
    room = await startPracticeRoom({
        game,
        scene: Court,
        seed: 1,
        testPlugins: [watchCounts(seen)()],
    });
    const started = room;
    await started.play(0.2);
    await started.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("No tuning record.");
        setTrait(step, record, TuningTrait, {
            serveClockSeconds: 600,
            countdownSeconds: 1,
            // The server can reach the held ball with an 8 m set.
            // Keep the serve outside the dome for the whiff after GO!
            setReach: 1.5,
            setCleanReach: 1,
        });
    });
    return started;
}

/** `page`'s car on the room. */
function readCar(started: TestRoom, page: TestPage) {
    const [car] = readControlled(started.world, page.player, CarTrait);
    if (!car) throw new Error("The page drives no car.");
    return car;
}

/** Watches `page`'s own predicted car each page step, once armed, and
 *  keeps the beat its HUD showed on the first step the car moved. */
function watchFirstMove(page: TestPage) {
    const watch = {
        isArmed: false,
        beat: undefined as string | null | undefined,
        last: null as Vector3 | null,
    };
    page.onStep(() => {
        const car = readLocalCar(page.world);
        const at = car && readTrait(car, TransformTrait)?.position;
        if (!at || !watch.isArmed) return;
        if (
            watch.last &&
            watch.beat === undefined &&
            watch.last.distanceTo(at) > 0.001
        ) {
            const moment = readTopShown(page.world)?.moment;
            watch.beat = moment?.kind === "count" ? moment.beat : null;
        }
        watch.last = new Vector3().copy(at);
    });
    return watch;
}

/** `page` presses the set on the ball it sees, and the room plays on
 *  until the answer is back. */
function pressSet(started: TestRoom, page: TestPage) {
    const ball = findBall(page.world);
    const car = readLocalCar(page.world);
    if (!ball || !car) throw new Error("No page ball or car.");
    return started.playUntil(
        sendCommand(page.world, balls.commands.set, { ball }, { entity: car }),
        { maxSeconds: 2 },
    );
}

describe("the count's hold in a room", () => {
    it(
        "holds a driver and the bots on their spots through each count and lets go on GO! with no correction",
        async () => {
            const seen: CountSeen[] = [];
            const started = await openRoom(seen);
            const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
            await started.play(1);
            await started.runAuthoritativeSystem((step) => {
                const refusal = playWithBots(step, ada.player);
                if (refusal) throw new Error(`No bots: ${refusal}`);
            });
            await started.play(1);
            holdControls(ada, { throttle: 1, boost: true, steer: 1 });
            await started.runAuthoritativeSystem((step) => {
                expect(startMatch(step, { first: Side.Orange })).toBe(true);
            });
            const car = readCar(started, ada);
            const readyAt = car.get(CarTrait)?.setReadyAtSeconds;
            //  The start's reset reaches the page before its checks.
            await started.play(1);
            const watch = watchFirstMove(ada);
            watch.isArmed = true;
            //  A set pressed in the count: the ball is dead, at no cost.
            expect(await pressSet(started, ada)).toMatchObject({
                status: CommandStatus.Refused,
                reason: SetRefusal.DeadBall,
            });
            const { checks, count } = ada.corrections;
            const first = await playToGo(started, seen);
            expect(first.poses.size).toBe(4);
            expect(first.most.metres).toBeLessThan(stillMetres);
            expect(first.most.radians).toBeLessThan(stillRadians);
            //  Ada's car drives on GO!'s own tick.
            expect(first.released?.get(car)).toBeGreaterThan(releasedMetres);
            await started.play(0.1);
            const pose = first.poses.get(car);
            if (!pose) throw new Error("Ada's car has no spot.");
            expect(readStray(car, pose).metres).toBeGreaterThan(movedMetres);
            //  The page's HUD said GO! as its own car first moved.
            expect(watch.beat).toBe("GO!");
            //  A set pressed after GO! from the server's spot behind the
            //  held ball: the serve is live, so it whiffs out of reach, on
            //  the page as on the room.
            const ball = findBall(started.world);
            expect(ball && readTrait(ball, RallyTrait)?.server).toBe(car);
            const pressedAt = readGameSeconds(started.world);
            expect(await pressSet(started, ada)).toMatchObject({
                status: CommandStatus.Refused,
                reason: SetRefusal.OutOfReach,
            });
            expect(car.get(CarTrait)?.setReadyAtSeconds).toBeGreaterThan(
                Math.max(readyAt ?? 0, pressedAt),
            );
            await started.play(0.5);
            expect(ada.corrections.checks - checks).toBeGreaterThan(50);
            expect(
                ada.corrections.count - count,
                ada.corrections.fields.join(),
            ).toBe(0);

            //  A later serve: a point, its flash, then the count of 1 s.
            await started.runAuthoritativeSystem((step) => {
                const match = findMatchEntity(step.world);
                if (!match) throw new Error("No match.");
                setTrait(step, match, MatchTrait, {
                    phase: MatchPhase.Point,
                    phaseAtSeconds: readGameSeconds(step),
                    orange: 1,
                });
            });
            await started.playUntil(
                () => readMatch(started.world)?.phase === MatchPhase.Countdown,
            );
            //  The serve's reset reaches the page a round trip on: its
            //  corrections count from there.
            await started.play(0.5);
            const later = ada.corrections;
            const [laterChecks, laterCount] = [later.checks, later.count];
            const second = await playToGo(started, seen);
            expect(seen).toHaveLength(2);
            expect(second.most.metres).toBeLessThan(stillMetres);
            expect(second.most.radians).toBeLessThan(stillRadians);
            expect(second.released?.get(car)).toBeGreaterThan(releasedMetres);
            await started.play(0.5);
            expect(ada.corrections.checks - laterChecks).toBeGreaterThan(20);
            expect(
                ada.corrections.count - laterCount,
                ada.corrections.fields.join(),
            ).toBe(0);
        },
        timeout,
    );

    it(
        "holds a page that joins mid-count from its seat until GO!",
        async () => {
            const seen: CountSeen[] = [];
            const started = await openRoom(seen);
            await started.joinPage({ name: "Ada", link, seed: 1 });
            await started.play(1);
            await started.runAuthoritativeSystem((step) => {
                expect(startMatch(step, { first: Side.Orange })).toBe(true);
            });
            //  Bo joins 1 s into the first count of 5 s and takes an idle
            //  car over, the throttle held from the join.
            await started.play(1);
            const bo = await started.joinPage({ name: "Bo", link, seed: 2 });
            holdControls(bo, { throttle: 1, boost: true });
            await started.playUntil(() => {
                const driven = readControlled(
                    started.world,
                    bo.player,
                    CarTrait,
                );
                return readSeatedCars(started.world).some(({ car }) =>
                    driven.includes(car),
                );
            });
            const car = readCar(started, bo);
            const { checks, count } = bo.corrections;
            const first = await playToGo(started, seen);
            //  Bo's car stood from the count's first tick, before the
            //  takeover and after it.
            expect(first.poses.has(car)).toBe(true);
            expect(first.most.metres).toBeLessThan(stillMetres);
            expect(first.most.radians).toBeLessThan(stillRadians);
            expect(first.released?.get(car)).toBeGreaterThan(releasedMetres);
            await started.play(0.5);
            expect(bo.corrections.checks - checks).toBeGreaterThan(30);
            expect(
                bo.corrections.count - count,
                bo.corrections.fields.join(),
            ).toBe(0);
        },
        timeout,
    );
});
