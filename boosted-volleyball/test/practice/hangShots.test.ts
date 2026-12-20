// @vitest-environment node
import {
    CommandStatus,
    readFlight,
    readGameSeconds,
    sendCommand,
} from "@spawnite/engine/core";
import { setCreatorClaim } from "@spawnite/engine/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findBall } from "../../src/ball/ball";
import { noRoll } from "../../src/car/car";
import { readHangSpot } from "../../src/practice/drills";
import { readTuning, tuning } from "../../src/tuning/tuning";
import { timeout } from "../ball/hitRoom";
import { heard } from "./smash";
import {
    openHangCourt,
    playHangShot,
    type HangMove,
    type HangShotResult,
    type KeepClose,
} from "./hangMove";

//  The hanging ball's High, Deep and Wide shots as a player meets them, in
//  a real room at the defaults, on a keyboard's own inputs: each shot's
//  move, the one its line under the plate names, makes it with the flip's
//  hit, and the pack moves on. The Smash pack's still ball, the jump and
//  flip alone, has its own room case in hangRoom.test.ts. A search over
//  each move's timings found each move.

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
    heard.length = 0;
});

/** Keeps the room to close after the case, from the moment it opens. */
const keep: KeepClose = (closeRoom) => {
    close = closeRoom;
};

/** Plays `move` at the pack's entry `place`. */
function play(place: number, move: HangMove) {
    return playHangShot(place, move, keep);
}

/** The ball went past the net off the flip's own hit, its roll still
 *  running at the contact and started before it, and the pack moved on
 *  to `next`. */
function expectMade(result: HangShotResult, next: number) {
    const { hit } = result;
    if (!hit) throw new Error("No hit.");
    expect(hit.flipsSpent).toBe(1);
    expect(hit.rollStartSeconds).not.toBe(noRoll);
    expect(hit.rollStartSeconds).toBeLessThanOrEqual(hit.launchSeconds);
    expect(result.landing?.x).toBeGreaterThan(0);
    expect(result.place).toBe(next);
}

/** W held from the sand through the climb, which Aerial Safety holds
 *  level, and A and D on the ball. */
const keyboard = {
    isDriving: true,
    isBoostingOnSand: false,
    isHoldingW: true,
    boostAfterSeconds: null,
    aimShort: 0,
} as const;

/** A side of the Wide: its pack entry and the entry made after it. */
interface WideCase {
    side: string;
    place: number;
    next: number;
}

/** The Wide's move: a turn in on W, the lift alone 10 m short, then a
 *  flip a metre under the ball. */
const wide: HangMove = {
    ...keyboard,
    takeoffWithin: 10,
    isJumping: false,
    flipAbove: -1.15,
    flipWithin: 4,
};

describe("the hanging ball's shots in a room", () => {
    it(
        "makes the High: W and the lift from the sand, the boost in, then a flip into it",
        async () => {
            const made = await play(0, {
                ...keyboard,
                takeoffWithin: 11,
                isJumping: false,
                boostAfterSeconds: 0.6,
                flipAbove: -0.25,
                flipWithin: 3.5,
            });
            expectMade(made, 1);
        },
        timeout,
    );

    it(
        "makes the Deep: the boost on the run-up, a jump, the lift, then a flip into it",
        async () => {
            const made = await play(1, {
                ...keyboard,
                isBoostingOnSand: true,
                takeoffWithin: 8,
                isJumping: true,
                flipAbove: -1.6,
                flipWithin: 3.7,
            });
            expectMade(made, 2);
        },
        timeout,
    );

    it.for<WideCase>([
        { side: "the wide side", place: 2, next: 3 },
        //  The last entry made, the pack is done and waits on its first.
        { side: "its mirror", place: 3, next: 0 },
    ])(
        "makes the Wide on $side: a turn in, the lift, then a flip into it",
        { timeout },
        async ({ place, next }) => {
            expectMade(await play(place, wide), next);
        },
    );

    it(
        "moves the waiting Deep's ball when its slider is written from a page",
        async () => {
            const { room, page } = await openHangCourt(1, keep);
            //  A test room seats its pages without the creator's claim,
            //  so the room grants it to the page's player. The room sets
            //  each seat's claims again every 500 ms of real time, so the
            //  clock stands still from a tick that takes any refresh due
            //  until the room answers.
            const now = Date.now();
            const clock = vi.spyOn(Date, "now").mockReturnValue(now);
            let written;
            try {
                await room.play(1 / 60);
                setCreatorClaim(room.world, page.player, true);
                written = await room.playUntil(
                    sendCommand(page.world, tuning.commands.setTuning, {
                        key: "drillHangDeepFromNet",
                        value: 12,
                    }),
                );
            } finally {
                clock.mockRestore();
            }
            expect(written.status).toBe(CommandStatus.Accepted);
            await room.play(0.5);
            expect(readTuning(page.world).drillHangDeepFromNet).toBe(12);
            expect(readHangSpot(room.world).x).toBeCloseTo(-12, 5);
            for (const world of [room.world, page.world]) {
                const ball = findBall(world);
                const held =
                    ball &&
                    readFlight(world, ball, {
                        atSeconds: readGameSeconds(world),
                    });
                expect(held?.isHeld).toBe(true);
                expect(held?.position.x).toBeCloseTo(-12, 2);
            }
        },
        timeout,
    );
});
