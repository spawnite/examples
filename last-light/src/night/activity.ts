//  What counts a player active in a fight, and when (N2-23, K-8): a hit,
//  a banked ember or a revive. The Pine's event
//  counts it in 30 s windows from its start; a home night counts it by
//  the wave it falls in, a wave's gap counting as that wave's. Both read
//  their counts here, so the two fights cannot drift apart.

import { activityWindowSeconds } from "./table";

export { activityWindowSeconds };

/** The window, from 0, that a moment `atSeconds` falls in, for a fight
 *  that started at `startSeconds`; -1 before it started. */
export function readActivityWindow(startSeconds: number, atSeconds: number) {
    if (!(atSeconds >= startSeconds)) return -1;
    return Math.floor((atSeconds - startSeconds) / activityWindowSeconds);
}

/** The most waves a wave mask holds: one bit a wave, from wave 1, in the
 *  saved record's integer. */
export const maskWaves = 30;

/** `mask` with wave `wave`, from 1, marked active; a wave outside the
 *  mask marks nothing. */
export function markWave(mask: number, wave: number) {
    if (!(wave >= 1 && wave <= maskWaves)) return mask;
    return mask | (1 << (wave - 1));
}

/** Whether `mask` marks wave `wave` active. */
export function hasWave(mask: number, wave: number) {
    if (!(wave >= 1 && wave <= maskWaves)) return false;
    return (mask & (1 << (wave - 1))) !== 0;
}

/** Whether `mask` earns a home night's full pay after `fought` waves,
 *  counted from wave `from`, the first the player counts in: active in
 *  half of those waves, rounded up, one of the last two among them
 *  (N2-23). No wave fought pays nobody. */
export function isFullPay(mask: number, fought: number, from = 1) {
    const counted = fought - Math.max(from, 1) + 1;
    if (fought < 1 || counted < 1) return false;
    let active = 0;
    for (let wave = Math.max(from, 1); wave <= fought; wave++)
        if (hasWave(mask, wave)) active++;
    return (
        active >= Math.ceil(counted / 2) &&
        (hasWave(mask, fought) || hasWave(mask, fought - 1))
    );
}
