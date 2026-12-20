import { arcCosine, cosine, measureLength, sine } from "@spawnite/engine/core";
import type { Band } from "../gathering/bands";
import { Material, materialUnits, NodeKind } from "../gathering/kinds";
import { cacheCommons } from "./cache";
import { isInPineClearing, pineClearing } from "../forest/pineShape";

export { LandmarkSitesTrait, readLandmarkSites } from "./sitesTrait";

//  The site kit's content: each site of the Deep is one row here, its kind,
//  its place, its yard and what it holds, which the plugin, the views, the
//  cut, the map and the compass all read by its kind. The design copies one
//  kit of small sites across the valley: watch forts, burnt camps, sulfur
//  workings, road posts and the heart. Every number is an estimate for the
//  play check.

/** What a site is, which says what its row holds and how every reader
 *  treats it. */
export enum SiteKind {
    /** A guarded yard with a chest, such as the watchpost. */
    WatchFort = "watch-fort",
    /** A guarded camp whose chest stands when its
     *  last guard falls. */
    BurntCamp = "burnt-camp",
    /** A guarded working whose yard holds sulfur veins, with no chest. */
    SulfurWorking = "sulfur-working",
    /** A fixed safe light where a road crosses the line, with a stash
     *  and healing. */
    RoadPost = "road-post",
    /** The strongest guardian's site in band 4, whose chest stands at its
     *  guardian's fall. */
    Heart = "heart",
    /** The PvP zone's guarded cache on its half-hour clock. */
    PvpCache = "pvp-cache",
}

/** A point of a site's yard: metres to the right of the line from its
 *  middle out through its gate, and metres ahead along it. */
export interface YardPoint {
    right: number;
    ahead: number;
}

/** What every site's row holds, whatever its kind. */
interface SiteRow {
    /** Its id, which its record keeps. */
    readonly id: string;
    /** Its name on the map, the compass and the tracker. */
    readonly name: string;
    readonly kind: SiteKind;
    /** Its middle on the map, in metres. */
    readonly middle: { readonly x: number; readonly z: number };
    /** The bearing from its middle out through its gate, radians from +x
     *  toward +z, as the valley's roads are given. */
    readonly gateBearing: number;
    /** Metres from its middle to its yard's edge. */
    readonly yardRadius: number;
    /** Metres round its middle no tree, trunk or gathering site stands
     *  on the gate's side, and how far the cut track runs out from the
     *  middle through the gate, the track's half width. The stand behind
     *  the yard stays. */
    readonly clearing: {
        readonly radius: number;
        readonly track: number;
        readonly trackHalfWidth: number;
    };
}

/** When a guarded site's guards stand again after their clear, every
 *  site's alike: 90 s after no player stands within its wake reach, or 5
 *  minutes after the clear while players stay, so nobody can hold a site
 *  shut (guess). A guardian keeps its own return (`guardianRule.ts`). */
export const guardReturn = { emptySeconds: 90, mostSeconds: 5 * 60 } as const;

/** Metres from a guarded site's middle a player stands within for its
 *  guards to stand, and past which they go once none chases, the sleep
 *  40 m past the wake: the design's 80 m (guess). The Deep counts a site
 *  a player stands within its wake of as one of its band's camps. */
export const guardWakeReach = 80;
export const guardSleepReach = 120;

/** What a guarded site adds: its watch's depth and its elite posts. */
interface GuardedRow extends SiteRow {
    /** The Deep's band its guards field the health of, its middle's own. */
    readonly band: Band.First | Band.Second | Band.Third | Band.Fourth;
    /** Where its caster stands watch, or null where none does. */
    readonly caster: YardPoint | null;
    /** Where its heavy stands watch, or null where none does: a band-3
     *  fort's and the heart's (N4-03). */
    readonly heavy: YardPoint | null;
}

interface PatrolledRow extends GuardedRow {
    /** Its commons walk one loop round the yard, evenly apart. */
    readonly patrol: { radius: number; shades: number; walkSpeed: number };
}

/** A watch fort: a yard with a guardian and a chest. */
export interface WatchFortSite extends PatrolledRow {
    readonly kind: SiteKind.WatchFort;
    readonly band: Band.First | Band.Second | Band.Third;
    /** Where its chest stands. */
    readonly chest: YardPoint;
    /** Where its guardian stands watch (`src/landmarks/guardian.ts`). */
    readonly guardian: YardPoint;
}

/** The heart (N6-03, K-9): the strongest guardian's site, in band 4, its
 *  yard open ground round a giant hollow stump (`content/heart-stump.ts`),
 *  its chest personal (N5-03) in the hollow's mouth and its guardian the
 *  warden at band 4's health with the heart's slam. */
export interface HeartSite extends PatrolledRow {
    readonly kind: SiteKind.Heart;
    readonly band: Band.Fourth;
    /** Where its chest stands. */
    readonly chest: YardPoint;
    /** Where its guardian stands watch (`src/landmarks/guardian.ts`). */
    readonly guardian: YardPoint;
}

/** A site a guardian holds: a watch fort or the heart. */
export type GuardianSite = WatchFortSite | HeartSite;

/** A gathering node a site stands in its yard, beside the map's own. */
export interface SiteNode {
    kind: NodeKind;
    at: YardPoint;
}

/** A burnt camp with a sulfur vein and a chest that stands at its clear. */
export interface BurntCampSite extends PatrolledRow {
    readonly kind: SiteKind.BurntCamp;
    /** Where its outer guard stands watch, a common apart from its loop on
     *  its cut, which a player shoots from its quiet approach without
     *  waking the rest (`findQuietApproach`). */
    readonly outer: Readonly<YardPoint>;
    /** The nodes its yard holds. */
    readonly nodes: readonly SiteNode[];
    /** Where its chest stands from its clear to its guards' return. */
    readonly chest: YardPoint;
}

