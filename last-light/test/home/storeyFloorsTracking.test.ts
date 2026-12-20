// @vitest-environment node
import {
    createAdded,
    createChanged,
    requireAuthority,
    spawn,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import { it } from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import { HomePiece } from "../../src/home/pieces";
import "../../src/home/layout";

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        createAdded: vi.fn(core.createAdded),
        createChanged: vi.fn(core.createChanged),
    };
});

it("allocates the floor placement and movement trackers only when a view reads the floor index", async ({
    world,
}) => {
    const addedBefore = vi.mocked(createAdded).mock.calls.length;
    const changedBefore = vi.mocked(createChanged).mock.calls.length;
    const { readFloorUnder, readFloorsUnder } =
        await import("../../src/home/storeyFloors");
    expect(createAdded).toHaveBeenCalledTimes(addedBefore);
    expect(createChanged).toHaveBeenCalledTimes(changedBefore);
    expect(readFloorsUnder(world, [])).toEqual([]);
    expect(createAdded).toHaveBeenCalledTimes(addedBefore);
    expect(createChanged).toHaveBeenCalledTimes(changedBefore);
    const site = { x: 2, z: 2, cover: 10, ground: 0 };
    expect(readFloorUnder(world, site)).toBe(0);
    expect(createAdded).toHaveBeenCalledTimes(addedBefore + 1);
    expect(createChanged).toHaveBeenCalledTimes(changedBefore + 1);
    spawn(requireAuthority(world), {
        position: [2, 3, 2],
        traits: [PieceTrait({ piece: HomePiece.Floor })],
    });
    expect(readFloorUnder(world, site)).toBe(3);
    expect(createAdded).toHaveBeenCalledTimes(addedBefore + 1);
    expect(createChanged).toHaveBeenCalledTimes(changedBefore + 1);
});
