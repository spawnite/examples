import { collectSitesNear, type NodeScatter } from "./scatter";

//  The node pass asks, for each origin of a page's interest, which of the
//  scatter's sites stand within each of its radii. Sweeping the scatter's
//  cells for that is most of the pass: the far radius alone reads 169
//  cells for each origin. So each origin keeps the sites within its widest
//  radius and a skin more, as a physics broad phase keeps a Verlet list,
//  and a pass tests only those while the origin has moved less than the
//  skin since: every site within a radius of the origin now stood within
//  the radius and the skin of where it was. The answer is the sweep's
//  exactly; only the cells it reads change.

/** Metres an origin may move before its sites are swept from the cells
 *  again: about five passes of a walk, one of a sprint and a jump. */
export const ringSkin = 8;
//  Taken off the skin, so a move rounded short of it never passes for one
//  inside it.
const skinMargin = 1e-6;

/** Where a ring is read from, and what keeps its sites from one pass to
 *  the next, such as the entity standing there. Two origins under one key
 *  share a list, which stays exact and only sweeps more often. */
export interface RingOrigin {
    x: number;
    z: number;
    key: unknown;
}

/** The radii of one ring, each filling its own set, all read from one
 *  cell map of the scatter. */
export interface Ring {
    cells: "all" | "solid";
    radii: readonly { radius: number; into: Set<number> }[];
}

interface Kept {
    x: number;
    z: number;
    sites: number[];
}

/** Each origin's kept sites for one ring, by its key, from one scatter:
 *  the kept indices name that scatter's sites, so another scatter, even
 *  of the same sites, drops them all. */
export interface RingCache {
    scatter: NodeScatter | undefined;
    byRing: Map<Ring, Map<unknown, Kept>>;
    met: Set<unknown>;
}

export const createRingCache = (): RingCache => ({
    scatter: undefined,
    byRing: new Map(),
    met: new Set(),
});

//  Scratch for one sweep, written in place.
const sweptFrom = [{ x: 0, z: 0 }];

/** Fills each of `ring`'s sets with the sites within its radius of any of
 *  `origins`, as `collectSitesNear` does for each. An origin's key a pass
 *  does not meet is forgotten. */
export function collectRing(
    cache: RingCache,
    scatter: NodeScatter,
    origins: readonly RingOrigin[],
    ring: Ring,
) {
    if (cache.scatter !== scatter) {
        cache.scatter = scatter;
        cache.byRing.clear();
    }
    let kept = cache.byRing.get(ring);
    if (!kept) cache.byRing.set(ring, (kept = new Map()));
    let widest = 0;
    for (const { radius, into } of ring.radii) {
        if (into.size > 0) into.clear();
        widest = Math.max(widest, radius);
    }
    const cells = ring.cells === "all" ? scatter.cells : scatter.solidCells;
    const skin = ringSkin - skinMargin;
    cache.met = new Set();
    for (const { x, z, key } of origins) {
        cache.met.add(key);
        let held = kept.get(key);
        const dx = held ? x - held.x : 0;
        const dz = held ? z - held.z : 0;
        if (!held || dx * dx + dz * dz >= skin * skin) {
            sweptFrom[0].x = x;
            sweptFrom[0].z = z;
            //  A new set each sweep: one emptied in place once it is old
            //  takes its new table in the old generation.
            const swept = collectSitesNear(
                scatter,
                sweptFrom,
                widest + ringSkin,
                new Set(),
                cells,
            );
            held ??= { x, z, sites: [] };
            held.x = x;
            held.z = z;
            held.sites.length = 0;
            for (const site of swept) held.sites.push(site);
            kept.set(key, held);
        }
        for (const site of held.sites) {
            //  As `collectSitesNear` measures it, to the last bit.
            const dx = scatter.sites[site].x - x;
            const dz = scatter.sites[site].z - z;
            const squared = dx * dx + dz * dz;
            for (const { radius, into } of ring.radii)
                if (squared <= radius * radius) into.add(site);
        }
    }
    for (const key of kept.keys()) if (!cache.met.has(key)) kept.delete(key);
}
