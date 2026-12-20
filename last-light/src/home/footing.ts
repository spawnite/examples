import type { HomeCollider } from "./kit";
import {
    listCornerMetres,
    PieceKind,
    pieceShapes,
    readLevelMetres,
    readLevelOver,
    readPieceCentre,
    type PlacedPiece,
} from "./layout";
import { HomePiece } from "./pieces";
import {
    groundProbeAboveMetres,
    groundReachMetres,
    listProbePoints,
    readSupport,
    Support,
    type GroundProbe,
} from "./structure";

//  What a piece that stands on the ground draws under it: a footing down
//  to the ground under its foot. The lattice's levels are half a metre
//  apart, and the ground probe holds a piece up to 0.6 m over the ground,
//  so a chest or a kiln placed on the ground stood up to that far over it,
//  with a gap under it. The piece and its collider keep their place, so
//  what a player sees of it is what blocks them, and the footing fills the
//  gap. A floor laid on the ground takes the plane at or over the ground,
//  so the ground never covers it, and stands on a footing the same way
//  where the ground alone holds it.
//  ponytail: the building kit snaps every piece to the lattice's levels and
//  has no mode that keeps a piece at the height it was aimed at and draws
//  its base down to the ground, so the game draws the gap's fill under the
//  piece. A stand mode in the kit would lift this.

/** The pieces that draw a footing down to the ground under them, a floor
 *  only where the ground alone holds it. A wall or a roof stands on its
 *  own lattice line. */
const groundStanding: ReadonlySet<HomePiece> = new Set([
    HomePiece.Chest,
    HomePiece.CraftingTable,
    HomePiece.Kiln,
    HomePiece.LargeKiln,
    HomePiece.Torch,
    HomePiece.Fence,
    HomePiece.Gate,
    HomePiece.GardenBed,
    HomePiece.Floor,
]);

/** Whether `piece` draws a footing down to the ground under its foot. */
export const standsOnGround = (piece: HomePiece) => groundStanding.has(piece);

/** The most metres a footing reaches down: past the probe's 0.6 m, the
 *  half level its place rounds by and a slope across its foot. */
const mostDrop = 2;

/** The most metres under a floor's top the ground may lie at a corner of
 *  its foot: its boards' depth and the deepest footing under them. */
export const deepestFootingMetres = 0.25 + mostDrop;

/** What a piece stands on: the height of its place, the ground's heights
 *  under its foot's corners and middle, and whether a floor's or a roof's
 *  top at its place holds it. */
export interface PieceFoot {
    placeY: number;
    groundHeights: readonly number[];
    isOnDeck?: boolean;
}

/** Metres from a piece's place down to the ground under its lowest
 *  corner, as zero or less: its footing's depth, zero on a deck or where
 *  the ground reaches its foot. On a slope the footing's uphill side
 *  stands in the ground. */
export function readGroundDrop({
    placeY,
    groundHeights,
    isOnDeck = false,
}: PieceFoot): number {
    if (isOnDeck || groundHeights.length === 0) return 0;
    const lowest = Math.min(...groundHeights);
    return Math.max(-mostDrop, Math.min(0, lowest - placeY));
}

const noGround: GroundProbe = () => false;

/** Metres from a piece's place to the underside of `colliders`, as zero
 *  or less: where its footing starts. A floor's boards hang a quarter
 *  metre under its place, so its footing starts under them. */
export function readFootTop(colliders: readonly HomeCollider[]): number {
    let top = 0;
    for (const { shape, offset } of colliders)
        top = Math.min(top, (offset?.[1] ?? 0) - shape.size[1] / 2);
    return top;
}

/** Whether a wall among `others` holds `floor`: its top at the floor's
 *  level, along an edge or the middle line of its foot. */
export function isOnWalls(floor: PlacedPiece, others: readonly PlacedPiece[]) {
    const walls = others
        .filter((other) => pieceShapes[other.piece].kind === PieceKind.Wall)
        .map((placed) => ({ placed, support: Support.Held }));
    return readSupport(floor, walls, noGround) === Support.Held;
}

/** Whether the terrain holds `floor` as the support rule's ground probe
 *  would: the terrain under one of its probe points between the probe's
 *  start over its top and its reach under it. `readGround` is undefined off the ground. A rock
 *  the probe meets holds the floor too, but is no terrain to stand a
 *  footing on. */
export function isTerrainHolding(
    floor: PlacedPiece,
    readGround: (x: number, z: number) => number | undefined,
): boolean {
    return listProbePoints(floor).some(([x, y, z]) => {
        const height = readGround(x, z);
        return (
            height !== undefined &&
            height >= y - groundReachMetres &&
            height <= y + groundProbeAboveMetres
        );
    });
}

