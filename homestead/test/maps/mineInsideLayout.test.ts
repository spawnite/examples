// @vitest-environment node
import { expect, it } from "vitest";
import {
    driftGlowcaps,
    driftTorches,
    mineCaches,
    mineInsideNodes,
    mineSeals,
} from "../../src/farm/mineInside";
import { MineRoom } from "../../src/farm/mineRooms";
import {
    handcartProportions,
    railFields,
    rubbleProportions,
} from "../../src/kits/diorama-village";

import mineInsideMap from "../../src/maps/mineInside.json";
import {
    driftBridge,
    driftSpots,
    driftStream,
    gallerySpots,
    geodeSpots,
    mineInsideFloorHeight,
    mineInsideSize,
    readMapCell,
    roomGrids,
    roomPockets,
    SpotKind,
    mineInsidePlaces,
    readRoomPoint,
    workingsSpots,
    type MineSpot,
    type RoomCell,
} from "../../src/maps/mineInsidePlaces";

//  The design's layout check: every node's stance reachable from
//  its room's door, and the route back open, with every fixture in place:
//  the boulders, the cart, the crate's footprint, the winch, the caches
//  and the seals counted as solid, and no step between two cells taller
//  than the character climbs.

/** The farmer's girth. */
const farmerRadius = 0.3;

/** Each legend character's block, a stair's included. */
const legend: Record<string, string> = Object.fromEntries(
    Object.entries(mineInsideMap.legend).map(([mark, entry]) => [
        mark,
        typeof entry === "string" ? entry : entry.block,
    ]),
);

/** The block under `cell` of `room`. */
function readBlock(room: MineRoom, cell: RoomCell) {
    const [column, row] = readMapCell(room, cell);
    return legend[mineInsideMap.cells[row]?.[column] ?? ""];
}

/** Each map row's heights in metres, from its steps of half a metre. */
const heightRows = mineInsideMap.heights.map((line) =>
    line.includes(" ")
        ? line.split(" ").map((steps) => Number(steps) / 2)
        : line.split("").map((steps) => parseInt(steps, 36) / 2),
);

/** The ground's height under `cell` of `room`. */
function readHeight(room: MineRoom, cell: RoomCell) {
    const [column, row] = readMapCell(room, cell);
    return heightRows[row]?.[column] ?? NaN;
}

/** The blocks a character walks on. */
const walkedBlocks = new Set(["caveFloor", "caveRim", "caveStairs"]);

/** The highest step a character walks up with no stair: one step. */
const stepHeight = 0.5;

/** Whether `cell` of the drift is under its bridge's deck. */
const isUnderBridge = (room: MineRoom, [column, row]: RoomCell) =>
    room === MineRoom.Drift &&
    column === driftBridge.column &&
    (driftStream.rows as readonly number[]).includes(row);

const key = ([column, row]: RoomCell) => `${column},${row}`;

/** The cell of `room`'s grid under the map point `x`, `z`. */
const readCellAt = (room: MineRoom, x: number, z: number): RoomCell => [
    Math.floor(x + mineInsideSize.columns / 2) - roomGrids[room].column,
    Math.floor(z + mineInsideSize.rows / 2) - roomGrids[room].row,
];

/** The cell of `room`'s grid its landing stands on. */
const readLandingCell = (room: MineRoom) => {
    const [x, , z] = mineInsidePlaces.rooms[room].landing.position;
    return readCellAt(room, x, z);
};

/** `room`'s cells a character walks from its landing, where a crossing
 *  stands them, with every fixture in `solid` standing solid. The
 *  bridge's deck carries the character over the drift's stream, at the
 *  shores' height. */
