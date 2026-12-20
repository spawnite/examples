// @vitest-environment node
import {
    defineSystem,
    definePlugin,
    Phase,
    readControlled,
    readTickIndex,
    readTrait,
    setTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestPage, type TestRoom } from "@spawnite/room/testing";
import { afterEach, describe, expect, it } from "vitest";
import { playWithBots } from "../../src/bots/botDrivers";
import { CarTrait, readLocalCar } from "../../src/car/car";
import { cars } from "../../src/car/cars";
import { game } from "../../src/game";
import { MatchPhase, readMatch } from "../../src/rules/match";
import { startMatch } from "../../src/rules/rally";
import { Side } from "../../src/rules/sides";
import { Court } from "../../src/scenes/Court";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { startPracticeRoom } from "../practice/practiceRoom";
import { holdControls } from "./driving";

//  A held boost let go mid-match at 150 ms, in the tick a hit's push lands
//  on the room's car: the page's car stops boosting on the release's own
//  tick and stays off through the push's correction, and the room's car
//  stops on the same tick. A boost that runs on after a release is not
//  the car's or the prediction's.

const timeout = 120_000;
const link = { latencyMilliseconds: 150, jitterMilliseconds: 20 };

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** Each tick's boost on the room's car, read after the cars step. */
function watchRoomBoost(seen: Map<number, boolean>, car: { entity?: Entity }) {
    return definePlugin(() => ({
        name: "test-boost-release",
        systems: [
            defineSystem({
                name: "watchBoost",
                phase: Phase.Physics,
                after: [cars.systems.drive],
                run: (step: AuthoritativeStep) => {
                    if (!car.entity) return;
                    const state = readTrait(car.entity, CarTrait);
                    if (state)
                        seen.set(readTickIndex(step.tick), state.isBoosting);
                },
            }),
        ],
    }));
}

/** What the page's driver holds, which each page step reads. */
const driver = { isBoostHeld: false };

/** The page's own predicted boost at each tick's end, the last word kept,
 *  read before the next tick, so through any correction since, and the
 *  last tick the page stepped with boost held. */
function watchPageBoost(
    page: TestPage,
    seen: Map<number, boolean>,
    held: { lastTick: number },
) {
    return page.onStep((tick) => {
        if (driver.isBoostHeld) held.lastTick = Math.max(held.lastTick, tick);
        const car = readLocalCar(page.world);
        const state = car && readTrait(car, CarTrait);
        if (state) seen.set(tick - 1, state.isBoosting);
    });
}

describe("a boost let go mid-match", () => {
    it(
        "goes out on the release's tick on the page and the room, through a hit's correction",
        async () => {
            const roomBoost = new Map<number, boolean>();
            const watched: { entity?: Entity } = {};
            room = await startPracticeRoom({
                game,
                scene: Court,
                seed: 1,
                testPlugins: [watchRoomBoost(roomBoost, watched)()],
            });
            const started = room;
            await started.play(0.2);
            await started.runAuthoritativeSystem((step) => {
                const record = findTuningEntity(step.world);
                if (!record) throw new Error("No tuning record.");
                setTrait(step, record, TuningTrait, {
                    serveClockSeconds: 600,
                    countdownSeconds: 1,
                    boostUnlimited: 1,
                });
            });
            const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
            await started.play(1);
            await started.runAuthoritativeSystem((step) => {
                const refusal = playWithBots(step, ada.player);
                if (refusal) throw new Error(`No bots: ${refusal}`);
            });
            await started.play(1);
            await started.runAuthoritativeSystem((step) => {
                expect(startMatch(step, { first: Side.Orange })).toBe(true);
            });
            await started.playUntil(
                () => readMatch(started.world)?.phase === MatchPhase.Playing,
                { maxSeconds: 10 },
            );
            const [car] = readControlled(started.world, ada.player, CarTrait);
            if (!car) throw new Error("The page drives no car.");
            watched.entity = car;

            const pageBoost = new Map<number, boolean>();
            const held = { lastTick: -1 };
            const stop = watchPageBoost(ada, pageBoost, held);
            driver.isBoostHeld = true;
            holdControls(ada, { throttle: 1, boost: true });
            await started.play(0.6);
            //  The release, and in the same moment a hit's push on the
            //  room's car, which the page never predicted.
            const correctedBefore = ada.corrections.count;
            driver.isBoostHeld = false;
            holdControls(ada, { throttle: 1, boost: false });
            await started.runAuthoritativeSystem((step) => {
                const state = readTrait(car, CarTrait);
                if (!state) throw new Error("No car state.");
                setTrait(step, car, CarTrait, {
                    velocity: state.velocity.clone().set(-6, 4, 3),
                });
            });
            await started.play(1.2);
            const boostedUntil = held.lastTick;
            //  The push reached the page as a correction it re-ran.
            expect(ada.corrections.count).toBeGreaterThan(correctedBefore);
            stop();

            const pageAfter = [...pageBoost].filter(
                ([tick]) => tick > boostedUntil,
            );
            expect(pageBoost.get(boostedUntil)).toBe(true);
            expect(pageAfter.length).toBeGreaterThan(30);
            //  The page lights no boost after its last held tick, first
            //  read or corrected.
            expect(pageAfter.filter(([, isOn]) => isOn)).toEqual([]);
            //  The room steps the page's own ticks: on from the hold, off
            //  from the release's tick, whatever the push corrected.
            expect(roomBoost.get(boostedUntil)).toBe(true);
            const roomAfter = [...roomBoost].filter(
                ([tick]) => tick > boostedUntil,
            );
            expect(roomAfter.length).toBeGreaterThan(30);
            expect(roomAfter.filter(([, isOn]) => isOn)).toEqual([]);
        },
        timeout,
    );
});
