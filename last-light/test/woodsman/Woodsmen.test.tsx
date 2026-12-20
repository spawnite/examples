// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    findSocket,
    HumanoidSocket,
    readyRendererForTest,
    RefTrait,
    WorldProvider,
} from "@spawnite/engine";
import {
    CharacterTrait,
    dealDamage,
    readControlled,
    readTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { readGlb } from "@spawnite/testing/draco";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Ref } from "react";
import {
    BoxGeometry,
    Group,
    InstancedMesh,
    type Material as DrawMaterial,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    PerspectiveCamera,
    Vector3,
} from "three";
import { afterEach, expect, it, vi } from "vitest";
import { Woodsmen } from "../../src/woodsman/Woodsmen";
import { game } from "../../src/game";
import { Material } from "../../src/gathering/resources";
import { lampAt, lanternHookNode } from "../../src/lantern/PackLantern";
import { createWatcherTraits } from "../../src/night/shades";

//  Every page draws every woodsman's gear, his own and every other
//  player's: the hatchet, and the lantern on his pack with its light, a cue each
//  player sees on every page alike. A real room and two
//  players' pages, the second page drawing the woodsmen.

//  Each file a group named for it, one for each file as the loader's cache
//  keeps it, holding the file's named nodes, so a socket's search meets
//  the rucksack's own `lantern-hook` as on a page. The lantern's meshes are
//  small boxes, each of its own, so its instanced views batch their copies
//  as on a page. Every other mesh is left out: its paint loads a texture,
//  which a node test cannot.
const files = new Map<string, Group>();
vi.mock("@react-three/fiber", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeLoader(
        importOriginal,
        (_loader, url) => {
            const name = String(url);
            let scene = files.get(name);
            if (!scene) {
                scene = Object.assign(new Group(), { name });
                for (const node of readFileNodes(name)) {
                    if (node.mesh !== undefined && !lanternFiles.includes(name))
                        continue;
                    const part =
                        node.mesh === undefined
                            ? new Object3D()
                            : new Mesh(new BoxGeometry(0.1, 0.1, 0.1), tin);
                    scene.add(Object.assign(part, { name: node.name }));
                }
                files.set(name, scene);
            }
            return { scene };
        },
    ),
);

const lanternFiles = [
    "assets/hand-lantern.glb",
    "assets/hand-lantern-bail.glb",
    "assets/lantern-hood.glb",
];
const tin = new MeshStandardMaterial();

//  The lantern's paint plain, as its meshes are.
vi.mock("../../src/forest/propMaterials", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/forest/propMaterials")
    >()),
    readHandLanternMaterial: () => () => tin,
}));

/** The named nodes of the game's GLB at `url`, none for another file. */
function readFileNodes(url: string) {
    const path = join(import.meta.dirname, "../../public", url);
    if (!url.endsWith(".glb") || !existsSync(path)) return [];
    const { json } = readGlb(readFileSync(path));
    const { nodes = [] } = json as {
        nodes?: { name?: string; mesh?: number }[];
    };
    return nodes.flatMap((node) =>
        node.name ? [{ name: node.name, mesh: node.mesh }] : [],
    );
}

//  Drei's canvas-drawn textures; a node test has no document.
vi.mock("@react-three/drei", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeDrei(importOriginal),
);

//  The flame a plain card; a node test has no image to load its atlas.
vi.mock("../../src/lantern/PaintedFlame", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/lantern/PaintedFlame")
    >()),
    PaintedFlame: () => <mesh name="flame" />,
}));

//  The guns drawn as nothing: the player's own woodsman mounts the guns'
//  HUD, the Game's, which a view test does not mount. Their own tests are
//  under test/weapons.
vi.mock("../../src/weapons/WoodsmanGuns", () => ({
    WoodsmanGuns: () => null,
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        //  The light a bare light object named for its colour: its pool is
        //  the Game's, which a view test does not mount.
        PointLight: ({
            ref,
            color,
        }: {
            ref?: Ref<InstanceType<typeof engine.PointLightObject>>;
            color?: string;
        }) => (
            <primitive
                ref={ref}
                object={Object.assign(new engine.PointLightObject(), {
                    name: `light ${color}`,
                })}
            />
        ),
    };
});

