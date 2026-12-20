import { HomePiece, PieceGroup, pieceRows } from "./pieces";

//  The hammer's menu: the kit's kinds in the wheel's three tabs, each in
//  the tab its kit row names. The structure comes first, then the
//  stations and tools, then the yard, as Rust's building plan leads with
//  its foundation; inside a tab, `menuOrder` sets the order, the floor at
//  the wheel's top, and a kind the kit adds shows after it with nothing
//  changed here. One order serves the wheel, the strip and the brackets.

/** The wheel's tabs: the kit rows' groups. */
export { PieceGroup as BuildTab } from "./pieces";

/** The tabs in the order the number keys and the mouse wheel step them. */
export const buildTabs: readonly PieceGroup[] = [
    PieceGroup.Build,
    PieceGroup.Stations,
    PieceGroup.Yard,
];

/** The menu's order inside each tab: a home's floor, its walls and their
 *  openings, its door, its stairs and its roof; the crafting table before
 *  the kilns, the chest and the torch; the garden bed before its fence. */
const menuOrder: readonly HomePiece[] = [
    HomePiece.Floor,
    HomePiece.Wall,
    HomePiece.Doorway,
    HomePiece.Window,
    HomePiece.Door,
    HomePiece.Ramp,
    HomePiece.GableRoof,
    HomePiece.GableEnd,
    HomePiece.CraftingTable,
    HomePiece.Kiln,
    HomePiece.LargeKiln,
    HomePiece.Chest,
    HomePiece.Torch,
    HomePiece.GardenBed,
    HomePiece.Fence,
    HomePiece.Gate,
];

/** The name a tab's label reads. */
export const tabNames: Readonly<Record<PieceGroup, string>> = {
    [PieceGroup.Build]: "Build",
    [PieceGroup.Yard]: "Yard",
    [PieceGroup.Stations]: "Stations",
};

/** The kinds that stay registered, so a saved one stands and comes down,
 *  and that the menu no longer offers: the low wall and the single-slope
 *  roof. */
const offMenu: ReadonlySet<HomePiece> = new Set([
    HomePiece.LowWall,
    HomePiece.Roof,
]);

/** The tab that lists `piece`, or null for a kind the menu leaves out. */
export function readPieceTab(piece: HomePiece): PieceGroup | null {
    return offMenu.has(piece) ? null : pieceRows[piece].group;
}

/** Where `piece` stands in the menu: `menuOrder`'s place, or after it. */
const readMenuPlace = (piece: HomePiece) => {
    const at = menuOrder.indexOf(piece);
    return at < 0 ? menuOrder.length : at;
};

/** The kinds whose tab is `tab`, in the menu's order. */
const listOn = (tab: PieceGroup) =>
    (Object.keys(pieceRows) as HomePiece[])
        .filter((piece) => readPieceTab(piece) === tab)
        .sort((first, second) => readMenuPlace(first) - readMenuPlace(second));

const tabPieces: Readonly<Record<PieceGroup, readonly HomePiece[]>> = {
    [PieceGroup.Build]: listOn(PieceGroup.Build),
    [PieceGroup.Yard]: listOn(PieceGroup.Yard),
    [PieceGroup.Stations]: listOn(PieceGroup.Stations),
};

/** The kinds `tab` lists, in its order. */
export function listTabPieces(tab: PieceGroup): readonly HomePiece[] {
    return tabPieces[tab];
}

/** Every kind the menu lists, tab by tab: the order the brackets step. */
export const palette: readonly HomePiece[] = buildTabs.flatMap(
    (tab) => tabPieces[tab],
);

/** The kind `steps` along the palette from `piece`, round from the last
 *  to the first and back. A kind the menu leaves out steps from the
 *  first. */
export function stepPiece(piece: HomePiece, steps: number): HomePiece {
    const at = Math.max(0, palette.indexOf(piece));
    const length = palette.length;
    return palette[(((at + steps) % length) + length) % length] ?? palette[0];
}

/** The kind the piece keys take from `piece`: one step each way along the
 *  palette, `direction` 1 or -1, past every kind `isOpen` refuses, such as
 *  one the lantern's level locks. `piece` where none is open. */
export function stepOpenPiece(
    piece: HomePiece,
    direction: number,
    isOpen: (kind: HomePiece) => boolean,
): HomePiece {
    for (let steps = 1; steps <= palette.length; steps++) {
        const kind = stepPiece(piece, direction * steps);
        if (isOpen(kind)) return kind;
    }
    return piece;
}

/** The tab `steps` along from `tab`, round. */
export function stepTab(tab: PieceGroup, steps: number): PieceGroup {
    const length = buildTabs.length;
    const at = buildTabs.indexOf(tab);
    return buildTabs[(((at + steps) % length) + length) % length] ?? tab;
}
