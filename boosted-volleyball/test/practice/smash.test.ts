// @vitest-environment node
import {
    readGameSeconds,
    readTrait,
    TransformTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestRoom } from "@spawnite/room/testing";
import { afterEach, describe, expect, it } from "vitest";
import { findBall, RallyPhase, RallyTrait } from "../../src/ball/ball";
import { readLocalHitGuess } from "../../src/ball/hits";
import { CarTrait, readCarStance } from "../../src/car/car";
import { startMatch } from "../../src/rules/rally";
import { Side } from "../../src/rules/sides";
import {
    MatchPhase,
    readCountdownSeconds,
    readMatch,
} from "../../src/rules/match";
import { tuningDefaults } from "../../src/tuning/defaults";
import {
    approach,
    facingOrangeEnd,
    heard,
    measurePoseError,
    openCourt,
    placeCar,
    readApproachControls,
    readBallAt,
    script,
    holdSmashBall,
    smashHold,
} from "./smash";

//  The first build's smash in a real room, the car, the ball, the hit and
//  the drills as they ship: a page drives at the free-play ball, jumps and
//  rolls into it, and the room accepts the page's own launch with no
//  correction of the ball or the car.

const timeout = 180_000;

/** Where a car's centre rests on the floor at the defaults. */
const restHeight = readCarStance(tuningDefaults).rideHeight;
/** Maximum car prediction error at 150 ms of latency. */
const poseTolerance = { position: 0.1, rotation: 0.02 };

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

