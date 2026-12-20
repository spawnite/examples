// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    BuildTab,
    buildTabs,
    listTabPieces,
    palette,
    readPieceTab,
    stepOpenPiece,
    stepPiece,
    stepTab,
} from "../../src/home/palette";
import { HomePiece, pieceRows } from "../../src/home/pieces";

//  The hammer's menu: the kit's kinds in the tab each row names, the low
//  wall and the single-slope roof left out and still registered, and the
//  brackets stepping every listed kind.
describe("the menu's tabs", () => {
    it("lists the structure first, then the stations and tools, then the yard, the floor first of all", () => {
        expect(buildTabs).toEqual([
            BuildTab.Build,
            BuildTab.Stations,
            BuildTab.Yard,
        ]);
        expect(listTabPieces(BuildTab.Build)).toEqual([
            HomePiece.Floor,
            HomePiece.Wall,
            HomePiece.Doorway,
            HomePiece.Window,
            HomePiece.Door,
            HomePiece.Ramp,
            HomePiece.GableRoof,
            HomePiece.GableEnd,
        ]);
        expect(listTabPieces(BuildTab.Stations)).toEqual([
            HomePiece.CraftingTable,
            HomePiece.Kiln,
            HomePiece.LargeKiln,
            HomePiece.Chest,
            HomePiece.Torch,
        ]);
        expect(listTabPieces(BuildTab.Yard)).toEqual([
            HomePiece.GardenBed,
            HomePiece.Fence,
            HomePiece.Gate,
        ]);
        expect(palette[0]).toBe(HomePiece.Floor);
    });

    it("shows every kind of the kit in its row's tab, and leaves the low wall and the single-slope roof off the menu", () => {
        const offMenu: readonly HomePiece[] = [
            HomePiece.LowWall,
            HomePiece.Roof,
        ];
        for (const piece of Object.values(HomePiece))
            if (!offMenu.includes(piece))
                expect([piece, readPieceTab(piece)]).toEqual([
                    piece,
                    pieceRows[piece].group,
                ]);
        for (const piece of offMenu) {
            expect(readPieceTab(piece)).toBeNull();
            expect(palette).not.toContain(piece);
        }
        expect(palette).toHaveLength(Object.values(HomePiece).length - 2);
    });

    it("fits each tab on the wheel: at most nine slices", () => {
        for (const tab of buildTabs)
            expect(listTabPieces(tab).length).toBeLessThanOrEqual(9);
    });
});

describe("stepping", () => {
    it("steps the brackets through every listed kind, tab by tab, round", () => {
        expect(stepPiece(HomePiece.Floor, 1)).toBe(HomePiece.Wall);
        expect(stepPiece(HomePiece.GableEnd, 1)).toBe(HomePiece.CraftingTable);
        expect(stepPiece(HomePiece.Torch, 1)).toBe(HomePiece.GardenBed);
        expect(stepPiece(HomePiece.Kiln, 1)).toBe(HomePiece.LargeKiln);
        expect(stepPiece(HomePiece.Floor, -1)).toBe(palette.at(-1));
        expect(stepPiece(palette.at(-1) ?? HomePiece.Floor, 1)).toBe(
            HomePiece.Floor,
        );
    });

    it("steps the piece keys past every kind that is not open, and stays where none is", () => {
        const isOpen = (kind: HomePiece) => kind !== HomePiece.LargeKiln;
        expect(stepOpenPiece(HomePiece.Kiln, 1, isOpen)).toBe(
            stepPiece(HomePiece.Kiln, 2),
        );
        expect(stepOpenPiece(stepPiece(HomePiece.Kiln, 2), -1, isOpen)).toBe(
            HomePiece.Kiln,
        );
        expect(stepOpenPiece(HomePiece.Floor, 1, () => false)).toBe(
            HomePiece.Floor,
        );
    });

    it("steps from the first kind where the hand holds one off the menu", () => {
        expect(stepPiece(HomePiece.LowWall, 1)).toBe(HomePiece.Wall);
    });

    it("steps the tabs round both ways", () => {
        expect(stepTab(BuildTab.Build, 1)).toBe(BuildTab.Stations);
        expect(stepTab(BuildTab.Yard, 1)).toBe(BuildTab.Build);
        expect(stepTab(BuildTab.Build, -1)).toBe(BuildTab.Yard);
    });
});
