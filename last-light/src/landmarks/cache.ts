import {
    createQuery,
    defineTrait,
    setTrait,
    spawn,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";

//  The PvP zone's shared cache on its clock (N5-04): it stands again at
//  every half hour of the wall clock, :00 and :30, and stays until the first
//  opener takes it, so the appointment is known to every player in the
//  world, as Rust's crates refresh on a 30 minute clock. The map and the
//  compass show it 5 minutes ahead. A room that starts at :29 stands it at
//  once and stands it again at :30; a page that joins at :28 shows its mark
//  whether or not this half hour's cache was taken, since the next is due
//  within 5 minutes.

/** The cache's four commons and its heavy. */
export const cacheCommons = 4;
export const cacheGuardCount = cacheCommons + 1;

/** Metres the stone plinth raises the cache's chest above the yard. */
export const cacheChestLift = 0.34;

/** Keeps only this half hour's falls, by slot. */
export function readCacheGuardFalls(
    falls: readonly number[] = [],
    nowSeconds: number,
) {
    const start = readCacheWindowStart(nowSeconds);
    return Array.from({ length: cacheGuardCount }, (_, slot) => {
        const fall = falls[slot] ?? -1;
        return fall >= start && fall < start + cacheWindowSeconds ? fall : -1;
    });
}

/** Seconds between two of the cache's half hours. */
export const cacheWindowSeconds = 30 * 60;

/** Seconds ahead of its half hour the cache's mark and notice show. */
export const cacheNoticeSeconds = 5 * 60;

/** The number of half hours since the Unix epoch. */
export function readCacheWindowIndex(nowSeconds: number) {
    return Math.floor(nowSeconds / cacheWindowSeconds);
}

/** The Unix second the half hour holding `nowSeconds` began. */
export function readCacheWindowStart(nowSeconds: number) {
    return readCacheWindowIndex(nowSeconds) * cacheWindowSeconds;
}

/** The Unix second the next half hour begins, after `nowSeconds`. */
export function readNextCacheSeconds(nowSeconds: number) {
    return readCacheWindowStart(nowSeconds) + cacheWindowSeconds;
}

/** On a ledger entity with no pose, which every page holds whatever the
 *  distance: the Unix second the cache was last taken, -1 for never, so
 *  the map and the compass hide a taken cache wherever the reader stands.
 *  A trait on the world itself stays on the room. The room's record of
 *  who took it is its own `LandmarkTrait` entity, in the `landmarks` save. */
export const PvpCacheTrait = defineTrait("pvpCache", { takenAtSeconds: -1 });

const ledgers = createQuery(PvpCacheTrait);

/** The second the cache was last taken in `world`, or -1. */
export function readCacheTakenAt(world: World): number {
    return world.queryFirst(ledgers)?.get(PvpCacheTrait)?.takenAtSeconds ?? -1;
}

/** Writes the second the cache was last taken onto its ledger, standing
 *  the ledger where none stands yet. */
export function writeCacheTakenAt(
    step: AuthoritativeStep,
    takenAtSeconds: number,
) {
    const ledger = step.world.queryFirst(ledgers);
    if (ledger) setTrait(step, ledger, PvpCacheTrait, { takenAtSeconds });
    else spawn(step, { traits: [PvpCacheTrait({ takenAtSeconds })] });
}

/** Whether a cache last taken at `takenAtSeconds` is taken for the half
 *  hour holding `nowSeconds`. */
export function isCacheTaken(takenAtSeconds: number, nowSeconds: number) {
    return takenAtSeconds >= readCacheWindowStart(nowSeconds);
}

/** Whether the cache's mark shows at `nowSeconds`: while this half hour's
 *  cache stands, and from 5 minutes before the next. */
export function isCacheShown(takenAtSeconds: number, nowSeconds: number) {
    return (
        !isCacheTaken(takenAtSeconds, nowSeconds) ||
        readNextCacheSeconds(nowSeconds) - nowSeconds <= cacheNoticeSeconds
    );
}

/** Whether the cache's notice shows at `nowSeconds`: the 5 minutes before
 *  its next half hour. */
export function isCacheNoticeDue(nowSeconds: number) {
    return readNextCacheSeconds(nowSeconds) - nowSeconds <= cacheNoticeSeconds;
}