describe.each([0, 150])("at %i ms", (latency) => {
    it(
        "a page drives, jumps and rolls into the held ball, and the room's launch is the page's guess with no correction",
        async () => {
            //  Bea defends: her page drives nothing and only sees the hit.
            const opened = await openCourt(["Ada", "Bea"], latency, {
                isDrillsOff: true,
            });
            room = opened.room;
            const [ada, bea] = opened.pages;
            const [car, beaCar] = opened.cars;
            if (!ada || !bea || !car || !beaCar) throw new Error("No page.");
            //  Ada drives at the hold from behind it, towards the net.
            await holdSmashBall(room);
            await placeCar(room, car, {
                x: smashHold.x - approach.distance,
                z: 0,
                yaw: -facingOrangeEnd,
            });
            await placeCar(room, beaCar, {
                x: -smashHold.x,
                z: 0,
                yaw: facingOrangeEnd,
            });
            await room.play(0.5);
            const startSeconds = readGameSeconds(room.world);
            const before = ada.corrections.count;
            const beaBefore = bea.corrections.count;
            const stop = script(ada, readApproachControls);
            await room.playUntil(() => heard.length > 0, { maxSeconds: 3 });
            await room.play(0.3);
            stop();

            //  A plain bounce can follow the strike on the next tick while
            //  the nose still closes on the ball, so the page's last guess
            //  is read against the room's hit of the same launch.
            const [strike] = heard;
            const guess = readLocalHitGuess(ada.world);
            const hit = heard.find((each) => each.launch === guess?.launch);
            expect(strike?.car).toBe(car);
            expect(hit?.car).toBe(car);
            expect(guess).not.toBeNull();
            expect(guess?.speed).toBe(hit?.speed);
            expect(guess?.grade).toBe(hit?.grade);
            expect(guess?.closingSpeed).toBe(hit?.closingSpeed);
            expect(guess?.spinClosingSpeed).toBe(hit?.spinClosingSpeed);
            expect(guess?.launch).toBe(hit?.launch);
            expect(guess?.launchSeconds).toBe(hit?.launchSeconds);
            //  The roll's spin is part of the strike.
            expect(strike?.spinClosingSpeed).toBeGreaterThan(0);
            expect(
                ada.corrections.count - before,
                ada.corrections.fields.slice(-5).join(),
            ).toBe(0);
            const atSeconds = (hit?.launchSeconds ?? 0) + 0.1;
            expect(readBallAt(ada.world, atSeconds)).toEqual(
                readBallAt(room.world, atSeconds),
            );
            //  The defender's page flies the room's launch too.
            expect(readBallAt(bea.world, atSeconds)).toEqual(
                readBallAt(room.world, atSeconds),
            );
            const beaCorrections = bea.corrections.count - beaBefore;
            const error = measurePoseError(room.world, ada, car, startSeconds);
            expect(error.ticks).toBeGreaterThan(30);
            expect(error.position).toBeLessThanOrEqual(poseTolerance.position);
            expect(error.rotation).toBeLessThanOrEqual(poseTolerance.rotation);
            console.info(
                `smash at ${latency} ms: ${strike?.grade} ${strike?.speed.toFixed(2)} m/s, closing ${strike?.closingSpeed.toFixed(2)}, spin ${strike?.spinClosingSpeed.toFixed(2)}, ${heard.length} hits; car error ${error.position.toFixed(4)} m and ${error.rotation.toFixed(4)} rad over ${error.ticks} ticks; defender corrections ${beaCorrections} (${bea.corrections.fields.slice(-4).join()})`,
            );
        },
        timeout,
    );

    it(
        "a grounded server at full throttle from its spot serves the match's held ball at the default height, before the serve clock",
        async () => {
            const opened = await openCourt(["Ada"], latency);
            room = opened.room;
            const [ada] = opened.pages;
            const [car] = opened.cars;
            const ball = findBall(room.world);
            if (!ada || !car || !ball) throw new Error("No page.");
            const started = await room.runAuthoritativeSystem((step) =>
                startMatch(step, { first: Side.Orange }),
            );
            const startSeconds = readGameSeconds(room.world);
            expect(started).toBe(true);
            expect(readTrait(ball, RallyTrait)?.server).toBe(car);
            //  The room's own hold, where the match put the ball.
            const held = readBallAt(room.world, startSeconds);
            expect(held.isHeld).toBe(true);
            expect(held.position.y).toBeCloseTo(
                tuningDefaults.serveBallHeight,
                3,
            );
            //  Throttle alone from the server's spot once the count ends, as
            //  the cars are not held through it: no jump, so the car stays
            //  on the floor.
            const atHit: {
                height: number | null;
                isGrounded: boolean | null;
                seconds: number;
            } = { height: null, isGrounded: null, seconds: 0 };
            const { serveClockSeconds } = tuningDefaults;
            const countdownSeconds = readCountdownSeconds(
                { orange: 0, blue: 0 },
                tuningDefaults,
            );
            await room.playUntil(
                () => readMatch(room!.world)?.phase === MatchPhase.Playing,
                { maxSeconds: countdownSeconds + 1 },
            );
            const stop = script(ada, () => ({ throttle: 1 }));
            await room.playUntil(
                () => {
                    if (heard.length > 0 && atHit.height === null) {
                        atHit.height =
                            car.get(TransformTrait)?.position.y ?? null;
                        atHit.isGrounded =
                            car.get(CarTrait)?.isGrounded ?? null;
                        atHit.seconds = readGameSeconds(room!.world);
                    }
                    return heard.length > 0;
                },
                { maxSeconds: countdownSeconds + serveClockSeconds + 1 },
            );
            stop();

            //  The server's own hit opens the rally, before the clock's lob.
            const [hit] = heard;
            expect(hit?.car).toBe(car);
            expect(atHit.isGrounded).toBe(true);
            expect(atHit.height).toBeCloseTo(restHeight, 1);
            const lobAt = startSeconds + countdownSeconds + serveClockSeconds;
            expect(atHit.seconds).toBeLessThan(lobAt);
            await room.play(0.3);
            const rally = readTrait(ball, RallyTrait);
            expect(rally?.phase).toBe(RallyPhase.Rally);
            expect(rally?.phaseAtSeconds).toBeLessThan(lobAt);
            console.info(
                `match serve at ${latency} ms: ${hit?.grade} ${hit?.speed.toFixed(2)} m/s, ${(atHit.seconds - startSeconds).toFixed(2)} s after the start, car ${atHit.height?.toFixed(3)} m up, hold ${held.position.y.toFixed(3)} m`,
            );
        },
        timeout,
    );

    it(
        "two pages roll into the held ball on one tick, and both fly the room's launch",
        async () => {
            const opened = await openCourt(["Ada", "Bea"], latency, {
                isDrillsOff: true,
            });
            room = opened.room;
            const [ada, bea] = opened.pages;
            const [adaCar, beaCar] = opened.cars;
            if (!ada || !bea || !adaCar || !beaCar) throw new Error("No page.");
            //  The same approach from either side of the hold, across the
            //  court: the two cars meet the ball on the same tick.
            await holdSmashBall(room);
            await placeCar(room, adaCar, {
                x: smashHold.x,
                z: -approach.distance,
                yaw: Math.PI,
            });
            await placeCar(room, beaCar, {
                x: smashHold.x,
                z: approach.distance,
                yaw: 0,
            });
            await room.play(0.5);
            const before = [ada.corrections.count, bea.corrections.count];
            //  Each page's first guess: both pages see their own car meet
            //  the ball.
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
            const stops = [
                script(ada, readApproachControls),
                script(bea, readApproachControls),
            ];
            await room.playUntil(() => heard.length > 0, { maxSeconds: 3 });
            await room.play(0.5);
            for (const stop of [...stops, ...probes]) stop();

            const [hit] = heard;
            expect([adaCar, beaCar]).toContain(hit?.car);
            //  Both pages guessed a hit off the same held ball, and the room
            //  gave that launch to one car alone.
            expect(guesses.get("Ada")).toBe(hit?.fromLaunch);
            expect(guesses.get("Bea")).toBe(hit?.fromLaunch);
            expect(
                heard.filter((each) => each.fromLaunch === hit?.fromLaunch),
            ).toHaveLength(1);
            const atSeconds = readGameSeconds(room.world) - 0.3;
            const roomBall = readBallAt(room.world, atSeconds);
            expect(roomBall.isHeld).toBe(false);
            for (const page of [ada, bea])
                expect(readBallAt(page.world, atSeconds)).toEqual(roomBall);
            console.info(
                `contest at ${latency} ms: ${hit?.car === adaCar ? "Ada" : "Bea"} took it at ${hit?.speed.toFixed(2)} m/s; corrections Ada ${ada.corrections.count - (before[0] ?? 0)} (${ada.corrections.fields.slice(-4).join()}), Bea ${bea.corrections.count - (before[1] ?? 0)} (${bea.corrections.fields.slice(-4).join()})`,
            );
        },
        timeout,
    );
});