const lanternLight = "light #ffb04c";
const axe = "assets/forest/wood-axe.glb";
const packRucksack = "assets/pack-rucksack.glb";
const packTimber = "assets/pack-timber.glb";

let room: TestRoom | undefined;
let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
    await room?.close();
    room = undefined;
    vi.unstubAllGlobals();
});

/** How many objects named `name` stand in `root`. */
function countNamed(root: Object3D | null | undefined, name: string) {
    let count = 0;
    root?.traverse((object) => {
        if (object.name === name) count++;
    });
    return count;
}

/** How many objects named `name` draw in `root`, each with every group
 *  up to `root` shown. */
function countShown(root: Object3D | null | undefined, name: string) {
    let count = 0;
    root?.traverseVisible((object) => {
        if (object.name === name) count++;
    });
    return count;
}

/** Ada's and Bea's pages in a room with a night's watcher, a character no
 *  player controls, beside Ada, and Ada carrying `adaCarries`, each item
 *  one; the woodsmen drawn on Bea's page; each body as Bea's page draws
 *  it; and `redraw`, which knocks Ada out and draws the pages again. */
async function drawOnSecondPage(adaCarries: readonly Material[] = []) {
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    const bea = await room.joinPage({ name: "Bea" });
    const { world } = room;
    const [adas] = readControlled(world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    const watcher = await room.runAuthoritativeSystem((step) => {
        for (const item of adaCarries) addItem(step, adas, { item, count: 1 });
        return spawn(step, {
            position: [4, 0, 0],
            traits: createWatcherTraits(adas, 3),
        });
    });
    await room.play(0.5);
    await readyRendererForTest();
    const renderer = await create(<WorldProvider world={bea.world} />);
    unmount = () => renderer.unmount();
    //  The players' nameplates draw to a canvas, and a node test has none
    //  past the renderer's own: a plate then lays out with no texture.
    vi.stubGlobal("document", {
        createElement: () => ({ getContext: () => null }),
    });
    await renderer.update(
        <WorldProvider world={bea.world}>
            <Woodsmen spawn={{ position: [0, 0, 0], facing: 0 }} />
        </WorldProvider>,
    );
    //  A frame to find each body's sockets, and one to hang the gear.
    await act(() => renderer.advanceFrames(2, 1 / 60));
    const drawn = (entity: Entity | undefined) => {
        const copy = entity && bea.findPageEntity(entity);
        return copy ? readTrait(copy, RefTrait)?.object : undefined;
    };
    const woodsman = (page: TestPage) => readControlled(world, page.player)[0];
    //  A character, as the stream hands it to Bea's page, so the gear could
    //  go on it.
    expect(bea.findPageEntity(watcher)?.has(CharacterTrait)).toBe(true);
    const knockOutAda = async () => {
        await room?.runAuthoritativeSystem((step) => {
            dealDamage(step, adas, { amount: 1000 });
        });
        await room?.play(0.5);
        await act(() => renderer.advanceFrames(2, 1 / 60));
    };
    const otherCopy = bea.findPageEntity(woodsman(ada));
    return {
        other: drawn(woodsman(ada)),
        otherBack: otherCopy && findSocket(otherCopy, HumanoidSocket.Back),
        otherLeftHand:
            otherCopy && findSocket(otherCopy, HumanoidSocket.LeftHand),
        own: drawn(woodsman(bea)),
        watcher: drawn(watcher),
        knockOutAda,
        scene: renderer.scene.instance,
    };
}

/** The batches the lantern's instanced parts draw in on `scene`, each with
 *  its copies written as a draw from `camera` writes them. */
function drawLanternBatches(scene: Object3D, camera: PerspectiveCamera) {
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const batches = scene.children.filter(
        (child): child is InstancedMesh =>
            child instanceof InstancedMesh && child.name.includes("lantern"),
    );
    for (const batch of batches)
        batch.onBeforeRender(
            undefined as never,
            scene as never,
            camera,
            batch.geometry,
            batch.material as DrawMaterial,
            null as never,
        );
    return batches;
}

/** Metres from `point` to the nearest of `batch`'s drawn copies. */
function readNearestCopy(batch: InstancedMesh, point: Vector3) {
    const copy = new Vector3();
    let nearest = Infinity;
    for (let index = 0; index < batch.count; index++) {
        const at = index * 16;
        copy.fromArray(batch.instanceMatrix.array, at + 12);
        copy.applyMatrix4(batch.matrixWorld);
        nearest = Math.min(nearest, copy.distanceTo(point));
    }
    return nearest;
}

it("draws the other player's woodsman with his lantern and its light on his pack and no hatchet off his hand, the page's own once, and a watcher none", async () => {
    const { other, otherBack, otherLeftHand, own, watcher } =
        await drawOnSecondPage();
    expect(other).toBeDefined();
    expect(countNamed(other, lanternLight)).toBe(1);
    //  On the pack's hook, off his back's socket, and in no hand: hung
    //  through the engine's attachment from the hook's own node.
    expect(countNamed(otherBack, lanternLight)).toBe(1);
    expect(
        countNamed(otherBack?.getObjectByName(lanternHookNode), lanternLight),
    ).toBe(1);
    expect(countNamed(otherLeftHand, lanternLight)).toBe(0);
    //  No hatchet on his body while his hand holds none.
    expect(countShown(other, axe)).toBe(0);
    expect(countNamed(own, lanternLight)).toBe(1);
    expect(countShown(own, axe)).toBe(0);
    expect(watcher).toBeDefined();
    expect(countNamed(watcher, lanternLight)).toBe(0);
    expect(countNamed(watcher, axe)).toBe(0);
}, 60_000);

it("draws both carried lanterns with their cores inside the glass from the side and behind", async () => {
    const { otherBack, own, scene } = await drawOnSecondPage();
    const hook = otherBack?.getObjectByName(lanternHookNode);
    if (!hook) throw new Error("The other player's pack has no hook.");
    const otherLamp = hook.getObjectByName("pack-lantern");
    if (!otherLamp) throw new Error("The other player's lantern did not hang.");
    const ownLamp = own?.getObjectByName("pack-lantern");
    if (!ownLamp) throw new Error("The page's own lantern did not hang.");
    const at = hook.getWorldPosition(new Vector3());
    const otherGlass = otherLamp.localToWorld(new Vector3(...lampAt));
    const ownGlass = ownLamp.localToWorld(new Vector3(...lampAt));
    expect(countShown(ownLamp, "lantern-core")).toBe(1);
    expect(
        ownLamp
            .getObjectByName("lantern-core")
            ?.getWorldPosition(new Vector3())
            .distanceTo(ownGlass),
    ).toBeLessThan(0.0001);

    for (const offset of [new Vector3(1.5, 0, 0), new Vector3(0, 0, 1.5)]) {
        const camera = new PerspectiveCamera();
        camera.position.copy(at).add(offset);
        camera.lookAt(at);
        const batches = drawLanternBatches(scene, camera);
        const cores = batches.filter(
            (batch) => batch.name === "remote-lantern-cores",
        );
        expect(cores).toHaveLength(1);
        for (const core of cores) {
            expect(core.count).toBe(1);
            expect(readNearestCopy(core, otherGlass)).toBeLessThan(0.0001);
        }
        //  The bail, the hood and the lantern's body.
        const shells = batches.filter((batch) => !cores.includes(batch));
        expect(shells.length).toBeGreaterThanOrEqual(3);
        for (const batch of shells) {
            //  His and the page's own.
            expect(batch.count, batch.name).toBe(2);
            //  Within the lantern's height of the hook, never at the
            //  world's origin.
            expect(readNearestCopy(batch, at), batch.name).toBeLessThan(0.6);
        }
    }
}, 60_000);

it("draws the other player's pack laden by the kinds he carries, and empty once a knockout drops them, the page's own empty", async () => {
    const { other, own, knockOutAda } = await drawOnSecondPage([Material.Wood]);
    expect(countShown(other, packRucksack)).toBe(1);
    expect(countShown(other, packTimber)).toBe(1);
    expect(countShown(own, packRucksack)).toBe(1);
    expect(countShown(own, packTimber)).toBe(0);

    await knockOutAda();
    expect(countShown(other, packRucksack)).toBe(1);
    expect(countShown(other, packTimber)).toBe(0);
}, 60_000);
