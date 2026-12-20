//  The game's one daily clock: a rolling 20 hours, counted from each
//  use's own moment, so it never resets for everyone at one hour and is
//  fair across time zones (M29, K-10). Every "once a day" and "at most n
//  a day" reads it: a landmark's chest, and each daily cap after it. No
//  clock gates a rise or a level's drop (B-01).

/** Seconds of the rolling day: 20 hours. */
export const rollingDaySeconds = 20 * 3_600;

/** One use stamped at a Unix second, with the ids it belongs to: a
 *  player's, a group's, a world's, or any of them. */
export interface DayStamp {
    atSeconds: number;
    player?: string;
    group?: string;
    world?: string;
}

/** Whose uses to count and when: a stamp counts where every id the ask
 *  names matches its own, so an ask with no world counts every world. */
export interface DayAsk {
    nowSeconds: number;
    player?: string;
    group?: string;
    world?: string;
}

/** Whether a use at `atSeconds` is still within the day at `nowSeconds`:
 *  one exactly 20 hours old is out. */
export function isWithinDay(atSeconds: number, nowSeconds: number) {
    return atSeconds > nowSeconds - rollingDaySeconds;
}

/** The Unix second a use at `atSeconds` leaves the day. */
export function readFreedAtSeconds(atSeconds: number) {
    return atSeconds + rollingDaySeconds;
}

/** Whether `stamp` is one of the uses `ask` counts. */
function isAsked(stamp: DayStamp, ask: DayAsk) {
    return (
        isWithinDay(stamp.atSeconds, ask.nowSeconds) &&
        (ask.player === undefined || stamp.player === ask.player) &&
        (ask.group === undefined || stamp.group === ask.group) &&
        (ask.world === undefined || stamp.world === ask.world)
    );
}

/** How many of `stamps` the ask's ids have used within the day. */
export function countWithinDay(stamps: readonly DayStamp[], ask: DayAsk) {
    let count = 0;
    for (const stamp of stamps) if (isAsked(stamp, ask)) count += 1;
    return count;
}

/** The Unix second the next use frees up under a cap of `limit` a day,
 *  counted in whole uses: the ask's own moment while it has used fewer,
 *  the moment enough of its oldest uses have left the day otherwise, and
 *  never, `Infinity`, under a cap below 1. */
export function readNextFreeAtSeconds(
    stamps: readonly DayStamp[],
    ask: DayAsk,
    limit = 1,
) {
    const cap = Math.floor(limit);
    if (!(cap >= 1)) return Infinity;
    const used = stamps
        .filter((stamp) => isAsked(stamp, ask))
        .map((stamp) => stamp.atSeconds)
        .sort((first, second) => first - second);
    if (used.length < cap) return ask.nowSeconds;
    return readFreedAtSeconds(used[used.length - cap]);
}

/** `stamps` with the uses past the day left out, the rest as they were. */
export function keepWithinDay<Stamp extends { atSeconds: number }>(
    stamps: readonly Stamp[],
    nowSeconds: number,
): Stamp[] {
    return stamps.filter((stamp) => isWithinDay(stamp.atSeconds, nowSeconds));
}
