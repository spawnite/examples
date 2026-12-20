// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import { requireAuthority, spawn, type Entity } from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { MeshStandardMaterial } from "three";
import { expect, vi } from "vitest";
//  The kit first, as the game loads it: the views import it in a cycle.
import "../../src/home/kit";
import { pieceModels } from "../../src/home/PieceViews";
import { HomePiece } from "../../src/home/pieces";

//  The hammer draws a crafting table at the tier it will stand at, or
//  stands at: the placement ghost at the local player's home's tier, and
//  the take-down at the tier of the table it aims at, which it copies
//  without the table's place.

const drawn = vi.hoisted(() => ({
    models: new Map<string, unknown>(),
    /** The local player's home's level, and the aimed table's home's. */
    homeLevel: 4,
    tableLevel: 7,
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        //  Every tier's model is registered.
        readModel: () => ({}),
        ModelView: ({ name, entity }: { name: string; entity?: unknown }) => {
            drawn.models.set(name, entity);
            return null;
        },
    };
});

//  The aimed table's home stands at its level, the local player's at its.
vi.mock("../../src/home/tableLevel", () => ({
    readTableLevel: (_world: unknown, entity: unknown) =>
        entity ? drawn.tableLevel : drawn.homeLevel,
}));

it("draws the placement ghost at the home's tier and the take-down at the aimed table's, never at its place", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const table = spawn(requireAuthority(world), {
        traits: [
            PieceTrait({
                piece: HomePiece.CraftingTable,
                x: 4,
                y: 0,
                z: 6,
                quarterTurns: 1,
            }),
        ],
    });
    const seeThrough = new MeshStandardMaterial();
    const preview = () => seeThrough;
    const Models = pieceModels[HomePiece.CraftingTable];
    await readyRendererForTest();
    const draw = async (poseOf?: Entity) => {
        drawn.models.clear();
        const renderer = await create(
            <WorldProvider world={world}>
                <Models preview={preview} poseOf={poseOf} />
            </WorldProvider>,
        );
        const models = new Map(drawn.models);
        await act(() => renderer.unmount());
        return models;
    };
    //  The ghost: level 4 is tier II.
    expect(await draw()).toEqual(
        new Map([["home-crafting-table-2", undefined]]),
    );
    //  The take-down of a table whose home stands at level 7: tier III,
    //  with no entity, so its place is not taken twice.
    expect(await draw(table)).toEqual(
        new Map([["home-crafting-table-3", undefined]]),
    );
    drawn.homeLevel = 0;
    expect(await draw()).toEqual(new Map([["home-crafting-table", undefined]]));
});
