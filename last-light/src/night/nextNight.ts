import type { GroupRecord } from "../group/group";
import { readHoldFreeAtSeconds } from "./ringing";

//  Why a home's next night waits, in the words a player reads: from the
//  night to level 4 a home holds one night each world day, which ends at
//  nightfall, and below it one repeat, so the lantern's window and the
//  tracker's start step give that reason and nightfall, which the day's
//  track counts down to, never a clock of their own or a cooldown's words.

/** The line for a start the day's one hold holds back, a rise's or a
 *  replay's: when the bell answers next and why, in a player's terms,
 *  since the day's track already shows the world's nightfall. */
export function readNextNightLine(): string {
    return "The bell answers again at nightfall: one night a day from level 4";
}

/** The line for a repeat below level 4 the day's one repeat holds back,
 *  where the rise to 2 or 3 never waits. */
export function readNextRepeatLine(): string {
    return "One repeat a day: the next can start at nightfall";
}

/** Seconds until `group`'s next rise can start, 0 where the day's rise is
 *  free now or the rise needs no wait. */
export function readRiseWaitSeconds(
    group: Pick<
        GroupRecord,
        "level" | "riseHeldAtSeconds" | "replayHeldAtSeconds"
    >,
    nowSeconds: number,
): number {
    const freeAt = readHoldFreeAtSeconds(
        group,
        { level: group.level + 1, isRise: true },
        nowSeconds,
    );
    return freeAt === null ? 0 : freeAt - nowSeconds;
}
