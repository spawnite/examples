//  Packing for room: when a planting leaves fewer than `freeSpotReserve`
//  of the valley's surveyed spots free, the room packs one absent home in
//  this order, so a newcomer finds ground. Pure reads of plain facts, so a
//  test reads the free spots and the order with no room.

/** Surveyed spots the valley aims to keep free: a target, never a
 *  refusal, since a planting always goes ahead. */
export const freeSpotReserve = 15;

/** Seconds after a lit home's last member leaves the world before it may
 *  pack for room. */
export const litPackGraceSeconds = 30 * 60;

/** Free surveyed spots under which a lit home waits only the dry pack's
 *  graces after its members' exits, so a new player can always plant. */
export const freeSpotFloor = 5;

/** A spot on the ground plane. */
export interface GroundSpot {
    readonly x: number;
    readonly z: number;
}

/** What the posts of a valley hold of its spots. */
export interface SpotHolds<Post> {
    /** The spots no post reaches, in the survey's order. */
    free: GroundSpot[];
    /** The posts that alone reach a spot, so packing one alone frees it. */
    freeing: Set<Post>;
}

/** A reader of the posts that reach a spot within `spacing`, at most
 *  `most` of them. Each post is looked for only in the spot's own cell of
 *  a `spacing` grid and the eight round it. */
function makeHoldersOf<Post extends GroundSpot>(
    posts: readonly Post[],
    spacing: number,
) {
    const cells = new Map<string, Post[]>();
    const cellOf = (metres: number) => Math.floor(metres / spacing);
    for (const post of posts) {
        const key = `${cellOf(post.x)}:${cellOf(post.z)}`;
        const cell = cells.get(key);
        if (cell) cell.push(post);
        else cells.set(key, [post]);
    }
    const reach = spacing * spacing;
    return (spot: GroundSpot, most = Infinity): Post[] => {
        const x = cellOf(spot.x);
        const z = cellOf(spot.z);
        const holders: Post[] = [];
        for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++)
                for (const post of cells.get(`${x + dx}:${z + dz}`) ?? []) {
                    const ax = post.x - spot.x;
                    const az = post.z - spot.z;
                    if (ax * ax + az * az >= reach) continue;
                    holders.push(post);
                    if (holders.length === most) return holders;
                }
        return holders;
    };
}

/** Which of `spots` no post of `posts` reaches within `spacing`, and
 *  which posts alone reach one. */
export function readSpotHolds<Post extends GroundSpot>(
    spots: readonly GroundSpot[],
    posts: readonly Post[],
    spacing: number,
): SpotHolds<Post> {
    const holdersOf = makeHoldersOf(posts, spacing);
    const free: GroundSpot[] = [];
    const freeing = new Set<Post>();
    for (const spot of spots) {
        const holders = holdersOf(spot, 2);
        if (holders.length === 0) free.push(spot);
        else if (holders.length === 1) freeing.add(holders[0]);
    }
    return { free, freeing };
}

/** The sets of posts that each together hold a spot of `spots` no one
 *  of them frees alone, where every one may pack: `rankOf` answers a
 *  post's place in the pack order, or null for one that may not. Sets
 *  come first whose last holder comes earliest in the order, then those
 *  of the fewest holders, then in the survey's order, and each holds its
 *  posts in the order's places. */
export function listSharedReleases<Post extends GroundSpot>(
    spots: readonly GroundSpot[],
    posts: readonly Post[],
    spacing: number,
    rankOf: (post: Post) => number | null,
): Post[][] {
    const holdersOf = makeHoldersOf(posts, spacing);
    const sets: { holders: Post[]; last: number }[] = [];
    for (const spot of spots) {
        const holders = holdersOf(spot);
        if (holders.length < 2) continue;
        const ranked: { post: Post; rank: number }[] = [];
        for (const post of holders) {
            const rank = rankOf(post);
            if (rank === null) break;
            ranked.push({ post, rank });
        }
        if (ranked.length < holders.length) continue;
        ranked.sort((one, other) => one.rank - other.rank);
        sets.push({
            holders: ranked.map(({ post }) => post),
            last: ranked[ranked.length - 1].rank,
        });
    }
    //  A stable sort, so ties keep the survey's order.
    sets.sort(
        (one, other) =>
            one.last - other.last || one.holders.length - other.holders.length,
    );
    return sets.map(({ holders }) => holders);
}

/** The spots of `spots` a stranger could plant on now: no post of
 *  `posts` nearer than `spacing`. */
export function listFreeSpotsOf(
    spots: readonly GroundSpot[],
    posts: readonly GroundSpot[],
    spacing: number,
): GroundSpot[] {
    return readSpotHolds(spots, posts, spacing).free;
}

/** What the order reads of one home that may pack for room. */
export interface PackCandidate<Home> {
    home: Home;
    /** The Unix second its tank ran dry, or null while it burns. */
    dryAtSeconds: number | null;
    /** Its group's level. */
    level: number;
    /** The Unix second its last member left the world. */
    absentSinceSeconds: number;
    /** The Unix second the dry pack's graces after its members' exits
     *  end: 10 min past the last clean exit or 15 min past the last
     *  disconnect, the later. */
    gracesEndAtSeconds: number;
}

/** Whether `home` waits rather than packs for room at `nowSeconds`: a lit
 *  home within `litPackGraceSeconds` of its last member leaving, or, with
 *  the valley under `freeSpotFloor` free, within the dry pack's graces. A
 *  dry home never waits here, and a home's size plays no part. */
export function isRoomPackHeld(
    home: Omit<PackCandidate<unknown>, "home" | "level">,
    nowSeconds: number,
    isUnderFloor: boolean,
): boolean {
    if (home.dryAtSeconds !== null) return false;
    return (
        nowSeconds <
        (isUnderFloor
            ? home.gracesEndAtSeconds
            : home.absentSinceSeconds + litPackGraceSeconds)
    );
}

/** The homes of `candidates` that may pack for room at `nowSeconds`, in
 *  the order they pack: dry homes first, the longest dry first, then lit
 *  homes, the lowest level first, then the longest absent. Ties keep the
 *  candidates' order. `isUnderFloor` as `isRoomPackHeld` reads it. */
export function listPackOrder<Home>(
    candidates: readonly PackCandidate<Home>[],
    nowSeconds: number,
    isUnderFloor = false,
): Home[] {
    const dry: PackCandidate<Home>[] = [];
    const lit: PackCandidate<Home>[] = [];
    for (const candidate of candidates) {
        if (isRoomPackHeld(candidate, nowSeconds, isUnderFloor)) continue;
        (candidate.dryAtSeconds === null ? lit : dry).push(candidate);
    }
    dry.sort((a, b) => a.dryAtSeconds! - b.dryAtSeconds!);
    lit.sort(
        (a, b) =>
            a.level - b.level || a.absentSinceSeconds - b.absentSinceSeconds,
    );
    return [...dry, ...lit].map(({ home }) => home);
}
