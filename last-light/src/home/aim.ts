import {
    blockCells,
    levelMetres,
    PieceKind,
    pieceShapes,
    readAnchorFor,
    readBlockStart,
    readCellAt,
    readCellMetres,
    readFootprint,
    readLevelOver,
    readNearestLevel,
    readPlacedSpan,
    readWallAnchor,
    cellMetres,
    storeyLevels,
    type HomeCell,
    type PlacedPiece,
} from "./layout";
import {
    groundOverFloorMetres,
    liftOutOfGround,
    liftOverGround,
    listFloorGround,
} from "./footing";
import { HomePiece } from "./pieces";

/** The roofs, which a floor's top sends a storey up. */
const roofs: ReadonlySet<HomePiece> = new Set([
    HomePiece.GableRoof,
    HomePiece.Roof,
]);
/** The decks a roof goes over. */
const floors: ReadonlySet<HomePiece> = new Set([HomePiece.Floor]);

//  Where the hammer puts a piece from what the aim met: a floor, a roof or
//  a ramp on the 4 m block under the point, a wall on the 2 m line nearest
//  it, a torch or a chest in the 2 m cell beside the face it met. Aimed at
//  a floor's top within a metre of its edge, a floor goes beside it, so a
//  player lays an upper floor out from its edge, as Valheim's snap points
//  do; aimed further in, the block under the aim stands. A roof aimed at a
//  floor's top goes over that floor, a storey up.

/** What the aim met: a point, the surface's normal there, and the deck
 *  it met, where it met one. */
export interface HomeAimHit {
    point: { x: number; y: number; z: number };
    normal: { x: number; y: number; z: number };
    /** The floor or roof the aim met, or null for anything else. */
    deck: PlacedPiece | null;
    /** The storey-tall wall the aim met, or null for anything else. */
    wall?: PlacedPiece | null;
    /** Whether the aim met the terrain itself: no piece, no rock. */
    isGround?: boolean;
}

/** A placement: the anchor cell and the quarter turns. */
export interface HomeAim {
    cell: HomeCell;
    quarterTurns: number;
}

/** How steep a normal is still a top: a floor, the ground, a wall's top. */
const upFacing = 0.7;
/** Metres out along the normal a point is read at, so a face's own cell
 *  is the one beside it. */
const nudge = 0.025;
/** Metres in from a floor's edge an aim at its top lays the next floor
 *  beside it; further in, the block under the aim stands. */
const besideMetres = 1;

/** Whether the aim met open ground, not a piece a floor joins. */
const isOnOpenGround = (hit: HomeAimHit) =>
    !hit.deck &&
    !hit.wall &&
    (hit.normal.y > upFacing || hit.isGround === true);

/** The level the point stands on: the plane nearest it on a top, else
 *  the level of the face it met. A floor aimed at the ground, a bank of
 *  the terrain too steep for a top included, takes the plane at or over
 *  it, so the ground covers its top by 5 cm at most; a footing fills the
 *  gap under it. A floor or roof aimed at the upper half of a storey-tall
 *  wall's face takes the wall's top, since a camera on the ground never
 *  meets that 0.2 m top. */
function readAimLevel(hit: HomeAimHit, isDeck: boolean) {
    const isTop = hit.normal.y > upFacing;
    if (isDeck && isOnOpenGround(hit))
        return readLevelOver(hit.point.y - groundOverFloorMetres);
    if (isTop) return readNearestLevel(hit.point.y);
    const level = (hit.point.y - hit.normal.y * nudge) / levelMetres;
    if (isDeck && hit.wall && pieceShapes[hit.wall.piece].isLoadBearing) {
        const span = readPlacedSpan(hit.wall);
        if (level >= span.level + span.levels / 2)
            return span.level + span.levels;
    }
    return Math.floor(level);
}

/** The block beside `deck` toward the edge of it nearest `x`, `z`, or
 *  null where that edge is more than `besideMetres` away. */