/** An unguarded road post with a fixed light and a stash. */
export interface RoadPostSite extends SiteRow {
    readonly kind: SiteKind.RoadPost;
    /** Metres its light reaches round its middle, where its lantern stands:
     *  a claim's light to every rule that reads one. */
    readonly lightRadius: number;
    /** Where the player's stash chest stands. */
    readonly stash: YardPoint;
}

interface WorkingVein extends SiteNode {
    kind: NodeKind.SulfurVein;
    /** Base sulfur before rich-node and PvP yield multipliers. */
    yield: number;
}

/** A sulfur working with guards posted between its veins. */
export interface SulfurWorkingSite extends GuardedRow {
    readonly kind: SiteKind.SulfurWorking;
    readonly posts: readonly YardPoint[];
    readonly nodes: readonly WorkingVein[];
}

/** The PvP zone's cache: one shared chest on the half-hour clock,
 *  `./cache.ts`, its pay the cache's row of `./pay.ts`. */
export interface PvpCacheSite extends GuardedRow {
    readonly patrol: {
        radius: number;
        shades: typeof cacheCommons;
        walkSpeed: 0;
    };
    readonly caster: null;
    readonly heavy: YardPoint;
    readonly kind: SiteKind.PvpCache;
    /** The band it stands in. */
    readonly band: Band.First | Band.Second | Band.Third;
    /** Where its chest stands. */
    readonly chest: YardPoint;
}

/** One site of the kit, by its kind. */
export type LandmarkSite =
    | WatchFortSite
    | BurntCampSite
    | RoadPostSite
    | SulfurWorkingSite
    | PvpCacheSite
    | HeartSite;

/** A site whose guards the landmark stands. */
export type PatrolledSite = BurntCampSite | GuardianSite | PvpCacheSite;

export type GuardedSite = PatrolledSite | SulfurWorkingSite;

/** A site whose chest stands from its guards' clear to their return, one
 *  share for each player its fight credited: a camp. */
export type CampChestSite = BurntCampSite;

/** A site whose chest stands for its fight's credited players: a camp's
 *  at its guards' clear, a fort's and the heart's at its guardian's fall. */
export type ClearChestSite = CampChestSite | GuardianSite;

/** Whether each kind of row is guarded, so a new kind names it. */
const guardedKinds: Readonly<Record<LandmarkSite["kind"], boolean>> = {
    [SiteKind.WatchFort]: true,
    [SiteKind.BurntCamp]: true,
    [SiteKind.RoadPost]: false,
    [SiteKind.SulfurWorking]: true,
    [SiteKind.PvpCache]: true,
    [SiteKind.Heart]: true,
};

/** What chest a kind of site stands. */
export enum ChestKind {
    /** None: a post holds a stash, and a working pays its veins. */
    None = "none",
    /** From its guards' clear to their return, one share for each player
     *  its fight credited. */
    Camp = "camp",
    /** From its guardian's fall to its return, one share for each player
     *  its fight credited. */
    Fort = "fort",
    /** One for everyone, taken whole by its first opener. */
    Shared = "shared",
}

/** The chest each kind of row stands, so a new kind names it. What each
 *  pays is `pay.ts`. */
export const chestKinds: Readonly<Record<LandmarkSite["kind"], ChestKind>> = {
    [SiteKind.WatchFort]: ChestKind.Fort,
    [SiteKind.BurntCamp]: ChestKind.Camp,
    [SiteKind.RoadPost]: ChestKind.None,
    [SiteKind.SulfurWorking]: ChestKind.None,
    [SiteKind.PvpCache]: ChestKind.Shared,
    [SiteKind.Heart]: ChestKind.Fort,
};

/** Whether `site` stands a chest at its guards' clear: a camp. */
export function isCampChestSite(site: LandmarkSite): site is CampChestSite {
    return chestKinds[site.kind] === ChestKind.Camp;
}

/** Whether `site` stands a chest for its fight's credited players, at its
 *  guards' clear or its guardian's fall. */
export function isClearChestSite(site: LandmarkSite): site is ClearChestSite {
    const kind = chestKinds[site.kind];
    return kind === ChestKind.Camp || kind === ChestKind.Fort;
}

/** Whether `site` stands the shared cache. */
export function isSharedChestSite(site: LandmarkSite): site is PvpCacheSite {
    return chestKinds[site.kind] === ChestKind.Shared;
}

/** Whether `site` is guarded. */
export function isGuardedSite(site: LandmarkSite): site is GuardedSite {
    return guardedKinds[site.kind];
}

/** Whether a guardian holds `site`: a watch fort or the heart. */
export function isGuardianSite(site: LandmarkSite): site is GuardianSite {
    return site.kind === SiteKind.WatchFort || site.kind === SiteKind.Heart;
}

/** The point `distance` metres from the Pine along the road at
 *  `roadDegrees`, `aside` metres to its right as one walks out along it:
 *  toward the larger bearing. */
export function placeBesideRoad(
    roadDegrees: number,
    distance: number,
    aside = 0,
): { x: number; z: number } {
    const bearing = (roadDegrees * Math.PI) / 180;
    return {
        x: distance * cosine(bearing) - aside * sine(bearing),
        z: distance * sine(bearing) + aside * cosine(bearing),
    };
}

/** The bearing from `from` to `to`, radians from +x toward +z, on the
 *  engine's arc cosine, so the room and every page read one value. */
function readBearing(
    from: { x: number; z: number },
    to: { x: number; z: number },
) {
    const across = to.x - from.x;
    const along = to.z - from.z;
    const angle = arcCosine(across / measureLength(across, along));
    return along < 0 ? -angle : angle;
}

export const fortYardRadius = 18;
export const fortClearingRadius = 28;
export const fortPatrolRadius = 21;
export const fortPatrolLeash = 28;
/** The Heart's open yard: a clear circle 44 m across round its stump, with
 *  room to circle the warden, its 4.93 m body and its 3.5 m slam (est.). */
