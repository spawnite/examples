// @vitest-environment node
import {
    addOrSetTrait,
    BodyTrait,
    CommandStatus,
    Display,
    FlightTrait,
    readCommandResults,
    readControlled,
    readFlight,
    readGameSeconds,
    readLocalPlayer,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import {
    findBall,
    holdBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import { readFloorFraction, readLocalHitGuess } from "../../src/ball/hits";
import { partedGap } from "../../src/ball/contact";
import { balls } from "../../src/ball/balls";
import { HitGrade } from "../../src/ball/hitRule";
import { HitRefusal, SetRefusal } from "../../src/ball/refusals";
import { isSideSetSpent, readPossession, SetTier } from "../../src/ball/set";
import { Side, SideTrait } from "../../src/rules/sides";
import { CarTrait, resetCar } from "../../src/car/car";
import { carRideHeight } from "../../src/car/rideHeight";
import { game } from "../../src/game";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { holdControls } from "../car/driving";
import {
    drillsOff,
    heard,
    hitLog,
    placeCar,
    readBallAt,
    readCarStart,
    readDeepest,
    readOverRoof,
    stubDriver,
    timeout,
} from "./hitRoom";
import { startPracticeRoom } from "../practice/practiceRoom";

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
    heard.length = 0;
});

async function open(names: string[], latencyMilliseconds: number) {
    room = await startPracticeRoom({
        game,
        seed: 1,
        testPlugins: [drillsOff(), stubDriver(), hitLog()],
    });
    const started = room;
    const link = {
        latencyMilliseconds,
        jitterMilliseconds: latencyMilliseconds > 0 ? 20 : 0,
    };
    const pages = [];
    for (const [index, name] of names.entries())
        pages.push(await started.joinPage({ name, link, seed: index + 1 }));
    await started.play(1);
    const cars = pages.map((page) => {
        const [car] = readControlled(started.world, page.player, CarTrait);
        if (!car) throw new Error(`${page.player.id()} has no car.`);
        return car;
    });
    return { room: started, pages, cars };
}

