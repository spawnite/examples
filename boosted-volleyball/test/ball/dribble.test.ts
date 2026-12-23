// @vitest-environment node
import {
    readControlled,
    readTrait,
    setTrait,
    TransformTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { findBall, holdBall, launchBall } from "../../src/ball/ball";
import { CarTrait, resetCar } from "../../src/car/car";
import { game } from "../../src/game";
import type { Tuning } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { holdControls } from "../car/driving";
import { startPracticeRoom } from "../practice/practiceRoom";
import {
    drillsOff,
    heard,
    hitLog,
    placeCar,
    readOverRoof,
    stubDriver,
    timeout,
} from "./hitRoom";

//  A ball riding a car's roof keeps the car's pace at any share of a
//  hit's speed across the sand: a car at 20 m/s across its own half, the
//  ball bouncing on its roof or dropped onto it at its speed.

let room: TestRoom | undefined;

afterEach(async () => {
    await room?.close();
    room = undefined;
    heard.length = 0;
});

/** The car's line, corner to corner across the orange half. */
const from = new Vector3(-33, 0, -21);
const way = new Vector3(30, 0, 42).normalize();
const speed = 20;

/** Rides the ball `gap` metres over the roof of a car driving at 20 m/s
 *  for `seconds`, under `tuning`: the roof's touches, and the ball's lag
 *  behind the car along its line at the end, below 0 where it leads. The
 *  stubbed car has no suspension to hold its height under the bounce's
 *  recoil, and the air's drag alone would carry the ball off its back, so
 *  both are off. */
async function ride(tuning: Partial<Tuning>, gap: number, seconds: number) {
    await room?.close();
    room = await startPracticeRoom({
        game,
        seed: 1,
        testPlugins: [drillsOff(), stubDriver(), hitLog()],
    });
    const started = room;
    await started.play(0.1);
    await started.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("The room has no tuning record.");
        setTrait(step, record, TuningTrait, {
            carRecoil: 0,
            ballDrag: 0,
            ...tuning,
        });
    });
    const page = await started.joinPage({
        name: "Ada",
        link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
        seed: 1,
    });
    await started.play(1);
    const [car] = readControlled(started.world, page.player, CarTrait);
    if (!car) throw new Error("No car.");
    const rotation = new Quaternion().setFromAxisAngle(
        new Vector3(0, 1, 0),
        Math.atan2(-way.x, -way.z),
    );
    const carAt = new Vector3(from.x, 0.17, from.z);
    await started.runAuthoritativeSystem((step) => {
        holdBall(step, new Vector3(-10, 10, 0));
        placeCar(car, carAt, { rotation })(step);
    });
    await started.play(0.5);
    const velocity = way.clone().multiplyScalar(speed);
    await started.runAuthoritativeSystem((step) => {
        placeCar(car, carAt, { rotation, velocity })(step);
        launchBall(step, { position: readOverRoof(car, gap), velocity });
    });
    const before = heard.length;
    await started.play(seconds);
    const ball = findBall(started.world);
    const ballAt = ball && readTrait(ball, TransformTrait)?.position;
    const carNow = readTrait(car, TransformTrait)?.position;
    if (!ballAt || !carNow) throw new Error("No ball or car.");
    return {
        touches: heard.length - before,
        lag: carNow.clone().sub(ballAt).dot(way),
        height: ballAt.y - carNow.y,
    };
}

/** Rides the ball `gap` metres over the roof of the real sprung car,
 *  driven at full throttle along the same line for 2.5 s, to about 13 m/s,
 *  then for `seconds` more, under `tuning` with the drag and recoil as
 *  they are: each roof touch's leave speed, and the ball's lag behind the
 *  car along its line at the end. */
