import {
    readPlayerId,
    TransformTrait,
    type AuthoritativeStep,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { placePiece } from "@spawnite/engine/building";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { homePieces } from "../home/kit";
import {
    blockCells,
    pieceShapes,
    readAnchorFor,
    readBlockStart,
    readCellAt,
    readNearestLevel,
    readWallAnchor,
    storeyLevels,
    type PlacedPiece,
} from "../home/layout";
import { listFloorFootPoints } from "../home/footing";
import { linkPieceLantern } from "../home/settle";
import { Facing, HomePiece } from "../home/pieces";
import { readGroundHeight } from "../night/ground";
import { findSenderHome, raiseHome } from "./home";
import { PlaytestRefusal } from "./playtest";

//  Homes a roof is judged on: the same 8 m home under gable roofs and
//  under two facing single slopes, a cabin with a porch roofed by a single
//  slope, and a two-storey house with a lean-to, placed through the
//  building rule east of the sender's lantern as the furnished cabin is.

/** The homes the play tools stand for a look at the roofs. */
export enum RoofHome {
    /** Four blocks under gable roofs, their ends boarded. */
    Gables = "gables",
    /** The same four blocks under two single slopes that meet. */
    Slopes = "slopes",
    /** A cabin of two blocks under gable roofs, with a porch in front
     *  under single slopes that rise to its wall. */
    Porch = "porch",
    /** Two storeys of two blocks under gable roofs, a ramp inside, and a
     *  lean-to on its east end under a single slope. */
    TwoStorey = "two-storey",
    /** One block walled in under one gable roof. */
    Box1x1 = "box-1x1",
    /** Three blocks in a row walled in under a row of gable roofs. */
    Box3x1 = "box-3x1",
    /** Three by three blocks walled in under three rows of gable roofs. */
    Box3x3 = "box-3x3",
}

/** The blocks along x and z of each walled box. */
const boxSizes: Partial<Record<RoofHome, readonly [number, number]>> = {
    [RoofHome.Box1x1]: [1, 1],
    [RoofHome.Box3x1]: [3, 1],
    [RoofHome.Box3x3]: [3, 3],
};

/** A box of `wide` by `deep` blocks from `x`, `z`: its floors, its walls
 *  round it with a doorway at the south-west, and a row of gable roofs
 *  over each row of blocks, as a player roofs it today. */
function listBox(
    x: number,
    z: number,
    wide: number,
    deep: number,
    level: number,
): PlacedPiece[] {
    const b = blockCells;
    const pieces: PlacedPiece[] = [];
    for (let across = 0; across < wide; across++)
        for (let along = 0; along < deep; along++)
            pieces.push(
                block(HomePiece.Floor, x + across * b, z + along * b, level),
            );
    for (let across = 0; across < wide; across++) {
        pieces.push(
            wall(
                across === 0 ? HomePiece.Doorway : HomePiece.Wall,
                true,
                z,
                x + across * b,
                level,
            ),
            wall(HomePiece.Wall, true, z + deep * b, x + across * b, level),
        );
    }
    for (let along = 0; along < deep; along++)
        pieces.push(
            wall(HomePiece.Wall, false, x, z + along * b, level),
            wall(HomePiece.Wall, false, x + wide * b, z + along * b, level),
        );
    for (let along = 0; along < deep; along++)
        pieces.push(...gableRow(x, z + along * b, wide, level + storeyLevels));
    return pieces;
}

/** A wall `piece` on the edge `line`, its span from `from`, at `level`. */
function wall(
    piece: HomePiece,
    isAlongX: boolean,
    line: number,
    from: number,
    level: number,
): PlacedPiece {
    return {
        piece,
        ...readWallAnchor(blockCells, isAlongX, line, from, level),
    };
}

/** A deck or a block-wide piece whose cells start at `x`, `z`, turned. */
function block(
    piece: HomePiece,
    x: number,
    z: number,
    level: number,
    turns = 0,
): PlacedPiece {
    const [anchorX, anchorZ] = readAnchorFor(
        pieceShapes[piece].footprint,
        x,
        z,
        turns,
    );
    return { piece, cell: [anchorX, level, anchorZ], quarterTurns: turns };
}

/** A row of gable roofs over blocks from `x` along x, ridges along x,
 *  with their ends boarded over the west and east walls. */
function gableRow(x: number, z: number, blocks: number, level: number) {
    const pieces: PlacedPiece[] = [];
    for (let at = 0; at < blocks; at++)
        pieces.push(block(HomePiece.GableRoof, x + at * blockCells, z, level));
    pieces.push(
        wall(HomePiece.GableEnd, false, x, z, level),
        wall(HomePiece.GableEnd, false, x + blocks * blockCells, z, level),
    );
    return pieces;
}

/** The 8 m home's floors and walls, low corner at `x`, `z`: a doorway and
 *  a window south, a window north and east. */
function listSquareShell(x: number, z: number, level: number) {
    const b = blockCells;
    return [
        block(HomePiece.Floor, x, z, level),
        block(HomePiece.Floor, x + b, z, level),
        block(HomePiece.Floor, x, z + b, level),
        block(HomePiece.Floor, x + b, z + b, level),
        wall(HomePiece.Doorway, true, z, x, level),
        wall(HomePiece.Window, true, z, x + b, level),
        wall(HomePiece.Wall, true, z + 2 * b, x, level),
        wall(HomePiece.Window, true, z + 2 * b, x + b, level),
        wall(HomePiece.Wall, false, x, z, level),
        wall(HomePiece.Wall, false, x, z + b, level),
        wall(HomePiece.Window, false, x + 2 * b, z, level),
        wall(HomePiece.Wall, false, x + 2 * b, z + b, level),
    ];
}

/** The pieces of `home`, its low corner at cell `x`, `z`, its ground floor
 *  at `level`, in an order each finds what holds it. */
export function listRoofHome(
    home: RoofHome,
    x: number,
    z: number,
    level: number,
): PlacedPiece[] {
    const b = blockCells;
    const top = level + storeyLevels;
    switch (home) {
        case RoofHome.Box1x1:
            return listBox(x, z, 1, 1, level);
        case RoofHome.Box3x1:
            return listBox(x, z, 3, 1, level);
        case RoofHome.Box3x3:
            return listBox(x, z, 3, 3, level);
        case RoofHome.Gables:
            return [
                ...listSquareShell(x, z, level),
                ...gableRow(x, z, 2, top),
                ...gableRow(x, z + b, 2, top),
            ];
        case RoofHome.Slopes:
            //  The south row rises north, the north row south, to meet.
            return [
                ...listSquareShell(x, z, level),
                block(HomePiece.Roof, x, z, top, 0),
                block(HomePiece.Roof, x + b, z, top, 0),
                block(HomePiece.Roof, x, z + b, top, 2),
                block(HomePiece.Roof, x + b, z + b, top, 2),
            ];
        case RoofHome.Porch:
            return [
                //  The cabin, its door south onto the porch.
                block(HomePiece.Floor, x, z + b, level),
                block(HomePiece.Floor, x + b, z + b, level),
                wall(HomePiece.Door, true, z + b, x, level),
                wall(HomePiece.Window, true, z + b, x + b, level),
                wall(HomePiece.Wall, true, z + 2 * b, x, level),
                wall(HomePiece.Window, true, z + 2 * b, x + b, level),
                wall(HomePiece.Wall, false, x, z + b, level),
                wall(HomePiece.Wall, false, x + 2 * b, z + b, level),
                ...gableRow(x, z + b, 2, top),
                //  The porch: its deck, a fence each side, and its roof
                //  rising north onto the cabin's south wall.
                block(HomePiece.Floor, x, z, level),
                block(HomePiece.Floor, x + b, z, level),
                wall(HomePiece.Fence, false, x, z, level),
                wall(HomePiece.Fence, false, x + 2 * b, z, level),
                block(HomePiece.Roof, x, z, top, 0),
                block(HomePiece.Roof, x + b, z, top, 0),
            ];
        case RoofHome.TwoStorey:
            return [
                //  Two blocks along x, a storey of walls on a storey, the
                //  ramp in the west block up to the upper floor in the
                //  east one.
                block(HomePiece.Floor, x, z, level),
                block(HomePiece.Floor, x + b, z, level),
                wall(HomePiece.Doorway, true, z, x, level),
                wall(HomePiece.Window, true, z, x + b, level),
                wall(HomePiece.Wall, true, z + b, x, level),
                wall(HomePiece.Wall, true, z + b, x + b, level),
                wall(HomePiece.Wall, false, x, z, level),
                wall(HomePiece.Wall, false, x + 2 * b, z, level),
                block(HomePiece.Floor, x + b, z, top),
                block(HomePiece.Ramp, x, z, level, 1),
                wall(HomePiece.Window, true, z, x, top),
                wall(HomePiece.Window, true, z, x + b, top),
                wall(HomePiece.Wall, true, z + b, x, top),
                wall(HomePiece.Window, true, z + b, x + b, top),
                wall(HomePiece.Window, false, x, z, top),
                wall(HomePiece.Wall, false, x + 2 * b, z, top),
                ...gableRow(x, z, 2, top + storeyLevels),
                //  The lean-to east of it: one storey, its roof rising
                //  west onto the house's upper wall.
                block(HomePiece.Floor, x + 2 * b, z, level),
                wall(HomePiece.Doorway, true, z, x + 2 * b, level),
                wall(HomePiece.Wall, true, z + b, x + 2 * b, level),
                wall(HomePiece.Wall, false, x + 3 * b, z, level),
                block(HomePiece.Roof, x + 2 * b, z, top, 3),
            ];
    }
}

/** The level a roof home raises its lantern to: its light's widest, so
 *  each home stands whole in it. */
const roofHomeLevel = 8;

/** Raises the sender's home to its light's widest where it stands lower,
 *  and stands `home` east of its lantern, 4 m clear of its foot. Answers
 *  how many of its pieces stand, or why none could. */
export function standRoofHome(
    step: AuthoritativeStep,
    player: PlayerEntity,
    home: RoofHome,
) {
    const lantern = findSenderHome(step.world, player);
    if (typeof lantern === "string") return lantern;
    const group = findPlayerGroup(step.world, readPlayerId(player));
    if ((group?.get(GroupTrait)?.level ?? 0) < roofHomeLevel) {
        const raised = raiseHome(step, player, roofHomeLevel);
        if (typeof raised === "string") return raised;
    }
    const foot = lantern.get(TransformTrait)?.position;
    if (!foot) return PlaytestRefusal.NoHome;
    const box = boxSizes[home];
    //  A box stands from the first block 3 m east of the post, centred on
    //  it along z, so the widest fits the light; the others 4 m east.
    const x = box
        ? readBlockStart(readCellAt(foot.x + 3 + blockCells * 2 - 0.01))
        : readBlockStart(readCellAt(foot.x + 4)) + blockCells;
    const z = box
        ? readBlockStart(readCellAt(foot.z - box[1] * 2 + 2))
        : readBlockStart(readCellAt(foot.z - 4));
    //  The ground floor at the lowest level the ground holds it at, from
    //  the ground's lowest point under its own floors up, as the cabin's.
    const pieces = listRoofHome(home, x, z, 0);
    let low = Infinity;
    for (const piece of pieces)
        if (piece.piece === HomePiece.Floor && piece.cell[1] === 0)
            for (const [atX, atZ] of listFloorFootPoints(piece))
                low = Math.min(low, readGroundHeight(step.world, atX, atZ));
    const from = readNearestLevel(low);
    const place = (piece: PlacedPiece, level: number) => {
        const result = placePiece(step, homePieces[piece.piece], {
            cell: [piece.cell[0], piece.cell[1] + level, piece.cell[2]],
            quarterTurns: piece.quarterTurns,
            variant: Facing.Wood,
            placedBy: readPlayerId(player),
        });
        if (result.entity) linkPieceLantern(step, result.entity);
        return result.entity !== undefined;
    };
    let level = from;
    while (level <= from + 6 && !place(pieces[0], level)) level++;
    if (level > from + 6) return { placed: 0, asked: pieces.length };
    let placed = 1;
    for (const piece of pieces.slice(1)) if (place(piece, level)) placed++;
    return { placed, asked: pieces.length };
}
