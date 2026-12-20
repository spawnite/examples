// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { Group, Mesh, MeshStandardMaterial, Texture } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { expect, it, vi } from "vitest";
import { BallModel } from "../../../src/views/ball/BallModel";

const model = vi.hoisted(() => ({ scene: null as Group | null }));
vi.mock("@spawnite/engine", async (original) => {
    const engine = await original<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useActiveQualityLevel: () => engine.QualityLevel.High,
        useModel: () => model,
    };
});

it("gives the drawn ball a matte finish without replacing the panel texture or changing the shared model", async () => {
    const map = new Texture();
    const source = new MeshStandardMaterial({ map, roughness: 0.55 });
    model.scene = new Group().add(new Mesh(undefined, source));
    const renderer = await create(<BallModel />);
    try {
        const root = renderer.scene.children[0]?.instance;
        const mesh = root?.getObjectByProperty("isMesh", true);
        if (
            !(mesh instanceof Mesh) ||
            !(mesh.material instanceof MeshStandardNodeMaterial)
        )
            throw new Error("Missing ball material");
        expect(mesh.material.map).toBe(map);
        expect(mesh.material.roughness).toBeGreaterThanOrEqual(0.85);
        expect(source.roughness).toBe(0.55);
    } finally {
        await renderer.unmount();
        source.dispose();
        map.dispose();
    }
});
