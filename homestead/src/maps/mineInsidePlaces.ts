import type { Position } from "@spawnite/engine";
import type { RoadEnd } from "../farm/maps";
import { MineRoom } from "../farm/mineRooms";
import mineInside from "./mineInside.json";

//  The inside's layout lives in two places only: mineInside.json, which
//  draws the rock, the floors and every prop, and this table, which holds
//  the rooms' cells and the places of the pieces the scene's code stands.
//  A layout change moves both here and nowhere else, as minePlaces.ts
//  does for the mountainside. Each room is drawn on its own grid of cells
//  from its north-west corner, as the design page's layouts number them,
//  so a room's row reads straight off its picture.

/** The height of every room's floor: two steps of half a metre. */
export const mineInsideFloorHeight = 1;

/** The inside map's cells across and down: the three rooms apart in
 *  rock, west to east. */
export const mineInsideSize = { columns: 66, rows: 19 } as const;

/** A cell of a room's own grid: its column east and its row south from
 *  the room's north-west corner. */
export type RoomCell = readonly [column: number, row: number];

/** One room's grid on the map: its north-west cell's column and row on
 *  the map, and its size in cells. */
export interface RoomGrid {
    column: number;
    row: number;
    columns: number;
    rows: number;
}

/** Each room's grid on the map, west to east, five cells of rock apart:
 *  the drift's 18 by 11, the workings' 16 by 11 and the gallery's 14 by
 *  11, as the design draws them. */
export const roomGrids = {
    [MineRoom.Drift]: { column: 2, row: 3, columns: 18, rows: 11 },
    [MineRoom.Workings]: { column: 25, row: 3, columns: 16, rows: 11 },
    [MineRoom.Gallery]: { column: 46, row: 3, columns: 14, rows: 11 },
} as const satisfies Record<MineRoom, RoomGrid>;

/** The middle of `cell` of `room`'s grid, on the floor: metres east and
 *  south of the map's middle. */
export function readRoomPoint(
    room: MineRoom,
    [column, row]: RoomCell,
    height = mineInsideFloorHeight,
): Position {
    const grid = roomGrids[room];
    return [
        grid.column + column - mineInsideSize.columns / 2 + 0.5,
        height,
        grid.row + row - mineInsideSize.rows / 2 + 0.5,
    ];
}

/** The map's cell under `room`'s `cell`: its column and row. */
export const readMapCell = (room: MineRoom, [column, row]: RoomCell) =>
    [roomGrids[room].column + column, roomGrids[room].row + row] as const;

/** Where a room's door stands and where the character comes in: the
 *  threshold's middle, between the room's door cells near its south edge,
 *  and the landing at the foot of its tunnel, facing north into the
 *  room. */
export interface RoomDoorway {
    door: Position;
    landing: RoadEnd;
}

/** A room's doorway from the column of its door's west cell: the door
 *  cells on its last row, the landing two rows in, where the tunnel meets
 *  the room. The landing stands `aside` metres east of the tunnel's
 *  middle, where a villager comes in by the same tunnel, and the door
 *  then opens east to the landing's column, as mineInside.json draws it.
 *  The threshold stands in the middle of the door cells, so a straight
 *  walk back from the landing reaches it. The landing stands two rows
 *  off it, past the door's trigger and the farmer's girth, so the
 *  character arrives off the door rather than through it again. */
function readDoorway(
    room: MineRoom,
    westColumn: number,
    aside = 0,
): RoomDoorway {
    const { rows } = roomGrids[room];
    const [x, y, z] = readRoomPoint(room, [westColumn, rows - 1]);
    const westEdge = x - 0.5;
    const eastEdge = Math.max(x + 1.5, x + 1 + aside);
    return {
        door: [(westEdge + eastEdge) / 2, y, z + 0.3],
        landing: { position: [x + 0.5 + aside, y + 0.5, z - 2], facing: 0 },
    };
}

/** The places of the inside's coded pieces, by room. */
export const mineInsidePlaces = {
    rooms: {
        [MineRoom.Drift]: readDoorway(MineRoom.Drift, 6),
        //  Isla comes in by the workings' tunnel, so the farmer lands a
        //  cell and a half east of it.
        [MineRoom.Workings]: readDoorway(MineRoom.Workings, 7, 1.5),
        [MineRoom.Gallery]: readDoorway(MineRoom.Gallery, 6),
    } satisfies Record<MineRoom, RoomDoorway>,
};

