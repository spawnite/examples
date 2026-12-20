import farm from "../assets/route-farm.jpg?url";
import harbour from "../assets/route-harbour.jpg?url";
import mine from "../assets/route-mine.jpg?url";
import town from "../assets/route-town.jpg?url";
import village from "../assets/route-village.jpg?url";
import { FarmMap } from "./maps";

/** Each map's picture on the route, a shot of the map from above. */
export const routePictures: Record<FarmMap, string> = {
    [FarmMap.Farm]: farm,
    [FarmMap.Village]: village,
    [FarmMap.Harbour]: harbour,
    [FarmMap.Mine]: mine,
    [FarmMap.MineInside]: mine,
    //  The glade stands before the route, so no card of it shows.
    [FarmMap.Glade]: farm,
};

/** The shared town's picture on a signpost's list, a shot of its square
 *  from above. */
export const townPicture = town;