function readBlockBeside(deck: PlacedPiece, x: number, z: number) {
    const cells = readFootprint(deck).cells;
    const lowX = Math.min(...cells.map(([cellX]) => cellX));
    const lowZ = Math.min(...cells.map(([, cellZ]) => cellZ));
    const side = blockCells * cellMetres;
    const u = (x - readCellMetres(lowX)) / side;
    const v = (z - readCellMetres(lowZ)) / side;
    const edges: [number, number, number][] = [
        [u, -1, 0],
        [1 - u, 1, 0],
        [v, 0, -1],
        [1 - v, 0, 1],
    ];
    const [share, stepX, stepZ] = edges.reduce((best, edge) =>
        edge[0] < best[0] ? edge : best,
    );
    if (share * side > besideMetres) return null;
    return [lowX + stepX * blockCells, lowZ + stepZ * blockCells] as const;
}

/** Where `piece` goes for an aim that met `hit`, turned `quarterTurns` by
 *  the player: a wall takes its edge from the line it stands on, and
 *  the player's turn flips which face points out. Where `readGround`
 *  gives the ground's height, a floor aimed at open ground goes up to the
 *  lowest level that clears the ground under its highest corner, so a
 *  slope buries no part of it. One joined to a placed piece keeps that
 *  piece's level, and goes up only where the ground would cover all of
 *  it, so the hammer never offers one the room refuses as buried: aimed
 *  low on a wall whose base sank into the ground, or beside a floor where
 *  the ground rises. */
export function aimPiece(
    piece: HomePiece,
    hit: HomeAimHit,
    quarterTurns: number,
    readGround?: (x: number, z: number) => number | undefined,
): HomeAim {
    const shape = pieceShapes[piece];
    const turns = quarterTurns & 3;
    let level = readAimLevel(hit, shape.kind === PieceKind.Deck);
    const { point, normal } = hit;
    if (shape.kind === PieceKind.Wall) {
        const across = point.x / cellMetres;
        const along = point.z / cellMetres;
        const isAlongZ =
            Math.abs(across - Math.round(across)) <=
            Math.abs(along - Math.round(along));
        const width = shape.footprint[0];
        //  Each turn faces the wall's other side out, on the same edge.
        const isFlipped = (turns & 1) !== 0;
        return isAlongZ
            ? readWallAnchor(
                  width,
                  false,
                  Math.round(across),
                  Math.round(along - width / 2),
                  level,
                  isFlipped,
              )
            : readWallAnchor(
                  width,
                  true,
                  Math.round(along),
                  Math.round(across - width / 2),
                  level,
                  isFlipped,
              );
    }
    const x = point.x + normal.x * nudge;
    const z = point.z + normal.z * nudge;
    //  A piece off the block covers the aimed cell from its low corner at
    //  every turn, so a turn keeps a large kiln on the same cells.
    if (!shape.isOnBlock) {
        const [anchorX, anchorZ] = readAnchorFor(
            shape.footprint,
            readCellAt(x),
            readCellAt(z),
            turns,
        );
        return { cell: [anchorX, level, anchorZ], quarterTurns: turns };
    }
    let [lowX, lowZ] = [
        readBlockStart(readCellAt(x)),
        readBlockStart(readCellAt(z)),
    ];
    const isOnDeck =
        shape.kind === PieceKind.Deck &&
        hit.deck !== null &&
        hit.normal.y > upFacing &&
        hit.deck.cell[1] === level;
    if (
        isOnDeck &&
        hit.deck &&
        roofs.has(piece) &&
        floors.has(hit.deck.piece)
    ) {
        //  A roof aimed at a floor's top: over that floor, a storey up,
        //  where the walls on it would carry it.
        const cells = readFootprint(hit.deck).cells;
        lowX = Math.min(...cells.map(([cellX]) => cellX));
        lowZ = Math.min(...cells.map(([, cellZ]) => cellZ));
        level += storeyLevels;
    } else if (isOnDeck && hit.deck) {
        //  Aimed near a deck's edge at the level it would take, the block
        //  beside.
        const beside = readBlockBeside(hit.deck, point.x, point.z);
        if (beside) [lowX, lowZ] = beside;
    }
    const [anchorX, anchorZ] = readAnchorFor(
        shape.footprint,
        lowX,
        lowZ,
        turns,
    );
    const placed: PlacedPiece = {
        piece,
        cell: [anchorX, level, anchorZ],
        quarterTurns: turns,
    };
    if (!readGround) return { cell: placed.cell, quarterTurns: turns };
    const ground = listFloorGround(placed, readGround);
    const lifted = isOnOpenGround(hit)
        ? liftOverGround(placed, ground)
        : liftOutOfGround(placed, ground);
    return { cell: lifted.cell, quarterTurns: turns };
}

