import { defineTrait, type World } from "@spawnite/engine/core";
import { landmarkSites, type LandmarkSite } from "./sites";

//  The sites on the world, apart from `sites.ts`, so a rule that reads only
//  where the sites stand loads no trait.

/** On the world, as the `landmarks()` plugin sets it up on the room and
 *  every page: the sites the world holds, which the chests, the watch,
 *  the yards, the marks and the HUD read alike. */
export const LandmarkSitesTrait = defineTrait("landmarkSites", () => ({
    sites: landmarkSites,
}));

/** The sites `world` holds: its plugin's, or the game's where none set
 *  them up. */
export function readLandmarkSites(world: World): readonly LandmarkSite[] {
    return world.get(LandmarkSitesTrait)?.sites ?? landmarkSites;
}
