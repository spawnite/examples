import { mapHalfSize } from "../lantern/claims";

//  The map's callout grid: eight lettered columns west to east and eight
//  numbered rows north to south, so a group says "D4" by voice, as Rust's
//  map grid serves (its map screen, read in the frames of 2026-11-08).

/** Columns and rows across the map. */
export const gridCells = 8;
/** The columns' letters, west to east. */
const columnLetters = "ABCDEFGH";

/** The cell the point `x`, `z` stands in, such as "D4", on a map
 *  `halfSize` metres from its middle to each side. */
export function readGridCell(
    x: number,
    z: number,
    halfSize: number = mapHalfSize,
): string {
    const cell = (halfSize * 2) / gridCells;
    const at = (metres: number) =>
        Math.min(
            gridCells - 1,
            Math.max(0, Math.floor((metres + halfSize) / cell)),
        );
    return `${columnLetters[at(x)]}${at(z) + 1}`;
}

/** Each column's letter and each row's number with the metres of its
 *  west or north edge, for the grid's lines and names. */
export function listGridLines(halfSize: number = mapHalfSize) {
    const cell = (halfSize * 2) / gridCells;
    return Array.from({ length: gridCells }, (_, index) => ({
        letter: columnLetters[index],
        number: index + 1,
        edge: -halfSize + index * cell,
        cell,
    }));
}