export const heartYardRadius = 22;
/** Metres the forest stands back from the Heart's middle: its yard, the
 *  watch's loop and its posts. Band 4 is 90 m deep with the border at its
 *  edge, so the Heart's inward reach and its clearing share those 90 m. */
export const heartClearingRadius = 30;
/** Metres out the Heart's commons walk their loop, round the yard's rim. */
export const heartPatrolRadius = 24;
export const cachePatrolLeash = 23;
/** Metres a thrower in the gate's lane can notice, within its depth. */
export const fortCasterNoticeReach = 25;

export const fortTower: YardPoint = { right: 5.5, ahead: -12 };
export const fortHut: YardPoint = { right: 10.7, ahead: -9 };
export const fortFire: YardPoint = { right: 7, ahead: -3.5 };
const fortChest: YardPoint = { right: 10.55, ahead: -7.4 };
const fortGuardian: YardPoint = { right: 0, ahead: -2 };
const fortCaster: YardPoint = { right: 0, ahead: 24 };
const fortHeavy: YardPoint = { right: 23.5, ahead: 0 };

/** Where the south-east road ends, 40 m past the line. */
const southEastRoadEnd = placeBesideRoad(45, 640);

/** Where the watchpost stands: 200 m past the line, in band 2 with its
 *  patrol's whole reach, 21 m of loop and 28 m of leash, and 6 degrees
 *  south of the south-east road's axis, on the low ground below the ridge
 *  the axis climbs (4 m of rise across 44 m; about 17 m at its former 46
 *  degrees, read from the valley's heights on 2026-11-22). */
const watchpostMiddle = placeBesideRoad(51, 800);

/** The watchpost: a derelict fire-lookout tower past the south-east
 *  road's end, its gate facing the road's end and its cut running there,
 *  9 m past it. From the road the tower shows whole but for its foot to
 *  7.5 m before the road's end. Over those 7.5 m the road cut's bank rises
 *  over its legs, and it hides the whole tower from the road's last 2.5 m
 *  and the cut's first 4 m. */
export const watchpost: WatchFortSite = {
    id: "watchpost",
    name: "The watchpost",
    kind: SiteKind.WatchFort,
    middle: watchpostMiddle,
    //  Band 2, by its number, so this module imports no band at load.
    band: 2,
    gateBearing: readBearing(watchpostMiddle, southEastRoadEnd),
    yardRadius: fortYardRadius,
    clearing: {
        radius: fortClearingRadius,
        track:
            measureLength(
                southEastRoadEnd.x - watchpostMiddle.x,
                southEastRoadEnd.z - watchpostMiddle.z,
            ) + 9,
        trackHalfWidth: 8,
    },
    chest: fortChest,
    guardian: fortGuardian,
    patrol: { radius: fortPatrolRadius, shades: 3, walkSpeed: 1.4 },
    caster: fortCaster,
    heavy: null,
};

/** A road post's light, 12 m: it reaches over its road. */
export const roadPostLightRadius = 12;

/** Metres a road post stands from its road's axis, on its camp's side:
 *  clear of the road's cut, on ground flat to a metre or two (read from
 *  the valley's heights on 2026-11-12). */
const postAside = 10;

/** One road post, `side` the side of its road its camp lies on. */
function definePost(
    id: string,
    name: string,
    roadDegrees: number,
    side: 1 | -1,
): RoadPostSite {
    const middle = placeBesideRoad(roadDegrees, 600, side * postAside);
    return {
        id,
        name,
        kind: SiteKind.RoadPost,
        middle,
        //  Its gate faces its road, so its cut opens on it.
        gateBearing: (roadDegrees * Math.PI) / 180 - (side * Math.PI) / 2,
        yardRadius: 4,
        clearing: { radius: 9, track: postAside + 4, trackHalfWidth: 4 },
        lightRadius: roadPostLightRadius,
        stash: { right: 1.6, ahead: 1.2 },
    };
}

/** The four road posts, one where each of the valley's roads crosses the
 *  line, 600 m from the Pine. */
export const roadPosts: readonly RoadPostSite[] = [
    definePost("post-south-east", "The south-east post", 45, 1),
    definePost("post-south-west", "The south-west post", 135, -1),
    definePost("post-north-west", "The north-west post", 225, 1),
    definePost("post-north-east", "The north-east post", 315, -1),
];

/** What a band-1 camp holds. */
const campNodes: readonly SiteNode[] = [
    { kind: NodeKind.SulfurVein, at: { right: 0.5, ahead: -5 } },
];

export const campYardRadius = 18;
export const workingYardRadius = 17.5;
export const campPatrolRadius = 9.5;

/** A separate common stands 22 m down the cut from the camp's center. */
export const campOuter: Readonly<YardPoint> = Object.freeze({
    right: 0,
    ahead: 22,
});

/** The outer guard is 15 m from this point, and the loop at least 27.5 m. */
export const quietApproachAhead = 37;

/** The chest stands beside the fire, inside the guard loop. */
const campChest: YardPoint = { right: 2.8, ahead: 1.7 };

/** The shared name on camp cards and in directions. */
export const campName = "Burnt camp";

/** One band-1 burnt camp at `degrees` and `distance` from the Pine, its
 *  gate and its cut toward `post`. */
function defineCamp(
    id: string,
    { degrees, distance }: { degrees: number; distance: number },
    post: RoadPostSite,
): BurntCampSite {
    const middle = placeBesideRoad(degrees, distance);
    return {
        id,
        name: campName,
        kind: SiteKind.BurntCamp,
        middle,
        band: 1,
        //  Toward its post, so its cut runs to the post and its fire reads
        //  from the post's light.
        gateBearing: readBearing(middle, post.middle),
        yardRadius: campYardRadius,
        clearing: {
            radius: campYardRadius + 3,
            track:
                measureLength(
                    post.middle.x - middle.x,
                    post.middle.z - middle.z,
                ) - post.clearing.radius,
            trackHalfWidth: 3,
        },
        //  Band 1's two commons: one on the loop, one at the outer post.
        patrol: { radius: campPatrolRadius, shades: 1, walkSpeed: 1.2 },
        caster: null,
        heavy: null,
        outer: campOuter,
        nodes: campNodes,
        chest: campChest,
    };
}

