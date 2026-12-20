// @vitest-environment node
import {
    definePlugin,
    defineSystem,
    Phase,
    readEvents,
    readGameSeconds,
    type Entity,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { findBotCar } from "../../src/bots/court";
import { readBots } from "../../src/bots/botDrivers";
import { BallHitEvent } from "../../src/ball/hits";
import { CarTrait } from "../../src/car/car";
import {
    LessonId,
    PracticePhase,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import { tuningDefaults } from "../../src/tuning/defaults";
import { openLessonRoom, type LessonRoom } from "./lessonRoom";

//  Kai's smash of the player's set, as the lesson shows it: how fast the
//  ball leaves Kai's hit against the game's cap, and how Kai comes down.

interface HeardHit {
    car: Entity | null;
    speed: number;
    grade: string;
}

const heard: HeardHit[] = [];

const hitLog = definePlugin(() => ({
    name: "kai-hit-log",
    systems: [
        defineSystem({
            name: "logHits",
            phase: Phase.Rules,
            run: (step) => {
                if (!step.authoritative) return;
                for (const { record } of readEvents(step, BallHitEvent))
                    heard.push({
                        car: record.car,
                        speed: record.speed,
                        grade: record.grade,
                    });
            },
        }),
    ],
}));

let open: LessonRoom | undefined;
afterEach(async () => {
    await open?.room.close();
    open = undefined;
});

const up = new Vector3();

interface KaiSmash {
    speed: number;
    /** The launch's angle above level, degrees: below 0 drives it down. */
    launchDegrees: number;
    /** Seconds from Kai's hit to the ball's landing. */
    flightSeconds: number;
    /** The car's up axis against the world's at its first tick back on the
     *  sand, 1 upright. */
    landingUp: number;
    /** Seconds from the hit to that tick, and where along the court. */
    landingSeconds: number;
    landingX: number;
    /** Metres the ball's underside passed over the net's top. */
    netClearance: number;
    lesson: ReturnType<LessonRoom["lesson"]>;
}

/** Plays the set lesson with the press made `before` metres short of the
 *  ball, at `latency` ms, and reads Kai's smash. */
async function playKaiSmash({
    before,
    latency = 0,
}: {
    before: number;
    latency?: number;
}): Promise<KaiSmash> {
    heard.length = 0;
    const { pressSet } = await import("../../src/ball/set");
    open = await openLessonRoom({ latency, testPlugins: [hitLog()] });
    const play = open;
    await play.start(LessonId.Set);
    await play.room.play(0.5);
    const [kai] = readBots(play.room.world);
    const kaiCar = kai && findBotCar(play.room.world, kai.bot);
    if (!kaiCar) throw new Error("No Kai.");
    const at = play.readBall().position.x - before;
    play.drive(({ x }) => ({ throttle: x < at ? 1 : 0 }));
    await play.room.playUntil(() => play.readCar().centre.x > at, {
        maxSeconds: 6,
    });
    pressSet(play.page.world);
    play.drive(null);
    let hitAt: number | null = null;
    let launchDegrees = Number.NaN;
    let flightSeconds = Number.NaN;
    let landingUp = Number.NaN;
    let landingSeconds = Number.NaN;
    let landingX = Number.NaN;
    let netClearance = Infinity;
    const { netHeight, ballRadius } = tuningDefaults;
    await play.room.playUntil(
        () => {
            const seconds = readGameSeconds(play.room.world);
            const state = kaiCar.get(CarTrait);
            const ball = play.readBall();
            if (hitAt === null && heard.some((hit) => hit.car === kaiCar)) {
                hitAt = seconds;
                const { x, y, z } = ball.velocity;
                launchDegrees =
                    (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI;
            }
            if (hitAt === null) return false;
            //  Lowest over the net while the ball overlaps its plane, before
            //  it first comes down.
            if (
                ball.landedAtSeconds === null &&
                Math.abs(ball.position.x) < ballRadius
            )
                netClearance = Math.min(
                    netClearance,
                    ball.position.y - ballRadius - netHeight,
                );
            if (Number.isNaN(flightSeconds) && ball.landedAtSeconds !== null)
                flightSeconds = ball.landedAtSeconds - hitAt;
            if (Number.isNaN(landingUp) && state?.isGrounded) {
                up.set(0, 1, 0).applyQuaternion(state.rotation);
                landingUp = up.y;
                landingSeconds = seconds - hitAt;
                landingX = state.centre.x;
            }
            return (
                play.lesson().phase === PracticePhase.Result &&
                !Number.isNaN(landingUp)
            );
        },
        { maxSeconds: 9 },
    );
    const hit = heard.find((entry) => entry.car === kaiCar);
    return {
        speed: hit?.speed ?? 0,
        launchDegrees,
        flightSeconds,
        landingUp,
        landingSeconds,
        landingX,
        netClearance,
        lesson: play.lesson(),
    };
}

/** Kai's spike from beside the ball, against the hover spike's 10 to
 *  12.5 m/s that a car lifting from rest gives: more than 0.6 of the cap,
 *  about twice the hover spike, with the short boost it takes to keep Kai
 *  in the player's frame. */
const nearCap = 0.6 * tuningDefaults.ballSpeedCap;

describe("Kai's smash of the player's set", { timeout: 90_000 }, () => {
    it.each([
        ["right under the ball", 0.9, 0],
        ["early", 1.9, 0],
        ["late, past the ball", -0.4, 0],
        ["at 80 ms", 0.9, 80],
    ])(
        "drives it down over the net at twice a hover spike's speed and lands Kai on its wheels, set %s",
        async (_, before, latency) => {
            const smash = await playKaiSmash({ before, latency });
            console.info(
                `Kai, set ${before} m before the ball at ${latency} ms: ${smash.speed.toFixed(1)} m/s, ${smash.launchDegrees.toFixed(1)} degrees, ${smash.netClearance.toFixed(2)} m over the net, ${smash.lesson.reason}`,
            );
            expect(smash.lesson).toMatchObject({
                outcome: RepOutcome.Clear,
                reason: RepReason.Handoff,
            });
            expect(smash.speed).toBeGreaterThan(nearCap);
            expect(smash.speed).toBeLessThanOrEqual(
                tuningDefaults.ballSpeedCap,
            );
            //  Over the net's top with room to spare.
            expect(smash.netClearance).toBeGreaterThan(0.25);
            //  A spike: down, and onto the far sand within a second.
            expect(smash.launchDegrees).toBeLessThan(-8);
            expect(smash.flightSeconds).toBeLessThan(1.2);
            //  On its own half and upright within about 25 degrees as it
            //  meets the sand.
            expect(smash.landingX).toBeLessThan(0);
            expect(smash.landingUp).toBeGreaterThan(0.9);
            expect(smash.landingSeconds).toBeLessThan(2.5);
        },
    );
});
