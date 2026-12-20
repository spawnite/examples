import { HomePiece, isHomePiece } from "./pieces";
import type { DormantPiece } from "./traits";

//  The home's lattice: cells two metres across and half a metre tall, so
//  a floor is a 4 m block of two by two cells, a wall stands on any 2 m
//  line, the half step that splits a room, and a storey is six levels,
//  3 m, as Rust and Valheim size a home. The arithmetic here matches the
//  building kit's own, so a piece's record says where its parts lie with
//  no world.

/** Metres a cell is across x and z. */
export const cellMetres = 2;
/** Metres a level is tall: fine enough that a floor on a slope steps
 *  half a metre, not a storey. */
export const levelMetres = 0.5;
/** Cells along a floor's side: a 4 m floor. */
export const blockCells = 2;
/** Levels in a storey: a 3 m wall. */
export const storeyLevels = 6;

/** What a piece is to the structure: a deck to stand on, a wall on a
 *  cell's edge, or a piece inside a cell. */
export enum PieceKind {
    /** A floor or a roof of either kind, on a level's plane. */
    Deck = "deck",
    /** A wall, a low wall, a gable end, a doorway, a window, a door, a
     *  fence or a gate. */
    Wall = "wall",
    /** A ramp, a torch, a chest or a kiln. */
    Inside = "inside",
}

/** A piece's shape on the lattice. */
export interface HomeShape {
    kind: PieceKind;
    /** Cells along x and z at rest; a wall's cells along its edge, and 1. */
    footprint: readonly [width: number, depth: number];
    /** Levels it fills upward. */
    levels: number;
    /** Whether a deck may rest on its top: the storey-tall walls. */
    isLoadBearing: boolean;
    /** Whether it keeps the 4 m grid of the floors, as a floor, a roof
     *  and a ramp do; a wall, a torch or a chest steps 2 m. */
    isOnBlock: boolean;
}

/** Every piece's shape. */
export const pieceShapes: Readonly<Record<HomePiece, HomeShape>> = {
    [HomePiece.Floor]: deck(),
    [HomePiece.Roof]: deck(),
    [HomePiece.GableRoof]: deck(),
    [HomePiece.Wall]: wall(storeyLevels, true),
    [HomePiece.LowWall]: wall(storeyLevels / 2, false),
    [HomePiece.GableEnd]: wall(storeyLevels / 2, false),
    [HomePiece.Doorway]: wall(storeyLevels, true),
    [HomePiece.Window]: wall(storeyLevels, true),
    [HomePiece.Door]: wall(storeyLevels, true),
    [HomePiece.Fence]: wall(3, false),
    [HomePiece.Gate]: wall(4, false),
    [HomePiece.Ramp]: {
        kind: PieceKind.Inside,
        footprint: [blockCells, blockCells],
        levels: storeyLevels,
        isLoadBearing: false,
        isOnBlock: true,
    },
    [HomePiece.Torch]: inside([1, 1], 4),
    [HomePiece.Chest]: inside([1, 1], 2),
    [HomePiece.Kiln]: inside([1, 1], 4),
    [HomePiece.LargeKiln]: inside([2, 2], 4),
    [HomePiece.CraftingTable]: inside([1, 1], 2),
    [HomePiece.GardenBed]: inside([1, 1], 1),
};

function deck(): HomeShape {
    return {
        kind: PieceKind.Deck,
        footprint: [blockCells, blockCells],
        levels: 1,
        isLoadBearing: false,
        isOnBlock: true,
    };
}

function wall(levels: number, isLoadBearing: boolean): HomeShape {
    return {
        kind: PieceKind.Wall,
        footprint: [blockCells, 1],
        levels,
        isLoadBearing,
        isOnBlock: false,
    };
}

function inside(
    footprint: readonly [number, number],
    levels: number,
): HomeShape {
    return {
        kind: PieceKind.Inside,
        footprint,
        levels,
        isLoadBearing: false,
        isOnBlock: false,
    };
}

/** A cell: x, level and z. */
export type HomeCell = readonly [x: number, level: number, z: number];

