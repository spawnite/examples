// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import models from "../../../src/models.json";

//  Every spray card of a painted tree reads its sprite inside the bough
//  atlas: a spray mirrored about its twig chose its span before the mirror
//  and read past the atlas's edge.
const forest = join(import.meta.dirname, "../../../public");
const trees = Object.entries(models as Record<string, { path: string }>)
    .filter(([id]) =>
        /^(spruce-.*-v2|sapling-spruce-.*-v2|hero-pine|landmark-pine)(-far)?$/.test(
            id,
        ),
    )
    .map(([id, { path }]) => [id, path] as const);

/** The least and most texture coordinate of a GLB's card primitives,
 *  `foliage` and a far level's `far-foliage`, and how many it read. */
function readFoliageUvRange(file: string) {
    const bytes = readFileSync(file);
    const jsonLength = bytes.readUInt32LE(12);
    const gltf = JSON.parse(
        bytes.subarray(20, 20 + jsonLength).toString("utf8"),
    );
    const bin = 20 + jsonLength + 8;
    let least = Infinity;
    let most = -Infinity;
    let read = 0;
    for (const mesh of gltf.meshes)
        for (const primitive of mesh.primitives) {
            //  A far level's cards are `far-foliage`.
            if (
                !["foliage", "far-foliage"].includes(
                    gltf.materials[primitive.material].name,
                )
            )
                continue;
            const accessor = gltf.accessors[primitive.attributes.TEXCOORD_0];
            const view = gltf.bufferViews[accessor.bufferView];
            const start =
                bin + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
            for (let i = 0; i < accessor.count * 2; i++) {
                const value = bytes.readFloatLE(start + i * 4);
                least = Math.min(least, value);
                most = Math.max(most, value);
                read += 1;
            }
        }
    return { least, most, read };
}

describe("the painted trees' spray cards", () => {
    it("finds the trees", () => {
        expect(trees.length).toBeGreaterThanOrEqual(30);
        //  The Pine's landmark, which a rename would drop from the filter.
        expect(trees.map(([id]) => id)).toContain("landmark-pine");
    });

    it.each(trees)("%s reads its sprites inside the atlas", (_, path) => {
        const { least, most, read } = readFoliageUvRange(join(forest, path));
        //  A file with no foliage read would pass vacuously.
        expect(read).toBeGreaterThan(0);
        expect(least).toBeGreaterThanOrEqual(0);
        expect(most).toBeLessThanOrEqual(1);
    });
});
