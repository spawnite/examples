// @vitest-environment node
import { readFileSync } from "node:fs";
import type { GLTF } from "@gltf-transform/core";
import { DataTexture, MeshStandardMaterial, Texture, Vector2 } from "three";
import { describe, expect, it, vi } from "vitest";
import { readGlb } from "@spawnite/testing/draco";
import models from "../../src/models.json";

//  Every image the prop materials ask the engine for, by its file and
//  orientation, each answered with an empty texture so nothing loads.
const requested = vi.hoisted((): string[] => []);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    loadImageTexture: (url: string, options?: { flipY?: boolean }) => {
        requested.push(`${url} flipY ${options?.flipY ?? true}`);
        return new Texture();
    },
}));

const { propMaterials, preloadDeadwoodMaps } =
    await import("../../src/forest/propMaterials");
const askedAtImport = [...requested];

/** The dead wood registered with painted materials. */
const forestModels = Object.keys(propMaterials)
    .filter((id) => /^(deadfall|snag|stump-cut|log-fallen)/.test(id))
    .sort();

/** Reads a registered model's glTF document. */
function readModelJson(id: string): GLTF.IGLTF {
    const { path } = (models as Record<string, { path: string }>)[id];
    const { json } = readGlb(
        readFileSync(new URL(`../../public/${path}`, import.meta.url)),
    );
    return json as GLTF.IGLTF;
}

function listDrawnPartNames({
    scene = 0,
    scenes = [],
    nodes = [],
    meshes = [],
    materials = [],
}: GLTF.IGLTF): string[] {
    const nodesToVisit = [...(scenes[scene]?.nodes ?? [])];
    const names = new Set<string>();
    for (const nodeIndex of nodesToVisit) {
        const { mesh, children = [] } = nodes[nodeIndex];
        nodesToVisit.push(...children);
        if (mesh === undefined) continue;
        for (const { material } of meshes[mesh].primitives)
            if (material !== undefined)
                names.add(materials[material].name ?? "");
    }
    return [...names];
}

/** The files and orientations each call asks for, once each. */
function readAsked(ask: () => void): string[] {
    requested.length = 0;
    ask();
    return [...new Set(requested)].sort();
}

describe("the prop materials", () => {
    it("light the rucksack's vents alone: none short of the glow u, the dull ember at it and the hot one at one past it", async () => {
        const { packGlowU } = await import("../../src/forest/propMaterials");
        const pack = propMaterials["pack-rucksack"](
            new MeshStandardMaterial({ name: "pack-canvas" }),
        ) as MeshStandardMaterial;
        const map = pack.emissiveMap as DataTexture;
        const bytes = map.image.data!;
        map.updateMatrix();
        const texel = (u: number) => {
            const at = new Vector2(u, 0.5).applyMatrix3(map.matrix);
            //  Clamped at the edges, read at its texel.
            const x = Math.min(Math.max(at.x, 0), 1 - 1e-9) * map.image.width;
            return {
                x,
                rgb: [...bytes.slice(Math.floor(x) * 4, Math.floor(x) * 4 + 3)],
            };
        };
        for (const u of [-2, 0, 2])
            expect(texel(u).rgb, `u ${u}`).toEqual([0, 0, 0]);
        expect(texel(packGlowU).x).toBeCloseTo(1.5);
        expect(texel(packGlowU + 1).x).toBeCloseTo(2.5);
        //  The hot ember the brighter, the dull one red.
        const [, dull, hot] = [0, 1, 2].map((index) => [
            ...bytes.slice(index * 4, index * 4 + 3),
        ]);
        expect(hot[1]).toBeGreaterThan(dull[1]);
        expect(dull[0]).toBeGreaterThan(dull[1]);
        expect(pack.emissive.r).toBeGreaterThan(0);
        //  The near and far files' equal materials wear one.
        expect(
            propMaterials["pack-rucksack-far"](
                new MeshStandardMaterial({ name: "pack-canvas" }),
            ),
        ).toBe(pack);
    });

    it("dress the chests' and the tables' equal oak in one material", () => {
        const oak = () => new MeshStandardMaterial({ name: "home-oak-wood" });
        for (const id of [
            "landmark-chest-body",
            "landmark-chest-lid",
            "home-crafting-table",
            "home-crafting-table-2",
            "home-crafting-table-3",
        ])
            expect(propMaterials[id](oak())).toBe(
                propMaterials["home-chest"](oak()),
            );
    });

    it("dress the stairs and garden bed's equal weathered wood in one material", () => {
        const wood = () => new MeshStandardMaterial({ name: "home-wood" });
        expect(propMaterials["home-stairs"](wood())).toBe(
            propMaterials["home-garden-bed"](wood()),
        );
    });

    it("ask for no image as the module loads", () => {
        expect(askedAtImport).toEqual([]);
    });

    it("reads only materials used by primitives in the model's default scene", () => {
        expect(
            listDrawnPartNames({
                asset: { version: "2.0" },
                scene: 1,
                scenes: [{ nodes: [0] }, { nodes: [1] }],
                nodes: [{ mesh: 0 }, { children: [2] }, { mesh: 1 }],
                meshes: [
                    { primitives: [{ attributes: {}, material: 1 }] },
                    { primitives: [{ attributes: {}, material: 0 }] },
                ],
                materials: [
                    { name: "bark" },
                    { name: "moss" },
                    { name: "wood" },
                ],
            }),
        ).toEqual(["bark"]);
    });

    it("ask early for exactly the painted maps the forest's dead wood wears, in its orientations", () => {
        expect(forestModels).toEqual([
            "deadfall-a-far",
            "log-fallen",
            "log-fallen-far",
            "stump-cut",
        ]);
        const worn = readAsked(() => {
            for (const id of forestModels)
                for (const name of listDrawnPartNames(readModelJson(id)))
                    propMaterials[id](new MeshStandardMaterial({ name }));
        });
        expect(worn).toEqual([
            "assets/floor/painted-cover.webp flipY false",
            "assets/forest/deadwood-bark-painted.webp flipY false",
            "assets/forest/deadwood-wood-painted.webp flipY false",
        ]);
        expect(readAsked(preloadDeadwoodMaps)).toEqual(worn);
    });
});
