import { harbourMeadowTrees } from "../maps/harbourPlaces";
import { mineQuarry, mineSeams } from "../maps/minePlaces";
import { villageStand } from "../maps/villagePlaces";
import { gatherableSpots, type GatherableSpot } from "./gathering";
import { FarmMap } from "./maps";
import { mineInsideStand } from "./mineInside";

/** Each map's stand of oaks, boulders and seams, as its scene stands it,
 *  which the book's sources and the world map's goods both read. */
export const standSpots: Partial<Record<FarmMap, readonly GatherableSpot[]>> = {
    [FarmMap.Farm]: gatherableSpots,
    [FarmMap.Village]: villageStand,
    [FarmMap.Harbour]: harbourMeadowTrees,
    [FarmMap.Mine]: [...mineSeams, ...mineQuarry],
    [FarmMap.MineInside]: mineInsideStand,
};