/** Whether the ground alone holds `floor`: the terrain holds it,
 *  `isGroundHeld` as `isTerrainHolding` reads it, and no wall among
 *  `others` is under it. Only such a floor stands on a footing: an upper floor, one a
 *  floor beside it reaches to, or one on walls stands on what holds it. */
export function isFloorOnGroundAlone(
    floor: PlacedPiece,
    isGroundHeld: boolean,
    others: readonly PlacedPiece[],
): boolean {
    return isGroundHeld && !isOnWalls(floor, others);
}

/** Whether `floor` would need a footing deeper than one reaches: the
 *  ground under a corner of its foot, `groundHeights` as its footing reads
 *  them, lies more than `deepestFootingMetres` under its top. */
export function isFootingTooDeep(
    floor: PlacedPiece,
    groundHeights: readonly number[],
): boolean {
    if (floor.piece !== HomePiece.Floor || groundHeights.length === 0)
        return false;
    const top = readLevelMetres(floor.cell[1]);
    return Math.min(...groundHeights) < top - deepestFootingMetres;
}

/** Metres the ground may stand over a floor's top and leave it seen: the
 *  boards' grain shows through a few centimetres of grass. */
export const groundOverFloorMetres = 0.05;

/** Whether the ground covers `floor`: at every point its footing reads,
 *  `ground` in the order `listFloorFootPoints` gives, the ground stands
 *  more than `groundOverFloorMetres` over its top, so no board shows. A
 *  point with no ground, off the map, leaves the floor seen there. */
export function isFloorBuried(
    floor: PlacedPiece,
    ground: readonly (number | undefined)[],
): boolean {
    if (floor.piece !== HomePiece.Floor || ground.length === 0) return false;
    const top = readLevelMetres(floor.cell[1]);
    return ground.every(
        (height) =>
            height !== undefined && height > top + groundOverFloorMetres,
    );
}

/** `floor` a level up at a time until the ground under its foot, `ground`
 *  as `isFloorBuried` reads it, no longer covers it: the lowest level the
 *  ground leaves it seen at. */
export function liftOutOfGround(
    floor: PlacedPiece,
    ground: readonly (number | undefined)[],
): PlacedPiece {
    let lifted = floor;
    while (isFloorBuried(lifted, ground)) {
        const [x, level, z] = lifted.cell;
        lifted = { ...lifted, cell: [x, level + 1, z] };
    }
    return lifted;
}

/** `floor` at the lowest level whose top the ground stands over by at most
 *  `groundOverFloorMetres` at every point of its foot, never under the
 *  level it has: a floor laid on a slope shows whole, and its footing
 *  fills its low side. `ground` as `isFloorBuried` reads it. */
export function liftOverGround(
    floor: PlacedPiece,
    ground: readonly (number | undefined)[],
): PlacedPiece {
    if (floor.piece !== HomePiece.Floor) return floor;
    const [x, level, z] = floor.cell;
    let over = level;
    for (const height of ground)
        if (height !== undefined)
            over = Math.max(
                over,
                readLevelOver(height - groundOverFloorMetres),
            );
    return over === level ? floor : { ...floor, cell: [x, over, z] };
}

/** The ground's height at each point `floor`'s footing reads, in the
 *  order `listFloorFootPoints` gives, undefined where `readGround` finds
 *  none. */
export function listFloorGround(
    floor: PlacedPiece,
    readGround: (x: number, z: number) => number | undefined,
): (number | undefined)[] {
    return listFloorFootPoints(floor).map(([x, z]) => readGround(x, z));
}

/** Where a floor's footing reads the ground, in metres: the middle and
 *  the corners of its block, the points `listFootCorners` gives for its
 *  boards, which cover the block. */
export function listFloorFootPoints(floor: PlacedPiece): [number, number][] {
    const [x, , z] = readPieceCentre(floor);
    return [[x, z], ...listCornerMetres(floor)];
}

/** The ground's heights under a piece's foot, its corners and middle,
 *  for a piece whose middle stands at `x`, `z`: what its footing draws
 *  down to and what the footing rule judges. `readGround` is undefined
 *  off the ground. */
export function listFootGroundHeights(
    { x, z }: { x: number; z: number },
    colliders: readonly HomeCollider[],
    quarterTurns: number,
    readGround: (x: number, z: number) => number | undefined,
): number[] {
    const heights: number[] = [];
    for (const [dx, dz] of listFootCorners(colliders, quarterTurns)) {
        const height = readGround(x + dx, z + dz);
        if (height !== undefined) heights.push(height);
    }
    return heights;
}

/** The half sizes of the box round `colliders`, centred on the piece's
 *  middle, along the piece's own x and z. */
