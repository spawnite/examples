// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import { PieceTrait, readPieceDraws } from "@spawnite/engine/building";
import {
    requireAuthority,
    spawn,
    type EntityViewProps,
} from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import { Facing, HomePiece } from "../../src/home/pieces";
import { TableTier } from "../../src/home/table";
import { TableTierTrait } from "../../src/home/traits";

//  Exercise the real `defineHomePiece` registration path (not just the
//  helper): static-only prefabs must register `view: false`, and live-part
//  kinds must mount only their live parts (no static body model).

const renderedModels = vi.hoisted(() => [] as string[]);
const renderedPrompts = vi.hoisted(() => [] as number[]);

vi.mock("@spawnite/engine", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...actual,
        ModelView: ({ name }: { name: string }) => {
            renderedModels.push(name);
            return null;
        },
        InteractPrompt: ({ entity }: { entity: { id(): number } }) => {
            renderedPrompts.push(entity.id());
            return null;
        },
    };
});

const { homePieces } = await import("../../src/home/kit");
const { game } = await import("../../src/game");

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
];

it("registers view: false on static-only prefabs and live-only views on live-part kinds", async ({
    createTestWorld,
}) => {
    await readyRendererForTest();

    //  Every static-only piece kind's registered prefab declares `view: false`.
    for (const kind of staticOnlyKinds) {
        const prefab = homePieces[kind];
        expect(prefab.view, kind).toBe(false);
        expect(prefab.piece.draws, kind).not.toBeNull();
    }

    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);

    //  Door: prefab view mounts DoorLiveView (home-door-leaf) and NOT the
    //  static doorway frame (home-doorway), which draws from rows.
    const doorPrefab = homePieces[HomePiece.Door];
    expect(typeof doorPrefab.view).toBe("function");
    const door = spawn(writer, doorPrefab, {
        position: [4, 0, 0],
        traits: [
            PieceTrait({
                piece: HomePiece.Door,
                x: 2,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
        ],
    });
    expect(readPieceDraws(made.world, door)).toEqual([
        { model: "home-doorway" },
    ]);
    renderedModels.length = 0;
    const DoorPrefabView =
        doorPrefab.view as React.ComponentType<EntityViewProps>;
    const doorRenderer = await create(
        <WorldProvider world={made.world}>
            <DoorPrefabView entity={door} />
        </WorldProvider>,
    );
    await act(async () => {
        await Promise.resolve();
    });
    expect(renderedModels).toContain("home-door-leaf");
    expect(renderedModels).not.toContain("home-doorway");
    await act(() => doorRenderer.unmount());

    //  CraftingTable: prefab view mounts TablePrompt only and NO static table
    //  model, while rows draw the tier model.
    const tablePrefab = homePieces[HomePiece.CraftingTable];
    expect(typeof tablePrefab.view).toBe("function");
    const table = spawn(writer, tablePrefab, {
        position: [8, 0, 0],
        traits: [
            PieceTrait({
                piece: HomePiece.CraftingTable,
                x: 4,
                y: 0,
                z: 0,
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            TableTierTrait({ tier: TableTier.Two }),
        ],
    });
    expect(readPieceDraws(made.world, table)).toEqual([
        { model: "home-crafting-table-2" },
    ]);
    renderedModels.length = 0;
    renderedPrompts.length = 0;
    const TablePrefabView =
        tablePrefab.view as React.ComponentType<EntityViewProps>;
    const tableRenderer = await create(
        <WorldProvider world={made.world}>
            <TablePrefabView entity={table} />
        </WorldProvider>,
    );
    await act(async () => {
        await Promise.resolve();
    });
    expect(renderedModels).toEqual([]);
    expect(renderedPrompts).toContain(table.id());
    await act(() => tableRenderer.unmount());

    //  GardenBed: backed by `home-garden-bed`, so it draws through rows with no live view.
    const bedPrefab = homePieces[HomePiece.GardenBed];
    expect(bedPrefab.view).toBe(false);
    expect(bedPrefab.piece.draws).not.toBeNull();
});