function walkFromDoor(
    room: MineRoom,
    solid: readonly MineSpot[],
    { bridge = true }: { bridge?: boolean } = {},
) {
    const blocked = new Set([
        ...solid.map(({ cell }) => key(cell)),
        ...(room === MineRoom.Workings ? readCartCells().map(key) : []),
    ]);
    const { columns, rows } = roomGrids[room];
    const landing = readLandingCell(room);
    expect(blocked.has(key(landing))).toBe(false);
    const reached = new Set([key(landing)]);
    const queue: RoomCell[] = [landing];
    const readWalkHeight = (cell: RoomCell) =>
        isUnderBridge(room, cell)
            ? mineInsideFloorHeight
            : readHeight(room, cell);
    for (const [column, row] of queue)
        for (const [east, south] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ] as const) {
            const next: RoomCell = [column + east, row + south];
            if (next[0] < 0 || next[1] < 0 || next[0] >= columns) continue;
            if (next[1] >= rows || reached.has(key(next))) continue;
            if (blocked.has(key(next))) continue;
            const isDeck = bridge && isUnderBridge(room, next);
            if (!isDeck && !walkedBlocks.has(readBlock(room, next) ?? ""))
                continue;
            const rise = Math.abs(
                readWalkHeight(next) - readWalkHeight([column, row]),
            );
            if (rise > stepHeight) continue;
            reached.add(key(next));
            queue.push(next);
        }
    return reached;
}

/** The workings' cells Isla's cart covers, as mineInside.json places
 *  it: its own, and the one its shafts reach into, 1.45 m out along its
 *  front, which faces -z at no turn. */
function readCartCells(): RoomCell[] {
    const cart = mineInsideMap.props["workings-cart"];
    const [x, z] = cart.position;
    //  A prop's yaw is in degrees, as the map's schema reads it.
    const yaw = ((cart.yaw ?? 0) * Math.PI) / 180;
    const reach = 1.45;
    const toCell = (pointX: number, pointZ: number): RoomCell => [
        Math.floor(pointX + mineInsideSize.columns / 2) -
            roomGrids[MineRoom.Workings].column,
        Math.floor(pointZ + mineInsideSize.rows / 2) -
            roomGrids[MineRoom.Workings].row,
    ];
    return [
        toCell(x ?? 0, z ?? 0),
        toCell(
            (x ?? 0) - Math.sin(yaw) * reach,
            (z ?? 0) - Math.cos(yaw) * reach,
        ),
    ];
}

/** Each room's fixtures, counted solid: its boulders, its caches, its
 *  seals, and the workings' cart, crate and winch. */
const fixtures: Record<MineRoom, readonly MineSpot[]> = {
    [MineRoom.Workings]: [
        workingsSpots.eastBoulder,
        workingsSpots.southBoulder,
        workingsSpots.cart,
        workingsSpots.crate,
        workingsSpots.winch,
        workingsSpots.rubble,
    ],
    [MineRoom.Drift]: [driftSpots.cache],
    [MineRoom.Gallery]: [
        gallerySpots.boulder,
        gallerySpots.crackedWall,
        gallerySpots.niche,
    ],
};

/** Every place a press is worked from in `room` that is no node's: the
 *  drift's torches and glowcap patches. */
const listOtherStances = (room: MineRoom): MineSpot[] =>
    [...driftTorches, ...driftGlowcaps].filter((spot) => spot.room === room);

/** Whether `reached` holds every node's stance in `room`, a floor node
 *  worked from beside it, and each other press's. */
function expectEveryStance(room: MineRoom, reached: ReadonlySet<string>) {
    for (const { spot } of mineInsideNodes) {
        if (spot.room !== room) continue;
        if (spot.kind === SpotKind.Floor) {
            const [column, row] = spot.cell;
            const beside = [
                [column + 1, row],
                [column - 1, row],
                [column, row + 1],
                [column, row - 1],
            ] as const;
            expect(
                beside.some((cell) => reached.has(key(cell))),
                spot.id,
            ).toBe(true);
            continue;
        }
        expect(reached.has(key(spot.stance)), spot.id).toBe(true);
    }
    for (const spot of listOtherStances(room))
        expect(reached.has(key(spot.stance)), spot.id).toBe(true);
}