/** Band 1's four burnt camps, one past each road post, on ground flat to
 *  a couple of metres (read from the valley's heights on 2026-11-12). The
 *  first, past the south-east post, is 55 m past the line on a road
 *  nearest the spawn, the one with no PvP zone beside it. The south-west
 *  and north-west camps both stand beyond the PvP setback. */
export const burntCamps: readonly BurntCampSite[] = [
    defineCamp("camp-south-east", { degrees: 49, distance: 655 }, roadPosts[0]),
    defineCamp(
        "camp-south-west",
        { degrees: 131, distance: 684.75 },
        roadPosts[1],
    ),
    defineCamp(
        "camp-north-west",
        { degrees: 229, distance: 690 },
        roadPosts[2],
    ),
    defineCamp(
        "camp-north-east",
        { degrees: 313, distance: 675 },
        roadPosts[3],
    ),
];

/** The band-1 fort (N6-03): the watchpost's kit outside the PvP zone,
 *  with its gate toward the south-east post. */
export const bandOneFort: WatchFortSite = (() => {
    const middle = placeBesideRoad(62, 694);
    return {
        id: "fort-band-1",
        name: "The lookout",
        kind: SiteKind.WatchFort,
        middle,
        band: 1,
        gateBearing: readBearing(middle, roadPosts[0].middle),
        yardRadius: fortYardRadius,
        clearing: { radius: fortClearingRadius, track: 40, trackHalfWidth: 8 },
        chest: fortChest,
        guardian: fortGuardian,
        patrol: { radius: fortPatrolRadius, shades: 2, walkSpeed: 1.4 },
        caster: null,
        heavy: null,
    };
})();
/** Commons a burnt camp's patrol fields by band, and a working's beside
 *  its thrower (N6-04): ring 4's the heart's four. */
export const campCommons = { 1: 2, 2: 3, 3: 4, 4: 4 } as const;

/** A site's middle `distance` metres from the Pine at `degrees`, and its
 *  gate facing the Pine, so its cut opens toward the line it was reached
 *  from. */
function placeFacingPine(degrees: number, distance: number) {
    const middle = placeBesideRoad(degrees, distance);
    return { middle, gateBearing: readBearing(middle, { x: 0, z: 0 }) };
}

/** One burnt camp facing the Pine, holding a band-1 camp's nodes
 *  (N6-01). */
function defineDeepCamp(
    id: string,
    place: { degrees: number; distance: number },
    band: Band.First | Band.Second | Band.Third | Band.Fourth,
): BurntCampSite {
    return {
        id,
        name: campName,
        kind: SiteKind.BurntCamp,
        ...placeFacingPine(place.degrees, place.distance),
        band,
        yardRadius: campYardRadius,
        clearing: { radius: campYardRadius + 3, track: 70, trackHalfWidth: 5 },
        // One of the depth's commons stands at the outer post.
        patrol: {
            radius: campPatrolRadius,
            shades: campCommons[band] - 1,
            walkSpeed: 1.2,
        },
        outer: campOuter,
        caster: null,
        heavy: null,
        nodes: campNodes,
        chest: campChest,
    };
}

/** The burnt camps facing the Pine: band 2's first three and band 3's
 *  first one, on ground flat to about 3 m across 32 m, read from the
 *  valley's heights on 2026-11-13, then the rest of each ring's camps from
 *  the site sheet (`scripts/sites/`, read on 2026-11-23): 12 more in ring
 *  1, 9 in ring 2, 9 in ring 3 and 8 in ring 4. None lie within 150 m of a
 *  road post. */