describe.each([0, 80, 150])("at %i ms", (latency) => {
    it(
        "a page drives into a held ball, launches it on its own tick, and the room accepts the same launch with no correction",
        async () => {
            const { room, pages, cars } = await open(["Ada"], latency);
            const [ada] = pages;
            const [car] = cars;
            if (!ada || !car) throw new Error("No page.");
            //  The ball held 6 m from the end wall, and the car backing
            //  into it from 9 m away at 8 m/s: the ball flies toward the
            //  wall, clear of every other touch for half a second.
            const ballAt = new Vector3(-12, 2.6, 0);
            await room.runAuthoritativeSystem((step) => {
                holdBall(step, ballAt);
                placeCar(car, new Vector3(-3, 2.6, 0), {
                    velocity: new Vector3(-8, 0, 0),
                })(step);
            });
            await room.play(0.5);
            const before = ada.corrections.count;
            const held = findBall(room.world);
            const heldSince = held && readTrait(held, FlightTrait)?.atSeconds;
            await room.playUntil(() => heard.length > 0, { maxSeconds: 3 });
            const guess = readLocalHitGuess(ada.world);
            //  Nothing touches the ball again soon after.
            await room.play(0.1);

            const [hit] = heard;
            expect(heard).toHaveLength(1);
            expect(hit?.car).toBe(car);
            //  Square on at 8 m/s into a still ball: a bounce of
            //  1.6 × 8 × 180/210 and a push of 8 × 0.633, about 16 m/s, all
            //  across the sand, so 0.8 of it at the default share.
            expect(hit?.grade).toBe(HitGrade.Good);
            expect(hit?.speed).toBeGreaterThan(12.4);
            expect(hit?.speed).toBeLessThan(13.2);
            //  The hit's identity: the held ball's launch it met, and the
            //  launch it made.
            expect(hit?.fromLaunchSeconds).toBe(heldSince);
            expect(hit?.launchSeconds).toBeGreaterThan(heldSince ?? Infinity);
            expect(hit?.gap).toBeLessThanOrEqual(0);
            expect(guess?.grade).toBe(hit?.grade);
            expect(guess?.speed).toBe(hit?.speed);
            expect(guess?.gap).toBe(hit?.gap);
            expect(guess?.fromLaunchSeconds).toBe(hit?.fromLaunchSeconds);
            expect(guess?.fromLaunch).toBe(hit?.fromLaunch);
            expect(guess?.launch).toBe(hit?.launch);
            expect(hit?.launch).toBeGreaterThan(hit?.fromLaunch ?? Infinity);
            expect(guess?.launchSeconds).toBe(hit?.launchSeconds);
            expect(
                ada.corrections.count - before,
                ada.corrections.fields.slice(-5).join(),
            ).toBe(0);
            //  The car takes the bounce's recoil, 1.6 × 8 × 30/210 back
            //  along the normal, on the page as on the room.
            const roomVelocity = readTrait(car, CarTrait)?.velocity;
            expect(roomVelocity?.x).toBeGreaterThan(-8 + 1.6);
            expect(roomVelocity?.x).toBeLessThan(-8 + 2.1);
            const adaPlayer = readLocalPlayer(ada.world);
            const [adaCar] = adaPlayer
                ? readControlled(ada.world, adaPlayer, CarTrait)
                : [];
            expect(
                adaCar && readTrait(adaCar, CarTrait)?.velocity.x,
            ).toBeCloseTo(roomVelocity?.x ?? 0, 4);
            const ball = findBall(room.world);
            expect(ball && readTrait(ball, RallyTrait)?.lastToucher).toBe(car);
            //  The page flies the room's launch, to the bit.
            const atSeconds = (hit?.launchSeconds ?? 0) + 0.05;
            expect(readBallAt(ada.world, atSeconds)).toEqual(
                readBallAt(room.world, atSeconds),
            );
        },
        timeout,
    );

    it(
        "a page's set lifts a held ball over its car on its own tick, and the room accepts the same launch with no correction",
        async () => {
            const { room, pages, cars } = await open(["Ada"], latency);
            const [ada] = pages;
            const [car] = cars;
            if (!ada || !car) throw new Error("No page.");
            //  The ball held a metre over the still car's roof: inside the
            //  clean reach, with no touch.
            const carAt = new Vector3(-10, 2.6, 0);
            await room.runAuthoritativeSystem((step) => {
                holdBall(step, new Vector3(-10, 4.8, 0));
                placeCar(car, carAt)(step);
            });
            await room.play(0.5);
            const before = ada.corrections.count;
            const pagePlayer = readLocalPlayer(ada.world);
            const [pageCar] = pagePlayer
                ? readControlled(ada.world, pagePlayer, CarTrait)
                : [];
            const pageBall = findBall(ada.world);
            if (!pageCar || !pageBall) throw new Error("No page ball.");
            const sent = sendCommand(
                ada.world,
                balls.commands.set,
                { ball: pageBall },
                { entity: pageCar },
            );
            await room.playUntil(() => heard.length > 0, { maxSeconds: 3 });
            await room.play(0.1);
            expect(await sent).toMatchObject({
                status: CommandStatus.Accepted,
            });
            const [set] = heard;
            expect(heard).toHaveLength(1);
            expect(set?.car).toBe(car);
            expect(set?.grade).toBe(HitGrade.Set);
            expect(set?.setTier).toBe(SetTier.Clean);
            //  A set is the rule's lift, no collision: the car takes no
            //  recoil.
            expect(readTrait(car, CarTrait)?.velocity.length()).toBe(0);
            expect(readLocalHitGuess(ada.world)?.launch).toBe(set?.launch);
            expect(
                ada.corrections.count - before,
                ada.corrections.fields.slice(-5).join(),
            ).toBe(0);
            //  The page flies the room's launch, to the bit.
            const atSeconds = (set?.launchSeconds ?? 0) + 0.05;
            expect(readBallAt(ada.world, atSeconds)).toEqual(
                readBallAt(room.world, atSeconds),
            );
        },
        timeout,
    );

    it(
        "a side's spent set reads spent on the page from a rally that began between streamed digits, and its press is refused with no correction",
        async () => {
            const { room, pages, cars } = await open(["Ada"], latency);
            const [ada] = pages;
            const [car] = cars;
            if (!ada || !car) throw new Error("No page.");
            const carAt = new Vector3(-10, 2.6, 0);
            await room.runAuthoritativeSystem((step) => {
                const ball = holdBall(step, new Vector3(-10, 4.8, 0));
                placeCar(car, carAt)(step);
                if (!ball) return;
                //  Seated on orange, as a match seats it.
                addOrSetTrait(step, car, SideTrait, {
                    side: Side.Orange,
                    seat: 0,
                    isFiller: false,
                });
                //  Tick 601 at 60 Hz: its seconds have more digits than
                //  the stream carries.
                setTrait(step, ball, RallyTrait, {
                    phase: RallyPhase.Rally,
                    phaseAtSeconds: 601 / 60,
                });
                const possession = readPossession(ball);
                if (possession !== null)
                    setTrait(step, ball, RallyTrait, {
                        setSide: Side.Orange,
                        setPossession: possession,
                    });
            });
            await room.play(0.5);
            const roomBall = findBall(room.world);
            const pageBall = findBall(ada.world);
            if (!roomBall || !pageBall) throw new Error("No ball.");
            expect(readTrait(pageBall, RallyTrait)?.phaseAtSeconds).not.toBe(
                601 / 60,
            );
            expect(isSideSetSpent(roomBall, Side.Orange)).toBe(true);
            expect(isSideSetSpent(pageBall, Side.Orange)).toBe(true);
            const before = ada.corrections.count;
            const pagePlayer = readLocalPlayer(ada.world);
            const [pageCar] = pagePlayer
                ? readControlled(ada.world, pagePlayer, CarTrait)
                : [];
            if (!pageCar) throw new Error("No page car.");
            const sent = sendCommand(
                ada.world,
                balls.commands.set,
                { ball: pageBall },
                { entity: pageCar },
            );
            await room.play(0.6);
            expect(await sent).toMatchObject({
                status: CommandStatus.Refused,
                reason: SetRefusal.SideSetSpent,
            });
            expect(heard).toHaveLength(0);
            expect(
                ada.corrections.count - before,
                ada.corrections.fields.slice(-5).join(),
            ).toBe(0);
        },
        timeout,
    );

    it(
        "two pages reach a held ball on one tick: the nearer car takes it, and both pages fly the room's launch",
        async () => {
            const { room, pages, cars } = await open(["Ada", "Bea"], latency);
            const [ada, bea] = pages;
            const [adaCar, beaCar] = cars;
            if (!ada || !bea || !adaCar || !beaCar) throw new Error("No page.");
            //  Both cars drive at 10 m/s toward a held ball from either
            //  side, square to their noses, from 10 m away, Ada 0.01 m
            //  nearer: they meet it in the same tick, and the earlier or
            //  deeper touch, Ada's, wins.
            const ballAt = new Vector3(-6, 1.2, 0);
            const { ballRadius } = tuningDefaults;
            const rise = ballAt.y - (carRideHeight + 0.225);
            const touchAt = 0.45 + Math.sqrt(ballRadius ** 2 - rise ** 2);
            await room.runAuthoritativeSystem((step) => {
                holdBall(step, ballAt);
                placeCar(
                    adaCar,
                    new Vector3(-6, carRideHeight, -touchAt - 10),
                    {
                        velocity: new Vector3(0, 0, 10),
                    },
                )(step);
                placeCar(
                    beaCar,
                    new Vector3(-6, carRideHeight, touchAt + 10.01),
                    { velocity: new Vector3(0, 0, -10) },
                )(step);
            });
            await room.playUntil(() => heard.length > 0, { maxSeconds: 3 });
            await room.play(1);

            //  Ada's launch sends the ball past Bea's car, which may touch
            //  it on a later tick: the contest is the first hit alone.
            expect(heard[0]?.car).toBe(adaCar);
            expect(readLocalHitGuess(ada.world)?.car).toBeDefined();
            const atSeconds = readGameSeconds(room.world) - 0.5;
            const roomBall = readBallAt(room.world, atSeconds);
            expect(roomBall.isHeld).toBe(false);
            for (const page of [ada, bea])
                expect(readBallAt(page.world, atSeconds)).toEqual(roomBall);
        },
        timeout,
    );
});