it.each(Object.values(MineRoom))(
    "reaches every stance in the %s from its door with each of its geode spots standing solid in turn",
    (room) => {
        for (const geode of geodeSpots[room]) {
            const reached = walkFromDoor(room, [...fixtures[room], geode]);
            expectEveryStance(room, reached);
            const [column, row] = geode.cell;
            //  The geode itself is worked from a floor cell beside it.
            expect(
                [
                    [column + 1, row],
                    [column - 1, row],
                    [column, row + 1],
                    [column, row - 1],
                ].some(([east, south]) =>
                    reached.has(key([east ?? 0, south ?? 0])),
                ),
                geode.id,
            ).toBe(true);
        }
    },
);

it.each(Object.values(MineRoom))(
    "reaches every node's stance in the %s from its door, with every fixture in place",
    (room) => {
        const reached = walkFromDoor(room, fixtures[room]);
        expectEveryStance(room, reached);
        for (const cache of mineCaches) {
            if (cache.spot.room !== room) continue;
            const cleared = fixtures[room].filter(
                (spot) => spot !== cache.sealedBy && spot !== cache.spot,
            );
            expect(
                walkFromDoor(room, cleared).has(key(cache.spot.stance)),
                cache.spot.id,
            ).toBe(true);
        }
    },
);

it("sets every seam, cluster and the vein into rock beside its floor stance, at its stance's height", () => {
    for (const { spot } of mineInsideNodes) {
        if (spot.kind !== SpotKind.Wall) continue;
        expect(readBlock(spot.room, spot.cell), spot.id).toBe("caveRock");
        expect(
            walkedBlocks.has(readBlock(spot.room, spot.stance) ?? ""),
            spot.id,
        ).toBe(true);
        expect(readHeight(spot.room, spot.stance), spot.id).toBe(
            spot.height ?? mineInsideFloorHeight,
        );
        const [column, row] = spot.cell;
        const [stanceColumn, stanceRow] = spot.stance;
        expect(
            Math.abs(column - stanceColumn) + Math.abs(row - stanceRow),
        ).toBe(1);
    }
});

it("sets the drift's door seam in a south face, which the play camera looks at, with no torch on it", () => {
    //  The camera looks north and follows the farmer, so a side face by
    //  the farmer's stance is seen edge-on, the seam behind its own rock.
    const { cell, stance } = driftSpots.doorIron;
    expect(stance).toEqual([cell[0], cell[1] + 1]);
    //  A torch on the near shore hangs on its own cell's south face.
    for (const torch of driftTorches)
        expect(torch.cell, torch.id).not.toEqual(cell);
});

it("sets each of the drift's seams in a south face, which the play camera looks at", () => {
    const seams = [
        driftSpots.farWestIron,
        driftSpots.farIron,
        driftSpots.farEastIron,
        driftSpots.doorIron,
        driftSpots.westCoal,
    ];
    for (const { id, cell, stance } of seams)
        expect(stance, id).toEqual([cell[0], cell[1] + 1]);
});

it.each([
    [MineRoom.Workings, 3],
    [MineRoom.Drift, 2],
    [MineRoom.Gallery, 2],
] as const)(
    "keeps the %s's %i geode spots on open floor its door reaches, at their own height",
    (room, count) => {
        const reached = walkFromDoor(room, fixtures[room]);
        expect(geodeSpots[room]).toHaveLength(count);
        //  Never the landing a crossing stands the farmer on, nor the
        //  straight way in from the door's two cells to it.
        const [landingColumn, landingRow] = readLandingCell(room);
        const doorColumns = [landingColumn - 1, landingColumn];
        for (const spot of geodeSpots[room]) {
            const [column, row] = spot.cell;
            expect(
                doorColumns.includes(column) && row >= landingRow,
                spot.id,
            ).toBe(false);
            expect(reached.has(key(spot.cell)), spot.id).toBe(true);
            expect(readHeight(room, spot.cell), spot.id).toBe(
                spot.height ?? mineInsideFloorHeight,
            );
        }
    },
);

