import { cosine, measureLength, sine } from "@spawnite/engine/core";
import { designValley, gameValley, type Valley } from "./valley";

//  Where land lies in the valley, as plain values: the Pine, the line, the
//  roads and a lantern's light. Apart from the claims and the lantern's
//  traits, so a rule or the forest's worker reads them with no world.

/** The Pine's place on the ground, the valley's centre, where the line
 *  is measured from. */
export const pinePosition = gameValley.pine;

/** Metres from the Pine to the line, past which the Deep lies: the
 *  design's line, scaled to the map. */
export const lineRadius = designValley.lineRadius * gameValley.scale;

/** Half a road's width, and the metres of open ground no land may reach
 *  on either side of it. */
export const roadHalfWidth = 3;
export const roadClearance = 8;

/** The light's radius at level 1 and at its widest, in metres. */
export const firstLightRadius = 16;
export const topLightRadius = 20;

/** The land a lantern holds from the day it is planted: the widest light,
 *  so growth never takes another player's land. */
export const reservationRadius = topLightRadius;

/** The metres from a point to the nearest of `valley`'s roads' middle
 *  lines. */
export function readValleyRoadDistance(
    valley: Valley,
    x: number,
    z: number,
): number {
    const dx = x - valley.pine.x;
    const dz = z - valley.pine.z;
    let nearest = Infinity;
    for (const bearing of valley.roadBearings) {
        const along = dx * cosine(bearing) + dz * sine(bearing);
        const across = Math.abs(-dx * sine(bearing) + dz * cosine(bearing));
        nearest = Math.min(
            nearest,
            along >= 0 ? across : measureLength(dx, dz),
        );
    }
    return nearest;
}
