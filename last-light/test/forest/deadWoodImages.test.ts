// @vitest-environment node
import { readFileSync } from "node:fs";
import type { GLTF } from "@gltf-transform/core";
import { describe, expect, it } from "vitest";
import { readGlb } from "@spawnite/testing/draco";

//  The dead wood's materials in `src/forest/propMaterials.ts` replace
//  most of what its scans carry: a file that still names a replaced image
//  makes the page fetch and decode it for nothing.

interface TextureSlot {
    index: number;
}

interface GltfMaterial {
    name?: string;
    pbrMetallicRoughness?: {
        baseColorTexture?: TextureSlot;
        metallicRoughnessTexture?: TextureSlot;
    };
    normalTexture?: TextureSlot;
    occlusionTexture?: TextureSlot;
    emissiveTexture?: TextureSlot;
}

interface Gltf extends Pick<
    GLTF.IGLTF,
    "scene" | "scenes" | "nodes" | "meshes"
> {
    materials?: GltfMaterial[];
    textures?: {
        source?: number;
        extensions?: { EXT_texture_webp?: { source: number } };
    }[];
    images?: { uri?: string; bufferView?: number }[];
}

/** The glTF JSON of `model`'s file under the forest's assets. */
function readGltf(model: string): Gltf {
    const { json } = readGlb(
        readFileSync(
            new URL(`../../public/assets/forest/${model}.glb`, import.meta.url),
        ),
    );
    return json as Gltf;
}

/** The image a texture slot of `gltf` reads, by its uri, or `embedded`. */
function readImage(gltf: Gltf, slot: TextureSlot): string {
    const texture = gltf.textures?.[slot.index];
    const source =
        texture?.extensions?.EXT_texture_webp?.source ?? texture?.source;
    const image = source === undefined ? undefined : gltf.images?.[source];
    return image?.uri ?? (image ? "embedded" : "missing");
}

/** Each drawn part's texture slots, each with the image it reads. */
function readSlots(model: string): Record<string, Record<string, string>> {
    const gltf = readGltf(model);
    const nodes = [...(gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? [])];
    const drawn = new Set<number>();
    for (const nodeIndex of nodes) {
        const { mesh, children = [] } = gltf.nodes![nodeIndex];
        nodes.push(...children);
        if (mesh === undefined) continue;
        for (const { material } of gltf.meshes![mesh].primitives)
            if (material !== undefined) drawn.add(material);
    }

    const slots: Record<string, Record<string, string>> = {};
    for (const index of drawn) {
        const material = gltf.materials![index];
        const pbr = material.pbrMetallicRoughness ?? {};
        const named: Record<string, TextureSlot | undefined> = {
            colour: pbr.baseColorTexture,
            roughness: pbr.metallicRoughnessTexture,
            normal: material.normalTexture,
            occlusion: material.occlusionTexture,
            emissive: material.emissiveTexture,
        };
        slots[material.name ?? ""] = Object.fromEntries(
            Object.entries(named)
                .filter(([, slot]) => slot)
                .map(([kind, slot]) => [kind, readImage(gltf, slot!)]),
        );
    }
    return slots;
}

/** The images `model`'s file lists, by uri, or `embedded`. */
function readImages(model: string): string[] {
    return (readGltf(model).images ?? [])
        .map((image) => image.uri ?? "embedded")
        .sort();
}

const barkNormal = "deadwood-bark-normal.webp";
const woodNormal = "deadwood-wood-normal.webp";

describe("the painted dead wood's files", () => {
    it("shares the fallen log's bark and cut maps at both levels", () => {
        const near = readSlots("log-fallen");
        const colourMap = expect.stringMatching(/^[a-f0-9]{64}\.jpg$/);
        expect(near).toEqual({
            "wood-bark": { colour: colourMap },
            "wood-cut": { colour: colourMap },
        });
        expect(near["wood-bark"].colour).not.toBe(near["wood-cut"].colour);
        expect(readSlots("log-fallen-far")).toEqual(near);
    });

    //  `definePaintedTimber` paints every part's colour and drops its
    //  occlusion and roughness, and the moss's and soil's normals. It keeps
    //  the bark's and the wood's normals, softened.
    it("keeps the burn debris branch's bark and wood normals", () => {
        const model = "deadfall-a-far";
        const slots = readSlots(model);
        for (const [part, named] of Object.entries(slots))
            expect([part, named]).toEqual([
                part,
                part === "bark"
                    ? { normal: barkNormal }
                    : part === "wood"
                      ? { normal: woodNormal }
                      : {},
            ]);
        expect(slots.bark).toEqual({ normal: barkNormal });
        expect(slots.wood).toEqual({ normal: woodNormal });
        expect(readImages(model)).toEqual([barkNormal, woodNormal]);
    });
});
