// @vitest-environment node
import {
    createGroundSurface,
    GroundTrait,
    TransformTrait,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addTrait,
    createAdded,
    createChanged,
    removeTrait,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import { it, setTraitForTest } from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { expect, vi } from "vitest";
import { HomePiece } from "../../src/home/pieces";
import { HomeHeldTrait } from "../../src/home/traits";

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        createAdded: vi.fn(core.createAdded),
        createChanged: vi.fn(core.createChanged),
    };
});

it("creates the snapshot trackers at the first snapshot and reads later changes", async ({
    world,
}) => {
    const addedBefore = vi.mocked(createAdded).mock.calls.length;
    const changedBefore = vi.mocked(createChanged).mock.calls.length;
    const { readGroundSurface, readHomePieceSnapshot } =
        await import("../../src/home/pieceSnapshot");
    const expectFactories = (count: number) => {
        expect(createAdded).toHaveBeenCalledTimes(addedBefore + count);
        expect(createChanged).toHaveBeenCalledTimes(changedBefore + count);
    };
    expectFactories(0);

    const writer = requireAuthority(world);
    const surface = createGroundSurface();
    const ground = world.spawn(GroundTrait({ surface }));
    expect(readGroundSurface(world)).toBe(surface);
    expectFactories(0);

    const expectSnapshot = (version: number, geometryVersion: number) =>
        expect(readHomePieceSnapshot(world)).toMatchObject({
            version,
            geometryVersion,
            isGeometryDirty: false,
            isHeldDirty: false,
        });
    expect(readHomePieceSnapshot(world).ground).toBe(surface);
    expectSnapshot(1, 1);
    expectFactories(1);

    const floor = spawn(writer, {
        position: [2, 3, 2],
        traits: [PieceTrait({ piece: HomePiece.Floor })],
    });
    expectSnapshot(2, 2);
    setTraitForTest(floor, TransformTrait, (previous) => ({
        ...previous,
        position: new Vector3(4, 3, 2),
    }));
    expectSnapshot(3, 3);

    addTrait(writer, floor, HomeHeldTrait);
    expectSnapshot(4, 3);
    removeTrait(writer, floor, HomeHeldTrait);
    expectSnapshot(5, 3);

    ground.destroy();
    expect(readHomePieceSnapshot(world).ground).toBeUndefined();
    expectSnapshot(6, 4);
    const replacement = createGroundSurface();
    world.spawn(GroundTrait({ surface: replacement }));
    expect(readHomePieceSnapshot(world).ground).toBe(replacement);
    expectSnapshot(7, 5);
    expectSnapshot(7, 5);
    expectFactories(1);
});