export const deepBurntCamps: readonly BurntCampSite[] = [
    defineDeepCamp("camp-east", { degrees: 25, distance: 790 }, 2),
    defineDeepCamp("camp-south", { degrees: 70, distance: 790 }, 2),
    defineDeepCamp("camp-north", { degrees: 290, distance: 790 }, 2),
    defineDeepCamp("camp-far-north-east", { degrees: 340, distance: 940 }, 3),
    //  Ring 1.
    defineDeepCamp("camp-1-1", { degrees: 246, distance: 690 }, 1),
    defineDeepCamp("camp-1-2", { degrees: 185, distance: 690 }, 1),
    defineDeepCamp("camp-1-3", { degrees: 166, distance: 690 }, 1),
    defineDeepCamp("camp-1-4", { degrees: 213, distance: 702.5 }, 1),
    defineDeepCamp("camp-1-5", { degrees: 98, distance: 702.5 }, 1),
    defineDeepCamp("camp-1-6", { degrees: 17, distance: 670 }, 1),
    defineDeepCamp("camp-1-7", { degrees: 117, distance: 657.5 }, 1),
    defineDeepCamp("camp-1-8", { degrees: 299, distance: 645 }, 1),
    defineDeepCamp("camp-1-9", { degrees: 348, distance: 692.5 }, 1),
    defineDeepCamp("camp-1-10", { degrees: 107, distance: 675 }, 1),
    defineDeepCamp("camp-1-11", { degrees: 289, distance: 675 }, 1),
    defineDeepCamp("camp-1-12", { degrees: 258, distance: 680 }, 1),
    //  Ring 2.
    defineDeepCamp("camp-2-1", { degrees: 160, distance: 845 }, 2),
    defineDeepCamp("camp-2-2", { degrees: 221, distance: 850 }, 2),
    defineDeepCamp("camp-2-3", { degrees: 201, distance: 810 }, 2),
    defineDeepCamp("camp-2-4", { degrees: 152, distance: 822.5 }, 2),
    defineDeepCamp("camp-2-5", { degrees: 306, distance: 847.5 }, 2),
    defineDeepCamp("camp-2-6", { degrees: 125, distance: 827.5 }, 2),
    defineDeepCamp("camp-2-7", { degrees: 270, distance: 825 }, 2),
    defineDeepCamp("camp-2-8", { degrees: 101, distance: 825 }, 2),
    defineDeepCamp("camp-2-9", { degrees: 280, distance: 825 }, 2),
    //  Ring 3.
    defineDeepCamp("camp-3-1", { degrees: 249, distance: 975 }, 3),
    defineDeepCamp("camp-3-2", { degrees: 178, distance: 1000 }, 3),
    defineDeepCamp("camp-3-3", { degrees: 191, distance: 992.5 }, 3),
    defineDeepCamp("camp-3-4", { degrees: 352, distance: 990 }, 3),
    defineDeepCamp("camp-3-5", { degrees: 46, distance: 997.5 }, 3),
    defineDeepCamp("camp-3-6", { degrees: 113, distance: 1000 }, 3),
    defineDeepCamp("camp-3-7", { degrees: 96, distance: 1002.5 }, 3),
    defineDeepCamp("camp-3-8", { degrees: 292, distance: 1010 }, 3),
    defineDeepCamp("camp-3-9", { degrees: 127, distance: 997.5 }, 3),
    //  Ring 4.
    defineDeepCamp("camp-4-1", { degrees: 228, distance: 1102.5 }, 4),
    defineDeepCamp("camp-4-2", { degrees: 139, distance: 1107.5 }, 4),
    defineDeepCamp("camp-4-3", { degrees: 202, distance: 1107.5 }, 4),
    defineDeepCamp("camp-4-4", { degrees: 67, distance: 1105 }, 4),
    defineDeepCamp("camp-4-5", { degrees: 55, distance: 1115 }, 4),
    defineDeepCamp("camp-4-6", { degrees: 306, distance: 1117.5 }, 4),
    defineDeepCamp("camp-4-7", { degrees: 121.1, distance: 1105 }, 4),
    defineDeepCamp("camp-4-8", { degrees: 131, distance: 1117.5 }, 4),
];

/** Sulfur's unit, which each working's vein yield is in. */
const sulfurUnit = materialUnits[Material.Sulfur];

/** Plain output from each working, a vein's yield in sulfur's unit. Rich
 *  veins and PvP multiply it. */
export const workingSulfur = {
    1: { veins: 6, each: 3 * sulfurUnit },
    2: { veins: 6, each: 4 * sulfurUnit },
    3: { veins: 8, each: 5 * sulfurUnit },
    4: { veins: 8, each: 6 * sulfurUnit },
} as const;

const workingVeinPoints: readonly YardPoint[] = [
    { right: -7, ahead: 8 },
    { right: 6, ahead: 8 },
    { right: -10, ahead: 0 },
    { right: 10, ahead: 0 },
    { right: -6, ahead: -9 },
    { right: 6, ahead: -9 },
    { right: 0, ahead: 12 },
    { right: 0, ahead: -12 },
];

const workingPosts: readonly YardPoint[] = [
    { right: -3, ahead: 7 },
    { right: 4, ahead: 3 },
    { right: -7, ahead: -4 },
    { right: 6, ahead: -5 },
    { right: 1, ahead: -9 },
    { right: -5, ahead: 1 },
];

const workingCommons = { 1: 4, 2: 5, 3: 6, 4: 6 } as const;

function defineWorking(
    id: string,
    name: string,
    place: { degrees: number; distance: number },
    band: Band.First | Band.Second | Band.Third | Band.Fourth,
): SulfurWorkingSite {
    const sulfur = workingSulfur[band];
    return {
        id,
        name,
        kind: SiteKind.SulfurWorking,
        ...placeFacingPine(place.degrees, place.distance),
        band,
        yardRadius: workingYardRadius,
        clearing: {
            radius: workingYardRadius + 3,
            track: 70,
            trackHalfWidth: 5,
        },
        posts: workingPosts.slice(0, workingCommons[band]),
        caster: band >= 2 ? { right: 2.5, ahead: 10 } : null,
        heavy: null,
        nodes: workingVeinPoints.slice(0, sulfur.veins).map((at) => ({
            kind: NodeKind.SulfurVein,
            at,
            yield: sulfur.each,
        })),
    };
}

/** The sixteen sulfur workings, 4, 5, 4 and 3 by ring, 5 of them in the
 *  PvP zone (N6-02). The first five stood before the site sheet: the
 *  north-west one outside the zone's north edge, at 790 m, where
 *  the ground rises 4.5 m across 32 m (read 2026-11-22). The rest are the
 *  sheet's (`scripts/sites/`). */
export const sulfurWorkings: readonly SulfurWorkingSite[] = [
    defineWorking(
        "working-south",
        "Near south working",
        { degrees: 80, distance: 665 },
        1,
    ),
    defineWorking(
        "working-south-west",
        "Inner south working",
        { degrees: 110, distance: 790 },
        2,
    ),
    defineWorking(
        "working-north-west",
        "Inner north working",
        { degrees: 259, distance: 790 },
        2,
    ),
    defineWorking(
        "working-far-south-east",
        "Far south-east working",
        { degrees: 60, distance: 940 },
        3,
    ),
    defineWorking(
        "working-zone",
        "Far north-west working",
        { degrees: 210, distance: 940 },
        3,
    ),
    //  Ring 1.
    defineWorking(
        "working-1-1",
        "Near south-west working",
        { degrees: 155, distance: 675 },
        1,
    ),
    defineWorking(
        "working-1-2",
        "Near north-east working",
        { degrees: 334, distance: 702.5 },
        1,
    ),
    defineWorking(
        "working-1-3",
        "Near east working",
        { degrees: 7, distance: 690 },
        1,
    ),
    //  Ring 2.
    defineWorking(
        "working-2-1",
        "Inner south-west working",
        { degrees: 143, distance: 827.5 },
        2,
    ),
    defineWorking(
        "working-2-2",
        "Inner north-west working",
        { degrees: 238, distance: 842.5 },
        2,
    ),
    defineWorking(
        "working-2-3",
        "Inner north-east working",
        { degrees: 324, distance: 837.5 },
        2,
    ),
    //  Ring 3.
    defineWorking(
        "working-3-1",
        "Far east working",
        { degrees: 19, distance: 977.5 },
        3,
    ),
    defineWorking(
        "working-3-2",
        "Far north working",
        { degrees: 262, distance: 992.5 },
        3,
    ),
    //  Ring 4.
    defineWorking(
        "working-4-1",
        "Deep south-west working",
        { degrees: 150, distance: 1105 },
        4,
    ),
    defineWorking(
        "working-4-2",
        "Deep north-east working",
        { degrees: 330, distance: 1105 },
        4,
    ),
    defineWorking(
        "working-4-3",
        "Deep south-east working",
        { degrees: 34, distance: 1117.5 },
        4,
    ),
];

