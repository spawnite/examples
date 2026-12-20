import type { Position } from "@spawnite/engine";
import type { RoadEnd } from "../farm/maps";

//  The town's layout lives in two places only: town.json, which draws the
//  ground and every prop, and this table, which holds the places of the
//  pieces the scene's code stands, as harbourPlaces.ts does for the
//  harbour.

/** The height of the town's ground: two steps of half a metre. */
export const townGroundHeight = 1;

/** The places of the town's coded pieces. */
export const townPlaces = {
    /** The road home: where the character walks onto it at the south
     *  edge, at the foot of the dirt road. */
    road: [0, townGroundHeight, 16.4] as Position,
    /** Metres round the road's end the character walks onto it within:
     *  the dirt is 4 m wide, so a character at either edge meets it. */
    roadRadius: 2,
    /** Where a player arrives by the road, eight metres up it, facing
     *  north toward the square: far enough from the road home that players
     *  arriving together, who push each other apart, never push one onto
     *  it. At six metres a town of 30 bots arriving at once pushed two onto
     *  its 2 m reach, on `spawnite play bench bench/town.json`. */
    roadArrival: {
        position: [0, townGroundHeight + 0.5, 8.4] as Position,
        facing: 0,
    } satisfies RoadEnd,
    /** The well in the middle of the square, the benches either side of
     *  it, where two players stand and face each other. */
    well: [0, townGroundHeight, -2.5] as Position,
};