describe("the sprung car's recoil", () => {
    interface Strike {
        /** The car's spin about its own up just after the hit, on the room. */
        spinUp: number;
        /** The car's heading half a second on, on the room. */
        yaw: number;
        corrections: number;
        closingSpeed: number;
        isCar: boolean;
    }

    /** Drives the sprung car at 150 ms into a ball held `aside` metres to
     *  its right, under `carRecoil`. */
    async function strike(aside: number, carRecoil: number): Promise<Strike> {
        room = await startPracticeRoom({
            game,
            seed: 1,
            testPlugins: [drillsOff(), hitLog()],
        });
        const started = room;
        await started.play(0.1);
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("The room has no tuning record.");
            setTrait(step, record, TuningTrait, { carRecoil });
        });
        const ada = await started.joinPage({
            name: "Ada",
            link: { latencyMilliseconds: 150, jitterMilliseconds: 20 },
            seed: 1,
        });
        await started.play(1);
        const [car] = readControlled(started.world, ada.player, CarTrait);
        if (!car) throw new Error("Ada has no car.");
        //  At rest facing -z, the ball held 5 m ahead at the nose's
        //  height.
        await started.runAuthoritativeSystem((step) => {
            resetCar(step, car, { x: -10, z: 5, yaw: 0 });
            holdBall(step, new Vector3(-10 + aside, 1, 0));
        });
        await started.play(1);
        const before = ada.corrections.count;
        holdControls(ada, { throttle: 1, boost: true });
        await started.playUntil(() => heard.length > 0, { maxSeconds: 3 });
        const spinUp = readTrait(car, CarTrait)?.angularVelocity.y ?? 0;
        holdControls(ada, {});
        await started.play(0.5);
        const forward = new Vector3(0, 0, -1).applyQuaternion(
            readTrait(car, CarTrait)?.rotation ?? new Quaternion(),
        );
        const corrections = ada.corrections.count - before;
        const strike = {
            spinUp,
            yaw: Math.atan2(-forward.x, -forward.z),
            corrections,
            closingSpeed: heard[0]?.closingSpeed ?? 0,
            isCar: heard[0]?.car === car,
        };
        await started.close();
        room = undefined;
        heard.length = 0;
        return strike;
    }

    it(
        "takes a square hit at 150 ms with no correction",
        async () => {
            const square = await strike(0, 1);
            expect(square.isCar).toBe(true);
            expect(square.closingSpeed).toBeGreaterThan(3);
            expect(square.corrections).toBe(0);
        },
        timeout,
    );

    it(
        "turns toward a ball off its right side at 150 ms, against no recoil, with no correction",
        async () => {
            const recoiled = await strike(0.6, 1);
            const plain = await strike(0.6, 0);
            for (const { isCar, closingSpeed, corrections } of [
                recoiled,
                plain,
            ]) {
                expect(isCar).toBe(true);
                expect(closingSpeed).toBeGreaterThan(3);
                expect(corrections).toBe(0);
            }
            //  The push back on the nose's right turns it right: clockwise
            //  from above, a negative spin about the car's up.
            expect(recoiled.spinUp - plain.spinUp).toBeLessThan(-0.3);
            expect(recoiled.yaw - plain.yaw).toBeLessThan(-0.02);
        },
        2 * timeout,
    );
});

