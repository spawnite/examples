// @vitest-environment node
import { PieceTrait, readPieceDraws } from "@spawnite/engine/building";
import {
    addTrait,
    DevWorldTrait,
    removeTrait,
    requireAuthority,
    setTrait,
    spawn,
} from "@spawnite/engine/core";
import { it, setTraitForTest } from "@spawnite/engine/testing";
import { expect } from "vitest";
import { blackwoodProp, readRoofProp } from "../../src/forest/propMaterials";
import { game } from "../../src/game";
import { homePieces, readHomePieceView } from "../../src/home/kit";
import { readRoofColor, roofColors } from "../../src/home/look";
import {
    DoorLiveView,
    GateLiveView,
    KilnLiveView,
    LargeKilnLiveView,
    TorchLiveView,
} from "../../src/home/PieceViews";
import { readHomePieceDraws } from "../../src/home/pieceDraws";
import { Facing, HomePiece, pieceRows } from "../../src/home/pieces";
import { tableModels, TableTier, tableTierLevels } from "../../src/home/table";
import { TablePrompt } from "../../src/home/TablePrompt";
import {
    HomeHeldTrait,
    RoofOwnerTrait,
    TableTierTrait,
} from "../../src/home/traits";
import { GroupTrait } from "../../src/group/group";
import { LanternTrait, type LanternLevel } from "../../src/lantern/lantern";
import { LanternPieceTrait } from "../../src/lantern/save";
import { spawnTestLantern } from "../group/fixtures";

const staticOnlyKinds: readonly HomePiece[] = [
    HomePiece.Floor,
    HomePiece.Roof,
    HomePiece.GableRoof,
    HomePiece.Wall,
    HomePiece.LowWall,
    HomePiece.GableEnd,
    HomePiece.Doorway,
    HomePiece.Window,
    HomePiece.Fence,
    HomePiece.Ramp,
    HomePiece.Chest,
    HomePiece.GardenBed,
];

const livePartKinds = [
    [HomePiece.Door, DoorLiveView],
    [HomePiece.Gate, GateLiveView],
    [HomePiece.Torch, TorchLiveView],
    [HomePiece.Kiln, KilnLiveView],
    [HomePiece.LargeKiln, LargeKilnLiveView],
    [HomePiece.CraftingTable, TablePrompt],
] as const;

it("declares reads, materials, and draws on every model-backed home piece kind", () => {
    const covered = new Set<HomePiece>([
        ...staticOnlyKinds,
        ...livePartKinds.map(([piece]) => piece),
    ]);
    expect(covered.size).toBe(Object.values(HomePiece).length);

    for (const piece of staticOnlyKinds) {
        const declared = homePieces[piece].piece.draws;
        expect(declared, piece).not.toBeNull();
        expect(declared?.reads, piece).toContain(HomeHeldTrait);
        if (piece === HomePiece.GableRoof) {
            expect(declared?.reads, piece).toContain(RoofOwnerTrait);
            expect(declared?.materials, piece).toEqual(
                roofColors.map(readRoofProp),
            );
        } else if (Object.keys(pieceRows[piece].facings).length > 1) {
            expect(declared?.materials, piece).toEqual([blackwoodProp]);
        } else {
            expect(declared?.materials, piece).toEqual([]);
        }
        expect(readHomePieceView(piece), piece).toBeUndefined();
    }
    for (const [piece, liveView] of livePartKinds) {
        const declared = homePieces[piece].piece.draws;
        expect(declared, piece).not.toBeNull();
        expect(declared?.reads, piece).toContain(HomeHeldTrait);
        if (piece === HomePiece.CraftingTable) {
            expect(declared?.reads, piece).toContain(TableTierTrait);
        }
        //  A door wears its doorway's face.
        expect(declared?.materials, piece).toEqual(
            Object.keys(pieceRows[piece].facings).length > 1
                ? [blackwoodProp]
                : [],
        );
        expect(readHomePieceView(piece), piece).toBe(liveView);
    }
});