/** A piece where it stands: its name, its anchor cell and its turns, as
 *  the building kit's record holds them. */
export interface PlacedPiece {
    piece: HomePiece;
    cell: HomeCell;
    quarterTurns: number;
}

/** The building kit's record of a piece where it stands. */
export interface PieceRecordPose {
    piece: string;
    x: number;
    y: number;
    z: number;
    quarterTurns: number;
}

/** The home piece `record` names where it stands, or null for a piece
 *  of no home. */
export function readPlacedRecord(record: PieceRecordPose): PlacedPiece | null {
    if (!isHomePiece(record.piece)) return null;
    return {
        piece: record.piece,
        cell: [record.x, record.y, record.z],
        quarterTurns: record.quarterTurns,
    };
}

/** The placed piece an entry stands as, with its facing, or null for a
 *  stored one, which stands nowhere. */
export function readEntryPlaced(
    entry: DormantPiece,
): (PlacedPiece & { variant: string }) | null {
    const record = entry.parts.pieces?.record as
        | {
              x: number;
              y: number;
              z: number;
              quarterTurns: number;
              variant: string;
              isStored: boolean;
          }
        | undefined;
    if (!record || record.isStored || !isHomePiece(entry.piece)) return null;
    return {
        piece: entry.piece,
        cell: [record.x, record.y, record.z],
        quarterTurns: record.quarterTurns,
        variant: record.variant,
    };
}

/** The side a footprint of `size` cells starts from about its anchor, as
 *  the kit lays it: an odd side centres, an even one runs toward +x or +z
 *  at rest. */
function readLow(size: number) {
    return -Math.floor((size - 1) / 2);
}

//  A quarter turn about y as three.js turns, +x toward -z, as the kit's.
export function turnX(x: number, z: number, turns: number) {
    switch (turns & 3) {
        case 0:
            return x;
        case 1:
            return z;
        case 2:
            return -x;
        default:
            return -z;
    }
}

export function turnZ(x: number, z: number, turns: number) {
    switch (turns & 3) {
        case 0:
            return z;
        case 1:
            return -x;
        case 2:
            return -z;
        default:
            return x;
    }
}

/** The x and z of each cell a deck or an inside piece covers. */
export function listFootprintCells(
    footprint: readonly [number, number],
    cell: HomeCell,
    turns: number,
): [x: number, z: number][] {
    const [width, depth] = footprint;
    const cells: [number, number][] = [];
    for (let alongX = readLow(width); alongX < readLow(width) + width; alongX++)
        for (
            let alongZ = readLow(depth);
            alongZ < readLow(depth) + depth;
            alongZ++
        )
            cells.push([
                cell[0] + turnX(alongX, alongZ, turns),
                cell[2] + turnZ(alongX, alongZ, turns),
            ]);
    return cells;
}

/** A wall's place: the cell line its edge stands on, the cells its span
 *  covers along it, `from` up to `to`, and its levels. */
export interface WallSpan {
    /** Whether it runs along x, on a line of whole z; else along z. */
    isAlongX: boolean;
    /** The line: whole x for a wall along z, whole z for one along x. */
    line: number;
    from: number;
    to: number;
    level: number;
    levels: number;
}

/** Where a wall of `width` cells stands at `cell` and `turns`: at rest on
 *  the anchor's low-x edge, running along z, as the kit stands it. */
export function readWallSpan(
    width: number,
    levels: number,
    cell: HomeCell,
    turns: number,
): WallSpan {
    const low = readLow(width);
    let isAlongX = false;
    let line = 0;
    let from = Infinity;
    let to = -Infinity;
    for (let along = low; along < low + width; along++) {
        const edgeX = turnX(-0.5, along, turns);
        const edgeZ = turnZ(-0.5, along, turns);
        const isAlongZ = !Number.isInteger(edgeX);
        isAlongX = !isAlongZ;
        //  The edge between two cells as the higher cell's low edge.
        const cellX = cell[0] + (isAlongZ ? edgeX + 0.5 : edgeX);
        const cellZ = cell[2] + (isAlongZ ? edgeZ : edgeZ + 0.5);
        line = isAlongZ ? cellX : cellZ;
        const at = isAlongZ ? cellZ : cellX;
        from = Math.min(from, at);
        to = Math.max(to, at + 1);
    }
    return { isAlongX, line, from, to, level: cell[1], levels };
}