//  The design's table of spots: every find stands on a spot with
//  a stable id, of the kind it needs, so a later update adds a row on a
//  free spot and moves nothing. The save keeps each node by its spot's id.
/** What a spot is: a rock cell beside a floor stance, an open floor cell
 *  off the route, a floor cell by water, or a named place in one room. */
export enum SpotKind {
    Wall = "wall",
    Floor = "floor",
    Damp = "damp",
    Landmark = "landmark",
}

/** One spot of a room: its stable id, its kind, its cell on the room's
 *  grid and the floor cell it is worked from, which is its own cell for
 *  a spot on the floor. A free spot may stand the day's geode. */
export interface MineSpot {
    id: string;
    room: MineRoom;
    kind: SpotKind;
    cell: RoomCell;
    stance: RoomCell;
    /** The height of the floor it is worked from.
     *  @defaultValue `mineInsideFloorHeight` */
    height?: number;
    /** Whether the day's geode may stand on it: a free spot.
     *  @defaultValue `false` */
    isGeodeSpot?: boolean;
}

/** A spot of `room`, worked from `stance`, its own cell where none is
 *  given. */
const placeSpot =
    (room: MineRoom) =>
    (
        id: string,
        kind: SpotKind,
        cell: RoomCell,
        stance: RoomCell = cell,
        isGeodeSpot = false,
    ): MineSpot => ({ id, room, kind, cell, stance, isGeodeSpot });

const workingsSpot = placeSpot(MineRoom.Workings);

/** The workings' spots, laid as the design's layout draws them: eight in
 *  the walls for the seams, two on the floor for the boulders, three free
 *  floor spots for the geode, and its landmarks. */
export const workingsSpots = {
    northCoal: workingsSpot(
        "workings-north-coal",
        SpotKind.Wall,
        [4, 0],
        [4, 1],
    ),
    northCopper: workingsSpot(
        "workings-north-copper",
        SpotKind.Wall,
        [7, 0],
        [7, 1],
    ),
    winchCopper: workingsSpot(
        "workings-winch-copper",
        SpotKind.Wall,
        [12, 0],
        [12, 1],
    ),
    westCopper: workingsSpot(
        "workings-west-copper",
        SpotKind.Wall,
        [1, 2],
        [2, 2],
    ),
    winchEastCopper: workingsSpot(
        "workings-winch-east-copper",
        SpotKind.Wall,
        [15, 2],
        [14, 2],
    ),
    westCoal: workingsSpot("workings-west-coal", SpotKind.Wall, [1, 4], [2, 4]),
    //  Its id keeps the name of the south-west wall it was first laid in:
    //  the land save keeps each node's state by its spot's id, so a save
    //  from before the move carries this seam's state to its new place.
    northEastCopper: workingsSpot(
        "workings-south-west-copper",
        SpotKind.Wall,
        [9, 0],
        [9, 1],
    ),
    southEastCopper: workingsSpot(
        "workings-south-east-copper",
        SpotKind.Wall,
        [15, 7],
        [14, 7],
    ),
    //  Each boulder's stance is the floor cell Isla swings from, on the
    //  lane beside it.
    eastBoulder: workingsSpot(
        "workings-east-boulder",
        SpotKind.Floor,
        [14, 5],
        [13, 5],
    ),
    southBoulder: workingsSpot(
        "workings-south-boulder",
        SpotKind.Floor,
        [3, 8],
        [4, 8],
    ),
    freeNorthWest: workingsSpot(
        "workings-free-north-west",
        SpotKind.Floor,
        [3, 1],
        [3, 1],
        true,
    ),
    freeEast: workingsSpot(
        "workings-free-east",
        SpotKind.Floor,
        [14, 3],
        [14, 3],
        true,
    ),
    freeSouth: workingsSpot(
        "workings-free-south",
        SpotKind.Floor,
        [6, 8],
        [6, 8],
        true,
    ),
    rubble: workingsSpot("workings-rubble", SpotKind.Landmark, [2, 5], [3, 5]),
    cache: workingsSpot("workings-cache", SpotKind.Landmark, [1, 5], [2, 5]),
    winch: workingsSpot("workings-winch", SpotKind.Landmark, [13, 1], [12, 1]),
    cart: workingsSpot("workings-cart", SpotKind.Landmark, [11, 8], [11, 7]),
    crate: workingsSpot("workings-crate", SpotKind.Landmark, [9, 9], [9, 8]),
} satisfies Record<string, MineSpot>;

/** Where Isla's crate stands: beside the workings' landing, by her
 *  cart. */
export const workingsCratePlace = readRoomPoint(
    workingsSpots.crate.room,
    workingsSpots.crate.cell,
);

const driftSpot = placeSpot(MineRoom.Drift);

