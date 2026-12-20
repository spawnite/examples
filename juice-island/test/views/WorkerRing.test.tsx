// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import {
    addTrait,
    findGroundHeight,
    findSeaHeight,
    requireAuthority,
} from "@spawnite/engine/core";
import { OrderTrait } from "@spawnite/engine/orders";
import { runAfterPoseForTest } from "@spawnite/engine/testing";
import { Mesh, Object3D, Vector3 } from "three";
import { afterEach, expect, it } from "vitest";
import { findSocket } from "../../src/juice/stations";
import { OrderKind } from "../../src/workers/helpers";
import { useHud } from "../../src/hud/hudStore";
import { plateau, spawn } from "../../src/land/layout";
import { IslanderRing, isRingLit, placeRing } from "../../src/views/WorkerRing";
import { openIsland, renderIsland, spawnWorker } from "../island";
import { mountIslandGround } from "./ground";

//  A second tap lights the ring of the worker already on its way, and only
//  for that order: a later order of the same worker from the same spout,
//  another player's, draws unlit under the old selection, and the light
//  goes as the order ends. The ring stands at the feet on land and on the
//  sea's surface over a wader on the shelf, in the world's own frame
//  wherever it is mounted.

afterEach(() => useHud.getState().setLitWorkers([]));

async function openLit() {
    const { world } = await openIsland();
    const station = findSocket(world, 0)!;
    const other = findSocket(world, 1)!;
    const lit = [{ worker: 3, kind: OrderKind.Deliver, station }];
    return { station, other, lit };
}

it("lights the worker on the order the tap read", async () => {
    const { station, lit } = await openLit();
    expect(
        isRingLit(lit, { worker: 3, kind: OrderKind.Deliver, station }),
    ).toBe(true);
});

it("draws another kind, another station or another worker unlit", async () => {
    const { station, other, lit } = await openLit();
    expect(isRingLit(lit, { worker: 3, kind: OrderKind.Carry, station })).toBe(
        false,
    );
    expect(
        isRingLit(lit, { worker: 3, kind: OrderKind.Deliver, station: other }),
    ).toBe(false);
    expect(
        isRingLit(lit, { worker: 4, kind: OrderKind.Deliver, station }),
    ).toBe(false);
});

it("unlights a worker as its order ends, keeping the others", async () => {
    const { station } = await openLit();
    useHud.getState().setLitWorkers([
        { worker: 3, kind: OrderKind.Deliver, station },
        { worker: 4, kind: OrderKind.Pick, station },
    ]);
    useHud.getState().unlightWorker(3);
    expect(useHud.getState().litWorkers.map(({ worker }) => worker)).toEqual([
        4,
    ]);
});

/** A point on the shelf west of the dock, where a wading islander's feet
 *  stand under the sea. */
const shelf = { x: -27.6, z: 35.4 };

it("stands the ring at the feet on land", async () => {
    const { world, remove } = await mountIslandGround();
    const ring = new Object3D();
    placeRing(world, new Vector3(spawn[0], plateau, spawn[1]), ring);
    expect(ring.position.x).toBe(spawn[0]);
    expect(ring.position.z).toBe(spawn[1]);
    expect(ring.position.y).toBeCloseTo(plateau + 0.04);
    await remove();
});

it("lifts the ring onto the sea over a wader's feet on the shelf", async () => {
    const { world, remove } = await mountIslandGround();
    const floor = findGroundHeight(world, shelf)!;
    const sea = findSeaHeight(world, shelf)!;
    expect(sea).toBeGreaterThan(floor);
    const ring = new Object3D();
    placeRing(world, new Vector3(shelf.x, floor, shelf.z), ring);
    expect(ring.position.y).toBeGreaterThan(sea);
    expect(ring.position.y).toBeLessThan(sea + 0.5);
    await remove();
});

it("stands the ring at the posed feet under a parent that stands at the islander, and follows them", async () => {
    const { world } = await openIsland();
    const worker = spawnWorker(world, 0, [shelf.x, 0, shelf.z]);
    addTrait(requireAuthority(world), worker, OrderTrait, {
        kind: OrderKind.Pick,
    });
    let renderer!: Awaited<ReturnType<typeof create>>;
    await renderIsland(world, async () => {
        renderer = await create(
            <WorldProvider world={world}>
                <group name="islander" position={[shelf.x, 0, shelf.z]}>
                    <IslanderRing islander={worker} />
                </group>
            </WorldProvider>,
        );
    });
    const scene = renderer.scene.instance;
    const ring = scene.getObjectByProperty("type", "Mesh") as Mesh;
    //  The model's root, a little off the group's centre and below it: the
    //  ring stands where the root does in the world.
    const root = new Object3D();
    root.position.set(0.4, -0.6, -0.3);
    scene.getObjectByName("islander")!.add(root);
    const expected = new Object3D();
    for (const step of [0, 1]) {
        scene.getObjectByName("islander")!.position.x = shelf.x + step;
        runAfterPoseForTest(worker, root);
        placeRing(world, root.getWorldPosition(new Vector3()), expected);
        expect(ring.position.x).toBeCloseTo(shelf.x + step + 0.4);
        expect(ring.position.z).toBeCloseTo(shelf.z - 0.3);
        expect(ring.position).toEqual(expected.position);
        expect(ring.getWorldPosition(new Vector3())).toEqual(expected.position);
    }
    await renderIsland(world, () => renderer.unmount());
});
