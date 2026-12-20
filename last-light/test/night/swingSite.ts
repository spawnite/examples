//  The first session's swings at one node, test/night/firstSession.page.ts's,
//  apart from the page so a room test drives the same loop.

import type { SentCommandResult } from "@spawnite/schema";

/** A command's answer, as the page's devtools and `sendCommand` give it. */
type SwingAnswer = Pick<SentCommandResult, "status" | "reason">;

/** What the loop swings through: the page's send of the node's swing,
 *  whether the node is spent on the page, a wait for the room to step to
 *  the page's tick, a pause, and a clock in seconds. */
export interface SwingOptions {
    swing(): Promise<SwingAnswer>;
    isSpent(): boolean;
    awaitRoom(): Promise<void>;
    wait(milliseconds: number): Promise<unknown>;
    now(): number;
}

/** How many swings landed, and the last answer. */
export interface SwingResult {
    swings: number;
    last: string;
}

/** Refusals a player clicks through: a swing under way, and a click past
 *  the command's rate, which a room slowed under load reaches sooner. */
const waitRefusals = new Set(["swinging", "too-fast"]);
/** Milliseconds between two sends, as a player clicks again. */
const pauseMilliseconds = 400;
/** Seconds the loop clicks again on `out-of-reach`, past the room's
 *  catching up: the room's copy still settling at the stand. */
const reachRetrySeconds = 3;
/** Seconds the loop swings at one node at the most. A marked tree takes
 *  four swings of the first axe, about 6 s of the room's time. */
const limitSeconds = 60;

/** Swings at the node until it is spent, as a player clicks it. The walk
 *  that brought the character is predicted, so the page's character
 *  arrives a lead before the room's copy, and the room judges a swing's
 *  reach on its copy as the swing lands: the first swing waits for the
 *  room to step to the tick the page stood on. A swing refused
 *  `out-of-reach` is clicked again for a few seconds, `swinging` and
 *  `too-fast` until the room takes one, and any other refusal ends the
 *  loop. */
export async function swingUntilSpent(
    options: SwingOptions,
): Promise<SwingResult> {
    await options.awaitRoom();
    const startAt = options.now();
    let refusedAt: number | null = null;
    let swings = 0;
    let last = "";
    while (!options.isSpent() && options.now() - startAt < limitSeconds) {
        const swung = await options.swing();
        last = swung.reason ?? swung.status;
        if (swung.status === "accepted") {
            swings++;
            refusedAt = null;
        } else if (swung.reason === "out-of-reach") {
            refusedAt ??= options.now();
            if (options.now() - refusedAt >= reachRetrySeconds) break;
        } else if (!waitRefusals.has(swung.reason ?? "")) break;
        await options.wait(pauseMilliseconds);
    }
    return { swings, last };
}