/** The x and z the anchor takes for a footprint whose covered cells start
 *  at `lowX`, `lowZ` once turned `turns`. */
export function readAnchorFor(
    footprint: readonly [number, number],
    lowX: number,
    lowZ: number,
    turns: number,
): [x: number, z: number] {
    const cells = listFootprintCells(footprint, [0, 0, 0], turns);
    const minX = Math.min(...cells.map(([x]) => x));
    const minZ = Math.min(...cells.map(([, z]) => z));
    return [lowX - minX, lowZ - minZ];
}

/** The anchor of a wall `width` cells wide on `line`, its span from
 *  `from`, along x or z: turned three for along x, none for along z, as
 *  the kit's aim turns it, and two more where `isFlipped`, its other face
 *  out on the same edge, so a door opens the other way. */
export function readWallAnchor(
    width: number,
    isAlongX: boolean,
    line: number,
    from: number,
    level: number,
    isFlipped = false,
): { cell: HomeCell; quarterTurns: number } {
    const quarterTurns = ((isAlongX ? 3 : 0) + (isFlipped ? 2 : 0)) & 3;
    const rest = readWallSpan(width, 1, [0, 0, 0], quarterTurns);
    const shiftLine = line - rest.line;
    const shiftFrom = from - rest.from;
    return {
        cell: isAlongX
            ? [shiftFrom, level, shiftLine]
            : [shiftLine, level, shiftFrom],
        quarterTurns,
    };
}

/** The way a ramp or a roof rises at `turns`: +z at rest, as a piece
 *  faces +z at rest. */
export function readRise(turns: number): [x: number, z: number] {
    return [turnX(0, 1, turns), turnZ(0, 1, turns)];
}

/** Where a placed deck or inside piece lies: its cells, its level and its
 *  levels. */
export interface HomeFootprint {
    cells: [x: number, z: number][];
    level: number;
    levels: number;
}

/** The cells, the level and the levels of `placed`, a deck or an inside
 *  piece. */
export function readFootprint(placed: PlacedPiece): HomeFootprint {
    const shape = pieceShapes[placed.piece];
    return {
        cells: listFootprintCells(
            shape.footprint,
            placed.cell,
            placed.quarterTurns,
        ),
        level: placed.cell[1],
        levels: shape.levels,
    };
}

/** The span of `placed`, a wall. */
export function readPlacedSpan(placed: PlacedPiece): WallSpan {
    const shape = pieceShapes[placed.piece];
    return readWallSpan(
        shape.footprint[0],
        shape.levels,
        placed.cell,
        placed.quarterTurns,
    );
}

/** The metres of a cell's low corner along one axis. */
export function readCellMetres(cell: number): number {
    return cell * cellMetres;
}

/** The cell `metres` falls in. */
export function readCellAt(metres: number): number {
    return Math.floor(metres / cellMetres + 1e-9);
}

/** The lowest level whose plane stands at or over `metres`, never -0,
 *  which a cell would carry into the room's record. */
export function readLevelOver(metres: number): number {
    return Math.ceil(metres / levelMetres) || 0;
}

/** The level plane nearest `metres` high. */
export function readNearestLevel(metres: number): number {
    return Math.round(metres / levelMetres);
}

/** The metres a level's plane stands at. */
export function readLevelMetres(level: number): number {
    return level * levelMetres;
}

/** The low corner of the 4 m block a cell lies in. */
export function readBlockStart(cell: number): number {
    return Math.floor(cell / blockCells) * blockCells;
}

/** The corners of what `placed` covers on the ground, in metres, as x and
 *  z pairs: what the lantern's light must hold. */
