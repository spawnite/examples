import { useTrait, useWorld } from "@spawnite/engine";
import { landmarkSites, type LandmarkSite } from "./sites";
import { LandmarkSitesTrait } from "./sitesTrait";

/** The sites the page's world holds, its plugin's or the game's where none
 *  set them up, read again only as the world's sites are set: a world read
 *  of the list runs each step, and a development page walks every site of
 *  its answer each time, which grew with the valley's 72 sites
 *  (`useWorldRead`). */
export function useLandmarkSites(): readonly LandmarkSite[] {
    return useTrait(useWorld(), LandmarkSitesTrait)?.sites ?? landmarkSites;
}