/** The PvP zone's cache, in band 2 inside the zone, on level
 *  ground clear of the zone's band-2 fort's ground at 185 to 205 degrees. */
export const pvpCache: PvpCacheSite = {
    id: "pvp-cache",
    name: "The PvP zone's cache",
    kind: SiteKind.PvpCache,
    ...placeFacingPine(175, 780),
    band: 2,
    yardRadius: 10,
    clearing: { radius: 13, track: 0, trackHalfWidth: 0 },
    patrol: { radius: 6.5, shades: cacheCommons, walkSpeed: 0 },
    caster: null,
    heavy: { right: 0, ahead: -10.5 },
    chest: { right: 0, ahead: 0 },
};

/** One watch fort past the first two, the watchpost's kit and yard at
 *  `degrees` and `distance` from the Pine, its gate and its cut toward
 *  the Pine, its chest paying alone (N6-03). */
function defineFort(
    id: string,
    name: string,
    { degrees, distance }: { degrees: number; distance: number },
    band: Band.First | Band.Second | Band.Third,
): WatchFortSite {
    return {
        id,
        name,
        kind: SiteKind.WatchFort,
        ...placeFacingPine(degrees, distance),
        band,
        yardRadius: fortYardRadius,
        clearing: { radius: fortClearingRadius, track: 40, trackHalfWidth: 8 },
        chest: fortChest,
        guardian: fortGuardian,
        //  N4-03: band 1's two commons, as the lookout's; band 2's three
        //  and a thrower; band 3's three, a thrower and a heavy.
        patrol: {
            radius: fortPatrolRadius,
            shades: band === 1 ? 2 : 3,
            walkSpeed: 1.4,
        },
        caster: band === 1 ? null : fortCaster,
        heavy: band === 3 ? fortHeavy : null,
    };
}

/** The watch forts past the watchpost and the lookout (N6-03): the PvP
 *  zone's band-2 fort and band 3's first two, on ground rising 1.0 m,
 *  6.1 m and 4.7 m across 44 m (read 2026-11-22), then the site sheet's
 *  two more in ring 1, two in ring 2 and one in ring 3 (`scripts/sites/`),
 *  so rings 1 to 3 hold 3, 4 and 3 forts, every one but the zone's outside
 *  it. */
export const laterForts: readonly WatchFortSite[] = [
    defineFort("fort-zone", "Zone fort", { degrees: 188, distance: 800 }, 2),
    defineFort(
        "fort-east",
        "Far east fort",
        { degrees: 6, distance: 981.5 },
        3,
    ),
    defineFort(
        "fort-north",
        "Far north fort",
        { degrees: 280, distance: 950 },
        3,
    ),
    //  Ring 1.
    defineFort(
        "fort-1-1",
        "Near east fort",
        { degrees: 359, distance: 653 },
        1,
    ),
    defineFort(
        "fort-1-2",
        "Near north fort",
        { degrees: 274, distance: 676.5 },
        1,
    ),
    //  Ring 2.
    defineFort(
        "fort-2-1",
        "South-east fort",
        { degrees: 38, distance: 830.5 },
        2,
    ),
    defineFort(
        "fort-2-2",
        "Inner south fort",
        { degrees: 87, distance: 830.5 },
        2,
    ),
    //  Ring 3.
    defineFort(
        "fort-3-1",
        "Far south fort",
        { degrees: 77, distance: 975.5 },
        3,
    ),
];

/** The heart (N6-03, K-9): band 4 toward the north-east corner, between
 *  band 3's two forts, the farthest guardian, its gate toward the Pine. Its
 *  open yard failed the forts' ground rule at 315 degrees and 1,100 m, a
 *  rise of 6.2 m across 52 m, so the site sheet moved it here, 4.7 m.
 *  Inside the map's drawn disc, so its mark and its signal's ring show
 *  there. */
export const heart: HeartSite = {
    id: "heart",
    name: "The heart",
    kind: SiteKind.Heart,
    ...placeFacingPine(317, 1106.6),
    band: 4,
    yardRadius: heartYardRadius,
    clearing: { radius: heartClearingRadius, track: 40, trackHalfWidth: 8 },
    //  On the hollow's lip before its coals, the stump 8 m back from the
    //  middle.
    chest: { right: 0, ahead: -3.6 },
    //  Before the hollow and to its side, so the hollow shows past it from
    //  the gate: the warden's 2.47 m body clears the stump's 5.46 m foot
    //  from its post and from any point 4 m round it.
    guardian: { right: 9, ahead: 0.5 },
    //  N4-03: the heart's four commons walk the yard's rim; its thrower
    //  and its heavy post outside the open half, as a fort's stand outside
    //  its wall.
    patrol: { radius: heartPatrolRadius, shades: 4, walkSpeed: 1.4 },
    caster: { right: -9, ahead: 25 },
    heavy: { right: 9, ahead: 25 },
};

