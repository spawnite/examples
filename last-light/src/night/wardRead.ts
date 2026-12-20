//  What a page places for a ward night's read, as plain values the views
//  draw: the rim's pieces on the ground.

/** A point in metres, from a siege's post. */
export interface RimPoint {
    x: number;
    y: number;
    z: number;
}

/** One piece of the rim: its start on the rim, the next piece's start, and
 *  the ground `rimInnerSpan` inside its start, which the warm spill on the
 *  ground runs to. */
export interface RimPiece {
    rim: RimPoint;
    next: RimPoint;
    inner: RimPoint;
}

/** Metres along the rim a piece spans at most, so a slope bends it. */
const rimPieceMetres = 0.5;
/** Pieces round one rim, at the least and at the most. */
const fewestRimPieces = 24;
export const mostRimPieces = 256;
/** Metres inside the rim the warm spill on the ground reaches. */
export const rimInnerSpan = 0.7;

/** The pieces round a rim `radius` from the post, each laid on the ground
 *  `readGround` answers under a point from the post, or at the post's
 *  height where it finds none, such as past a cliff's edge. */
export function layRimPieces(
    radius: number,
    readGround: (x: number, z: number) => number | null,
): RimPiece[] {
    const count = Math.min(
        mostRimPieces,
        Math.max(
            fewestRimPieces,
            Math.ceil((2 * Math.PI * radius) / rimPieceMetres),
        ),
    );
    const place = (reach: number, angle: number): RimPoint => {
        const x = Math.cos(angle) * reach;
        const z = Math.sin(angle) * reach;
        return { x, y: readGround(x, z) ?? 0, z };
    };
    const rims = Array.from({ length: count }, (_, index) =>
        place(radius, (index / count) * Math.PI * 2),
    );
    return rims.map((rim, index) => ({
        rim,
        next: rims[(index + 1) % count],
        inner: place(radius - rimInnerSpan, (index / count) * Math.PI * 2),
    }));
}

/** The edge where a body stands on it: the share of its light left within
 *  `near` metres of the feet, rising to all of it at `far`, so a creature's
 *  or a player's legs stand dark over the line rather than under a bright
 *  bar. */
const bodyClear = { least: 0.1, near: 0.45, far: 1.3 };
/** Metres from a body's feet past which the edge is whole. */
export const bodyClearReach = bodyClear.far;

/** The share of the edge's light a rim piece keeps `away` metres from the
 *  nearest body's feet. */
export function measureBodyClear(away: number) {
    const open = Math.min(
        1,
        Math.max(0, (away - bodyClear.near) / (bodyClear.far - bodyClear.near)),
    );
    return bodyClear.least + (1 - bodyClear.least) * open * open;
}
