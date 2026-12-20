// @vitest-environment node
import { readControlled, readTickRate, readTrait } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { CarTrait, noRoll } from "../../src/car/car";
import type { CarControls } from "../../src/car/inputs";
import { game } from "../../src/game";
import { drillsOff, placeCar, timeout } from "../ball/hitRoom";
import { startPracticeRoom } from "../practice/practiceRoom";
import { holdControls } from "./driving";

//  A jump then a flip in a real room, by the page's own input at the
//  shipped tuning: Space tapped, then a direction with Space again after
//  0.1, 0.3 or 0.6 s, and the lift held for 1.5 s, then a flip. On the
//  keys, W flips forward; on a pad, the left stick pushed forward does.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** A tap's length, in ticks. */
const tapTicks = 3;

/** The direction each input asks a forward flip with. */
const forward: Record<string, Partial<CarControls>> = {
    keys: { throttle: 1 },
    stick: { stickPitch: 1 },
};

/** What the room's car did after the second press: whether it flipped
 *  forward, and whether it double jumped instead. A press on the floor
 *  would jump again rather than flip. */
async function jumpThenFlip({
    input,
    flipAtSeconds,
    liftSeconds = 0,
}: {
    input: string;
    flipAtSeconds: number;
    liftSeconds?: number;
}) {
    room = await startPracticeRoom({
        game,
        seed: 1,
        testPlugins: [drillsOff()],
    });
    const started = room;
    const ada = await started.joinPage({ name: "Ada", seed: 1 });
    await started.play(1);
    const [car] = readControlled(started.world, ada.player, CarTrait);
    if (!car) throw new Error("Ada has no car.");
    await started.runAuthoritativeSystem(placeCar(car, new Vector3(-10, 1, 0)));
    await started.play(1);
    const tickSeconds = 1 / readTickRate(started.world);
    const flipTick = Math.round(flipAtSeconds / tickSeconds);
    const direction = forward[input] ?? {};
    let ticks = 0;
    ada.onStep(() => {
        const tick = ticks++;
        const isLift = liftSeconds > 0 && tick < flipTick;
        const isFirstTap = liftSeconds === 0 && tick < tapTicks;
        const isFlipTap = tick >= flipTick && tick < flipTick + tapTicks;
        holdControls(ada, {
            ...(tick >= flipTick ? direction : {}),
            lift: isLift,
            jump: isFirstTap || isFlipTap,
        });
    });
    let flippedForward = false;
    let doubleJumped = false;
    const most = flipTick + Math.round(1 / tickSeconds);
    for (let tick = 0; tick < most; tick++) {
        await started.play(tickSeconds);
        const state = readTrait(car, CarTrait);
        if (!state) continue;
        if (state.rollStartSeconds !== noRoll && state.rollDirection.y > 0.5)
            flippedForward = true;
        if (state.secondJumpSeconds !== noRoll) doubleJumped = true;
    }
    return { flippedForward, doubleJumped };
}

describe.each(["keys", "stick"])("on the %s", (input) => {
    it.each([0.1, 0.3, 0.6])(
        "flips forward at %f s after the jump",
        async (flipAtSeconds) => {
            const done = await jumpThenFlip({ input, flipAtSeconds });
            expect(done).toEqual({
                flippedForward: true,
                doubleJumped: false,
            });
        },
        timeout,
    );

    it(
        "flips forward off a lift held for 1.5 s",
        async () => {
            const done = await jumpThenFlip({
                input,
                flipAtSeconds: 1.5,
                liftSeconds: 1.5,
            });
            expect(done).toEqual({
                flippedForward: true,
                doubleJumped: false,
            });
        },
        timeout,
    );
});
