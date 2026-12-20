import type { World } from "@spawnite/engine/core";

//  The room's bodies under its bound for the guarded sites that wait on
//  it: each site's guards and each fort's guardian ask for their bodies
//  whole, and the free bodies go to the asks in the order they were first
//  made. Once one ask waits, every later one waits too, so a site that
//  wants one or two bodies never takes the room a larger one waits for,
//  and the larger one is not starved. The Deep's walkers leave every
//  waiting ask's bodies free (`population.ts`).

/** One ask for bodies: the guards of a site or its guardian, keyed
 *  `guards:<site>` or `guardian:<site>`, and the second it was first
 *  made. */
export interface SiteAsk {
    key: string;
    bodies: number;
    since: number;
}

/** The asks that stand this pass, in order, those that wait, and the
 *  bodies the waiting hold. */
export interface SiteAllotment {
    stands: string[];
    waits: string[];
    reserve: number;
}

/** Compares two asks by when each was first made. A tie keeps the order
 *  they were asked in, a site's watch before its guardian, since a sort
 *  keeps equal items in place. */
function compareAsks(a: SiteAsk, b: SiteAsk) {
    return a.since - b.since;
}

/** Allots `free` bodies to `asks` in the order they were first made: each
 *  stands whole where the bodies left cover it, and from the first that
 *  does not, every one waits. */
export function allotSiteRoom(
    free: number,
    asks: readonly SiteAsk[],
): SiteAllotment {
    const allotment: SiteAllotment = { stands: [], waits: [], reserve: 0 };
    let left = free;
    for (const ask of [...asks].sort(compareAsks)) {
        if (allotment.waits.length === 0 && ask.bodies <= left) {
            allotment.stands.push(ask.key);
            left -= ask.bodies;
            continue;
        }
        allotment.waits.push(ask.key);
        allotment.reserve += ask.bodies;
    }
    return allotment;
}

//  Each world's open asks by key, kept across passes and never saved: a
//  restart stands every site afresh.
const queues = new WeakMap<World, Map<string, SiteAsk>>();

function readQueue(world: World) {
    let queue = queues.get(world);
    if (!queue) queues.set(world, (queue = new Map()));
    return queue;
}

/** Asks `world`'s room for `bodies` under `key` at `nowSeconds`, keeping
 *  the second the ask was first made, and answers whether it stands now
 *  with `free` bodies left under the bound. A standing ask leaves the
 *  queue, since its bodies stand. */
export function askSiteRoom(
    world: World,
    key: string,
    {
        bodies,
        free,
        nowSeconds,
    }: { bodies: number; free: number; nowSeconds: number },
): boolean {
    const queue = readQueue(world);
    const since = queue.get(key)?.since ?? nowSeconds;
    queue.set(key, { key, bodies, since });
    const isStanding = allotSiteRoom(free, [...queue.values()]).stands.includes(
        key,
    );
    if (isStanding) queue.delete(key);
    return isStanding;
}

/** Drops `key`'s ask from `world`'s queue: nobody near wants it now. */
export function dropSiteAsk(world: World, key: string) {
    queues.get(world)?.delete(key);
}

/** Whether `key` waits in `world`'s queue. */
export function isSiteAskWaiting(world: World, key: string) {
    return queues.get(world)?.has(key) ?? false;
}

//  Each world's forts whose patrol keeps to the sleep reach for its
//  guardian: one whose return was warned of, or whose ask waits.
const heldReaches = new WeakMap<World, Set<string>>();

/** Holds `site`'s wake in `world` out to the sleep reach, or lets it go:
 *  the guardian's pass writes it, so a fort's patrol wakes and asks
 *  wherever its guardian would, ahead of it in the queue, and the
 *  guardian never stands without its watch. */
export function holdSiteReach(world: World, site: string, isHeld: boolean) {
    let held = heldReaches.get(world);
    if (!held) heldReaches.set(world, (held = new Set()));
    if (isHeld) held.add(site);
    else held.delete(site);
}

/** Whether `site`'s wake in `world` keeps to the sleep reach. */
export function isSiteReachHeld(world: World, site: string) {
    return heldReaches.get(world)?.has(site) ?? false;
}

/** Bodies of `world`'s room the waiting asks hold, which no walker
 *  takes. */
export function readSiteReserve(world: World) {
    let reserve = 0;
    for (const ask of queues.get(world)?.values() ?? []) reserve += ask.bodies;
    return reserve;
}
