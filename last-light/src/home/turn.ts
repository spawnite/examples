import {
    PieceKind,
    pieceShapes,
    readAnchorFor,
    readFootprint,
    readPlacedSpan,
    readWallSpan,
    type PlacedPiece,
} from "./layout";
import { HomePiece } from "./pieces";

//  Which way a piece turns: the piece in hand at R, and a placed piece at
//  R in take-down, which turns where it stands on the same cells.

/** Pieces a turn changes nothing a player sees on: a torch stands the
 *  same every way, and a wall, a low wall, a doorway, a window, a gable end
 *  and a fence read the same from both faces. A door and a gate keep the
 *  turn, which picks the hinge's end and the side the leaf swings to. */
const unturned: ReadonlySet<HomePiece> = new Set([
    HomePiece.Torch,
    HomePiece.Wall,
    HomePiece.LowWall,
    HomePiece.Doorway,
    HomePiece.Window,
    HomePiece.GableEnd,
    HomePiece.Fence,
]);

/** Pieces whose turn picks a hinge: the strip names the key so. */
const hinged: ReadonlySet<HomePiece> = new Set([
    HomePiece.Door,
    HomePiece.Gate,
]);

/** Whether a turn of `piece` picks its hinge. */
export function isHinged(piece: HomePiece) {
    return hinged.has(piece);
}

/** What the strip names the turn key for `piece` in hand. */
export function readTurnLabel(piece: HomePiece) {
    return isHinged(piece) ? "Turn the hinge" : "Rotate";
}

/** What the strip names the turn key for a placed `piece` in take-down. */
export function readPlacedTurnLabel(piece: HomePiece) {
    return isHinged(piece) ? "Turn the hinge" : "Turn";
}

/** Whether turning `piece` changes how it stands. */
export function isTurnable(piece: HomePiece) {
    return !unturned.has(piece);
}

/** Whether R turns `piece` in hand: a piece a turn changes, but a door,
 *  which takes the turn of the doorway it goes into. A fitted door's
 *  hinge turns in take-down. */
export function isTurnedInHand(piece: HomePiece) {
    return isTurnable(piece) && piece !== HomePiece.Door;
}

/** Whether `turned` stands on the cells `placed` stands on, at its level:
 *  a wall's kin on the same span, any other piece on the same footprint. */
export function isSameStand(placed: PlacedPiece, turned: PlacedPiece) {
    if (placed.piece !== turned.piece || placed.cell[1] !== turned.cell[1])
        return false;
    if (pieceShapes[placed.piece].kind === PieceKind.Wall) {
        const from = readPlacedSpan(placed);
        const to = readPlacedSpan(turned);
        return (
            from.isAlongX === to.isAlongX &&
            from.line === to.line &&
            from.from === to.from &&
            from.to === to.to
        );
    }
    const cellsOf = (piece: PlacedPiece) =>
        readFootprint(piece)
            .cells.map(([x, z]) => `${x},${z}`)
            .sort()
            .join(" ");
    return cellsOf(placed) === cellsOf(turned);
}

/** `placed` turned to `quarterTurns` on the cells it stands on: its
 *  anchor moved, since a piece turns about its anchor cell. Null where
 *  that turn stands it on other cells, such as a quarter on a wall's kin. */
export function readTurnedInPlace(
    placed: PlacedPiece,
    quarterTurns: number,
): PlacedPiece | null {
    const shape = pieceShapes[placed.piece];
    const level = placed.cell[1];
    let cell: PlacedPiece["cell"];
    if (shape.kind === PieceKind.Wall) {
        const span = readPlacedSpan(placed);
        const rest = readWallSpan(
            shape.footprint[0],
            shape.levels,
            [0, level, 0],
            quarterTurns,
        );
        const line = span.line - rest.line;
        const along = span.from - rest.from;
        cell = span.isAlongX ? [along, level, line] : [line, level, along];
    } else {
        const cells = readFootprint(placed).cells;
        const [x, z] = readAnchorFor(
            shape.footprint,
            Math.min(...cells.map(([cellX]) => cellX)),
            Math.min(...cells.map(([, cellZ]) => cellZ)),
            quarterTurns,
        );
        cell = [x, level, z];
    }
    const turned = { ...placed, cell, quarterTurns };
    return isSameStand(placed, turned) ? turned : null;
}

/** The turns of `placed` that keep its cells, a quarter on first, then
 *  half round, as a door's hinge swaps ends, then a quarter back; none for
 *  a piece a turn changes nothing on. */
export function listPieceTurns(placed: PlacedPiece): PlacedPiece[] {
    if (!isTurnable(placed.piece)) return [];
    const turns: PlacedPiece[] = [];
    for (const step of [1, 2, 3]) {
        const turned = readTurnedInPlace(
            placed,
            (placed.quarterTurns + step) & 3,
        );
        if (turned) turns.push(turned);
    }
    return turns;
}

/** `placed` after a press of R in take-down where nothing round it bars
 *  a turn: the first of `listPieceTurns`, or null. */
export function readPieceTurn(placed: PlacedPiece): PlacedPiece | null {
    return listPieceTurns(placed)[0] ?? null;
}
