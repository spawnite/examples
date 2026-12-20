// @vitest-environment node
import { useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { useLayoutEffect } from "react";
import {
    readyRendererForTest,
    useLoading,
    WorldProvider,
} from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { afterEach, expect, vi } from "vitest";
import { walkBurnFloor } from "../../src/deep/burn";
import type { DebrisTile } from "../../src/deep/BurnDebris";
import { BurnScatter } from "../../src/deep/BurnFloor";
import {
    measureTileDistance,
    runScatterSlice,
} from "../../src/deep/burnScatter";
import { designMapValley } from "../../src/lantern/valley";
import { poolReach } from "../../src/deep/BurnCharPools";
import { glintReach } from "../../src/deep/BurnEmbers";
import type { NearSet } from "../../src/deep/nearInstances";

//  The scatter on a page: no cell walked while the loading screen covers
//  the game, then slices each frame once it lifts, each finished tile
//  handed to the debris's sets and the pools' and glints' near sets.

vi.mock(import("../../src/deep/burnScatter"), async (importOriginal) => {
    const original = await importOriginal();
    return { ...original, runScatterSlice: vi.fn(original.runScatterSlice) };
});

/** What the three draws were last handed. */
const handed = vi.hoisted(() => ({
    tiles: [] as readonly DebrisTile[],
    sets: [] as NearSet[],
}));
//  The debris's sets load models, and the near sets draw meshes, which
//  this case does not draw; it reads what each is handed.
vi.mock(import("../../src/deep/BurnDebris"), async (importOriginal) => ({
    ...(await importOriginal()),
    BurnDebris: ({ tiles }) => {
        handed.tiles = tiles;
        return <></>;
    },
}));
vi.mock(import("../../src/deep/BurnCharPools"), async (importOriginal) => ({
    ...(await importOriginal()),
    BurnCharPools: ({ set }) => {
        handed.sets[0] = set;
        return <></>;
    },
}));
vi.mock(import("../../src/deep/BurnEmbers"), async (importOriginal) => ({
    ...(await importOriginal()),
    BurnEmbers: ({ set }) => {
        handed.sets[1] = set;
        return <></>;
    },
}));

afterEach(() => useLoading.setState({ ready: false }));

/** Inside band 2, where every tile round the camera lays pieces. */
const standing = { x: 0, z: 780 };

/** Stands the scene's camera in band 2. */
function PlaceCamera() {
    const camera = useThree((state) => state.camera);
    useLayoutEffect(() => {
        camera.position.set(standing.x, 20, standing.z);
    }, [camera]);
    return null;
}

it("walks no cell under the loading screen, then hands each tile it lays to the draws", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    await readyRendererForTest();
    const { floors } = walkBurnFloor(designMapValley, 4);
    useLoading.setState({ ready: false });
    const renderer = await create(
        <WorldProvider world={world}>
            <PlaceCamera />
            <BurnScatter
                valley={designMapValley}
                cell={4}
                floors={floors}
                readHeight={() => 0}
            />
        </WorldProvider>,
    );
    await act(async () => renderer.advanceFrames(20, 1 / 60));
    expect(runScatterSlice).not.toHaveBeenCalled();
    useLoading.setState({ ready: true });
    for (let frame = 0; frame < 400 && handed.tiles.length === 0; frame++)
        await act(async () => renderer.advanceFrames(1, 1 / 60));
    expect(runScatterSlice).toHaveBeenCalled();
    //  Only the tiles near the camera, past every piece's draw reach.
    const { reach } = vi.mocked(runScatterSlice).mock.calls[0][1];
    expect(reach).toBeGreaterThanOrEqual(Math.max(poolReach, glintReach));
    expect(reach).toBeLessThan(designMapValley.halfSize);
    //  The first tile laid holds the camera's point.
    const [first] = handed.tiles;
    expect(measureTileDistance(first, standing)).toBe(0);
    const placed = Object.values(first.byKind).flat();
    expect(placed.length).toBeGreaterThan(0);
    //  A piece lies up to half a cell off its cell's middle.
    for (const { position } of placed) {
        expect(position[0]).toBeGreaterThanOrEqual(first.minX - 4);
        expect(position[0]).toBeLessThan(first.maxX + 4);
        expect(position[2]).toBeGreaterThanOrEqual(first.minZ - 4);
        expect(position[2]).toBeLessThan(first.maxZ + 4);
    }
    //  Each near set's placement stands where its matrix puts it.
    for (const set of handed.sets) {
        expect(set.chunks.length).toBeGreaterThan(0);
        for (const chunk of set.chunks)
            chunk.xs.forEach((x, index) => {
                expect(chunk.matrices[index * 16 + 12]).toBeCloseTo(x, 3);
                expect(chunk.matrices[index * 16 + 14]).toBeCloseTo(
                    chunk.zs[index],
                    3,
                );
            });
    }
    await act(() => renderer.unmount());
}, 60_000);