/** Metres a piece may lie under the ground over it and still be taken
 *  down: a floor rounded down to its level sat up to half a level, 0.25 m,
 *  under the ground it stands on. */
const groundSkinMetres = 0.3;

/** Metres along the ray within which a hit on the ground's entity is the
 *  terrain: where the ray meets the Landscape's surface alone. A rock of
 *  its own, a prop or a piece names another entity.
 *  ponytail: a ray's hit names the ground's entity for its terrain and the
 *  scenery baked into it alike, with no public flag for the terrain, so a
 *  baked rock within 2 cm of the terrain along the ray reads as the
 *  terrain. A hit that says it met the terrain's own collider would lift
 *  this. */
const terrainHitMetres = 0.02;

/** Metres a piece's hit may stand over its own ground and still count as
 *  under it: a floor flush with the ground. */
const flushMetres = 0.01;

/** Where a ray meets the terrain alone: metres along it, and the ground
 *  entity it meets. */
export interface TerrainMeet<Ground> {
    distance: number;
    ground: Ground;
}

/** Whether a hit on `entity`, `distance` along the ray, is the terrain,
 *  which the ray meets alone at `terrain`, undefined where it meets none. */
export function isTerrainHit<Ground>(
    distance: number,
    entity: Ground,
    terrain: TerrainMeet<Ground> | undefined,
) {
    return (
        terrain !== undefined &&
        entity === terrain.ground &&
        Math.abs(distance - terrain.distance) <= terrainHitMetres
    );
}

/** What take-down reads of each hit: whether it is a piece, where it is,
 *  how far along the ray, the entity it met, and the ground's height at a
 *  spot, undefined off the ground. */
export interface TakeDownReads<Hit, Ground> {
    isPiece: (hit: Hit) => boolean;
    readPoint: (hit: Hit) => { x: number; y: number; z: number };
    readDistance: (hit: Hit) => number;
    readEntity: (hit: Hit) => Ground;
    readGround: (x: number, z: number) => number | undefined;
}

/** Which of a ray's hits, nearest first, take-down aims: the first where
 *  it is a piece, or else, where the ray met the terrain first, the first
 *  piece behind it that lies under its own ground by at most the skin,
 *  such as a floor set a level down. Any other hit in front of the piece
 *  stops the ray: scenery, or a second collider of the ground, which is
 *  scenery baked into it. `terrain` is where the ray meets the terrain
 *  alone, undefined where it meets none. -1 where it aims no piece. */
export function pickTakeDownHit<Hit, Ground>(
    hits: readonly Hit[],
    reads: TakeDownReads<Hit, Ground>,
    terrain?: TerrainMeet<Ground>,
): number {
    const { isPiece, readPoint, readDistance, readEntity, readGround } = reads;
    const first = hits[0];
    if (first === undefined) return -1;
    if (isPiece(first)) return 0;
    if (!isTerrainHit(readDistance(first), readEntity(first), terrain))
        return -1;
    for (let index = 1; index < hits.length; index += 1) {
        const hit = hits[index];
        if (!isPiece(hit)) return -1;
        const { x, y, z } = readPoint(hit);
        const ground = readGround(x, z);
        const isUnderSkin =
            ground !== undefined &&
            y <= ground + flushMetres &&
            y >= ground - groundSkinMetres;
        return isUnderSkin ? index : -1;
    }
    return -1;
}