async function rideSprung(
    tuning: Partial<Tuning>,
    gap: number,
    seconds: number,
) {
    await room?.close();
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
        setTrait(step, record, TuningTrait, tuning);
    });
    const page = await started.joinPage({
        name: "Ada",
        link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
        seed: 1,
    });
    await started.play(1);
    const [car] = readControlled(started.world, page.player, CarTrait);
    if (!car) throw new Error("No car.");
    await started.runAuthoritativeSystem((step) => {
        holdBall(step, new Vector3(-10, 10, 0));
        resetCar(step, car, {
            x: from.x,
            z: from.z,
            yaw: Math.atan2(-way.x, -way.z),
        });
    });
    await started.play(0.5);
    holdControls(page, { throttle: 1 });
    await started.play(2.5);
    await started.runAuthoritativeSystem((step) => {
        const velocity = readTrait(car, CarTrait)?.velocity;
        if (!velocity) throw new Error("No car.");
        launchBall(step, { position: readOverRoof(car, gap), velocity });
    });
    const before = heard.length;
    await started.play(seconds);
    const ball = findBall(started.world);
    const ballAt = ball && readTrait(ball, TransformTrait)?.position;
    const carNow = readTrait(car, TransformTrait)?.position;
    if (!ballAt || !carNow) throw new Error("No ball or car.");
    return {
        leaveSpeeds: heard.slice(before).map((hit) => hit.speed),
        lag: carNow.clone().sub(ballAt).dot(way),
    };
}

const wholeShare = { hitAcrossShare: 1 };
/** The share on every touch, however soft. */
const flatShare = { hitAcrossSoftSpeed: 0, hitAcrossFirmSpeed: 0.1 };

describe("a ball on a car's roof at 20 m/s", () => {
    it(
        "rides a dribble's bounces as at the whole share",
        async () => {
            const whole = await ride(wholeShare, 0.15, 2.5);
            const less = await ride({}, 0.15, 2.5);
            const flat = await ride(flatShare, 0.15, 2.5);
            //  Measured 2026-12-05: five touches and 0.62 m behind at both,
            //  and the share on every touch drops the ball 23 m behind.
            expect(less.touches).toBeGreaterThanOrEqual(5);
            expect(Math.abs(less.lag - whole.lag)).toBeLessThan(0.1);
            expect(flat.lag - whole.lag).toBeGreaterThan(5);
        },
        timeout,
    );

    it(
        "keeps a ball dropped 1 m onto the roof at its speed as at the whole share",
        async () => {
            const whole = await ride(wholeShare, 1, 2);
            const less = await ride({}, 1, 2);
            const flat = await ride(flatShare, 1, 2);
            //  Measured 2026-12-05: 0.23 m behind at both, and 5.5 m with
            //  the share on every touch.
            expect(Math.abs(less.lag - whole.lag)).toBeLessThan(0.1);
            expect(flat.lag - whole.lag).toBeGreaterThan(2);
        },
        timeout,
    );
});

describe("a ball on the sprung car's roof at full throttle", () => {
    it.each([1, 2])(
        "keeps a ball dropped %s m onto the roof where it is at the whole share",
        async (drop) => {
            //  Measured 2026-12-05: a 1 m drop closes at about 2.9 m/s and
            //  a 2 m drop at about 4.1, under the soft speed, and either
            //  ends 1.7 m behind the car's centre at both shares, since a
            //  car on a straight throttle line does not hold it.
            const whole = await rideSprung(wholeShare, drop, 2);
            const less = await rideSprung({}, drop, 2);
            expect(less.leaveSpeeds.length).toBeGreaterThanOrEqual(1);
            expect(Math.abs(less.lag - whole.lag)).toBeLessThan(0.1);
        },
        timeout,
    );

    it(
        "bounces a dribble on the roof as at the whole share while it rides",
        async () => {
            //  Measured 2026-12-05: three bounces closing at about 1.1 m/s
            //  leave alike, then at either share the ball goes off the
            //  car's back, which no throttle-only line keeps.
            const whole = await rideSprung(wholeShare, 0.15, 2.5);
            const less = await rideSprung({}, 0.15, 2.5);
            expect(less.leaveSpeeds.length).toBeGreaterThanOrEqual(3);
            for (const [index, speed] of less.leaveSpeeds.slice(0, 3).entries())
                expect(speed).toBeCloseTo(whole.leaveSpeeds[index] ?? 0, 6);
        },
        timeout,
    );
});
