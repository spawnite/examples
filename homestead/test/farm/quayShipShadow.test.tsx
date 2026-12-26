// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import { type Mesh, type Object3D } from "three";
import { expect, vi } from "vitest";
import { HarbourQuay } from "../../src/farm/HarbourQuay";
import { readShipPhase, ShipPhase, shipRules } from "../../src/farm/quay";
import { readFarmHours } from "../../src/farm/farmHours";
import { it } from "./farmyard";
import { openBuiltQuay, readQuayShip, setClock } from "./harbourYard";
import { untilCommitted } from "../runInAct";

//  The ship's own parts stood in by one kit part each, so the test reads
//  the still context the quay puts round the ship and nothing of its
//  look. The texture's maps and a glow need a page's renderer.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    usePixelTexture: () => ({}),
    useEmissive: () => undefined,
}));

//  The quay's prompts and plates draw in drei's Html, which needs a page;
//  none of them is part of the ship.
vi.mock("@react-three/drei", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@react-three/drei")>()),
    Html: () => null,
}));

vi.mock("../../src/kits/diorama-village", async (importOriginal) => {
    const kit =
        await importOriginal<typeof import("../../src/kits/diorama-village")>();
    const { KitMesh } = await import("../../src/kits/diorama-village/kitMesh");
    const { stoneWall } =
        await import("../../src/kits/diorama-village/painters/buildings");
    const { BoxGeometry } = await import("three");
    return {
        ...kit,
        Ship: () => (
            <group name="ship">
                <KitMesh texture={stoneWall} geometry={new BoxGeometry()} />
            </group>
        ),
    };
});

/** Whether `mesh` joined the sun's static set, which the cached shadow
 *  holds, as the kit's own test reads it. */
const isHeld = (mesh: Mesh) => Object.hasOwn(mesh, "intersectsFrustum");

//  Day 3's ship, docked at seven.
const day = 3;

it("holds the ship in the cached shadow while berthed, and casts it live as it comes in and sails out", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day, hour: 6.9 });
    await readyRendererForTest();
    await untilCommitted(yard.farm);
    const view = await create(
        <WorldProvider world={yard.farm.world}>
            <HarbourQuay />
        </WorldProvider>,
    );
    /** The ship's meshes, and whether the cached shadow holds each, once
     *  the clock stands at `hour` and a few frames have drawn. */
    const readShipAt = async (hour: number) => {
        setClock(yard, day, hour);
        await untilCommitted(yard.farm);
        await act(() => view.advanceFrames(3, 1 / 60));
        const ship = readQuayShip(yard) ?? expect.unreachable("no ship");
        const meshes: Mesh[] = [];
        view.scene.instance
            .getObjectByName("ship")
            ?.traverse((object: Object3D) => {
                if ((object as Mesh).isMesh) meshes.push(object as Mesh);
            });
        expect(meshes).toHaveLength(1);
        return {
            phase: readShipPhase(ship, readFarmHours(yard.farm.world)),
            held: meshes.map(isHeld),
        };
    };
    const { dockHour, arriveHours, sailHour, leaveHours } = shipRules;
    expect(await readShipAt(dockHour + arriveHours / 2)).toEqual({
        phase: ShipPhase.Coming,
        held: [false],
    });
    expect(await readShipAt(dockHour + arriveHours + 0.02)).toEqual({
        phase: ShipPhase.Berthed,
        held: [true],
    });
    expect(await readShipAt(sailHour + leaveHours / 2)).toEqual({
        phase: ShipPhase.Leaving,
        held: [false],
    });
    await untilCommitted(yard.farm);
    await act(async () => view.unmount());
}, 60_000);

it("stands the ship at the mooring before it joins the cached shadow, as it berths and when it mounts berthed", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day, hour: 6.9 });
    await readyRendererForTest();
    const mount = () =>
        create(
            <WorldProvider world={yard.farm.world}>
                <HarbourQuay />
            </WorldProvider>,
        );
    /** Whether the cached shadow holds the ship's mesh, and the ship's
     *  place and turn in the quay's mooring as it stands, with no frame
     *  drawn since the commit that joined it: what the shadow's first
     *  check of the mesh reads. */
    const readJoin = (view: Awaited<ReturnType<typeof mount>>) => {
        const ship =
            view.scene.instance.getObjectByName("ship") ??
            expect.unreachable("no ship drawn");
        let mesh: Mesh | undefined;
        ship.traverse((object: Object3D) => {
            if ((object as Mesh).isMesh) mesh = object as Mesh;
        });
        const pose = ship.parent ?? expect.unreachable("no ship's group");
        return {
            held: isHeld(mesh ?? expect.unreachable("no ship's mesh")),
            position: pose.position.toArray(),
            yaw: pose.rotation.y,
        };
    };
    const moored = { held: true, position: [0, 0, 0], yaw: Math.PI };
    const { dockHour, arriveHours } = shipRules;
    await untilCommitted(yard.farm);
    const coming = await mount();
    await untilCommitted(yard.farm);
    await act(async () => setClock(yard, day, dockHour + arriveHours / 2));
    await untilCommitted(yard.farm);
    await act(() => coming.advanceFrames(3, 1 / 60));
    expect(readJoin(coming).held).toBe(false);
    expect(readJoin(coming).position[2]).toBeGreaterThan(0);
    //  The commit that berths it, before the frame that would place it.
    await untilCommitted(yard.farm);
    await act(async () => setClock(yard, day, dockHour + arriveHours + 0.02));
    expect(readJoin(coming)).toEqual(moored);
    await untilCommitted(yard.farm);
    await act(async () => coming.unmount());
    await untilCommitted(yard.farm);
    const berthed = await mount();
    expect(readJoin(berthed)).toEqual(moored);
    await untilCommitted(yard.farm);
    await act(async () => berthed.unmount());
}, 60_000);
