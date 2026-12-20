// @vitest-environment node
import {
    definePlugin,
    defineSystem,
    emitEvent,
    FlightTrait,
    grantPredicted,
    Phase,
    readEvents,
    readTrait,
    setTrait,
    teleport,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, expect, it } from "vitest";
import { rememberTouchPlace } from "../../src/ball/accepted";
import { BallTrait, findBall, launchBall } from "../../src/ball/ball";
import { BallHitEvent } from "../../src/ball/hits";
import { addBot, BotRole } from "../../src/bots/botDrivers";
import { findBotCar } from "../../src/bots/court";
import { CarTrait, createCarState, JumpPhase } from "../../src/car/car";
import { sprungSpawnHeight } from "../../src/car/rideHeight";
import { readTuning } from "../../src/tuning/tuning";
import { startSprungRoom } from "./sprungRoom";

//  A bot that just touched the ball may not touch it again, so it keeps
//  out of the ball's way while it still moves: braking or turning off on
//  the floor, or rolling off its arc in the air. Each case puts the bot's
//  car on a course into a slow ball, marks it the last toucher, and
//  watches for its contact.

const timeout = 120_000;
/** The revision a staged hit carries, which the watcher leaves out. */
const staging = -1;

const log = { touchers: [] as Entity[] };

const watcher = definePlugin(() => ({
    name: "test-keep-clear-watch",
    systems: [
        defineSystem({
            name: "watch",
            phase: Phase.Rules,
            run: (step: AuthoritativeStep) => {
                for (const { record } of readEvents(step, BallHitEvent))
                    if (record.car && record.tuningRevision !== staging)
                        log.touchers.push(record.car);
            },
        }),
    ],
}));

let room: TestRoom | undefined;
afterEach(() => room?.close(), timeout);

it.each([
    {
        name: "flying into it with its roll left",
        at: [8, 2.5, 0],
        velocity: [8, 3, 0],
        ball: [14, 2.5, 0],
        ballVelocity: [0, 1, 0],
    },
    {
        name: "flying across it with its roll left",
        at: [10, 2, 2],
        velocity: [6, 4, -2],
        ball: [13, 3, 0],
        ballVelocity: [0.5, 0, 0],
    },
    {
        name: "driving into it",
        at: [4, 0, 0],
        velocity: [16, 0, 0],
        ball: [12, 2, 0],
        ballVelocity: [0, 3, 0],
    },
])(
    "keeps a last toucher $name from touching the ball again",
    async ({ at, velocity, ball, ballVelocity }) => {
        room = await startSprungRoom({
            seed: 3,
            testPlugins: [watcher()],
        });
        const started = room;
        await started.play(0.5);
        const bot = await started.runAuthoritativeSystem((step) => {
            const held = findBall(step.world);
            if (held) setTrait(step, held, BallTrait, { returnsToHold: false });
            return addBot(step, { role: BotRole.Front, sign: 1 });
        });
        await started.play(1.5);
        const car = findBotCar(started.world, bot!)!;
        await started.runAuthoritativeSystem((step) => {
            const [x = 0, y = 0, z = 0] = at;
            const [vx = 0, vy = 0, vz = 0] = velocity;
            const isFlying = y > 0;
            const position = new Vector3(
                x,
                isFlying ? y : sprungSpawnHeight,
                z,
            );
            const state = createCarState(Math.atan2(-vx, -vz), {
                bars: readTuning(step.world),
                at: position,
                isSprung: true,
            });
            state.velocity.set(vx, vy, vz);
            if (isFlying) {
                state.isGrounded = false;
                state.jumpPhase = JumpPhase.Airborne;
                state.hasRoll = true;
                state.hasSecondJump = true;
            }
            teleport(step, car, { position, rotation: state.rotation });
            grantPredicted(step, car, CarTrait, state);
            const [bx = 0, by = 0, bz = 0] = ball;
            const [bvx = 0, bvy = 0, bvz = 0] = ballVelocity;
            const launched = launchBall(step, {
                position: { x: bx, y: by, z: bz },
                velocity: { x: bvx, y: bvy, z: bvz },
            });
            if (!launched) throw new Error("The court has no ball.");
            //  The staged hit made the launch now in the air, at its car.
            const made = readTrait(launched, FlightTrait)?.launches ?? 0;
            rememberTouchPlace(step, launched, { launch: made, x: position.x });
            emitEvent(
                step,
                BallHitEvent,
                { car, tuningRevision: staging, launch: made },
                { entity: launched },
            );
        });
        log.touchers = [];
        await started.play(3);
        expect(log.touchers).not.toContain(car);
    },
    timeout,
);