export function readFootBox(colliders: readonly HomeCollider[]) {
    let halfX = 0;
    let halfZ = 0;
    for (const { shape, offset } of colliders) {
        const [sizeX, , sizeZ] = shape.size;
        const [atX, , atZ] = offset ?? [0, 0, 0];
        halfX = Math.max(halfX, Math.abs(atX) + sizeX / 2);
        halfZ = Math.max(halfZ, Math.abs(atZ) + sizeZ / 2);
    }
    return { halfX, halfZ };
}

/** One footing's box: its middle along the piece's own x and z, and its
 *  half sizes along each. */
export interface FootingBox {
    x: number;
    z: number;
    halfX: number;
    halfZ: number;
}

/** Metres a collider's side spans at most to count as a post. */
const postSide = 0.25;

/** The boxes a piece's footing draws, along the piece's own x and z: a
 *  gate's under its posts alone, since its leaf swings over an open
 *  threshold the player walks through, and else one box round all of
 *  `colliders`. */
export function listFootingBoxes(
    piece: HomePiece,
    colliders: readonly HomeCollider[],
): FootingBox[] {
    if (piece === HomePiece.Gate)
        return colliders
            .filter(
                ({ shape }) =>
                    shape.size[0] <= postSide && shape.size[2] <= postSide,
            )
            .map(({ shape, offset }) => ({
                x: offset?.[0] ?? 0,
                z: offset?.[2] ?? 0,
                halfX: shape.size[0] / 2,
                halfZ: shape.size[2] / 2,
            }));
    return [{ x: 0, z: 0, ...readFootBox(colliders) }];
}

/** The corners of a piece's foot and its middle, in metres from its place
 *  along the world's x and z, turned `quarterTurns`: the box round its
 *  `colliders`, each centred on the piece's middle. */
export function listFootCorners(
    colliders: readonly HomeCollider[],
    quarterTurns: number,
): [number, number][] {
    let { halfX, halfZ } = readFootBox(colliders);
    if ((quarterTurns & 1) !== 0) [halfX, halfZ] = [halfZ, halfX];
    return [
        [0, 0],
        [-halfX, -halfZ],
        [halfX, -halfZ],
        [-halfX, halfZ],
        [halfX, halfZ],
    ];
}

/** Whether a piece other than the ground holds `placed` among `others`,
 *  by the home's support rule: a floor's or a roof's top under any cell
 *  of its foot or beside its span, edges included, or a wall under a
 *  wall. Such a piece draws no footing. */
export function isHeldByPieces(
    placed: PlacedPiece,
    others: readonly PlacedPiece[],
): boolean {
    const held = others.map((other) => ({
        placed: other,
        support: Support.Held,
    }));
    return readSupport(placed, held, noGround) !== Support.None;
}

/** Cells round a piece's own, each way, where a piece that holds it can
 *  stand: a floor's block and a wall's span reach two cells from their
 *  own, and so does a large kiln's foot. */
const holderReach = 4;

/** The pieces of a home that can hold another, its floors, roofs and
 *  walls, by their cell's x and z. */
export type HolderIndex = ReadonlyMap<number, readonly PlacedPiece[]>;

/** One number for the column of cells at `x` and `z`: a map's cells lie
 *  well inside a million either way. */
const readColumnKey = (x: number, z: number) => x * 2_000_003 + z;

/** `pieces`' holders by cell, built once a home changes, so each footing
 *  reads the holders near it rather than the whole home. */
export function indexHolders(pieces: readonly PlacedPiece[]): HolderIndex {
    const index = new Map<number, PlacedPiece[]>();
    for (const placed of pieces) {
        if (pieceShapes[placed.piece].kind === PieceKind.Inside) continue;
        const key = readColumnKey(placed.cell[0], placed.cell[2]);
        const column = index.get(key);
        if (column) column.push(placed);
        else index.set(key, [placed]);
    }
    return index;
}

/** Whether a piece of `index` holds `placed`, as `isHeldByPieces` reads
 *  among the whole home: the same answer from the holders near it. */
export function isHeldAmong(placed: PlacedPiece, index: HolderIndex): boolean {
    return isHeldByPieces(placed, listNearHolders(placed, index));
}

/** The holders of `index` near enough to hold `placed`, itself left out. */
export function listNearHolders(
    placed: PlacedPiece,
    index: HolderIndex,
): PlacedPiece[] {
    const [x, , z] = placed.cell;
    const near: PlacedPiece[] = [];
    for (let dx = -holderReach; dx <= holderReach; dx++)
        for (let dz = -holderReach; dz <= holderReach; dz++)
            for (const other of index.get(readColumnKey(x + dx, z + dz)) ?? [])
                if (!isSamePiece(other, placed)) near.push(other);
    return near;
}

/** Whether `a` and `b` are one piece: its name at its cell. */
const isSamePiece = (a: PlacedPiece, b: PlacedPiece) =>
    a.piece === b.piece &&
    a.cell[0] === b.cell[0] &&
    a.cell[1] === b.cell[1] &&
    a.cell[2] === b.cell[2];