describe.each([0, 150])(
    "a sprung car's push, once a contact, at %i ms",
    (latency) => {
        /** A room of sprung cars, one a page each. `isStubbed` moves each car
         *  at its record's velocity in place of its own drive, as the
         *  contested tick's run-in does, so the recoil still slows it.
         *  `tuning` changes the room's before the pages join. */
        async function openSprung(
            names: string[],
            isStubbed = false,
            tuning: Partial<Tuning> = {},
        ) {
            room = await startPracticeRoom({
                game,
                seed: 1,
                testPlugins: [
                    drillsOff(),
                    ...(isStubbed ? [stubDriver()] : []),
                    hitLog(),
                ],
            });
            const started = room;
            await started.runAuthoritativeSystem((step) => {
                const record = findTuningEntity(step.world);
                if (!record) throw new Error("The room has no tuning record.");
                setTrait(step, record, TuningTrait, tuning);
            });
            await started.play(0.1);
            const link = {
                latencyMilliseconds: latency,
                jitterMilliseconds: latency > 0 ? 20 : 0,
            };
            const pages = [];
            for (const [index, name] of names.entries())
                pages.push(
                    await started.joinPage({ name, link, seed: index + 1 }),
                );
            await started.play(1);
            const cars = pages.map((page) => {
                const [car] = readControlled(
                    started.world,
                    page.player,
                    CarTrait,
                );
                if (!car) throw new Error(`${page.player.id()} has no car.`);
                return car;
            });
            return { room: started, pages, cars };
        }

        /** Whether `page`'s own car reads its push spent. */
        function readPageSpent(page: { world: World }) {
            const player = readLocalPlayer(page.world);
            const [car] = player
                ? readControlled(page.world, player, CarTrait)
                : [];
            if (!car) throw new Error("No page car.");
            return readTrait(car, CarTrait)?.isPushSpent;
        }

        it(
            "squeezes a ball two cars pinch, each car pushing once a contact, the ball never inside a box, and each page ends where the room does",
            async () => {
                const {
                    room: started,
                    pages,
                    cars,
                } = await openSprung(["Ada", "Bea"], true);
                const [adaCar, beaCar] = cars;
                if (!adaCar || !beaCar) throw new Error("No car.");
                //  The contested tick's pinch: both noses reach the held ball
                //  on one tick, closing at 8 m/s each, and drive on into it.
                //  The pages see the held ball and the cars at rest first.
                const ballAt = new Vector3(-12, 2.6, 0);
                const adaAt = new Vector3(-12, 2.6, -2.5);
                const beaAt = new Vector3(-12, 2.6, 2.5);
                await started.runAuthoritativeSystem((step) => {
                    holdBall(step, ballAt);
                    placeCar(adaCar, adaAt)(step);
                    placeCar(beaCar, beaAt)(step);
                });
                await started.play(0.5);
                const before = pages.map((page) => page.corrections.count);
                await started.runAuthoritativeSystem((step) => {
                    placeCar(adaCar, adaAt, {
                        velocity: new Vector3(0, 0, 8),
                    })(step);
                    placeCar(beaCar, beaAt, {
                        velocity: new Vector3(0, 0, -8),
                    })(step);
                });
                let deepest = Infinity;
                //  A plain bounce, off a car whose push the contact spent,
                //  may come again within one contact. Each push by a car
                //  that pushed before must come after the ball parted from
                //  its box by the gap that ends a contact.
                const isParted = new Map(cars.map((car) => [car, true]));
                const unparted: number[] = [];
                const pushes: Entity[] = [];
                for (let tick = 0; tick < 120; tick++) {
                    const known = heard.length;
                    await started.play(1 / 60);
                    for (const [index, { car, isPlain }] of heard.entries()) {
                        if (index < known || !car || isPlain) continue;
                        pushes.push(car);
                        if (!isParted.get(car)) unparted.push(index);
                        isParted.set(car, false);
                    }
                    for (const car of cars)
                        if (readDeepest(started.world, [car]) > partedGap)
                            isParted.set(car, true);
                    deepest = Math.min(
                        deepest,
                        readDeepest(started.world, cars),
                    );
                }
                console.info(
                    `pinch at ${latency} ms: ${heard.map((hit) => `${hit.car === adaCar ? "Ada" : "Bea"} ${hit.speed.toFixed(1)}`).join(", ")}; deepest ${deepest.toFixed(4)} m; corrections ${pages.map((page, index) => page.corrections.count - (before[index] ?? 0)).join(", ")}`,
                );
                const [first, second] = heard;
                //  The first two hits are each car's one push.
                expect(new Set([first?.car, second?.car])).toEqual(
                    new Set([adaCar, beaCar]),
                );
                //  The ball never sits inside a box, and no car pushes it
                //  twice in one contact: the play link's 1.15 m ball comes
                //  back off the second push into the first car, which meets
                //  it as a new contact once it has parted. Every push stays
                //  below the cap rather than climbing to it.
                expect(deepest).toBeGreaterThan(-0.001);
                expect(unparted).toEqual([]);
                //  The returning ball meets a push of Ada's after it parted,
                //  not a plain bounce.
                expect(pushes.slice(0, 3)).toEqual([adaCar, beaCar, adaCar]);
                for (const { speed } of heard)
                    expect(speed).toBeLessThan(tuningDefaults.ballSpeedCap);
                //  Each page ends with its own car's contact and the ball's
                //  flight as the room has them.
                const atSeconds = readGameSeconds(started.world) - 0.2;
                for (const [index, page] of pages.entries()) {
                    const car = cars[index];
                    expect(readPageSpent(page)).toBe(
                        car && readTrait(car, CarTrait)?.isPushSpent,
                    );
                    expect(readBallAt(page.world, atSeconds)).toEqual(
                        readBallAt(started.world, atSeconds),
                    );
                }
            },
            timeout,
        );

        //  The play link's ball, and the 0.9 m ball at 5 m/s² the row was
        //  first measured with.
        it.each([
            { ball: "the default ball", tuning: {} },
            {
                ball: "a 0.9 m ball",
                tuning: { ballRadius: 0.9, ballGravity: 5 },
            },
        ])(
            "keeps $ball a car carries on its roof one contact once the car has pushed it, bounced alone, on the page as on the room",
            async ({ tuning }) => {
                const {
                    room: started,
                    pages,
                    cars,
                } = await openSprung(["Ada"], true, tuning);
                const [car] = cars;
                const [ada] = pages;
                if (!car || !ada) throw new Error("No car.");
                const carAt = new Vector3(-10, 2.6, 5);
                await started.runAuthoritativeSystem(placeCar(car, carAt));
                await started.play(0.2);
                //  The ball held 1 cm over the roof, inside the margin that
                //  parts a contact, from a push the car already gave it; the
                //  page sees both before the car lifts.
                const rest = readOverRoof(
                    car,
                    0.01,
                    tuning.ballRadius ?? tuningDefaults.ballRadius,
                );
                await started.runAuthoritativeSystem((step) => {
                    holdBall(step, rest);
                    setTrait(step, car, CarTrait, { isPushSpent: true });
                });
                await started.play(0.5);
                await started.runAuthoritativeSystem(
                    placeCar(car, carAt, { velocity: new Vector3(0, 1, 0) }),
                );
                await started.play(0.2);
                const before = ada.corrections.count;
                const beforeOutside = ada.corrections.outsideLaunches;
                const isPageSpent: boolean[] = [];
                for (let tick = 0; tick < 60; tick++) {
                    await started.play(1 / 60);
                    if (readTrait(car, CarTrait)?.isPushSpent !== true)
                        throw new Error(`The contact parted on tick ${tick}.`);
                    isPageSpent.push(readPageSpent(ada) === true);
                }
                console.info(
                    `roof carry at ${latency} ms: ${heard.length} hits, ${heard.map((hit) => hit.speed.toFixed(2)).join(", ")}; corrections ${ada.corrections.count - before}, outside ${ada.corrections.outsideLaunches - beforeOutside} ${ada.corrections.fields.slice(-6).join()}`,
                );
                //  Bounced alone, the ball leaves no faster than the roof
                //  lifts it and a small hop, and rides on it, touching a
                //  few times a second rather than every tick.
                expect(heard.length).toBeGreaterThan(0);
                expect(heard.length).toBeLessThan(10);
                for (const { speed } of heard) expect(speed).toBeLessThan(1.6);
                expect(readDeepest(started.world, cars)).toBeGreaterThan(
                    -0.001,
                );
                expect(readDeepest(started.world, cars)).toBeLessThan(0.05);
                expect(isPageSpent.every(Boolean)).toBe(true);
                //  Each touch is the page's own car's, which the room names
                //  its predicted target: behind 150 ms the page tests its
                //  car every tick as the room does, so it makes each touch
                //  on the room's tick and the room's word corrects none. A
                //  touch the page missed would re-run it as an outside launch
                //  rather than count a correction, so both stay at 0.
                expect(
                    ada.corrections.count - before,
                    ada.corrections.fields.slice(-6).join(),
                ).toBe(0);
                expect(ada.corrections.outsideLaunches - beforeOutside).toBe(0);
            },
            timeout,
        );

        it(
            "parts a parked car from a ball that hops on its roof, so each hop is pushed",
            async () => {
                const {
                    room: started,
                    cars,
                    pages,
                } = await openSprung(["Ada"]);
                const [car] = cars;
                const [ada] = pages;
                if (!car || !ada) throw new Error("No car.");
                await started.runAuthoritativeSystem((step) => {
                    resetCar(step, car, { x: -10, z: 5, yaw: 0 });
                });
                await started.play(0.5);
                const before = ada.corrections.count;
                const top = readTrait(car, TransformTrait)?.position.clone();
                if (!top) throw new Error("No car.");
                await started.runAuthoritativeSystem((step) => {
                    launchBall(step, {
                        position: new Vector3(top.x, 3, top.z),
                        velocity: new Vector3(0, -1, 0),
                    });
                });
                //  Between two hops the flag clears: the two parted.
                const spent: boolean[] = [];
                let hits = 0;
                let isClearedBetween = false;
                for (let tick = 0; tick < 150 && hits < 2; tick++) {
                    await started.play(1 / 60);
                    spent.push(readTrait(car, CarTrait)?.isPushSpent ?? false);
                    if (heard.length > hits) {
                        if (hits === 1 && spent.slice(0, -1).includes(false))
                            isClearedBetween = true;
                        hits = heard.length;
                        spent.length = 0;
                    }
                }
                expect(hits).toBeGreaterThanOrEqual(2);
                expect(isClearedBetween).toBe(true);
                console.info(
                    `roof hop at ${latency} ms: ${heard.map((hit) => hit.speed.toFixed(1)).join(", ")}; corrections ${ada.corrections.count - before} ${ada.corrections.fields.slice(-6).join()}`,
                );
            },
            timeout,
        );
    },
);

