// @vitest-environment node
import {
    ControlledTrait,
    readControlled,
    grantPredicted,
    readTrait,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import {
    CarTrait,
    createCarState,
    readLocalCar,
    resetCar,
} from "../../src/car/car";
import { sprungSpawnHeight } from "../../src/car/rideHeight";
import { readPageHullStrike } from "../../src/car/hullStrikes";
import { placeAtRest } from "../../src/car/sprung";
import { game } from "../../src/game";
import { Court } from "../../src/scenes/Court";
import { tuningDefaults } from "../../src/tuning/defaults";
import { driveTheLoop, holdControls, loopSeconds } from "./driving";
import { referenceJump } from "./simulate";
import { setPracticeTuning, startPracticeRoom } from "../practice/practiceRoom";

//  The car in a real room: a page that drives every verb through the
//  scripted loop at 150 ms with jitter, predicted on the page, and the room
//  agrees with no correction. Two minutes at 0, 80 and 150 ms is the
//  extended file's, cars.extended.test.ts.

const timeout = 120_000;
const link = { latencyMilliseconds: 150, jitterMilliseconds: 20 };
const tickSeconds = 1 / 60;

let room: TestRoom | undefined;
afterEach(() => room?.close());

//  Unit copies of a record's attitude, which the sprung car keeps on the
//  stream's grid, a little off unit length.
const turnFrom = new Quaternion();
const turnTo = new Quaternion();

/** A room with one page and its car. */
async function joinOne(latencyMilliseconds: number) {
    room = await startPracticeRoom({ game, scene: Court, seed: 1 });
    const started = room;
    await started.play(0.1);
    const page = await started.joinPage({
        name: "Ada",
        link: { ...link, latencyMilliseconds },
        seed: 1,
    });
    await started.play(1);
    const [car] = readControlled(started.world, page.player, CarTrait);
    if (!car) throw new Error("Ada has no car.");
    return { room: started, page, car };
}

/** Where the car's transform rests on the floor. */
function readRestHeight() {
    const state = createCarState(0, {
        bars: tuningDefaults,
        at: new Vector3(0, sprungSpawnHeight, 0),
    });
    placeAtRest(state, tuningDefaults);
    return state.centre.y;
}

it(
    "joins at 150 ms and stands the car on the page with no correction",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const page = await room.joinPage({ name: "Ada", link, seed: 1 });
        await room.play(1);
        expect(page.corrections.checks).toBeGreaterThan(15);
        expect(page.corrections.count, page.corrections.fields.join()).toBe(0);
    },
    timeout,
);

it(
    "drives one loop of every verb at 150 ms with no car correction",
    async () => {
        const { room, page, car } = await joinOne(150);
        //  The spawn's mirror on the far half, facing the net, so the loop
        //  keeps its room and the net's barrier keeps the car from Free
        //  play's ball, held 7 m ahead of the spawn.
        await room.runAuthoritativeSystem((step) => {
            // At a jump speed of 2.5 m/s the loop peaks at 2.71 m.
            setPracticeTuning(step, referenceJump);
            resetCar(step, car, {
                x: -tuningDefaults.practiceSpawnX,
                z: tuningDefaults.practiceSpawnZ,
                yaw: Math.PI / 2,
            });
        });
        await room.play(1);
        //  The page keeps the car's pose close from the join.
        expect(readTrait(car, ControlledTrait)?.poseTolerance).toMatchObject({
            position: 0.02,
            rotationRadians: 0.02,
        });
        const { checks, count } = page.corrections;
        driveTheLoop(page, tickSeconds);
        let highest = 0;
        let rolled = false;
        let lifted = false;
        //  The most the attitude turned in one tick, from its start.
        let mostTurn = 0;
        page.onStep(() => {
            const state = readTrait(car, CarTrait);
            const at = readTrait(car, TransformTrait)?.position;
            highest = Math.max(highest, at?.y ?? 0);
            rolled ||= (state?.rollStartSeconds ?? -1) >= 0;
            lifted ||= state?.isLifting ?? false;
            if (state)
                mostTurn = Math.max(
                    mostTurn,
                    turnFrom
                        .copy(state.previousRotation)
                        .normalize()
                        .angleTo(turnTo.copy(state.rotation).normalize()),
                );
        });
        await room.play(loopSeconds);
        //  Every verb ran on the room: a roll, the lift, and real air.
        expect(rolled).toBe(true);
        expect(lifted).toBe(true);
        expect(highest).toBeGreaterThan(3);
        //  The tick's start attitude trails the roll's spin by a tick: a
        //  full turn over 0.65 s is about 0.16 rad a tick.
        expect(mostTurn).toBeGreaterThan(0.1);
        expect(mostTurn).toBeLessThan(0.2);
        expect(page.corrections.checks - checks).toBeGreaterThan(300);
        expect(
            page.corrections.count - count,
            page.corrections.fields.join(),
        ).toBe(0);
    },
    timeout,
);