/** The game's sites. Each row, its middle and its clearing are frozen,
 *  since the cut's grid keeps them from its first read and a type alone
 *  does not stop a write through a writable alias. */
export const landmarkSites: readonly LandmarkSite[] = Object.freeze(
    [
        watchpost,
        ...roadPosts,
        ...burntCamps,
        bandOneFort,
        ...deepBurntCamps,
        ...sulfurWorkings,
        pvpCache,
        ...laterForts,
        heart,
    ].map((site) => {
        Object.freeze(site.middle);
        Object.freeze(site.clearing);
        return Object.freeze(site);
    }),
);

/** Whether `site` stands on a square map `half` metres from its middle to
 *  each side: the valley's rows stand off a smaller map, such as the forest
 *  edge's, where nothing of them is drawn or marked. */
export function isSiteOnMap(
    site: { middle: { x: number; z: number } },
    half: number,
): boolean {
    return Math.abs(site.middle.x) < half && Math.abs(site.middle.z) < half;
}

/** Whether the compass marks `site`: every kind but a camp,
 *  which a player finds by its fire and its guards (camps
 *  are many and off the map). */
export function isSiteMarked(site: LandmarkSite): boolean {
    return site.kind !== SiteKind.BurntCamp;
}

/** The sites of `kind` among `sites`. */
export function listSitesOfKind<Kind extends LandmarkSite["kind"]>(
    sites: readonly LandmarkSite[],
    kind: Kind,
): Extract<LandmarkSite, { kind: Kind }>[] {
    return sites.filter(
        (site): site is Extract<LandmarkSite, { kind: Kind }> =>
            site.kind === kind,
    );
}

/** What a camp's view reads of a yard: its id, its middle and its gate. */
export type CampYard = Pick<BurntCampSite, "id" | "middle" | "gateBearing">;

/** The burnt camp yards the camp view lays. */
export function listCampYards(sites: readonly LandmarkSite[]): CampYard[] {
    return listSitesOfKind(sites, SiteKind.BurntCamp);
}

/** A claim's light as every rule reads it: its middle and its radius, a
 *  lantern's or a road post's. Here, since `src/pvp/light.ts`, which
 *  lists them, imports this module. */
export interface ClaimLight {
    x: number;
    z: number;
    radius: number;
}

//  Each list's posts and their lights, made once, since a world's sites
//  never change.
const posts = new WeakMap<
    readonly LandmarkSite[],
    { sites: RoadPostSite[]; lights: ClaimLight[] }
>();

/** The road posts among `sites` and their lights, made once a list. */
function readPosts(sites: readonly LandmarkSite[]) {
    let held = posts.get(sites);
    if (!held) {
        const listed = listSitesOfKind(sites, SiteKind.RoadPost);
        held = {
            sites: listed,
            lights: listed.map((post) => ({
                x: post.middle.x,
                z: post.middle.z,
                radius: post.lightRadius,
            })),
        };
        posts.set(sites, held);
    }
    return held;
}

/** The light of every road post among `sites`, which burns at every hour. */
export function readPostLights(
    sites: readonly LandmarkSite[],
): readonly ClaimLight[] {
    return readPosts(sites).lights;
}

/** The road post among `sites` within `reach` metres of `x`, `z`, its
 *  light's radius where left out, or null. */
export function findPostAround(
    sites: readonly LandmarkSite[],
    x: number,
    z: number,
    reach?: number,
): RoadPostSite | null {
    for (const post of readPosts(sites).sites)
        if (
            measureLength(x - post.middle.x, z - post.middle.z) <=
            (reach ?? post.lightRadius)
        )
            return post;
    return null;
}

/** The map point of `point` in `site`'s yard. */
export function placeInYard(
    site: Pick<SiteRow, "middle" | "gateBearing">,
    point: YardPoint,
): { x: number; z: number } {
    const aheadX = cosine(site.gateBearing);
    const aheadZ = sine(site.gateBearing);
    //  Right of a walker facing ahead, on a map whose +z is south.
    const rightX = -aheadZ;
    const rightZ = aheadX;
    return {
        x: site.middle.x + aheadX * point.ahead + rightX * point.right,
        z: site.middle.z + aheadZ * point.ahead + rightZ * point.right,
    };
}

/** Whether the point at `x`, `z` lies inside the clearing of one of
 *  `sites`' guarded sites, where the site's own guards stand and no
 *  cell's creature does. */
export function isInLandmarkClearing(
    x: number,
    z: number,
    sites: readonly LandmarkSite[] = landmarkSites,
): boolean {
    for (const site of sites) {
        if (!isGuardedSite(site)) continue;
        const dx = x - site.middle.x;
        const dz = z - site.middle.z;
        if (dx * dx + dz * dz < site.clearing.radius * site.clearing.radius)
            return true;
    }
    return false;
}

/** Whether the square cell `half` metres each way round `x`, `z` is one
 *  whose creatures a guarded site's own guards stand in place of: its
 *  middle inside the site's clearing, or the site's middle inside it. */
export function isGuardedCell(
    sites: readonly LandmarkSite[],
    x: number,
    z: number,
    half: number,
): boolean {
    for (const site of sites) {
        if (!isGuardedSite(site)) continue;
        const dx = x - site.middle.x;
        const dz = z - site.middle.z;
        if (dx * dx + dz * dz < site.clearing.radius * site.clearing.radius)
            return true;
        if (Math.abs(dx) <= half && Math.abs(dz) <= half) return true;
    }
    return false;
}

/** A camp's quiet approach and how far it stands from every guard but the
 *  outer one: the nearest point of its patrol's loop, and the nearest post
 *  of a thrower, a heavy or a guardian, Infinity where none stands. */
export interface QuietApproach {
    at: { x: number; z: number };
    /** Metres to the outer guard's post, the shot's length. */
    shot: number;
    commons: number;
    elites: number;
}