describe("a car's open contact when the room moves the ball", () => {
    it.each([
        ["holds it", "hold"],
        ["feeds it", "feed"],
        ["makes it anew at a new radius", "radius"],
    ] as const)(
        "ends when the room %s, so the car's next touch is pushed",
        async (_name, how) => {
            room = await startPracticeRoom({
                game,
                seed: 1,
                testPlugins: [drillsOff(), hitLog()],
            });
            const started = room;
            const page = await started.joinPage({ name: "Ada", seed: 1 });
            await started.play(1);
            const [car] = readControlled(started.world, page.player, CarTrait);
            if (!car) throw new Error("No car.");
            await started.runAuthoritativeSystem((step) => {
                resetCar(step, car, { x: -10, z: 5, yaw: 0 });
            });
            await started.play(0.5);
            //  Held 1 cm over the roof, inside the margin that parts a
            //  contact, so only the room's move can end it.
            const at = readOverRoof(car, 0.01);
            await started.runAuthoritativeSystem((step) => {
                holdBall(step, at);
                setTrait(step, car, CarTrait, { isPushSpent: true });
            });
            await started.play(0.5);
            expect(readTrait(car, CarTrait)?.isPushSpent).toBe(true);
            const corrections = page.corrections.count;
            await started.runAuthoritativeSystem((step) => {
                if (how === "hold") holdBall(step, at);
                else if (how === "feed")
                    launchBall(step, {
                        position: at,
                        velocity: new Vector3(0, 0.1, 0),
                    });
                else {
                    const record = findTuningEntity(step.world);
                    if (!record) throw new Error("No tuning record.");
                    setTrait(step, record, TuningTrait, {
                        ballRadius: tuningDefaults.ballRadius + 0.005,
                    });
                }
            });
            if (how === "radius") await started.play(0.1);
            expect(readTrait(car, CarTrait)?.isPushSpent).toBe(false);
            //  Ada's page takes the room's clear as its grant, and corrects
            //  nothing for it.
            await started.play(0.5);
            expect(page.corrections.count).toBe(corrections);
            const player = readLocalPlayer(page.world);
            const [pageCar] = player
                ? readControlled(page.world, player, CarTrait)
                : [];
            expect(pageCar && readTrait(pageCar, CarTrait)?.isPushSpent).toBe(
                false,
            );
        },
        timeout,
    );
});

