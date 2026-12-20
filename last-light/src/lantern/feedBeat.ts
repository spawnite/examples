import { emberSeconds } from "./lantern";

//  The beat a lantern gives as it is fed, on every page that draws it: the
//  tank's jump read from the lantern's record, which the room writes as it
//  takes the embers, and the flame's swell after. Provisional values, for
//  the Deep's play check.

/** The least rise in a tank's fuel left that reads as a feed: half an
 *  ember's light, so the clock's own drift never swells a flame. */
const feedJumpSeconds = emberSeconds / 2;

/** Seconds the swell takes to rise, and to settle after. */
const swellRiseSeconds = 0.15;
const swellSettleSeconds = 1.6;
/** Seconds the swell lasts from the feed. */
export const feedSwellSeconds = swellRiseSeconds + swellSettleSeconds;

/** How much taller the flame stands, and how much brighter its light
 *  burns, at the swell's peak, each a share over its own. */
export const feedSwellFlame = 0.8;
export const feedSwellLight = 1.2;

/** Seconds from a bank of embers until its first ember reaches the lamp,
 *  and seconds each next one lands after the one before. */
export const bankArrivalSeconds = 0.2;
export const bankTrailSeconds = 0.08;
/** The share of a feed's swell each landed ember adds, so a bank of three
 *  swells the flame half again past a feed. */
const bankStepShare = 0.5;

/** The swell's share `seconds` after a bank of `count` embers: each ember
 *  that lands steps the flame up by a share of a feed's swell, three at
 *  most. */
export function readBankSwell(seconds: number, count: number) {
    let swell = 0;
    for (let index = 0; index < Math.min(count, 3); index++)
        swell +=
            bankStepShare *
            readFeedSwell(
                seconds - bankArrivalSeconds - index * bankTrailSeconds,
            );
    return swell;
}

/** Whether a lantern's fuel left moving from `before` to `after`, in
 *  seconds, is a feed: a jump of half an ember or more. A first read, with
 *  no `before`, is none. */
export function isFeedJump(before: number | null, after: number) {
    return before !== null && after - before >= feedJumpSeconds;
}

/** The swell's share `seconds` after a feed, or none for a lantern not
 *  fed: a quick rise, then a settle. */
export function readFeedSwell(seconds: number | null) {
    if (seconds === null || seconds <= 0) return 0;
    if (seconds < swellRiseSeconds) return seconds / swellRiseSeconds;
    const settled = (seconds - swellRiseSeconds) / swellSettleSeconds;
    return settled >= 1 ? 0 : (1 - settled) ** 2;
}

/** Seconds in an hour. */
const hourSeconds = 3_600;

/** The tank as the lantern's window reads it: the hours of fuel left of
 *  a full tank's, such as `40.5 of 72 h`, a tenth up, so a burning
 *  lantern never reads none. */
export function formatTankHours(fuelSeconds: number, tankSeconds: number) {
    const left = Math.ceil((fuelSeconds / hourSeconds) * 10) / 10;
    const full = Math.round((tankSeconds / hourSeconds) * 10) / 10;
    //  A tank saved before the ladder's tanks may hold more than its
    //  level's: its hours alone, until it burns down to the tank.
    return left > full ? `${left} h` : `${left} of ${full} h`;
}