it("crosses the drift's stream only by its bridge: the far shore's seams are out of reach without it", () => {
    const room = MineRoom.Drift;
    const withBridge = walkFromDoor(room, fixtures[room]);
    const withoutBridge = walkFromDoor(room, fixtures[room], {
        bridge: false,
    });
    for (const spot of [
        driftSpots.farWestIron,
        driftSpots.farIron,
        driftSpots.farEastIron,
        driftSpots.westCoal,
        driftSpots.farTorch,
    ]) {
        expect(withBridge.has(key(spot.stance)), spot.id).toBe(true);
        expect(withoutBridge.has(key(spot.stance)), spot.id).toBe(false);
    }
    //  The stream's water stands a metre down in each run either side of
    //  the bridge, under its seals.
    for (const [first, last] of driftStream.runs)
        for (const row of driftStream.rows)
            for (let column = Math.max(first, 2); column <= last; column++) {
                expect(readBlock(room, [column, row])).toBe("caveStream");
                expect(readHeight(room, [column, row])).toBe(
                    mineInsideFloorHeight - 1,
                );
            }
});

it("climbs to the gallery's ledge only by its two stairs, and seals the niche behind its cracked wall", () => {
    const room = MineRoom.Gallery;
    const reached = walkFromDoor(room, fixtures[room]);
    expect(reached.has(key(gallerySpots.vein.stance))).toBe(true);
    const westStair: RoomCell[] = [
        [2, 6],
        [3, 6],
    ];
    const eastStair: RoomCell[] = [
        [10, 6],
        [11, 6],
    ];
    for (const [shut, open] of [
        [westStair, eastStair],
        [eastStair, westStair],
    ]) {
        for (const cell of open)
            expect(readBlock(room, cell)).toBe("caveStairs");
        //  The other stair alone reaches the ledge.
        const withOneStair = walkFromDoor(room, [
            ...fixtures[room],
            ...shut.map((cell) => ({ ...gallerySpots.boulder, cell })),
        ]);
        expect(withOneStair.has(key(gallerySpots.vein.stance))).toBe(true);
    }
    const noStairs = walkFromDoor(room, [
        ...fixtures[room],
        ...[...westStair, ...eastStair].map((cell) => ({
            ...gallerySpots.boulder,
            cell,
        })),
    ]);
    expect(noStairs.has(key(gallerySpots.vein.stance))).toBe(false);
    expect(reached.has(key(gallerySpots.niche.stance))).toBe(false);
    expect(readBlock(room, [6, 4])).toBe("chasm");
});

/** The kit rail's gauge, which the workings' rail keeps. */
const railGauge = railFields.parse({}).gauge;

/** A standard crate's side, which the crate's place keeps room for. */
const crateSide = 0.9;

it("keeps Isla's cart off the crate's place, the landing and the rail", () => {
    const cells = readCartCells().map(key);
    expect(cells[0]).toBe(key(workingsSpots.cart.cell));
    for (const spot of [workingsSpots.crate, workingsSpots.winch])
        expect(cells).not.toContain(key(spot.cell));
    expect(cells).not.toContain(key(readLandingCell(MineRoom.Workings)));
    //  The cart's bed, which its collider covers, turned a quarter, stays
    //  clear of a crate on the cell beside it.
    const cart = mineInsideMap.props["workings-cart"];
    const [cartX = 0, cartZ = 0] = cart.position;
    const [crateX, , crateZ] = readRoomPoint(
        MineRoom.Workings,
        workingsSpots.crate.cell,
    );
    //  The bed's square collider, turned by the cart's yaw, reaches this
    //  far along each axis.
    const yaw = ((cart.yaw ?? 0) * Math.PI) / 180;
    const bedHalf =
        ((handcartProportions.width + 0.3) / 2) *
        (Math.abs(Math.cos(yaw)) + Math.abs(Math.sin(yaw)));
    const gapX = Math.abs(cartX - crateX) - bedHalf - crateSide / 2;
    const gapZ = Math.abs(cartZ - crateZ) - bedHalf - crateSide / 2;
    expect(Math.max(gapX, gapZ)).toBeGreaterThan(0.05);
    //  Its shafts, 0.9 m past the bed, stop short of the rail's nearer
    //  rail.
    const rail = mineInsideMap.props["workings-rail"];
    const shaftTip =
        (cartX ?? 0) +
        handcartProportions.length / 2 +
        handcartProportions.shaft.reach;
    expect((rail.position[0] ?? 0) - railGauge / 2 - shaftTip).toBeGreaterThan(
        0,
    );
});

