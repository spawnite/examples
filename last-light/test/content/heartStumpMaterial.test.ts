// @vitest-environment node
import { MeshStandardMaterial, Texture, Vector3 } from "three";
import { cameraPosition, uniform } from "three/tsl";
import type { MeshStandardNodeMaterial } from "three/webgpu";
import { describe, expect, it, vi } from "vitest";

//  The bark's tiles answered with empty textures, so nothing loads.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    loadImageTexture: () => new Texture(),
}));

const { createHeartStumpMaterial } =
    await import("../../src/content/heartStumpMaterial");

//  The Heart's stump draws one material on both its levels, its painted
//  char glowing at the site's share through the smoke it stands in.

const smoke = { near: 3, far: 70, start: 4, density: 0.03, opacity: 0.9 };

function makeGlow() {
    return {
        share: uniform(1),
        fallenShare: 0.12,
        foot: uniform(new Vector3()),
        night: uniform(1),
        nightExposure: 2,
        smoke,
    };
}

/** A material the stump's files carry, which its own replaces. */
const file = new MeshStandardMaterial();

describe("the Heart's stump material", () => {
    it("makes one material, which both levels share", () => {
        const make = createHeartStumpMaterial(makeGlow());
        const material = make(file) as MeshStandardNodeMaterial;
        expect(make(new MeshStandardMaterial())).toBe(material);
        expect(material.emissiveNode).toBeTruthy();
        material.dispose();
    });

    it("wires its glow to the camera's distance and the hour's night share", () => {
        //  The scene's fog takes the glow as it takes the bark's colour, so
        //  the emission reads both to outburn the night's smoke. This
        //  checks the wiring alone: no test here evaluates a shader, so the
        //  look shots check the glow's strength.
        const glow = makeGlow();
        const material = createHeartStumpMaterial(glow)(
            file,
        ) as MeshStandardNodeMaterial;
        const reads = new Set<unknown>();
        material.emissiveNode?.traverse((node) => {
            reads.add(node);
        });
        expect(reads).toContain(cameraPosition);
        expect(reads).toContain(glow.night);
        material.dispose();
    });
});
