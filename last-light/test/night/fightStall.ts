//  The first session's read of a fight that fires nothing at a creature in
//  range, for test/night/firstSession.page.ts.

/** Seconds with a creature in range and no shot before the session says
 *  why. */
export const stallSeconds = 15;

/** The share of the session's clock under which the hand's own clock runs
 *  too slow to fight, as on a page starved of frames or in a room slowed
 *  far down. The hand's time moves only on the page's frames, at most a
 *  quarter second each, times the room's pace, and at a fifteenth a
 *  revolver's 2.4 s reload takes over 36 s, so the run ends naming the
 *  page rather than losing the night. */
export const starvedPace = 1 / 15;

/** Where a stretch of the fight stands: the wall's clock in seconds, the
 *  animation frames the page has run and the hand's own clock. */
export interface PageMark {
    at: number;
    frames: number;
    pageSeconds: number;
}

/** The revolver's hand as the session reads it. */
export interface StallHand {
    /** What the keeper holds, or that no character stands. */
    gun: string;
    loaded: number;
    isReloading: boolean;
    isAiming: boolean;
}

/** The session's line on a fight that fired nothing from `since` to `now`,
 *  and whether the hand's clock ran too slow to fight over the stretch's
 *  last `stallSeconds`, from `recent`, the stretch's newest mark at least
 *  that old, so a clock that stops late in a long stall still counts;
 *  `since` where left out. Null before `stallSeconds`. */
export function readFightStall(
    since: PageMark,
    now: PageMark,
    hand: StallHand,
    recent: PageMark = since,
): { line: string; isStarved: boolean } | null {
    const seconds = now.at - since.at;
    if (seconds <= stallSeconds) return null;
    const frames = now.frames - since.frames;
    const clock = now.pageSeconds - since.pageSeconds;
    const line = `the revolver fired nothing for ${seconds.toFixed(0)} real s at a creature in range: ${hand.gun} in hand, ${hand.loaded} loaded, reload ${hand.isReloading ? "under way" : "none"}, ${hand.isAiming ? "aiming" : "not aiming"}; the page ran ${frames} animation frames and its hand's clock moved ${clock.toFixed(1)} s`;
    const isStarved =
        now.pageSeconds - recent.pageSeconds <
        starvedPace * (now.at - recent.at);
    return { line, isStarved };
}
