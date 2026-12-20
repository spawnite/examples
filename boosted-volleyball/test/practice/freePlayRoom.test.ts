// @vitest-environment node
import { readActivityStamp } from "../../src/practice/activity";
import {
    CommandStatus,
    readFlight,
    readGameSeconds,
    readTrait,
    sendCommand,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { findBall, freePlayBallAhead } from "../../src/ball/ball";
import { DrillKind, drills, readDrill } from "../../src/practice/drills";
import { timeout } from "../ball/hitRoom";
import { holdControls } from "../car/driving";
import { heard, openCourt, script } from "./smash";

//  Free play's start as a new player meets it, in a real room on the
//  court: the car on the practice spawn facing the net, the held ball
//  straight ahead of it at the serve's height, and a first press of W at
//  full throttle drives into the ball in about a second and sends it over
//  the net.

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
    heard.length = 0;
});

/** The car's centre and heading, and the ball's centre, on the room. */
function readStart(world: World, car: Entity) {
    const transform = readTrait(car, TransformTrait);
    const ball = findBall(world);
    const flown =
        ball && readFlight(world, ball, { atSeconds: readGameSeconds(world) });
    if (!transform || !flown) throw new Error("No car or ball.");
    const heading = new Vector3(0, 0, -1).applyQuaternion(transform.rotation);
    const toBall = new Vector3()
        .subVectors(flown.position, transform.position)
        .setY(0);
    return { heading, toBall, isHeld: flown.isHeld };
}

/** The ball is held straight ahead of the car, 7 m along its heading. */
function expectBallAhead(world: World, car: Entity) {
    const { heading, toBall, isHeld } = readStart(world, car);
    expect(isHeld).toBe(true);
    expect(toBall.dot(heading)).toBeCloseTo(freePlayBallAhead, 2);
    expect(toBall.clone().normalize().dot(heading)).toBeGreaterThan(0.999);
}

describe("free play's start in a room", () => {
    it(
        "holds the ball 7 m straight ahead of the car on its spawn, W drives into it in about a second, and a reset puts both back",
        async () => {
            const { room, pages, cars } = await openCourt(["Ada"], 0);
            close = () => room.close();
            const [ada] = pages;
            const [car] = cars;
            if (!ada || !car) throw new Error("Ada has no car.");
            expect(readDrill(room.world).drill).toBe(DrillKind.FreePlay);
            expectBallAhead(room.world, car);
            //  W alone, from rest, meets the ball in about a second.
            const from = readGameSeconds(room.world);
            const stop = script(ada, () => ({ throttle: 1 }));
            await room
                .playUntil(() => heard.length > 0, { maxSeconds: 1.5 })
                .catch(() => undefined);
            stop();
            //  Let go of W, and let the room hear it before the reset.
            holdControls(ada, {});
            const [hit] = heard;
            expect(hit?.car).toBe(car);
            expect((hit?.launchSeconds ?? Infinity) - from).toBeLessThan(1.5);
            //  With no jump and no set, that touch comes down on the far
            //  sand: the first press already makes a point.
            const ball = () => {
                const entity = findBall(room.world);
                return (
                    entity &&
                    readFlight(room.world, entity, {
                        atSeconds: readGameSeconds(room.world),
                    })
                );
            };
            await room.playUntil(
                () => (ball()?.landedAtSeconds ?? null) !== null,
                { maxSeconds: 6 },
            );
            expect(ball()?.position.x).toBeGreaterThan(0);
            //  The reset key puts the car and the ball back the same way.
            const reset = sendCommand(
                ada.world,
                drills.commands.resetDrill,
                readActivityStamp(ada.world),
            );
            await room.play(0.5);
            expect((await reset).status).toBe(CommandStatus.Accepted);
            expectBallAhead(room.world, car);
        },
        timeout,
    );
});