describe("a late command", () => {
    it(
        "is answered with the room's own hit inside the late window and refused once it has passed, with nothing hit since",
        async () => {
            const { room, pages, cars } = await open(["Ada"], 0);
            const [ada] = pages;
            const [car] = cars;
            if (!ada || !car) throw new Error("No page.");
            const ballAt = new Vector3(-12, 2.6, 0);
            await room.runAuthoritativeSystem((step) => {
                holdBall(step, ballAt);
                placeCar(car, new Vector3(-3, 2.6, 0), {
                    velocity: new Vector3(-8, 0, 0),
                })(step);
            });
            await room.playUntil(() => heard.length > 0, { maxSeconds: 3 });
            const [hit] = heard;
            if (!hit) throw new Error("No hit.");
            //  The car stopped and the ball dropped clear of it, inside the
            //  command's range, so no later hit and no range refusal
            //  muddles the answer.
            await room.runAuthoritativeSystem((step) => {
                placeCar(car, new Vector3(-3, 2.6, 0))(step);
                launchBall(step, {
                    position: new Vector3(-8, 6, 0),
                    velocity: new Vector3(),
                });
            });
            //  The page's own names for its car and the ball.
            const pagePlayer = readLocalPlayer(ada.world);
            const [pageCar] = pagePlayer
                ? readControlled(ada.world, pagePlayer, CarTrait)
                : [];
            const pageBall = findBall(ada.world);
            if (!pageCar || !pageBall) throw new Error("No page ball.");
            const sendLate = async () => {
                const status = sendCommand(
                    ada.world,
                    balls.commands.hit,
                    { ball: pageBall, from: hit.fromLaunch },
                    { entity: pageCar },
                );
                await room.play(0.1);
                return status;
            };
            expect(await sendLate()).toMatchObject({ status: "accepted" });
            await room.play(tuningDefaults.lateHitSeconds);
            expect(await sendLate()).toMatchObject({
                status: "refused",
                reason: HitRefusal.BallTaken,
            });
        },
        timeout,
    );
});

