import { LadderStep, requireOpenLevel } from "../lantern/ladder";
import { hasWindow, maskWindows, PineEnd } from "./rules";

//  The Pine's pay as numbers (N3-13, N3-15, N3-22): pure functions of a
//  player's ring, windows and the end, so a test and the room read the
//  same cache of embers. `src/pine/settle.ts` pays
//  it into the player's embers.

/** One ring of the Deep: the lantern level that opens it, and the embers
 *  of the Pine's full cache for a player whose highest opened ring it is. */
interface PineRing {
    fromLevel: number;
    embers: number;
}

/** The Pine's full cache by the player's highest opened ring, rings 1 to 4.
 *  They open at the ladder's ring steps, levels 1, 4, 7 and 10. Each pays
 *  about 45 minutes of that ring's earnings, a first table the economy
 *  model will move. A win also rolls once, `src/pine/roll.ts`. */
export const pineRings: readonly PineRing[] = [
    { fromLevel: 1, embers: 45 },
    { fromLevel: requireOpenLevel(LadderStep.RingTwo), embers: 90 },
    { fromLevel: requireOpenLevel(LadderStep.RingThree), embers: 150 },
    { fromLevel: requireOpenLevel(LadderStep.RingFour), embers: 220 },
];

/** `level` as the Pine's pay reads it: a whole level of the ladder, one
 *  past an end as that end, and a saved value that is no level as the
 *  first. */
export const readPineLevel = (level: number) =>
    level >= 1 ? Math.min(Math.floor(level), 12) : 1;

/** The highest ring lantern level `level` has opened, from 1. */
export function readOpenedRing(level: number) {
    const whole = readPineLevel(level);
    let ring = 1;
    pineRings.forEach(({ fromLevel }, index) => {
        if (fromLevel <= whole) ring = index + 1;
    });
    return ring;
}

/** The full cache's embers for a player at lantern level `level`. */
export const readFullEmbers = (level: number) =>
    pineRings[readOpenedRing(level) - 1].embers;

/** N3-15: active windows the full cache takes, and the half. */
export const cacheWindows = { full: 4, half: 2 } as const;

/** What `readActivityShare` reads. */
export interface ActivityShareOptions {
    /** The player's windows of activity, one bit a window. */
    windows: number;
    /** Whether the player was counted at settlement. */
    isCounted: boolean;
    /** The window the boss arrived in; a player first active after it
     *  takes the half cache at most (N3-22). Infinity before it arrives. */
    bossWindow: number;
}

/** The first window `windows` marks, or Infinity for none. */
function readFirstWindow(windows: number) {
    for (let window = 0; window < maskWindows; window++)
        if (hasWindow(windows, window)) return window;
    return Infinity;
}

/** How many windows `windows` marks. */
function countWindows(windows: number) {
    let count = 0;
    for (let window = 0; window < maskWindows; window++)
        if (hasWindow(windows, window)) count++;
    return count;
}

/** N3-15, N3-22, K-8: the share of the cache a player's activity earns: 1
 *  for 4 windows, 1/2 for 2 or 3, 0 below or uncounted at settlement. A
 *  player first counted after the boss arrived earns the half at most. */
export function readActivityShare({
    windows,
    isCounted,
    bossWindow,
}: ActivityShareOptions) {
    if (!isCounted) return 0;
    const count = countWindows(windows);
    if (count >= cacheWindows.full && readFirstWindow(windows) <= bossWindow)
        return 1;
    return count >= cacheWindows.half ? 0.5 : 0;
}

/** N3-13: the share of the cache a loss pays: 20% a cleared timed wave,
 *  60% at most. */
export const readLossShare = (wavesDone: number) =>
    Math.min(0.2 * Math.max(wavesDone, 0), 0.6);

/** Which cache a player is paid, for the results screen's line. */
export enum CacheShare {
    Full = "full",
    Half = "half",
    /** A loss, by the timed waves cleared. */
    Loss = "loss",
    /** Active enough, at an end that paid nothing: a loss before the
     *  first wave was cleared. */
    NoWaves = "no-waves",
    /** Too little activity, or not counted at the end. */
    None = "none",
    /** Several events' caches paid together on the player's return. */
    Several = "several",
}

/** What `composePineCache` reads. */
export interface PineCacheOptions {
    end: PineEnd;
    wavesDone: number;
    /** The player's own lantern level, whose highest opened ring pays. */
    level: number;
    windows: number;
    isCounted: boolean;
    bossWindow: number;
}

/** A player's cache at an event's end. */
export interface PineCache {
    share: CacheShare;
    /** Whole embers. */
    embers: number;
}

/** A player's cache at an event's end: the ring's full cache, times the
 *  activity's share and the end's share, rounded half up to a whole
 *  ember. Every win pays it, however many the player won today: the
 *  bell's rest after a win bounds how often a world wins. */
export function composePineCache(options: PineCacheOptions): PineCache {
    const activity = readActivityShare(options);
    const full = readFullEmbers(options.level);
    const isWin = options.end === PineEnd.Held;
    const isLoss =
        options.end === PineEnd.Lost || options.end === PineEnd.Restart;
    const outcome = isWin ? 1 : isLoss ? readLossShare(options.wavesDone) : 0;
    const embers = Math.round(full * activity * outcome);
    const share =
        embers <= 0
            ? activity > 0
                ? CacheShare.NoWaves
                : CacheShare.None
            : !isWin
              ? CacheShare.Loss
              : activity === 1
                ? CacheShare.Full
                : CacheShare.Half;
    return { share, embers };
}
