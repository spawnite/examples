import {
    blockCells,
    readWallAnchor,
    readWallSpan,
    storeyLevels,
} from "./layout";

//  Which draw of a log wall's model a piece wears, and whether it stands
//  turned end for end, from its place on the lattice: `models/home_kit.py`
//  builds each log wall in a few draws of its logs and moss, so walls side
//  by side never show the same moss.

/** A wall piece's place: its lattice cell and its quarter turns. */
export interface WallPlace {
    x: number;
    y: number;
    z: number;
    quarterTurns: number;
}

/** What a wall at `place` wears of `count` draws: one step along x or z,
 *  or one low wall's height up, moves to the next draw, so neighbours on a
 *  line, across a corner and up a storey differ; whether it stands turned
 *  end for end steps every other wall along a side, apart from the draw,
 *  so a side of six walls shows the draws both ways round. */
export function readWallDraw(place: WallPlace, count: number) {
    //  Read from the span's unflipped anchor, so a wall flipped end for
    //  end on its line picks the draw it picks the other way round, which
    //  stands turned half round with the wall.
    const span = readWallSpan(
        blockCells,
        1,
        [place.x, place.y, place.z],
        place.quarterTurns,
    );
    const {
        cell: [x, , z],
        quarterTurns,
    } = readWallAnchor(
        blockCells,
        span.isAlongX,
        span.line,
        span.from,
        place.y,
    );
    const level = Math.floor(place.y / (storeyLevels / 2));
    const step = x + z + level + (quarterTurns & 1);
    return {
        index: ((step % count) + count) % count,
        isTurned: ((Math.floor((x + z) / 2) + level) & 1) !== 0,
    };
}
