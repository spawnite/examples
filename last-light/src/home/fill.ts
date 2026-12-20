//  Where the day's fill under a piece that roofs a storey stands and how far
//  it reaches: the arithmetic `StoreyFills.tsx` lays the light by, apart from
//  the page, so a test reads it against a room's real heights.

/** Metres a fill stands under the piece that roofs its storey. */
const underCover = 0.2;

/** Metres over the storey's floor a fill stands at most: a storey's 3 m
 *  less `underCover`, so a taller room's fill stays where a one-storey
 *  room's does over its floor and its storage. */
const overFloor = 2.8;

/** The fill's reach in a one-storey room, past its floor's far corners
 *  2 m out and 2.8 m down, 3.5 m off. */
export const storeyReach = 4.5;

/** A fill's height in metres, and its reach. */
export interface StoreyFillResult {
    height: number;
    distance: number;
}

/** A room a fill lights: the height in metres of the underside of the
 *  piece that roofs it, of the top of the floor or ground under it, and the
 *  least room between them that takes a fill. */
export interface StoreyRoom {
    cover: number;
    floor: number;
    leastRoom: number;
}

/** Where a fill stands in `room`: its
 *  height, and its reach, lengthened by however far under `cover` it
 *  stands past `underCover`, so it lights a tall room's upper walls and the
 *  underside of its roof too. Null where the room is lower than
 *  `leastRoom`, so a floor on the ground lights nothing under it. */
export function readStoreyFill({
    cover,
    floor,
    leastRoom,
}: StoreyRoom): StoreyFillResult | null {
    const room = cover - floor;
    if (!Number.isFinite(room) || room < leastRoom) return null;
    const height = Math.min(cover - underCover, floor + overFloor);
    return { height, distance: storeyReach + (cover - underCover - height) };
}
