import type { Position } from "@spawnite/engine";
import { GatherableKind } from "../kits/diorama-village";
import type { GatherableSpot } from "../farm/gathering";
import type { RoadEnd } from "../farm/maps";
import { MineDoor } from "../farm/mineRooms";

//  The mine's layout lives in two places only: mine.json, which draws the
//  ground, the mouths and every prop, and this table, which holds the
//  places of the pieces the scene's code stands, which the map file has
//  no object for. A layout change moves both here and nowhere else, as
//  harbourPlaces.ts does for the harbour.

/** The height of the meadow at the mine's foot, where its road comes in:
 *  two steps of half a metre. */
export const mineGroundHeight = 1;

/** The height of the yard's terrace before the two lower mouths: six
 *  steps. */
export const mineYardHeight = 3;

/** The places of the mine's coded pieces. */
export const minePlaces = {
    /** The road from the harbour: where the character walks onto it at
     *  the south edge, and where the character arrives from it, on the
     *  cobbled road up the meadow, facing north toward the mountain. */
    road: [-4.5, mineGroundHeight, 24.2] as Position,
    roadArrival: [-4.5, mineGroundHeight + 0.5, 22.4] as Position,
};

/** The fossil shelf before the miners' hut's front wall, west of its
 *  door, clear of its plinth, on the terrace's dirt two metres up,
 *  facing the yard. */
export const minersShelfPlace: Position = [11.3, 2, 11.55];

/** The height of the ledge east of the main mouth, before the third:
 *  ten steps. */
export const mineLedgeHeight = 5;

/** A mouth as a door: its threshold in the mouth, which the character
 *  walks onto to go in, and where the character comes out, a couple of
 *  metres before it on the yard or the ledge, facing south, out of it. */
export interface MineMouthPlace {
    threshold: Position;
    end: RoadEnd;
}

/** A mouth whose face stands at `x`, `z` on ground `height` up. Its
 *  threshold stands 0.4 m in from the face, and the character comes out
 *  2.2 m before it, past a road's 1.2 m reach and clear of the seam's. */
const readMouthPlace = (x: number, z: number, height: number) => ({
    threshold: [x, height, z + 0.4] as Position,
    end: { position: [x, height + 0.5, z + 2.6] as Position, facing: Math.PI },
});

/** Each mouth's door, west to east, at the faces mine.json frames with
 *  its `mine-entrance` objects. */
export const mineMouths: Record<MineDoor, MineMouthPlace> = {
    [MineDoor.West]: readMouthPlace(-6, -5, mineYardHeight),
    [MineDoor.Main]: readMouthPlace(2.5, -5, mineYardHeight),
    [MineDoor.Ledge]: readMouthPlace(11.5, -11, mineLedgeHeight),
};

//  The player mines at each mouth from outside, so each mouth's seam stands at its foot to
//  one side of it, never in it, where a door can later stand in the mouth: the west mouth's in the alcove west of it, and the main
//  mouth's and the ledge mouth's east of each, where the play camera,
//  which follows the farmer up the road's east side, frames them clear of
//  the goal plate in the screen's top-left corner. Each stands a metre
//  out from its face, in the sun rather than in the face's shadow. The quarry's two boulders stand at the foot of its cut.
/** The mine's ore seams, one at each mouth, west to east, each named
 *  for its mouth: the save keeps each by its name, so a seam keeps its
 *  state wherever a later layout stands it. */
export const mineSeams: readonly GatherableSpot[] = [
    {
        kind: GatherableKind.Boulder,
        position: [-10.9, mineYardHeight, -3.3],
        id: "west",
        seed: 411,
        seam: true,
    },
    {
        kind: GatherableKind.Boulder,
        position: [4.8, mineYardHeight, -3.3],
        id: "main",
        seed: 412,
        seam: true,
    },
    {
        kind: GatherableKind.Boulder,
        position: [13.9, mineLedgeHeight, -9.4],
        id: "ledge",
        seed: 413,
        seam: true,
    },
];

/** The quarry's boulders, swung at for stone as the farm's are. */
export const mineQuarry: readonly GatherableSpot[] = [
    {
        kind: GatherableKind.Boulder,
        position: [-16.5, mineYardHeight, 3.3],
        seed: 421,
    },
    {
        kind: GatherableKind.Boulder,
        position: [-18.5, mineYardHeight, 3.5],
        seed: 422,
    },
];
