import { SiteKind, type LandmarkSite } from "./sites";

//  Each site's glyph by its kind, which the tracker, the compass, the map
//  and the world mark draw alike. Its own module, since the map's layers
//  and the place looks both read it and one imports the other.

/** A lookout tower on its trestle, the watchpost, as a path in a 24 px
 *  box: its cab's roof, the cab, and the trestle's splayed legs. */
export const watchpostPath =
    "M 12 2.5 L 18.5 7 L 5.5 7 Z M 7.5 8 L 16.5 8 L 16.5 12 L 7.5 12 Z M 8.6 13 L 10.4 13 L 8.8 21.5 L 6.6 21.5 Z M 13.6 13 L 15.4 13 L 17.4 21.5 L 15.2 21.5 Z M 9.6 16.5 L 14.4 16.5 L 14.6 18 L 9.4 18 Z";

/** A burnt camp's fallen tent, its door open, as a path in a 24 px box. */
export const burntCampPath =
    "M 2.5 20.5 L 10.8 5 L 13.2 5 L 21.5 20.5 L 15.2 20.5 L 12 13.8 L 8.8 20.5 Z";

/** A road post's lantern on its arm, as a path in a 24 px box: the post,
 *  the arm and the lamp hung from it. */
export const roadPostPath =
    "M 9 3 L 11.4 3 L 11.4 21.5 L 9 21.5 Z M 11.4 5 L 16.6 5 L 16.6 6.6 L 11.4 6.6 Z M 14.2 7.4 L 18.8 7.4 L 19.6 13.6 L 13.4 13.6 Z M 7 20.5 L 13.4 20.5 L 13.4 22 L 7 22 Z";

/** A sulfur working's pick, as a path in a 24 px box: its curved head
 *  and its haft. */
export const sulfurWorkingPath =
    "M 3.5 8 Q 12 2 20.5 8 L 19.4 9.6 Q 12 4.8 4.6 9.6 Z M 10.9 6.2 L 13.1 6.2 L 13.1 21.5 L 10.9 21.5 Z";

/** The PvP zone's cache, a chest, as a path in a 24 px box: its domed lid
 *  and its body. */
export const pvpCachePath =
    "M 4 9.6 L 20 9.6 L 20 20 L 4 20 Z M 4.4 8.4 Q 12 3 19.6 8.4 Z";

/** The heart, the strongest guardian's site, as a crown in a 24 px box:
 *  the engine's icon set's crown (lucide's, ISC) filled, with its base as
 *  a bar, so it reads apart from a fort's tower. */
export const heartPath =
    "M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z M 5 19.4 L 19 19.4 L 19 21.6 L 5 21.6 Z";

/** Each site kind's glyph. */
export const siteGlyphs: Readonly<Record<LandmarkSite["kind"], string>> = {
    [SiteKind.WatchFort]: watchpostPath,
    [SiteKind.BurntCamp]: burntCampPath,
    [SiteKind.RoadPost]: roadPostPath,
    [SiteKind.SulfurWorking]: sulfurWorkingPath,
    [SiteKind.PvpCache]: pvpCachePath,
    [SiteKind.Heart]: heartPath,
};