it.each(Object.values(MineRoom))(
    "stands the %s's landing and door on open floor",
    (room) => {
        const { door, landing } = mineInsidePlaces.rooms[room];
        expect(readBlock(room, readLandingCell(room))).toBe("caveFloor");
        expect(readBlock(room, readCellAt(room, door[0], door[2]))).toBe(
            "caveFloor",
        );
        //  A stub's heap of rubble stands clear of the farmer at its
        //  landing.
        const heap = Object.values(mineInsideMap.props).find(
            (prop) =>
                prop.kind === "rubble" &&
                Math.abs((prop.position[0] ?? 0) - landing.position[0]) < 1.5,
        );
        if (!heap) return;
        const [heapX = 0, heapZ = 0] = heap.position;
        const fields = "fields" in heap ? heap.fields : undefined;
        const width = fields && "width" in fields ? fields.width : 1;
        const halfX = width / 2;
        const halfZ = rubbleProportions.depth / 2;
        const outX = Math.max(0, Math.abs(landing.position[0] - heapX) - halfX);
        const outZ = Math.max(0, Math.abs(landing.position[2] - heapZ) - halfZ);
        expect(Math.hypot(outX, outZ)).toBeGreaterThan(farmerRadius);
    },
);

it("seals the alcove's cache behind the rubble, and opens it once the rubble clears", () => {
    const room = MineRoom.Workings;
    const cache = workingsSpots.cache;
    expect(walkFromDoor(room, fixtures[room]).has(key(cache.stance))).toBe(
        false,
    );
    const cleared = fixtures[room].filter(
        (spot) => spot !== workingsSpots.rubble,
    );
    expect(walkFromDoor(room, cleared).has(key(cache.stance))).toBe(true);
    expect(readBlock(room, cache.cell)).toBe("caveFloor");
    expect(mineSeals.map(({ spot }) => spot.id)).toEqual([
        workingsSpots.rubble.id,
        gallerySpots.crackedWall.id,
    ]);
});

it.each([
    [MineRoom.Workings, 82],
    [MineRoom.Drift, 64],
    [MineRoom.Gallery, 58],
] as const)(
    "keeps the %s's pocket in rock, and its %i floor and fixture cells as the design counts them",
    (room, count) => {
        expect(readBlock(room, roomPockets[room])).toBe("caveRock");
        expect(mineInsideMap.cells).toHaveLength(mineInsideSize.rows);
        const { columns, rows } = roomGrids[room];
        let floors = 0;
        for (let row = 0; row < rows; row++)
            for (let column = 0; column < columns; column++)
                if (
                    walkedBlocks.has(readBlock(room, [column, row]) ?? "") ||
                    isUnderBridge(room, [column, row])
                )
                    floors++;
        expect(floors, room).toBe(count);
    },
);

it("counts each room's nodes as the design does", () => {
    const counts: Record<string, Record<string, number>> = {};
    for (const { node, spot } of mineInsideNodes) {
        const room = (counts[spot.room] ??= {});
        room[node] = (room[node] ?? 0) + 1;
    }
    expect(counts).toEqual({
        [MineRoom.Workings]: {
            "copper-seam": 6,
            "coal-seam": 2,
            boulder: 2,
        },
        [MineRoom.Drift]: { "iron-seam": 4, "coal-seam": 1 },
        [MineRoom.Gallery]: {
            "amethyst-cluster": 6,
            vein: 1,
            boulder: 1,
        },
    });
    const ids = mineInsideNodes.map(({ spot }) => spot.id);
    expect(new Set(ids).size).toBe(ids.length);
});