/** The drift's spots, laid as the design's layout draws them (call 8):
 *  four iron seams, three in the far shore's back wall and one by the
 *  door, a coal seam in the back wall beside the west one, four torches set in the rock, five
 *  glowcap patches in the grotto, its cache, and two free spots for the
 *  geode, one of them by the water. */
export const driftSpots = {
    farWestIron: driftSpot(
        "drift-far-west-iron",
        SpotKind.Wall,
        [4, 0],
        [4, 1],
    ),
    farIron: driftSpot("drift-far-iron", SpotKind.Wall, [8, 0], [8, 1]),
    farEastIron: driftSpot(
        "drift-far-east-iron",
        SpotKind.Wall,
        [13, 0],
        [13, 1],
    ),
    //  In the pillar's south face, toward the camera: a side face by its
    //  stance is seen edge-on, as it was in the west wall's foot.
    doorIron: driftSpot("drift-door-iron", SpotKind.Wall, [8, 6], [8, 7]),
    //  Beside the far-west iron seam, in the back wall's south face: the
    //  west wall's east face, where it was first laid, is seen edge-on. Its
    //  id keeps that wall's name, since the land save keeps a node's state
    //  by its spot's id.
    westCoal: driftSpot("drift-west-coal", SpotKind.Wall, [3, 0], [3, 1]),
    //  Each torch is lit from the floor cell named and hangs on its cell's
    //  south face, toward the camera, the door's lit from the tunnel's
    //  mouth beside it.
    doorTorch: driftSpot("drift-door-torch", SpotKind.Wall, [10, 7], [9, 8]),
    bridgeTorch: driftSpot(
        "drift-bridge-torch",
        SpotKind.Wall,
        [11, 5],
        [11, 6],
    ),
    //  Its id keeps the name of the pillar it was first set in, which the
    //  door's seam took: the land save keeps a lit torch by its spot's id.
    westTorch: driftSpot("drift-pillar-torch", SpotKind.Wall, [2, 6], [3, 6]),
    farTorch: driftSpot("drift-far-torch", SpotKind.Wall, [10, 0], [10, 1]),
    grottoWestGlowcaps: driftSpot(
        "drift-grotto-west-glowcaps",
        SpotKind.Damp,
        [14, 5],
    ),
    grottoSouthWestGlowcaps: driftSpot(
        "drift-grotto-south-west-glowcaps",
        SpotKind.Damp,
        [14, 6],
    ),
    grottoNorthGlowcaps: driftSpot(
        "drift-grotto-north-glowcaps",
        SpotKind.Damp,
        [16, 4],
    ),
    grottoEastGlowcaps: driftSpot(
        "drift-grotto-east-glowcaps",
        SpotKind.Damp,
        [16, 5],
    ),
    grottoSouthEastGlowcaps: driftSpot(
        "drift-grotto-south-east-glowcaps",
        SpotKind.Damp,
        [16, 6],
    ),
    cache: driftSpot("drift-cache", SpotKind.Landmark, [15, 6], [15, 5]),
    freeWater: driftSpot(
        "drift-free-water",
        SpotKind.Damp,
        [14, 1],
        [14, 1],
        true,
    ),
    freeWest: driftSpot(
        "drift-free-west",
        SpotKind.Floor,
        [3, 4],
        [3, 4],
        true,
    ),
} satisfies Record<string, MineSpot>;

/** The drift's two runs of stream either side of its bridge, by their
 *  first and last columns, on its rows 2 and 3. */
export const driftStream = {
    rows: [2, 3],
    runs: [
        [2, 8],
        [10, 15],
    ],
} as const;

/** The drift's bridge's column, the far shore's row the far landing
 *  stands on, and the deck's width as the map draws it. */
export const driftBridge = {
    column: 9,
    farRow: 1,
    width: mineInside.props["drift-bridge"].fields.width,
} as const;

const gallerySpot = placeSpot(MineRoom.Gallery);

/** The height of the gallery's ledge, a metre over its lower floor. */
export const galleryLedgeHeight = mineInsideFloorHeight + 1;

/** `spot` worked from the gallery's ledge, or from `height`. */
const onLedge = (spot: MineSpot, height = galleryLedgeHeight): MineSpot => ({
    ...spot,
    height,
});

/** The gallery's spots, laid as the design's layout draws them (call 9):
 *  six amethyst clusters round the ring on both heights, the vein in the
 *  back wall behind the ledge, a stone boulder by the door, the cracked
 *  wall and the niche behind it, and two free spots for the geode, one on
 *  each height, the lower one east of the door's way in, off the
 *  landing. */