export function listCornerMetres(placed: PlacedPiece): [number, number][] {
    const shape = pieceShapes[placed.piece];
    if (shape.kind === PieceKind.Wall) {
        const span = readPlacedSpan(placed);
        const line = readCellMetres(span.line);
        const ends = [readCellMetres(span.from), readCellMetres(span.to)];
        return ends.map((along) =>
            span.isAlongX ? [along, line] : [line, along],
        );
    }
    const { cells } = readFootprint(placed);
    const xs = cells.map(([x]) => x);
    const zs = cells.map(([, z]) => z);
    const low = [Math.min(...xs), Math.min(...zs)];
    const high = [Math.max(...xs) + 1, Math.max(...zs) + 1];
    return [
        [readCellMetres(low[0]), readCellMetres(low[1])],
        [readCellMetres(high[0]), readCellMetres(low[1])],
        [readCellMetres(low[0]), readCellMetres(high[1])],
        [readCellMetres(high[0]), readCellMetres(high[1])],
    ];
}

/** Where `placed` stands in metres: the middle of its footprint, or of
 *  its edge for a wall, on its level's plane, as the kit stands it. */
export function readPieceCentre(placed: PlacedPiece): [number, number, number] {
    const y = readLevelMetres(placed.cell[1]);
    if (pieceShapes[placed.piece].kind === PieceKind.Wall) {
        const span = readPlacedSpan(placed);
        const line = readCellMetres(span.line);
        const along = (readCellMetres(span.from) + readCellMetres(span.to)) / 2;
        return span.isAlongX ? [along, y, line] : [line, y, along];
    }
    const corners = listCornerMetres(placed);
    const xs = corners.map(([x]) => x);
    const zs = corners.map(([, z]) => z);
    return [
        (Math.min(...xs) + Math.max(...xs)) / 2,
        y,
        (Math.min(...zs) + Math.max(...zs)) / 2,
    ];
}

/** The gable roof's ghost: its model's bounds in `models.json`, from its
 *  bargeboards' foot half a metre under its plane to its ridge log, past
 *  its block at the eaves and the gables. */
const gableRoofGhost = {
    size: [5.2, 2.275, 5] as [number, number, number],
    lift: 0.636,
};

/** The single-slope roof's tilt: rising toward +z, 2 m over its 4 m. */
export const roofPitch = Math.atan2(2, 4);
/** Metres over its plane the single-slope roof's view turns it about. */
export const roofLift = 1;
/** Metres its boards sink under that line, so their top runs on it. */
export const roofSink = 0.075;

/** The single-slope roof's ghost: its slab's bounds in `models.json`,
 *  4.19 m across, 4.62 m along its fall and 0.138 m thick, sunk and
 *  tilted as its view lays it, from its eave at its plane to its ridge. */
const roofGhost = (() => {
    const [halfAcross, halfAlong, thick] = [2.1, 2.31, 0.138];
    const [cos, sin] = [Math.cos(roofPitch), Math.sin(roofPitch)];
    const heights: number[] = [];
    const depths: number[] = [];
    for (const along of [-halfAlong, halfAlong])
        for (const up of [-roofSink, thick - roofSink]) {
            heights.push(up * cos + along * sin);
            depths.push(along * cos - up * sin);
        }
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    return {
        size: [
            halfAcross * 2,
            high - low,
            Math.max(...depths) - Math.min(...depths),
        ] as [number, number, number],
        lift: roofLift + (low + high) / 2,
    };
})();

/** The box a ghost of `piece` draws, in metres along its own axes at
 *  rest, and how far its middle stands over its plane. */
export function readGhostBox(piece: HomePiece): {
    size: [number, number, number];
    lift: number;
} {
    if (piece === HomePiece.GableRoof) return gableRoofGhost;
    if (piece === HomePiece.Roof) return roofGhost;
    const shape = pieceShapes[piece];
    const height = shape.levels * levelMetres;
    const [width, depth] = shape.footprint.map((cells) => cells * cellMetres);
    switch (shape.kind) {
        case PieceKind.Deck:
            return { size: [width, 0.25, depth], lift: -0.125 };
        case PieceKind.Wall:
            return { size: [0.2, height, width], lift: height / 2 };
        default:
            return { size: [width, height, depth], lift: height / 2 };
    }
}
