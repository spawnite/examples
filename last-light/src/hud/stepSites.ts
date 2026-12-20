import { measureLength } from "@spawnite/engine/core";
import { measureToWedge } from "../gathering/bands";
import type { MapPoint } from "../map/mapMarks";
import {
    listSitesOfKind,
    SiteKind,
    type BurntCampSite,
    type LandmarkSite,
    type WatchFortSite,
} from "../landmarks/sites";

//  The sites the first hour's cards send a player to, chosen from the
//  world's site table by kind and band, nearest the group's home: the
//  starter chain names them and the objective's place points at them, so
//  both read one choice. Its own module, since both import it.

/** The nearest of `sites` to `from`, the lower id winning a tie; null
 *  where there is none. */
function findNearest<Site extends LandmarkSite>(
    sites: readonly Site[],
    from: MapPoint,
): Site | null {
    let nearest: Site | null = null;
    let nearestMetres = Infinity;
    for (const site of sites) {
        const metres = measureLength(
            site.middle.x - from.x,
            site.middle.z - from.z,
        );
        if (
            metres < nearestMetres ||
            (metres === nearestMetres && nearest && site.id < nearest.id)
        ) {
            nearest = site;
            nearestMetres = metres;
        }
    }
    return nearest;
}

/** The first trip's camp: band 1's burnt camp nearest `from`, the home
 *  (N1-09). */
export function findFirstCamp(
    sites: readonly LandmarkSite[],
    from: MapPoint,
): BurntCampSite | null {
    return findNearest(
        listSitesOfKind(sites, SiteKind.BurntCamp).filter(
            (site) => site.band === 1,
        ),
        from,
    );
}

/** Whether `site`'s whole yard lies clear of the PvP zone: out of the
 *  wedge by more than its radius. */
function isYardClearOfZone(site: WatchFortSite): boolean {
    return measureToWedge(site.middle.x, site.middle.z) > site.yardRadius;
}

/** The watch fort of `band` nearest `from`, whose guardian pays that
 *  band's spark: one whose whole yard lies clear of the PvP zone before
 *  any other, so a card sends no player into the zone for a spark the band
 *  pays outside it. Null where the table holds none of the band. */
export function findGuardianFort(
    sites: readonly LandmarkSite[],
    band: number,
    from: MapPoint,
): WatchFortSite | null {
    const forts = listSitesOfKind(sites, SiteKind.WatchFort).filter(
        (site) => site.band === band,
    );
    const clear = forts.filter(isYardClearOfZone);
    return findNearest(clear.length > 0 ? clear : forts, from);
}