it("passes dev-world purity and paint checks via readPieceDraws for every kind, facing, RoofOwnerTrait update, and HomeHeldTrait toggle", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    //  Confirm DevWorldTrait is active so readPieceDraws enforces double-call
    //  purity, reads-list enforcement, and declared materials allow-listing.
    expect(made.world.has(DevWorldTrait)).toBe(true);

    const recordFor = (
        piece: HomePiece,
        variant: string,
        placedBy = "ben",
    ) => ({
        piece,
        x: 7,
        y: 2,
        z: 11,
        quarterTurns: 1,
        variant,
        placedBy,
        isStored: false,
        storedBy: "",
    });

    for (const piece of [
        ...staticOnlyKinds,
        ...livePartKinds.map(([kind]) => kind),
    ]) {
        const allowedFacings = Object.keys(
            pieceRows[piece].facings,
        ) as Facing[];
        for (const variant of allowedFacings) {
            const record = recordFor(piece, variant);
            const entity = spawn(writer, {
                traits: [
                    PieceTrait(record),
                    ...(piece === HomePiece.GableRoof
                        ? [RoofOwnerTrait({ owner: "ada" })]
                        : []),
                    ...(piece === HomePiece.CraftingTable
                        ? [TableTierTrait({ tier: TableTier.Two })]
                        : []),
                ],
            });
            expect(
                readPieceDraws(made.world, entity),
                `${piece} ${variant}`,
            ).toEqual(
                readHomePieceDraws(piece, {
                    record,
                    roofOwner:
                        piece === HomePiece.GableRoof ? "ada" : undefined,
                    tableTier:
                        piece === HomePiece.CraftingTable
                            ? TableTier.Two
                            : undefined,
                }),
            );

            //  Held pieces draw no rows, and releasing HomeHeldTrait restores them.
            addTrait(writer, entity, HomeHeldTrait, {});
            expect(readPieceDraws(made.world, entity), `${piece} held`).toEqual(
                [],
            );
            removeTrait(writer, entity, HomeHeldTrait);
            expect(
                readPieceDraws(made.world, entity),
                `${piece} unheld`,
            ).toEqual(
                readHomePieceDraws(piece, {
                    record,
                    roofOwner:
                        piece === HomePiece.GableRoof ? "ada" : undefined,
                    tableTier:
                        piece === HomePiece.CraftingTable
                            ? TableTier.Two
                            : undefined,
                }),
            );
        }
    }

    //  GableRoof reads RoofOwnerTrait with `||` (not `??`), so an unsettled ""
    //  falls back to PieceTrait.placedBy, and updating RoofOwnerTrait updates
    //  the returned roof paint.
    const ownerA = "ada";
    let ownerB = "ben";
    for (let index = 0; index < 30; index++) {
        const candidate = `player-${index}`;
        if (readRoofColor(candidate) !== readRoofColor(ownerA)) {
            ownerB = candidate;
            break;
        }
    }
    expect(readRoofColor(ownerB)).not.toBe(readRoofColor(ownerA));

    const roof = spawn(writer, {
        traits: [
            PieceTrait(recordFor(HomePiece.GableRoof, Facing.Wood, ownerB)),
            RoofOwnerTrait({ owner: "" }),
        ],
    });
    expect(readPieceDraws(made.world, roof)).toEqual([
        {
            model: "home-roof-gable",
            position: [0, -0.502, 0],
            material: readRoofProp(readRoofColor(ownerB)),
        },
    ]);
    setTrait(writer, roof, RoofOwnerTrait, { owner: ownerA });
    expect(readPieceDraws(made.world, roof)).toEqual([
        {
            model: "home-roof-gable",
            position: [0, -0.502, 0],
            material: readRoofProp(readRoofColor(ownerA)),
        },
    ]);

    //  CraftingTable settles TableTierTrait from its home lantern's level
    //  (defaulting to tier I when unlinked) and updates its row model on tier
    //  upgrades.
    const unlinkedTable = spawn(writer, homePieces[HomePiece.CraftingTable], {
        position: [120, 0, 120],
        traits: [
            PieceTrait({
                ...recordFor(HomePiece.CraftingTable, Facing.Wood),
                x: 60,
                z: 60,
            }),
        ],
    });
    made.step();
    expect(unlinkedTable.get(TableTierTrait)?.tier).toBe(TableTier.One);
    expect(readPieceDraws(made.world, unlinkedTable)).toEqual([
        { model: tableModels[TableTier.One] },
    ]);

    const lantern = spawnTestLantern(made.world, {
        level: tableTierLevels[TableTier.One] as LanternLevel,
        position: [0, 0, 0],
    });
    const group = lantern.get(LanternTrait)?.group;
    expect(group).toBeDefined();
    if (!group) throw new Error("expected lantern group");
    const table = spawn(writer, homePieces[HomePiece.CraftingTable], {
        position: [2, 0, 0],
        traits: [
            PieceTrait({
                ...recordFor(HomePiece.CraftingTable, Facing.Wood),
                x: 1,
                z: 0,
            }),
            LanternPieceTrait({ lantern }),
        ],
    });
    made.step();
    expect(table.get(TableTierTrait)?.tier).toBe(TableTier.One);
    expect(readPieceDraws(made.world, table)).toEqual([
        { model: tableModels[TableTier.One] },
    ]);

    setTraitForTest(group, GroupTrait, (previous) => ({
        ...previous,
        level: tableTierLevels[TableTier.Two] as LanternLevel,
    }));
    made.step();
    expect(table.get(TableTierTrait)?.tier).toBe(TableTier.Two);
    expect(readPieceDraws(made.world, table)).toEqual([
        { model: tableModels[TableTier.Two] },
    ]);

    setTraitForTest(group, GroupTrait, (previous) => ({
        ...previous,
        level: tableTierLevels[TableTier.Three] as LanternLevel,
    }));
    made.step();
    expect(table.get(TableTierTrait)?.tier).toBe(TableTier.Three);
    expect(readPieceDraws(made.world, table)).toEqual([
        { model: tableModels[TableTier.Three] },
    ]);
});