it(
    "puts a car at rest, level and full, where resetCar says, on the room and the page",
    async () => {
        const { room, page, car } = await joinOne(150);
        //  From the far half, where the net's barrier keeps the car from
        //  Free play's ball: a landing there would place the car again.
        await room.runAuthoritativeSystem((step) =>
            resetCar(step, car, {
                x: -tuningDefaults.practiceSpawnX,
                z: tuningDefaults.practiceSpawnZ,
                yaw: Math.PI / 2,
            }),
        );
        holdControls(page, { throttle: 1, lift: true, boost: true });
        await room.play(1.5);
        //  Let the held keys' last ticks reach the room first.
        holdControls(page, {});
        await room.play(0.5);
        await room.runAuthoritativeSystem((step) =>
            resetCar(step, car, { x: -10, z: 5, yaw: 0 }),
        );
        await room.play(1);
        for (const world of [room.world, page.world]) {
            const entity =
                world === room.world ? car : page.findPageEntity(car);
            const state = entity?.get(CarTrait);
            const at = entity?.get(TransformTrait)?.position;
            expect(at?.x).toBeCloseTo(-10, 3);
            expect(at?.z).toBeCloseTo(5, 3);
            expect(at?.y).toBeCloseTo(readRestHeight(), 3);
            expect(state?.velocity.length()).toBe(0);
            expect(state?.isGrounded).toBe(true);
            expect(state?.liftLeftSeconds).toBe(tuningDefaults.liftSeconds);
        }
    },
    timeout,
);

/** The car's drops: each lets it fall from rest in the air, turned
 *  as named, onto the floor. */
const drops = [
    {
        name: "a corner drop",
        height: 1.2,
        attitude: new Quaternion()
            .setFromAxisAngle(new Vector3(1, 0, 0), 0.35)
            .multiply(
                new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.3),
            ),
        lands: "wheels",
    },
    {
        name: "a nose drop",
        height: 1.5,
        attitude: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.6),
        lands: "wheels",
    },
    {
        name: "a roof landing",
        height: 1.2,
        attitude: new Quaternion().setFromAxisAngle(
            new Vector3(0, 0, 1),
            Math.PI,
        ),
        lands: "roof",
    },
] as const;

it.each(drops)(
    "lands the car from $name at 150 ms with no correction",
    async ({ height, attitude, lands }) => {
        const { room, page, car } = await joinOne(150);
        await room.runAuthoritativeSystem((step) => {
            const at = car.get(TransformTrait)?.position;
            const state = createCarState(0, {
                bars: tuningDefaults,
                at: new Vector3(at?.x ?? -10, height, at?.z ?? 0),
            });
            state.rotation.copy(attitude);
            teleport(step, car, {
                position: state.centre,
                rotation: state.rotation,
            });
            grantPredicted(step, car, CarTrait, state);
        });
        //  The placing reaches the page a round trip late; the fall and
        //  the landing come after.
        await room.play(0.3);
        const { checks, count } = page.corrections;
        expect(readTrait(car, CarTrait)?.isGrounded).toBe(false);
        await room.play(2.2);
        const state = readTrait(car, CarTrait);
        const up = new Vector3(0, 1, 0).applyQuaternion(
            new Quaternion()
                .copy(state?.rotation ?? new Quaternion())
                .normalize(),
        );
        if (lands === "wheels") {
            expect(state?.isGrounded).toBe(true);
            expect(up.y).toBeGreaterThan(0.99);
        } else {
            expect(state?.isHullTouching).toBe(true);
            expect(up.y).toBeLessThan(-0.9);
        }
        expect(page.corrections.checks - checks).toBeGreaterThan(50);
        expect(
            page.corrections.count - count,
            page.corrections.fields.join(),
        ).toBe(0);
    },
    timeout,
);

it(
    "holds W's pitch back after a jump at 150 ms on the room as on the page, with no correction",
    async () => {
        const { room, page, car } = await joinOne(150);
        const { checks, count } = page.corrections;
        let ticks = 0;
        let lowestNose = 0;
        let wasHeldBack = false;
        const nose = new Vector3();
        page.onStep(() => {
            holdControls(page, {
                throttle: 1,
                jump: ticks < 12,
                aerialSafety: true,
            });
            ticks++;
            //  The room's car, read as the page steps.
            const state = readTrait(car, CarTrait);
            if (!state || state.isGrounded) return;
            wasHeldBack ||= state.isPitchHeldBack;
            nose.set(0, 0, -1).applyQuaternion(state.rotation);
            lowestNose = Math.min(lowestNose, nose.y);
        });
        await room.play(2);
        expect(wasHeldBack).toBe(true);
        expect(lowestNose).toBeGreaterThan(-0.02);
        expect(page.corrections.checks - checks).toBeGreaterThan(50);
        expect(
            page.corrections.count - count,
            page.corrections.fields.join(),
        ).toBe(0);
    },
    timeout,
);

it(
    "notes a roof landing from 6 m as a hard hull strike on the page's own record alone, with no correction, at 150 ms",
    async () => {
        const { room, page, car } = await joinOne(150);
        await room.runAuthoritativeSystem((step) => {
            const at = car.get(TransformTrait)?.position;
            const state = createCarState(0, {
                bars: tuningDefaults,
                at: new Vector3(at?.x ?? -10, 6, at?.z ?? 0),
            });
            state.rotation.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
            teleport(step, car, {
                position: state.centre,
                rotation: state.rotation,
            });
            grantPredicted(step, car, CarTrait, state);
        });
        await room.play(0.3);
        const { count } = page.corrections;
        await room.play(2.5);
        const pageCar = readLocalCar(page.world);
        if (!pageCar) throw new Error("Ada's page has no car.");
        expect(readPageHullStrike(page.world, pageCar)?.speed).toBeGreaterThan(
            7,
        );
        expect(readPageHullStrike(room.world, car)).toBeNull();
        expect(
            page.corrections.count - count,
            page.corrections.fields.join(),
        ).toBe(0);
    },
    timeout,
);
