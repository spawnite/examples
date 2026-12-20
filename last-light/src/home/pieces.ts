import { inUnits } from "../gathering/kinds";
import { LadderStep, requireOpenLevel } from "../lantern/ladder";
import type { LanternLevel } from "../lantern/lantern";

//  The home's pieces as data: what each costs in materials by name, and
//  the lantern level that unlocks it. Every
//  number is a placeholder for the playtest; the gathering stream lands
//  the materials and the playtest tunes the costs.

/** Every piece of the home, by the name its prefab is registered under:
 *  a prefab's name is camelCase, as the engine's prefab names are. */
export enum HomePiece {
    Floor = "homeFloor",
    Wall = "homeWall",
    /** A wall half a storey tall, 1.5 m, that holds a gable roof and no
     *  floor. */
    LowWall = "homeLowWall",
    Doorway = "homeDoorway",
    Window = "homeWindow",
    Door = "homeDoor",
    Roof = "homeRoof",
    /** A pitched roof of two slopes over a 4 m block, its eaves past the
     *  walls, that rests on a low wall too. */
    GableRoof = "homeGableRoof",
    /** The boarded triangle under a gable roof's end, on a wall's top,
     *  that holds nothing on its own top. */
    GableEnd = "homeGableEnd",
    Ramp = "homeRamp",
    Fence = "homeFence",
    Gate = "homeGate",
    Torch = "homeTorch",
    Chest = "homeChest",
    /** The small kiln: charcoal, iron and heart-charcoal by the
     *  lantern's level, one input at a time. A home stands several. */
    Kiln = "homeKiln",
    /** The large kiln: the same recipes, three inputs at once. A home
     *  stands one. */
    LargeKiln = "homeLargeKiln",
    /** The crafting table: makes what the lantern made, but bandages
     *  and the pick, while a roof of its home stands over it. A home
     *  stands any number, and each holds nothing. */
    CraftingTable = "homeCraftingTable",
    /** A raised bed of soil in a timber frame, on one 2 m cell: a yard's
     *  look, which grows nothing yet. */
    GardenBed = "homeGardenBed",
}

/** The build menu's tab a piece sits in. */
export enum PieceGroup {
    Build = "build",
    Yard = "yard",
    Stations = "stations",
}

/** What a wall or a floor is faced with: wood first, blackwood from
 *  level 11. A facing is the piece's variant, so one piece keeps one slot
 *  whatever it is faced with. */
export enum Facing {
    Wood = "",
    Blackwood = "blackwood",
}

/** The pieces the home no longer builds, by the name a record kept: the
 *  spike row. Its record comes back bare, with no prefab to stand as, and
 *  the home's piece save takes it out as nothing (`src/home/save.ts`). */
export const retiredPieceNames: readonly string[] = ["homeSpikeRow"];

/** A material by the item name the inventory holds it under. */
export enum Material {
    Wood = "timber",
    Iron = "iron",
    Blackwood = "blackwood",
}

/** Materials by name and how many of each. */
export type Cost = Readonly<Partial<Record<Material, number>>>;

/** A piece's cost in one facing. */
export interface FacingRow {
    cost: Cost;
}

/** One piece's row: its cost for each facing it takes, and
 *  the level its wood form unlocks at. */
export interface PieceRow {
    /** The name a player reads. */
    displayName: string;
    /** The level a lantern of the player's group must reach. */
    level: LanternLevel;
    /** The build menu's tab it sits in. */
    group: PieceGroup;
    /** The cost by facing; a piece with one row takes no
     *  other facing. */
    facings: Readonly<
        Partial<Record<Facing, FacingRow>> & { [Facing.Wood]: FacingRow }
    >;
}

/** The level each facing unlocks at, the loop page's ladder. */
export const facingLevels: Readonly<Record<Facing, LanternLevel>> = {
    [Facing.Wood]: 1,
    [Facing.Blackwood]: requireOpenLevel(LadderStep.BlackwoodFacing),
};

/** The faced pieces' two rows: a wall's or a floor's cost scaled. */
function faced(wood: number) {
    return {
        [Facing.Wood]: { cost: inUnits({ [Material.Wood]: wood }) },
        [Facing.Blackwood]: {
            cost: inUnits({ [Material.Blackwood]: wood, [Material.Wood]: 1 }),
        },
    };
}

/** What a door adds to its doorway, the leaf: what fitting a door pays
 *  and taking it out gives back. */
export const doorShare: Cost = inUnits({ [Material.Wood]: 1 });

/** The wood a doorway costs, in units. */
const doorwayWood = 3;

/** A door's rows: its doorway's in each facing, with the leaf on top, so
 *  a door is worth its doorway and its leaf whatever its face. */
function withDoorShare(rows: ReturnType<typeof faced>) {
    const add = (cost: Cost): Cost => ({
        ...cost,
        [Material.Wood]:
            (cost[Material.Wood] ?? 0) + (doorShare[Material.Wood] ?? 0),
    });
    return {
        [Facing.Wood]: { cost: add(rows[Facing.Wood].cost) },
        [Facing.Blackwood]: { cost: add(rows[Facing.Blackwood].cost) },
    };
}

/** One facing, wood. */
function plain(wood: number) {
    return { [Facing.Wood]: { cost: inUnits({ [Material.Wood]: wood }) } };
}

