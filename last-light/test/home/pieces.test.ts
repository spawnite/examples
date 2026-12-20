// @vitest-environment node
import { expect, it } from "vitest";
import {
    Facing,
    HomePiece,
    Material,
    PieceGroup,
    pieceRows,
    readPieceLevel,
} from "../../src/home/pieces";
import { palette } from "../../src/home/palette";
import { inUnits } from "../../src/gathering/kinds";

//  The home's kit: the 16 kinds a player builds, each with its tab, the
//  lantern level that opens it and its cost, and the kinds that leave the
//  menu but stay registered so a saved one stands.

it("prices the floor, chest and small kiln at 16, 24 and 40 wood", () => {
    const wood = (piece: HomePiece) =>
        pieceRows[piece].facings[Facing.Wood].cost;
    expect(wood(HomePiece.Floor)).toEqual({ [Material.Wood]: 16 });
    expect(wood(HomePiece.Chest)).toEqual({ [Material.Wood]: 24 });
    expect(pieceRows[HomePiece.Kiln]).toMatchObject({
        displayName: "Small kiln",
        level: 2,
    });
    expect(wood(HomePiece.Kiln)).toEqual({
        [Material.Wood]: 40,
    });
});

/** Each kind of the menu: its name, its tab, its level and its wood, as
 *  the table gives it before the wood's unit. */
const kit: readonly (readonly [
    HomePiece,
    string,
    PieceGroup,
    number,
    number,
])[] = [
    [HomePiece.Floor, "Floor", PieceGroup.Build, 1, 4],
    [HomePiece.Wall, "Wall", PieceGroup.Build, 1, 3],
    [HomePiece.Doorway, "Doorway", PieceGroup.Build, 1, 3],
    [HomePiece.Door, "Door", PieceGroup.Build, 2, 4],
    [HomePiece.GableRoof, "Gable roof", PieceGroup.Build, 2, 6],
    [HomePiece.GableEnd, "Gable end", PieceGroup.Build, 2, 2],
    [HomePiece.Window, "Window wall", PieceGroup.Build, 3, 3],
    [HomePiece.Ramp, "Stairs", PieceGroup.Build, 3, 4],
    [HomePiece.Fence, "Fence", PieceGroup.Yard, 1, 2],
    [HomePiece.Gate, "Gate", PieceGroup.Yard, 1, 3],
    [HomePiece.Torch, "Torch", PieceGroup.Stations, 1, 1],
    [HomePiece.GardenBed, "Garden bed", PieceGroup.Yard, 4, 4],
    [HomePiece.Chest, "Chest", PieceGroup.Stations, 2, 6],
    [HomePiece.Kiln, "Small kiln", PieceGroup.Stations, 2, 10],
    [HomePiece.CraftingTable, "Crafting table", PieceGroup.Stations, 2, 8],
    [HomePiece.LargeKiln, "Large kiln", PieceGroup.Stations, 7, 40],
];

it("holds the 16 kinds of the menu at their tab, level and cost", () => {
    expect(new Set(palette).size).toBe(16);
    expect([...palette].sort()).toEqual(kit.map(([piece]) => piece).sort());
    for (const [piece, name, group, level, wood] of kit) {
        expect(pieceRows[piece], piece).toMatchObject({
            displayName: name,
            group,
            level,
        });
        expect(
            pieceRows[piece].facings[Facing.Wood].cost[Material.Wood],
            piece,
        ).toBe(inUnits({ [Material.Wood]: wood })[Material.Wood]);
    }
    expect(pieceRows[HomePiece.LargeKiln].facings[Facing.Wood].cost).toEqual(
        inUnits({ [Material.Wood]: 40, [Material.Iron]: 10 }),
    );
});

it("faces the floor, the walls, the doorway and the window wall in blackwood from level 11", () => {
    for (const piece of [
        HomePiece.Floor,
        HomePiece.Wall,
        HomePiece.Doorway,
        HomePiece.Window,
    ]) {
        const [, , , , wood] = kit.find(([kind]) => kind === piece) ?? [];
        expect(readPieceLevel(piece, Facing.Blackwood), piece).toBe(11);
        expect(pieceRows[piece].facings[Facing.Blackwood]?.cost, piece).toEqual(
            inUnits({ [Material.Blackwood]: wood ?? 0, [Material.Wood]: 1 }),
        );
    }
});

it("keeps the low wall and the single-slope roof registered, priced as before, out of the menu", () => {
    for (const piece of [HomePiece.LowWall, HomePiece.Roof]) {
        expect(palette, piece).not.toContain(piece);
        expect(pieceRows[piece], piece).toBeDefined();
    }
    expect(pieceRows[HomePiece.LowWall].facings[Facing.Wood].cost).toEqual(
        inUnits({ [Material.Wood]: 2 }),
    );
    expect(pieceRows[HomePiece.Roof].facings[Facing.Wood].cost).toEqual(
        inUnits({ [Material.Wood]: 4 }),
    );
});
