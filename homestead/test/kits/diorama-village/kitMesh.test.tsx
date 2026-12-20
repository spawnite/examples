// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import type { ReactNode } from "react";
import {
    createGameWorld,
    coreGame,
    readyRendererForTest,
    windBendAttribute,
    WorldProvider,
} from "@spawnite/engine";
import { BoxGeometry, BufferAttribute, type Mesh, type Object3D } from "three";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { Ghost } from "../../../src/kits/diorama-village/guide";
import {
    KitMesh,
    KitStillContext,
} from "../../../src/kits/diorama-village/kitMesh";
import {
    BuildingSite,
    buildingSiteFields,
} from "../../../src/kits/diorama-village/objects/buildingSite";
import {
    Windmill,
    windmillFields,
} from "../../../src/kits/diorama-village/objects/windmill";
import { VillageSign } from "../../../src/kits/diorama-village/objects/villageSign";
import { stoneWall } from "../../../src/kits/diorama-village/painters/buildings";
import { DevWorldTrait } from "@spawnite/engine/core";
import { DoorTrait } from "../../../src/kits/diorama-village/doors";
import { farmDoors } from "../../../src/farm/days";

//  The engine's own Static, its page slots filled as its entry loads; the
//  texture's maps, a glow and the look's wind stood in, which need a
//  page's renderer.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    usePixelTexture: () => ({}),
    useEmissive: () => undefined,
    useLookWeather: () => ({ wind: 0.5 }),
}));

//  A lantern's light needs a Game's light pool; the sign's own parts are
//  what this file reads.
vi.mock(
    "../../../src/kits/diorama-village/objects/lantern",
    async (importOriginal) => ({
        ...(await importOriginal<object>()),
        Lantern: () => null,
    }),
);

beforeAll(async () => {
    await readyRendererForTest();
});

/** Whether `mesh` joined the sun's static set, which the cached shadow
 *  holds: joining lays a gate on the caster's own `intersectsFrustum`,
 *  and leaving lifts it. How the gate takes a held caster out of the live
 *  cascades is the engine's, which its own Static tests prove. */
const isHeld = (mesh: Mesh) => Object.hasOwn(mesh, "intersectsFrustum");

/** The scenes still mounted, unmounted after each test. */
const mounted = new Set<() => Promise<void>>();

afterEach(async () => {
    for (const unmount of mounted) await unmount();
});

/** Mounts `scene` and reads which of its meshes the cached shadow holds
 *  and which cast live. */
async function mount(scene: ReactNode) {
    const renderer = await create(<>{scene}</>);
    const unmount = async () => {
        mounted.delete(unmount);
        await renderer.unmount();
    };
    mounted.add(unmount);
    await act(() => renderer.advanceFrames(2, 1 / 60));
    const meshes: Mesh[] = [];
    renderer.scene.instance.traverse((object: Object3D) => {
        if ((object as Mesh).isMesh) meshes.push(object as Mesh);
    });
    return {
        meshes,
        still: meshes.filter(isHeld),
        live: meshes.filter((mesh) => !isHeld(mesh)),
        unmount,
        /** Steps a sixth of a second of frames. */
        advance: () => act(() => renderer.advanceFrames(10, 1 / 60)),
    };
}

const part = () => <KitMesh texture={stoneWall} geometry={new BoxGeometry()} />;

/** A box whose every vertex bends in full, as a trunk's top does. */
function bendingBox() {
    const geometry = new BoxGeometry();
    const count = geometry.getAttribute("position").count;
    geometry.setAttribute(
        windBendAttribute,
        new BufferAttribute(new Float32Array(count * 2).fill(1), 2),
    );
    return geometry;
}

it("holds a still part in the cached shadow until it unmounts", async () => {
    const { meshes, still, unmount } = await mount(part());
    expect(meshes).toHaveLength(1);
    expect(still).toEqual(meshes);
    await unmount();
    expect(isHeld(meshes[0])).toBe(false);
});

it("leaves a part under what moves casting live", async () => {
    const { meshes, still } = await mount(
        <KitStillContext value={false}>{part()}</KitStillContext>,
    );
    expect(meshes).toHaveLength(1);
    expect(still).toHaveLength(0);
});

it("leaves a wind-bent part casting live, its shadow swaying", async () => {
    const { meshes, still } = await mount(
        <KitMesh texture={stoneWall} geometry={bendingBox()} windBend />,
    );
    expect(meshes).toHaveLength(1);
    expect(still).toHaveLength(0);
});

it("holds a windmill's standing parts and leaves each turning part live", async () => {
    //  Its door reads the world, as a house's does.
    const { meshes, advance } = await mount(
        <WorldProvider world={createGameWorld(coreGame)}>
            <Windmill
                fields={windmillFields.parse({ turning: true })}
                seed={7}
                readGroundHeight={() => 0}
            />
        </WorldProvider>,
    );
    const turnsBefore = meshes.map((mesh) => mesh.parent?.rotation.z);
    await advance();
    const turning = meshes.filter(
        (mesh, index) => mesh.parent?.rotation.z !== turnsBefore[index],
    );
    const standing = meshes.filter((mesh) => !turning.includes(mesh));
    expect(turning.length).toBeGreaterThan(0);
    expect(standing.length).toBeGreaterThan(0);
    expect(turning.filter(isHeld)).toHaveLength(0);
    expect(standing.filter((mesh) => !isHeld(mesh))).toHaveLength(0);
});

it("leaves a building site, which rises on each strike, casting live", async () => {
    const { meshes, still } = await mount(
        <BuildingSite fields={buildingSiteFields.parse({})} seed={3} />,
    );
    expect(meshes.length).toBeGreaterThan(0);
    expect(still).toHaveLength(0);
});

it("leaves a site's ghost out of the cached shadow", async () => {
    const { meshes, still } = await mount(<Ghost>{part()}</Ghost>);
    expect(meshes).toHaveLength(1);
    expect(still).toHaveLength(0);
});

it("leaves a rising village sign live and holds a standing one", async () => {
    const sign = (rises: boolean) => (
        <VillageSign name="Hollow" position={[0, 0, 0]} rises={rises} />
    );
    const rising = await mount(sign(true));
    expect(rising.meshes.length).toBeGreaterThan(0);
    expect(rising.still).toHaveLength(0);
    await rising.unmount();
    const standing = await mount(sign(false));
    expect(standing.still.length).toBeGreaterThan(0);
});

/** Two windmills, each holding a door, in a development world of a game
 *  that lists none of the kit's plugins, so their views check the doors. */
const drawMills = (doors: readonly string[]) => {
    const world = createGameWorld(coreGame);
    world.add(DevWorldTrait);
    return (
        <WorldProvider world={world}>
            {doors.map((door, index) => (
                <Windmill
                    key={index}
                    fields={windmillFields.parse({ doorName: door })}
                    seed={7}
                    readGroundHeight={() => 0}
                    entity={world.spawn(DoorTrait({ door }))}
                />
            ))}
        </WorldProvider>
    );
};

it("refuses a mill's misspelt door, and a door two mills name, in a game without townsfolk", async () => {
    await mount(drawMills([farmDoors.mill.name]));
    await expect(mount(drawMills(["mil"]))).rejects.toThrow(
        /names the door "mil", which no defineDoors call declares/,
    );
    await expect(
        mount(drawMills([farmDoors.mill.name, farmDoors.mill.name])),
    ).rejects.toThrow(/which another house on the map names too/);
});