/** Every piece's row: the loop page's silhouette from level 1, and the
 *  chest, the roofs, the kilns, doors and windows at the levels the
 *  ladder opens them. */
export const pieceRows: Readonly<Record<HomePiece, PieceRow>> = {
    [HomePiece.Floor]: {
        displayName: "Floor",
        group: PieceGroup.Build,
        level: 1,
        facings: faced(4),
    },
    [HomePiece.Wall]: {
        displayName: "Wall",
        group: PieceGroup.Build,
        level: 1,
        facings: faced(3),
    },
    [HomePiece.LowWall]: {
        displayName: "Low wall",
        group: PieceGroup.Build,
        level: 1,
        facings: faced(2),
    },
    [HomePiece.Doorway]: {
        displayName: "Doorway",
        group: PieceGroup.Build,
        level: 1,
        facings: faced(doorwayWood),
    },
    [HomePiece.Window]: {
        displayName: "Window wall",
        group: PieceGroup.Build,
        level: requireOpenLevel(LadderStep.Windows),
        facings: faced(3),
    },
    [HomePiece.Door]: {
        displayName: "Door",
        group: PieceGroup.Build,
        level: requireOpenLevel(LadderStep.Doors),
        //  A door goes into a standing doorway, whose face it keeps.
        facings: withDoorShare(faced(doorwayWood)),
    },
    [HomePiece.Roof]: {
        displayName: "Roof",
        group: PieceGroup.Build,
        level: requireOpenLevel(LadderStep.Roofs),
        facings: plain(4),
    },
    [HomePiece.GableRoof]: {
        displayName: "Gable roof",
        group: PieceGroup.Build,
        level: requireOpenLevel(LadderStep.Roofs),
        facings: plain(6),
    },
    [HomePiece.GableEnd]: {
        displayName: "Gable end",
        group: PieceGroup.Build,
        level: requireOpenLevel(LadderStep.Roofs),
        facings: plain(2),
    },
    //  The ramp's kind and collider under the stairs' look, at the
    //  ramp's price, so no standing one refunds more than it cost.
    [HomePiece.Ramp]: {
        displayName: "Stairs",
        group: PieceGroup.Build,
        level: requireOpenLevel(LadderStep.Stairs),
        facings: plain(4),
    },
    [HomePiece.Fence]: {
        displayName: "Fence",
        group: PieceGroup.Yard,
        level: 1,
        facings: plain(2),
    },
    [HomePiece.Gate]: {
        displayName: "Gate",
        group: PieceGroup.Yard,
        level: 1,
        facings: plain(3),
    },
    [HomePiece.Torch]: {
        displayName: "Torch",
        group: PieceGroup.Stations,
        level: 1,
        facings: plain(1),
    },
    //  An estimate to be played.
    [HomePiece.GardenBed]: {
        displayName: "Garden bed",
        group: PieceGroup.Yard,
        level: requireOpenLevel(LadderStep.GardenBed),
        facings: plain(4),
    },
    [HomePiece.Chest]: {
        displayName: "Chest",
        group: PieceGroup.Stations,
        level: requireOpenLevel(LadderStep.FirstChest),
        facings: plain(6),
    },
    //  The costs are guesses the economy run reads.
    [HomePiece.Kiln]: {
        displayName: "Small kiln",
        group: PieceGroup.Stations,
        level: requireOpenLevel(LadderStep.SmallKiln),
        facings: {
            [Facing.Wood]: {
                cost: inUnits({ [Material.Wood]: 10 }),
            },
        },
    },
    [HomePiece.LargeKiln]: {
        displayName: "Large kiln",
        group: PieceGroup.Stations,
        level: requireOpenLevel(LadderStep.LargeKiln),
        facings: {
            [Facing.Wood]: {
                cost: inUnits({ [Material.Wood]: 40, [Material.Iron]: 10 }),
            },
        },
    },
    //  An estimate to be played: between the chest's 6 and the kiln's 10.
    [HomePiece.CraftingTable]: {
        displayName: "Crafting table",
        level: requireOpenLevel(LadderStep.CraftingTable),
        group: PieceGroup.Stations,
        facings: plain(8),
    },
};

/** Whether `value` names a home piece. */
export function isHomePiece(value: string): value is HomePiece {
    return value in pieceRowsByName;
}

const pieceRowsByName: Readonly<Record<string, PieceRow>> = pieceRows;

/** Whether `value` names a facing. */
export function isFacing(value: string): value is Facing {
    return (Object.values(Facing) as string[]).includes(value);
}

/** The current facing for a supported saved variant. Stone was retired. */
export function readSavedFacing(variant: string): Facing | null {
    if (variant === "stone") return Facing.Wood;
    return isFacing(variant) ? variant : null;
}

/** The facing a piece's record names, and the plain one for a record
 *  that names none, such as one kept faced with stone before stone left. */
export const readPieceFacing = (variant: string): Facing =>
    readSavedFacing(variant) ?? Facing.Wood;

/** The cost of `piece` faced with `facing`, or null where the
 *  piece takes no such facing. */
export function findFacingRow(piece: HomePiece, facing: Facing) {
    return pieceRows[piece].facings[facing] ?? null;
}

/** The level a player's group needs to place `piece` faced with `facing`:
 *  the higher of the piece's and the facing's. */
export function readPieceLevel(piece: HomePiece, facing: Facing): number {
    return Math.max(pieceRows[piece].level, facingLevels[facing]);
}
