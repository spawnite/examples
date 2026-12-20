import {
    listCornerMetres,
    PieceKind,
    pieceShapes,
    readFootprint,
    readLevelMetres,
    readPieceCentre,
    readPlacedSpan,
    storeyLevels,
    type PlacedPiece,
} from "./layout";
import { HomePiece } from "./pieces";

//  How high a home builds: two storeys, measured from the lowest ground
//  under each piece, so a home on flat ground has a ground floor and one
//  upper floor and never a third, and a home on a slope buries no storey.
//  A floor's base stands at most 4.5 m up: one storey of 3 m and the
//  1.5 m a wall may sink into a slope. A home on a hillside keeps its
//  upper floor one block out from a floor that passes on its own ground,
//  as the support rule's reach lets a floor reach.

/** The ground's height in metres at a point, from a terrain sample. */
export type GroundHeight = (x: number, z: number) => number;

/** Metres over the lowest ground under it each kind of piece's base may
 *  stand at. */
export const heightLimits = {
    /** A floor: the ground floor and one upper floor, with a slope's
     *  1.5 m. */
    floor: 4.5,
    /** A stair's low end: it starts from the ground floor. */
    stairs: 1.5,
    /** A wall, a doorway, a door, a window, a fence, a gate, a torch or a
     *  station: what stands on a floor that passes. */
    standing: 4.5,
    /** A roof or a gable end, on the second storey's walls. A gable's
     *  peak stands over it, exempt. */
    roof: 7.5,
} as const;

/** The pieces that roof a home, which no floor's reach lifts. */
const roofPieces: ReadonlySet<HomePiece> = new Set([
    HomePiece.Roof,
    HomePiece.GableRoof,
    HomePiece.GableEnd,
]);

/** The limit `piece`'s base keeps over the lowest ground under it. */
export function readHeightLimit(piece: HomePiece): number {
    if (roofPieces.has(piece)) return heightLimits.roof;
    if (piece === HomePiece.Ramp) return heightLimits.stairs;
    if (piece === HomePiece.Floor) return heightLimits.floor;
    return heightLimits.standing;
}

/** The points under `placed` the ground is sampled at, in metres: its
 *  footprint's corners and middle, or a wall's two ends and middle. */
function listSamplePoints(placed: PlacedPiece): [number, number][] {
    const corners = listCornerMetres(placed);
    const [x, , z] = readPieceCentre(placed);
    return [...corners, [x, z]];
}

/** Metres `placed`'s base stands over the lowest ground under it. */
export function readHeightOverGround(
    placed: PlacedPiece,
    groundHeight: GroundHeight,
): number {
    const lowest = Math.min(
        ...listSamplePoints(placed).map(([x, z]) => groundHeight(x, z)),
    );
    return readLevelMetres(placed.cell[1]) - lowest;
}

/** Whether `placed` keeps its limit on its own ground. */
function isWithinOwnHeight(placed: PlacedPiece, groundHeight: GroundHeight) {
    return (
        readHeightOverGround(placed, groundHeight) <=
        readHeightLimit(placed.piece) + 1e-6
    );
}

/** The cells `placed` covers on the lattice, as its low and high corners
 *  in cells: a wall's line as a span one cell deep on its line. */
function readCellBox(placed: PlacedPiece) {
    if (pieceShapes[placed.piece].kind === PieceKind.Wall) {
        const span = readPlacedSpan(placed);
        return span.isAlongX
            ? {
                  lowX: span.from,
                  highX: span.to,
                  lowZ: span.line,
                  highZ: span.line,
              }
            : {
                  lowX: span.line,
                  highX: span.line,
                  lowZ: span.from,
                  highZ: span.to,
              };
    }
    const { cells } = readFootprint(placed);
    const xs = cells.map(([x]) => x);
    const zs = cells.map(([, z]) => z);
    return {
        lowX: Math.min(...xs),
        highX: Math.max(...xs) + 1,
        lowZ: Math.min(...zs),
        highZ: Math.max(...zs) + 1,
    };
}

/** How `first` and `second` meet on the lattice: the gap between them
 *  and their overlap, across x and across z, in cells. */
function readMeeting(first: PlacedPiece, second: PlacedPiece) {
    const a = readCellBox(first);
    const b = readCellBox(second);
    return {
        gapX: Math.max(b.lowX - a.highX, a.lowX - b.highX, 0),
        gapZ: Math.max(b.lowZ - a.highZ, a.lowZ - b.highZ, 0),
        overlapX: Math.min(a.highX, b.highX) - Math.max(a.lowX, b.lowX),
        overlapZ: Math.min(a.highZ, b.highZ) - Math.max(a.lowZ, b.lowZ),
    };
}

/** Whether two floors share an edge: one block apart, side by side. */
function isBesideFloor(first: PlacedPiece, second: PlacedPiece) {
    const { gapX, gapZ, overlapX, overlapZ } = readMeeting(first, second);
    return (
        (gapX === 0 && overlapZ > 0 && overlapX === 0) ||
        (gapZ === 0 && overlapX > 0 && overlapZ === 0)
    );
}

/** Whether `placed` stands on, over or along `floor`: a wall along its
 *  line over part of the floor, its edge included, and any other piece
 *  over part of its area. An edge or a corner that only touches it is
 *  not on it. */
function isOnFloor(placed: PlacedPiece, floor: PlacedPiece) {
    const { gapX, gapZ, overlapX, overlapZ } = readMeeting(placed, floor);
    if (pieceShapes[placed.piece].kind === PieceKind.Wall) {
        const span = readPlacedSpan(placed);
        return span.isAlongX
            ? overlapX > 0 && gapZ === 0
            : overlapZ > 0 && gapX === 0;
    }
    return overlapX > 0 && overlapZ > 0;
}

/** Whether `floor` keeps the rule: on its own ground, or level with a
 *  floor of `near` beside it that does, one block out. */
function isFloorWithin(
    floor: PlacedPiece,
    near: readonly PlacedPiece[],
    groundHeight: GroundHeight,
) {
    return (
        isWithinOwnHeight(floor, groundHeight) ||
        near.some(
            (other) =>
                other !== floor &&
                other.piece === HomePiece.Floor &&
                other.cell[1] === floor.cell[1] &&
                isBesideFloor(floor, other) &&
                isWithinOwnHeight(other, groundHeight),
        )
    );
}

/** Whether `placed` keeps the height rule among the home's pieces `near`:
 *  its base within its limit over the lowest ground under it, or reached
 *  from a floor. A floor reaches one block out from a floor beside it
 *  that keeps the rule on its own ground. A wall, a station or a torch
 *  stands on a floor at its level that keeps the rule, and a roof over
 *  the floor of the storey it covers. Stairs take no reach. */
export function isWithinHeight(
    placed: PlacedPiece,
    near: readonly PlacedPiece[],
    groundHeight: GroundHeight,
): boolean {
    if (placed.piece === HomePiece.Floor)
        return isFloorWithin(placed, near, groundHeight);
    if (isWithinOwnHeight(placed, groundHeight)) return true;
    if (placed.piece === HomePiece.Ramp) return false;
    const level = roofPieces.has(placed.piece)
        ? placed.cell[1] - storeyLevels
        : placed.cell[1];
    return near.some(
        (floor) =>
            floor.piece === HomePiece.Floor &&
            floor.cell[1] === level &&
            isOnFloor(placed, floor) &&
            isFloorWithin(floor, near, groundHeight),
    );
}
