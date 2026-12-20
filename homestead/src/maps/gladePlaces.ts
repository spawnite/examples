import type { Position } from "@spawnite/engine";
import { GatherableKind } from "../kits/diorama-village";
import { sureOakRules, type GatherableSpot } from "../farm/gathering";
import type { RoadEnd } from "../farm/maps";

//  The glade's layout lives in three places only: glade.json, which draws
//  the ground, the trees a player walks among and every prop,
//  gladeWoods.ts, which holds the trees and bushes past them, and this
//  table, which holds the places of the pieces the scene's code stands,
//  as minePlaces.ts does for the mine.

/** The height of the glade's ground: two steps of half a metre, the
 *  farm's. */
export const gladeGroundHeight = 1;

/** The places of the glade's coded pieces. */
export const gladePlaces = {
    /** Where the player wakes on a new farm: the south end of the path,
     *  on its east edge, facing north up it, the stump and its axe a few
     *  steps ahead. A phone held upright frames 3.4 m to each side, so
     *  the stump stands under 3 m east of the wake. */
    start: {
        position: [-0.2, gladeGroundHeight + 0.5, 8.2],
        facing: 0,
    } satisfies RoadEnd,
    /** The road to the farm at the path's north end: where the character
     *  walks onto it, and where the character would arrive from it,
     *  facing south down the path. */
    road: [0, gladeGroundHeight, -11.3] as Position,
    roadArrival: [0, gladeGroundHeight + 0.5, -9.4] as Position,
    /** The stump the axe stands sunk in, at the end of the short trail
     *  that leaves the path east a few steps north of the start, on the
     *  player's right as they wake. */
    axeStump: [2.7, gladeGroundHeight, 5] as Position,
    /** The breaking dummy the sword strikes, in the clearing east
     *  of the path, some 7 m south of the bench and the staff's rack, so
     *  its picture and its call stand clear of theirs, and far enough
     *  south that the farm camera sees the bench over its top. */
    trainingPost: [4.8, gladeGroundHeight, 1.2] as Position,
    /** The hayknot kept as a training dummy, on the grass east of the path
     *  on the way out, 5 m from the post, so the player meets it walking
     *  from the post to the road. It swings at and hits a player whose
     *  feet are within 2.2 m, which takes in the path beside it, clear of
     *  the ground the post is fought on. It faces the post. */
    trainingDummy: {
        position: [2.4, gladeGroundHeight, -3.2] as Position,
        facing: Math.atan2(-2.4, -4.4),
    },
    /** The wooden sword lying on the middle of glade.json's workbench,
     *  which stands 2 m long at (4.4, -5.6). */
    benchSword: [4.4, gladeGroundHeight, -5.6] as Position,
    /** The staff's station, its rack half a metre east of the bench's
     *  two crates, which stand side by side at (6.3, -5.9), so the bench,
     *  the crates and the rack read as one crafting corner: the staff's
     *  foot in its rack. */
    staffStand: [7.9, gladeGroundHeight, -5.8] as Position,
};

/** The stand of oaks west of the path, past the stump, swung at for wood
 *  as the farm's are: a loose triangle, its middle oak nearer the camera,
 *  with room to walk between them. */
export const gladeOaks: readonly GatherableSpot[] = [
    {
        kind: GatherableKind.Tree,
        position: [-3.3, gladeGroundHeight, -1.8],
        seed: 901,
        rules: sureOakRules,
    },
    {
        kind: GatherableKind.Tree,
        position: [-5.7, gladeGroundHeight, 0.8],
        seed: 902,
        rules: sureOakRules,
    },
    {
        kind: GatherableKind.Tree,
        position: [-8.1, gladeGroundHeight, -2.0],
        seed: 903,
        rules: sureOakRules,
    },
];