describe("a late command in a contest", () => {
    const contest = async (
        _name: string,
        order: "live first" | "late first" | null,
    ) => {
        const { room, pages, cars } = await open(["Ada", "Bea"], 0);
        const [ada] = pages;
        const [adaCar, beaCar] = cars;
        if (!ada || !adaCar || !beaCar) throw new Error("No page.");
        //  ponytail: the page's lead wanders by a tick from one room step
        //  to the next, and the row needs it to hold across the
        //  placement's step, so the first hit is timed where it does: the
        //  ball's near side at x = -11.1, whatever its radius. A
        //  test room that pins a page's lead would lift this.
        const ballAt = new Vector3(
            -12 - (tuningDefaults.ballRadius - 0.9),
            2.6,
            0,
        );
        await room.runAuthoritativeSystem((step) => {
            holdBall(step, ballAt);
            placeCar(adaCar, new Vector3(-3, 2.6, 0), {
                velocity: new Vector3(-8, 0, 0),
            })(step);
            placeCar(beaCar, new Vector3(-20, 2.6, 8))(step);
        });
        await room.playUntil(() => heard.length > 0, { maxSeconds: 3 });
        const [hit] = heard;
        if (!hit) throw new Error("No hit.");
        //  Both cars meet the ball, fed anew with the room's record of
        //  hits kept, on the tick Ada's commands run, the page's lead of
        //  ticks on at no delay, Bea's first: Bea's at 10 m/s, Ada's at
        //  2 m/s.
        const contestAt = new Vector3(-8, 2.6, 0);
        const readLead = () =>
            Math.round(
                (readGameSeconds(ada.world) - readGameSeconds(room.world)) * 60,
            );
        //  Read past a step of the room's own, as the placement's.
        await room.runAuthoritativeSystem(() => undefined);
        const lead = readLead();
        await room.runAuthoritativeSystem((step) => {
            launchBall(step, {
                position: contestAt,
                velocity: new Vector3(),
            });
            placeCar(
                beaCar,
                readCarStart(beaCar, {
                    ballAt: contestAt,
                    toward: new Vector3(1, 0, 0),
                    gap: 0.01 + (10 / 60) * lead,
                }),
                { velocity: new Vector3(10, 0, 0) },
            )(step);
            placeCar(
                adaCar,
                readCarStart(adaCar, {
                    ballAt: contestAt,
                    toward: new Vector3(-1, 0, 0),
                    gap: 0.01 + (2 / 60) * lead,
                }),
                { velocity: new Vector3(-2, 0, 0) },
            )(step);
        });
        const pagePlayer = readLocalPlayer(ada.world);
        const [pageCar] = pagePlayer
            ? readControlled(ada.world, pagePlayer, CarTrait)
            : [];
        const pageBall = findBall(ada.world);
        if (!pageCar || !pageBall) throw new Error("No page ball.");
        const send = (from: number) =>
            sendCommand(
                ada.world,
                balls.commands.hit,
                { ball: pageBall, from },
                { entity: pageCar },
            );
        //  The launch the contest's ball flies on, which a live command
        //  names, and the one Ada's first hit was from.
        const roomBall = findBall(room.world);
        const contested = roomBall && readTrait(roomBall, FlightTrait);
        if (!contested) throw new Error("No contested flight.");
        const { launches } = contested;
        //  The commands sent now run on the contest's tick.
        expect(readLead()).toBe(lead);
        const liveFirst = order === "live first" ? send(launches) : null;
        const late = send(hit.fromLaunch);
        const liveAfter = order === "late first" ? send(launches) : null;
        const live = liveFirst ?? liveAfter;
        await room.play(0.1);
        //  Bea's touch took the ball on the tick both touched.
        expect(heard[1]?.car).toBe(beaCar);
        expect(heard[1]?.fromLaunch).toBe(launches);
        //  The room made Ada's hit from that launch: the late command
        //  stands, whatever the contest on the tick it arrives, and the
        //  live one lost the contest.
        expect(await late).toMatchObject({ status: "accepted" });
        if (live) {
            const answer = await live;
            expect(answer).toMatchObject({
                status: "refused",
                reason: HitRefusal.BallTaken,
            });
        }
    };
    it.each([
        ["alone", null],
        ["sent after a live command of its car", "live first"],
        ["sent before a live command of its car", "late first"],
    ] as const)(
        "keeps the room's answer from its own hit when the car touches a ball another car takes, %s",
        contest,
        timeout,
    );
});

describe("the ball's spawn", () => {
    it(
        "draws the ball at the page's tick near a player's own car",
        async () => {
            const { room } = await open([], 0);
            const ball = findBall(room.world);
            expect(ball && readTrait(ball, BodyTrait)?.display?.mode).toBe(
                Display.NearestPlayer,
            );
        },
        timeout,
    );
});

