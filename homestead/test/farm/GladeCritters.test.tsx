// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import {
    DataTexture,
    type Mesh,
    type Object3D,
    PerspectiveCamera,
    Texture,
} from "three";
import { afterAll, expect, it, vi } from "vitest";
import {
    createCardBatch,
    createCardMaterial,
    createGuideCardMaterial,
    guideCardRenderOrder,
} from "../../src/farm/GladeCritters";
import { Cards } from "../../src/farm/trailCards";
import { GoalMarker } from "../../src/kits/diorama-village/guide";
import { fadedTopRenderOrder } from "../../src/kits/diorama-village/objects/travelArch";

//  jsdom lays nothing out, so the marker's tag has no size to watch.
vi.stubGlobal(
    "ResizeObserver",
    class {
        observe = vi.fn();
        disconnect = vi.fn();
    },
);
afterAll(() => vi.unstubAllGlobals());

it("draws a guide card after the scene's solids and writes no depth, so the dog in front of the farmer is no cover for the farmer's silhouette", () => {
    const material = createGuideCardMaterial(new Texture(), 0.6);
    expect(material.depthWrite).toBe(false);
    expect(material.transparent).toBe(true);
    expect(material.depthTest).toBe(true);
    material.dispose();
});

it("keeps a batched critter card a cutout that writes depth, so a nearer bird in the batch hides a farther one", () => {
    const material = createCardMaterial(new Texture(), 0.3);
    expect(material.depthWrite).toBe(true);
    expect(material.transparent).toBe(false);
    material.dispose();
});

it("draws a batch of cards only while it holds one, so no empty draw reaches the browser", () => {
    const { mesh, draw } = createCardBatch(2);
    const camera = new PerspectiveCamera();
    const card = {
        x: 0,
        y: 0,
        z: 0,
        width: 1,
        height: 1,
        cell: {
            atlas: { width: 32, height: 32 },
            x: 0,
            y: 0,
            width: 32,
            height: 32,
        },
    };
    expect(mesh.visible).toBe(false);
    draw([card], camera);
    expect(mesh.visible).toBe(true);
    expect(mesh.geometry.drawRange.count).toBe(6);
    draw([], camera);
    expect(mesh.visible).toBe(false);
    mesh.geometry.dispose();
});

it("draws a guide card after the guide's ring, so the ring never crosses the dog sat at it, and before the light trail", async () => {
    const renderer = await create(
        <GoalMarker position={[0, 0, 0]} image={undefined} label="Goal" />,
    );
    await act(() => renderer.advanceFrames(1, 1 / 60));
    const orders: number[] = [];
    renderer.scene.instance.traverse((object: Object3D) => {
        if ((object as Mesh).isMesh) orders.push(object.renderOrder);
    });
    await renderer.unmount();
    const trail = new Cards({ capacity: 1, map: new DataTexture() });
    expect(orders.length).toBeGreaterThan(0);
    expect(guideCardRenderOrder).toBeGreaterThan(Math.max(...orders));
    expect(guideCardRenderOrder).toBeLessThan(trail.mesh.renderOrder);
    trail.dispose();
});

it("draws a guide card before a travel arch's faded top, so the dog under it takes the veil the farmer does", () => {
    expect(guideCardRenderOrder).toBeLessThan(fadedTopRenderOrder);
});
