import { describe, expect, it } from "vitest";
import { HomePiece, pieceRows, PieceGroup } from "../../src/home/pieces";
import {
    readDrawnTableTier,
    readTableModel,
    readTableReadiness,
    readTableTier,
    tableModels,
    TableRefusal,
    TableTier,
    type TableCover,
    type TableFacts,
} from "../../src/home/table";

//  The crafting table's contract: its kit row, its model ids, its tiers
//  and the rule that says whether it takes a new order.

const home = { name: "home" };
const otherHome = { name: "other" };

/** A roof over the table's cell `metres` above its base, of `home`. */
function roofAt(metres: number, overrides: Partial<TableCover> = {}) {
    return {
        piece: HomePiece.GableRoof,
        cells: [
            [4, 6],
            [5, 6],
            [4, 7],
            [5, 7],
        ],
        baseMetres: metres,
        home,
        isBack: true,
        isAsleep: false,
        ...overrides,
    } satisfies TableCover;
}

/** A roof as `roofAt` makes it, asleep in its home's record at the
 *  valley's piece limit. */
function asleep(metres: number, overrides: Partial<TableCover> = {}) {
    return roofAt(metres, { isBack: false, isAsleep: true, ...overrides });
}

/** A table at cell 4, 6 on the ground, in reach, by day, under `covers`. */
function factsWith(
    covers: readonly TableCover[],
    overrides: Partial<TableFacts> = {},
): TableFacts {
    return {
        table: { cell: [4, 6], baseMetres: 0, home, isBack: true },
        reachMetres: 1.5,
        isNight: false,
        covers,
        ...overrides,
    };
}

describe("the crafting table's kit row", () => {
    it("is a station at lantern level 2 for 32 wood, 8 in the table before the wood's unit", () => {
        expect(pieceRows[HomePiece.CraftingTable]).toEqual({
            displayName: "Crafting table",
            level: 2,
            group: PieceGroup.Stations,
            facings: { "": { cost: { timber: 32 } } },
        });
    });
});

describe("readTableReadiness", () => {
    it.each([
        ["a roof 2 m up", [roofAt(2)], null],
        ["a roof 6 m up", [roofAt(6)], null],
        ["a roof 1.9 m up", [roofAt(1.9)], TableRefusal.NoCover],
        ["a roof 6.1 m up", [roofAt(6.1)], TableRefusal.NoCover],
        ["a floor 3 m up", [roofAt(3, { piece: HomePiece.Floor })], null],
        [
            "a single-slope roof 3 m up",
            [roofAt(3, { piece: HomePiece.Roof })],
            null,
        ],
        [
            "another home's roof",
            [roofAt(3, { home: otherHome })],
            TableRefusal.NoCover,
        ],
        [
            "a roof over another cell",
            [
                roofAt(3, {
                    cells: [
                        [6, 6],
                        [7, 6],
                    ],
                }),
            ],
            TableRefusal.NoCover,
        ],
        ["nothing over it", [], TableRefusal.NoCover],
        [
            "a wall where a roof would stand",
            [roofAt(3, { piece: HomePiece.Wall })],
            TableRefusal.NoCover,
        ],
        ["its home's sleeping roof", [asleep(3)], null],
        [
            "another home's sleeping roof",
            [asleep(3, { home: otherHome })],
            TableRefusal.NoCover,
        ],
        ["a sleeping roof 6.1 m up", [asleep(6.1)], TableRefusal.NoCover],
        [
            "a sleeping roof over another cell",
            [asleep(3, { cells: [[6, 6]] })],
            TableRefusal.NoCover,
        ],
    ] as const)("under %s answers %s", (_name, covers, refusal) => {
        expect(readTableReadiness(factsWith(covers))).toBe(refusal);
    });

    it("refuses a player past 3 m, and takes one at 3 m", () => {
        expect(
            readTableReadiness(factsWith([roofAt(3)], { reachMetres: 3.1 })),
        ).toBe(TableRefusal.OutOfReach);
        expect(
            readTableReadiness(factsWith([roofAt(3)], { reachMetres: 3 })),
        ).toBeNull();
    });

    it("takes no order while its home's night holds it", () => {
        expect(
            readTableReadiness(factsWith([roofAt(3)], { isNight: true })),
        ).toBe(TableRefusal.Night);
    });

    it("waits for its roof after the night when the table is back", () => {
        expect(
            readTableReadiness(factsWith([roofAt(3, { isBack: false })])),
        ).toBe(TableRefusal.NotBack);
    });

    it("waits for the table itself after the night", () => {
        expect(
            readTableReadiness(
                factsWith([roofAt(3)], {
                    table: {
                        cell: [4, 6],
                        baseMetres: 0,
                        home,
                        isBack: false,
                    },
                }),
            ),
        ).toBe(TableRefusal.NotBack);
    });

    it("opens under a returned cover where another is still away", () => {
        expect(
            readTableReadiness(
                factsWith([
                    roofAt(3, { isBack: false }),
                    roofAt(5.5, { piece: HomePiece.Floor }),
                ]),
            ),
        ).toBeNull();
    });

    it("measures the cover from the table's own base", () => {
        expect(
            readTableReadiness(
                factsWith([roofAt(6)], {
                    table: { cell: [4, 6], baseMetres: 3, home, isBack: true },
                }),
            ),
        ).toBeNull();
        expect(
            readTableReadiness(
                factsWith([roofAt(4.5)], {
                    table: { cell: [4, 6], baseMetres: 3, home, isBack: true },
                }),
            ),
        ).toBe(TableRefusal.NoCover);
    });
});

describe("readTableTier", () => {
    it.each([
        [1, null],
        [2, TableTier.One],
        [3, TableTier.One],
        [4, TableTier.Two],
        [6, TableTier.Two],
        [7, TableTier.Three],
        [12, TableTier.Three],
    ])("at lantern level %i is %s", (level, tier) => {
        expect(readTableTier(level)).toBe(tier);
    });
});

describe("readTableModel", () => {
    const tierOne = tableModels[TableTier.One];

    it("names the fixed ids", () => {
        expect(tableModels).toEqual({
            [TableTier.One]: "home-crafting-table",
            [TableTier.Two]: "home-crafting-table-2",
            [TableTier.Three]: "home-crafting-table-3",
        });
    });

    it("wears its tier's look where it is registered", () => {
        expect(readTableModel(TableTier.Two, () => true)).toBe(
            "home-crafting-table-2",
        );
    });

    it("falls back to tier I's look where its own is missing", () => {
        expect(
            readTableModel(TableTier.Three, (name) => name === tierOne),
        ).toBe(tierOne);
    });

    it("answers null for the stand-in where no look is registered", () => {
        expect(readTableModel(TableTier.Two, () => false)).toBeNull();
    });
});

describe("readDrawnTableTier", () => {
    const tierOne = tableModels[TableTier.One];

    it("returns its own tier where registered, else tier I, else null", () => {
        expect(readDrawnTableTier(TableTier.Two, () => true)).toBe(
            TableTier.Two,
        );
        expect(
            readDrawnTableTier(TableTier.Three, (name) => name === tierOne),
        ).toBe(TableTier.One);
        expect(readDrawnTableTier(TableTier.Two, () => false)).toBeNull();
    });
});