describe("the floor fraction", () => {
    it(
        "places the floor's moment inside the landing tick, on the flight's own chord from the tick before",
        async () => {
            const { room } = await open([], 0);
            await room.runAuthoritativeSystem((step) =>
                launchBall(step, {
                    position: new Vector3(-8, 5, 3),
                    velocity: new Vector3(7, -9, -2),
                }),
            );
            const ball = findBall(room.world);
            if (!ball) throw new Error("No ball.");
            await room.playUntil(
                () =>
                    readFlight(room.world, ball, {
                        atSeconds: readGameSeconds(room.world),
                    })?.landedAtSeconds != null,
                { maxSeconds: 3 },
            );
            const floor = await room.runAuthoritativeSystem((step) =>
                readFloorFraction(step, ball),
            );
            if (!floor) throw new Error("No landing.");
            const tick = 1 / 60;
            expect(floor.fraction).toBeGreaterThan(0);
            expect(floor.fraction).toBeLessThanOrEqual(1);
            expect(floor.atSeconds).toBeCloseTo(
                floor.landedAtSeconds - tick + floor.fraction * tick,
                9,
            );
            //  Along the chord from the tick before to the impact, the
            //  fraction found from the fall puts the ball where it landed
            //  across the floor too.
            const flown = (atSeconds: number) => {
                const state = readFlight(room.world, ball, { atSeconds });
                if (!state) throw new Error("No flight.");
                return {
                    position: state.position.clone(),
                    velocity: state.velocity.clone(),
                };
            };
            const before = flown(floor.landedAtSeconds - tick);
            const impact = flown(floor.landedAtSeconds);
            const pull = readTrait(ball, FlightTrait)?.gravity ?? new Vector3();
            const step = before.velocity.clone().addScaledVector(pull, tick);
            const kept =
                1 / (1 + tuningDefaults.ballDrag * step.length() * tick);
            const across =
                before.position.x + step.x * kept * tick * floor.fraction;
            expect(across).toBeCloseTo(impact.position.x, 6);
            expect(impact.position.y).toBeCloseTo(tuningDefaults.ballRadius, 6);
        },
        timeout,
    );
});

describe.each([0, 150])("a contested tick at %i ms", (latency) => {
    it(
        "gives the launch to one car and refuses the other's hit as taken",
        async () => {
            const { room, pages, cars } = await open(["Ada", "Bea"], latency);
            const [ada, bea] = pages;
            const [adaCar, beaCar] = cars;
            if (!ada || !bea || !adaCar || !beaCar) throw new Error("No page.");
            //  Each page's first guess.
            const guesses = new Map<string, number>();
            const probes = (
                [
                    ["Ada", ada],
                    ["Bea", bea],
                ] as const
            ).map(([name, page]) =>
                page.onStep(() => {
                    const guess = readLocalHitGuess(page.world);
                    if (guess && !guesses.has(name))
                        guesses.set(name, guess.fromLaunch);
                }),
            );
            //  The two cars close on the held ball from either side at the
            //  same speed, so both reach it on the same tick. They drive on
            //  after it, so only the first launch is read. The run-in of
            //  6 m outlasts the 150 ms page's lead and the room's word on
            //  the placement, so each page drives its car into the ball on
            //  its own guess.
            const ballAt = new Vector3(-12, 2.6, 0);
            await room.runAuthoritativeSystem((step) => {
                holdBall(step, ballAt);
                placeCar(adaCar, new Vector3(-12, 2.6, -6), {
                    velocity: new Vector3(0, 0, 8),
                })(step);
                placeCar(beaCar, new Vector3(-12, 2.6, 6), {
                    velocity: new Vector3(0, 0, -8),
                })(step);
            });
            await room.playUntil(() => heard.length > 0, { maxSeconds: 3 });
            await room.play(0.4);
            for (const stop of probes) stop();

            const [hit] = heard;
            if (!hit) throw new Error("No hit.");
            //  Both touch on one sub-step at one gap on one half, so the tie
            //  goes to the lower seat: Ada, who joined first.
            expect(hit.car).toBe(adaCar);
            expect(
                heard.filter((each) => each.fromLaunch === hit.fromLaunch),
            ).toHaveLength(1);
            //  Each page guessed its own hit off the held ball, and the
            //  loser's page heard its command refused as taken, since it
            //  came on the contested tick.
            expect(guesses.get("Ada")).toBe(hit.fromLaunch);
            expect(guesses.get("Bea")).toBe(hit.fromLaunch);
            //  Bea's command for the held ball's launch, by the launch it
            //  named.
            const refusals = readCommandResults(bea.world, balls.commands.hit)
                .filter((result) => result.payload.from === hit.fromLaunch)
                .map((result) => result.status === "refused" && result.reason);
            expect(refusals).toContain(HitRefusal.BallTaken);
            console.info(
                `contested tick at ${latency} ms: Ada took it at ${hit.speed.toFixed(2)} m/s; Bea's refusals ${refusals.join()}`,
            );
        },
        timeout,
    );
});