/** `camp`'s quiet approach, `quietApproachAhead` out on its cut, and every
 *  other guard's nearest point measured from it. */
export function findQuietApproach(camp: BurntCampSite): QuietApproach {
    const at = placeInYard(camp, { right: 0, ahead: quietApproachAhead });
    const outer = placeInYard(camp, camp.outer);
    const fromMiddle = measureLength(
        at.x - camp.middle.x,
        at.z - camp.middle.z,
    );
    const elites = [camp.caster, camp.heavy]
        .filter((post): post is YardPoint => post !== null)
        .map((post) => {
            const point = placeInYard(camp, post);
            return measureLength(at.x - point.x, at.z - point.z);
        });
    return {
        at,
        shot: measureLength(at.x - outer.x, at.z - outer.z),
        commons:
            camp.patrol.shades > 0 ? fromMiddle - camp.patrol.radius : Infinity,
        elites: Math.min(Infinity, ...elites),
    };
}

/** A site as the cut reads it, its gate's bearing turned once. */
interface CutSite {
    site: LandmarkSite;
    gateCosine: number;
    gateSine: number;
}

/** Metres a side of a square of the cut's grid. */
const cutSquareSize = 64;
/** Metres each site's reach is widened by in the grid, so a point the
 *  square root rounds onto the reach's edge is still read. */
const cutMargin = 1;

/** The sites whose reach meets each square of a grid over every site's
 *  reach, each square's sites in `landmarkSites`' order. */
interface CutGrid {
    fromColumn: number;
    fromRow: number;
    columns: number;
    rows: number;
    squares: CutSite[][];
    sites: CutSite[];
}

//  The cut's grid, made at its first read, since a site's place, reach and
//  gate are read-only.
//  It only narrows which sites a read tests, so each answer is the test of
//  every site: the planting reads the cut for each of its points.
let cutGrid: CutGrid | undefined;

/** The grid of `landmarkSites` by their reach. */
function createCutGrid(): CutGrid {
    const reaches = landmarkSites.map((site) => {
        const reach = site.clearing.radius + site.clearing.track + cutMargin;
        return {
            site: {
                site,
                gateCosine: cosine(site.gateBearing),
                gateSine: sine(site.gateBearing),
            },
            fromColumn: Math.floor((site.middle.x - reach) / cutSquareSize),
            toColumn: Math.floor((site.middle.x + reach) / cutSquareSize),
            fromRow: Math.floor((site.middle.z - reach) / cutSquareSize),
            toRow: Math.floor((site.middle.z + reach) / cutSquareSize),
        };
    });
    const fromColumn = Math.min(...reaches.map((each) => each.fromColumn));
    const fromRow = Math.min(...reaches.map((each) => each.fromRow));
    const columns =
        Math.max(...reaches.map((each) => each.toColumn)) - fromColumn + 1;
    const rows = Math.max(...reaches.map((each) => each.toRow)) - fromRow + 1;
    const squares = Array.from({ length: columns * rows }, (): CutSite[] => []);
    for (const each of reaches)
        for (let column = each.fromColumn; column <= each.toColumn; column++)
            for (let row = each.fromRow; row <= each.toRow; row++)
                squares[(column - fromColumn) * rows + row - fromRow].push(
                    each.site,
                );
    return {
        fromColumn,
        fromRow,
        columns,
        rows,
        squares,
        sites: reaches.map(({ site }) => site),
    };
}

/** The sites whose reach may hold the point at `x`, `z`: none past the
 *  grid. */
function readCutSites(x: number, z: number): readonly CutSite[] {
    const grid = (cutGrid ??= createCutGrid());
    const column = Math.floor(x / cutSquareSize) - grid.fromColumn;
    const row = Math.floor(z / cutSquareSize) - grid.fromRow;
    //  Also false for a point that is not a number.
    if (!(column >= 0 && column < grid.columns && row >= 0 && row < grid.rows))
        return [];
    return grid.squares[column * grid.rows + row];
}

interface LandmarkCutOptions {
    /** Extra clearance for a solid that extends around the point. */
    clearance?: number;
}

/** Whether the point at `x`, `z` lies in a site's cut, where no tree,
 *  trunk, log, rock or gathering site of the map's stands: its yard and a
 *  ring past it, the clearing's half on its gate's side, and the track out
 *  from its middle through its gate. The stand behind the yard stays, the
 *  cover a player sneaks up through. A site's own nodes stand in it. The
 *  Pine's clearing, the world's own landmark's, is a cut too. */
export function isInLandmarkCut(
    x: number,
    z: number,
    { clearance = 0 }: LandmarkCutOptions = {},
): boolean {
    if (isInPineClearing(x, z)) return true;
    if (
        clearance > 0 &&
        measureLength(x - pineClearing.x, z - pineClearing.z) <
            pineClearing.clear + clearance
    )
        return true;
    // The grid's margin covers the usual point and footprint checks.
    const candidates =
        clearance <= cutMargin
            ? readCutSites(x, z)
            : (cutGrid ??= createCutGrid()).sites;
    for (const { site, gateCosine, gateSine } of candidates) {
        const dx = x - site.middle.x;
        const dz = z - site.middle.z;
        const away = measureLength(dx, dz);
        if (away > site.clearing.radius + site.clearing.track + clearance)
            continue;
        const ring =
            site.kind === SiteKind.WatchFort
                ? site.patrol.radius + 1.5
                : site.yardRadius + 3;
        if (away < ring + clearance) return true;
        const ahead = dx * gateCosine + dz * gateSine;
        const right = -dx * gateSine + dz * gateCosine;
        if (ahead > -clearance && away < site.clearing.radius + clearance)
            return true;
        if (
            ahead >= -clearance &&
            ahead <= site.clearing.track + clearance &&
            Math.abs(right) < site.clearing.trackHalfWidth + clearance
        )
            return true;
    }
    return false;
}