export const gallerySpots = {
    northWestCluster: onLedge(
        gallerySpot(
            "gallery-north-west-cluster",
            SpotKind.Wall,
            [2, 1],
            [3, 1],
        ),
    ),
    northEastCluster: onLedge(
        gallerySpot(
            "gallery-north-east-cluster",
            SpotKind.Wall,
            [10, 1],
            [9, 1],
        ),
    ),
    westLedgeCluster: onLedge(
        gallerySpot(
            "gallery-west-ledge-cluster",
            SpotKind.Wall,
            [1, 3],
            [2, 3],
        ),
    ),
    //  Its stance is the east stair's upper tread, half a metre up.
    eastLedgeCluster: onLedge(
        gallerySpot(
            "gallery-east-ledge-cluster",
            SpotKind.Wall,
            [12, 5],
            [11, 5],
        ),
        mineInsideFloorHeight + 0.5,
    ),
    westCluster: gallerySpot(
        "gallery-west-cluster",
        SpotKind.Wall,
        [1, 7],
        [2, 7],
    ),
    eastCluster: gallerySpot(
        "gallery-east-cluster",
        SpotKind.Wall,
        [12, 7],
        [11, 7],
    ),
    vein: onLedge(gallerySpot("gallery-vein", SpotKind.Wall, [6, 0], [6, 1])),
    boulder: gallerySpot("gallery-boulder", SpotKind.Floor, [2, 8]),
    crackedWall: onLedge(
        gallerySpot(
            "gallery-cracked-wall",
            SpotKind.Landmark,
            [11, 2],
            [11, 3],
        ),
    ),
    niche: onLedge(
        gallerySpot("gallery-niche", SpotKind.Landmark, [12, 2], [11, 2]),
    ),
    freeLedge: onLedge(
        gallerySpot(
            "gallery-free-ledge",
            SpotKind.Floor,
            [11, 4],
            [11, 4],
            true,
        ),
    ),
    freeFloor: gallerySpot(
        "gallery-free-floor",
        SpotKind.Floor,
        [9, 8],
        [9, 8],
        true,
    ),
} satisfies Record<string, MineSpot>;

/** The gallery's west stair, two cells wide from its west column, as the
 *  map's `caveStairs` draw it: the floor cell at its foot, and each
 *  tread's row with its rise over the lower floor, the lower first. */
export const galleryWestStair = {
    foot: [2, 7] as RoomCell,
    treads: [
        { row: 6, rise: 0.38 },
        { row: 5, rise: 0.88 },
    ],
} as const;

/** Each room's geode spots, in the order the day's pick reads them. */
export const geodeSpots: Record<MineRoom, readonly MineSpot[]> = {
    [MineRoom.Drift]: Object.values(driftSpots).filter(
        ({ isGeodeSpot }) => isGeodeSpot,
    ),
    [MineRoom.Workings]: Object.values(workingsSpots).filter(
        ({ isGeodeSpot }) => isGeodeSpot,
    ),
    [MineRoom.Gallery]: Object.values(gallerySpots).filter(
        ({ isGeodeSpot }) => isGeodeSpot,
    ),
};

/** The rock face each room keeps to open later into a pocket beside its
 *  route, with nothing else moved: the south face of the workings'
 *  central block, the drift's rock between its bridge and its grotto,
 *  and the gallery's west wall. */
export const roomPockets: Record<MineRoom, RoomCell> = {
    [MineRoom.Workings]: [7, 6],
    [MineRoom.Drift]: [12, 5],
    [MineRoom.Gallery]: [0, 5],
};

/** The yaw that turns a piece facing +z to face one cell's step east
 *  and south, as a cell's neighbour lies: a quarter east to face +x. */
export function readStepYaw(east: number, south: number) {
    if (east !== 0) return (Math.sign(east) * Math.PI) / 2;
    return south < 0 ? Math.PI : 0;
}

/** Where a seam set into the wall of `spot` stands, as the kit's
 *  `ore-seam` does: on the wall's line at the floor's height, its face
 *  turned out toward its stance. */
export function readWallPlace(spot: MineSpot) {
    const [column, row] = spot.cell;
    const [stanceColumn, stanceRow] = spot.stance;
    const east = stanceColumn - column;
    const south = stanceRow - row;
    const [x, y, z] = readRoomPoint(spot.room, spot.cell, spot.height);
    return {
        position: [x + east * 0.5, y, z + south * 0.5] as Position,
        //  The kit's piece faces +z at no turn, which a turn of a quarter
        //  east brings to +x.
        yawRadians: readStepYaw(east, south),
    };
}
