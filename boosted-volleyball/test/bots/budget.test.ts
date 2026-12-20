// @vitest-environment node
import {
    definePlugin,
    defineSystem,
    Phase,
    readEvents,
    readFlight,
    setTrait,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { BallTrait, findBall, launchBall } from "../../src/ball/ball";
import { BallHitEvent } from "../../src/ball/hits";
import { addBot, botDrivers, BotRole } from "../../src/bots/botDrivers";
import { fillSamples, readPathSamples } from "../../src/bots/path";
import { readPlanSteps, tickSteps } from "../../src/bots/share";
import { startSprungRoom } from "./sprungRoom";

//  Four bots in a rally keep their work in each tick within a fixed share,
//  counted rather than timed so a loaded machine cannot fail it: the car
//  steps their plans simulate, and the flight samples their path reads.

const timeout = 240_000;

const log = { steps: [] as number[], samples: [] as number[], hits: 0 };
const before = { steps: 0, samples: 0 };
let lobs = 0;

const probes = definePlugin(() => ({
    name: "test-bot-budget",
    systems: [
        defineSystem({
            name: "before",
            phase: Phase.Rules,
            before: [botDrivers.systems.bots],
            run: () => {
                before.steps = readPlanSteps();
                before.samples = readPathSamples();
            },
        }),
        defineSystem({
            name: "after",
            phase: Phase.Rules,
            after: [botDrivers.systems.bots],
            run: (step: AuthoritativeStep) => {
                log.steps.push(readPlanSteps() - before.steps);
                log.samples.push(readPathSamples() - before.samples);
                for (const { record } of readEvents(step, BallHitEvent))
                    if (record.car) log.hits++;
                //  A landed ball is lobbed again, each across the court.
                const ball = findBall(step.world);
                const flight = ball ? readFlight(step, ball) : null;
                if (flight?.landedAtSeconds == null) return;
                const z = ((lobs++ % 3) - 1) * 4;
                launchBall(step, {
                    position: { x: -12, y: 3, z },
                    velocity: { x: 7.7, y: 9.2, z: 0 },
                });
            },
        }),
    ],
}));

let room: TestRoom | undefined;
afterEach(() => room?.close());

it(
    "keeps four bots' planning and path reads in each tick within the share",
    async () => {
        room = await startSprungRoom({
            seed: 7,
            testPlugins: [probes()],
        });
        const started = room;
        await started.play(0.5);
        await started.runAuthoritativeSystem((step) => {
            const ball = findBall(step.world);
            if (ball) setTrait(step, ball, BallTrait, { returnsToHold: false });
            for (const sign of [-1, 1] as const)
                for (const role of [BotRole.Front, BotRole.Back])
                    addBot(step, { role, sign });
        });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            launchBall(step, {
                position: { x: -12, y: 3, z: 0 },
                velocity: { x: 7.7, y: 9.2, z: 0 },
            });
        });
        log.steps = [];
        log.samples = [];
        log.hits = 0;
        await started.play(8);
        const steps = Math.max(...log.steps);
        const samples = Math.max(...log.samples);
        const total = log.steps.reduce((sum, each) => sum + each, 0);
        console.info(
            `Four bots over ${log.steps.length} ticks: at most ${steps} car steps and ${samples} path samples a tick, ${total} steps in all, ${log.hits} hits.`,
        );
        expect(steps).toBeLessThanOrEqual(tickSteps);
        expect(samples).toBeLessThanOrEqual(fillSamples);
        //  The bots still plan and play: searches longer than a tick's
        //  share ran on, and the ball was hit.
        expect(total).toBeGreaterThan(2 * tickSteps);
        expect(log.hits).toBeGreaterThan(0);
    },
    timeout,
);
