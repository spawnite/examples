import {
    definePlugin,
    defineSystem,
    Phase,
    readEvents,
    readFlight,
    readGameSeconds,
    setTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestRoom } from "@spawnite/room/testing";
import { BallTrait, findBall, launchBall } from "../../src/ball/ball";
import { BallHitEvent } from "../../src/ball/hits";
import { addBot, BotRole } from "../../src/bots/botDrivers";
import { findBotCar } from "../../src/bots/court";
import { facingBlueYaw, resetCar } from "../../src/car/car";
import { readTuning } from "../../src/tuning/tuning";
import { startSprungRoom } from "./sprungRoom";

//  Two Casual bots, one alone on each half, rally over the net wall in a
//  real room, one rally from each lob. Contacts by one car inside the
//  re-touch gap count as one touch, as the hit's tuning reads them. A
//  rally is chaotic: a change anywhere in the bots or the hit moves each
//  rally's length, so a bar reads many rallies, not one.

/** One rally: the net crossings before the ball landed, the lob's own
 *  first, and the cars that touched it in turn. */
export interface Rally {
    crossings: number;
    touchers: Entity[];
}

const log = {
    touchers: [] as Entity[],
    lastTouchSeconds: -Infinity,
    crossings: 0,
    side: 0,
    hasLanded: false,
};

const watcher = definePlugin(() => ({
    name: "test-rally-watch",
    systems: [
        defineSystem({
            name: "watch",
            phase: Phase.Rules,
            run: (step: AuthoritativeStep) => {
                const now = readGameSeconds(step);
                const gap = readTuning(step.world).retouchGapSeconds;
                for (const { record } of readEvents(step, BallHitEvent)) {
                    if (!record.car) continue;
                    const isSameTouch =
                        log.touchers.at(-1) === record.car &&
                        now - log.lastTouchSeconds < gap;
                    if (!isSameTouch) log.touchers.push(record.car);
                    log.lastTouchSeconds = now;
                }
                const ball = findBall(step.world);
                const flight = ball ? readFlight(step, ball) : null;
                if (!flight || flight.isHeld || log.hasLanded) return;
                const side = flight.position.x < 0 ? -1 : 1;
                if (log.side !== 0 && side !== log.side) log.crossings++;
                log.side = side;
                if (flight.landedAtSeconds !== null) log.hasLanded = true;
            },
        }),
    ],
}));

let room: TestRoom | undefined;

/** Closes the room the last `playRallies` opened. */
export async function closeRallyRoom() {
    const open = room;
    room = undefined;
    await open?.close();
}

/** Plays one rally from a lob at each of `lobs` across the court, the
 *  bots set back at home before each, until the ball lands or crosses six
 *  times. */
export async function playRallies(lobs: readonly number[]) {
    room = await startSprungRoom({ seed: 5, testPlugins: [watcher()] });
    const started = room;
    await started.play(0.5);
    const bots = await started.runAuthoritativeSystem((step) => {
        const ball = findBall(step.world);
        if (ball) setTrait(step, ball, BallTrait, { returnsToHold: false });
        return [
            addBot(step, { role: BotRole.Front, sign: -1 }),
            addBot(step, { role: BotRole.Front, sign: 1 }),
        ];
    });
    await started.play(1);
    const rallies: Rally[] = [];
    for (const z of lobs) {
        await started.runAuthoritativeSystem((step) => {
            for (const [index, bot] of (bots ?? []).entries()) {
                const car = bot === null ? null : findBotCar(step.world, bot);
                //  Each at home on its half, its nose to the net wall.
                const sign = index === 0 ? -1 : 1;
                if (car)
                    resetCar(step, car, {
                        x: sign * 16,
                        z: 0,
                        yaw: -sign * facingBlueYaw,
                    });
            }
        });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            launchBall(step, {
                position: { x: -12, y: 3, z },
                velocity: { x: 7.7, y: 9.2, z: 0 },
            });
            log.side = -1;
            log.crossings = 0;
            log.touchers = [];
            log.lastTouchSeconds = -Infinity;
            log.hasLanded = false;
        });
        await started.playUntil(() => log.hasLanded || log.crossings >= 6, {
            maxSeconds: 60,
        });
        rallies.push({
            crossings: log.crossings,
            touchers: [...log.touchers],
        });
    }
    return rallies;
}

/** One line for each rally, for the log. */
export function describeRallies(
    lobs: readonly number[],
    rallies: readonly Rally[],
) {
    return `Two Casual bots, rallies from lobs at z ${lobs.join(", ")}: ${rallies
        .map(
            ({ crossings, touchers }) =>
                `${crossings} crossings and ${touchers.length} touches`,
        )
        .join("; ")}.`;
}

/** Whether no car touched the ball twice in a row in any of `rallies`. */
export function hasNoDoubleTouch(rallies: readonly Rally[]) {
    return rallies.every(({ touchers }) =>
        touchers.every(
            (car, index) => index === 0 || car !== touchers[index - 1],
        ),
    );
}
