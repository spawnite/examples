// @vitest-environment node
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import {
    livingBirchFarModel,
    livingBirchModel,
} from "../../src/content/living-birch-shape";
import models from "../../src/models.json";

//  The birch's far level draws past 50 m in place of its near one, and a
//  player walking toward a grove sees each tree swap. The two levels share
//  one material, so what the swap can change is in the files: where each
//  leaf card hangs, the colour baked into each vertex, and the bark, which
//  the near level paints finer in an atlas of its own.

/** Each level's atlas share across that its bark takes, from its left
 *  edge, as `ATLASES` in `models/birch_kit.py` lays them out: the far
 *  level's strip of 256 px of 1,024, the near level's own regions of
 *  1,280 px of 2,048. The sprays' cells fill the rest to the right, the
 *  kit copying the same painted leaves into both before each is encoded. */
const barkShares: Partial<Record<keyof typeof models, number>> = {
    [livingBirchModel]: 1280 / 2048,
    [livingBirchFarModel]: 256 / 1024,
};

interface Corner {
    position: number[];
    uv: number[];
    colour: number[];
}

type Triangle = [Corner, Corner, Corner];

/** Each triangle of a level's file, split into its bark (trunk and limbs)
 *  and its leaf cards by the atlas column it reads, with each corner's
 *  values decoded from however the file stores them. */
async function readParts(model: keyof typeof models) {
    const barkShare = barkShares[model]!;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const document = await io.read(
        fileURLToPath(
            new URL(`../../public/${models[model].path}`, import.meta.url),
        ),
    );
    const parts: Record<"bark" | "leaves", Triangle[]> = {
        bark: [],
        leaves: [],
    };
    for (const mesh of document.getRoot().listMeshes())
        for (const primitive of mesh.listPrimitives()) {
            const position = primitive.getAttribute("POSITION")!;
            const colour = primitive.getAttribute("COLOR_0")!;
            const uv = primitive.getAttribute("TEXCOORD_0")!;
            const indices = primitive.getIndices();
            const count = indices?.getCount() ?? position.getCount();
            const corner = (index: number): Corner => {
                const vertex = indices ? indices.getScalar(index) : index;
                const [u, v] = uv.getElement<[number, number]>(vertex, [0, 0]);
                return {
                    position: position.getElement(vertex, []),
                    //  A leaf's u across the sprays' cells alone, so the
                    //  two levels' atlases compare.
                    uv: [
                        u < barkShare ? u : (u - barkShare) / (1 - barkShare),
                        v,
                    ],
                    colour: colour.getElement(vertex, []).slice(0, 3),
                };
            };
            for (let first = 0; first < count; first += 3) {
                const triangle: Triangle = [
                    corner(first),
                    corner(first + 1),
                    corner(first + 2),
                ];
                const isBark =
                    uv.getElement(
                        indices ? indices.getScalar(first) : first,
                        [],
                    )[0] < barkShare;
                parts[isBark ? "bark" : "leaves"].push(triangle);
            }
        }
    return parts;
}

/** A triangle's corners, rounded to a millimetre and to the atlas's and
 *  the colour's third or fourth place, in an order that ignores how the
 *  file orders its vertices. */
const readKey = (triangle: Triangle) =>
    triangle
        .map(({ position, uv, colour }) =>
            [
                ...position.map((value) => value.toFixed(3)),
                ...uv.map((value) => value.toFixed(4)),
                ...colour.map((value) => value.toFixed(3)),
            ].join(","),
        )
        .sort()
        .join(" ");

/** A part's colour, weighted by each triangle's area, as one brightness:
 *  Rec. 709 luma. */
function readLuma(triangles: Triangle[]) {
    let area = 0;
    let luma = 0;
    for (const [a, b, c] of triangles) {
        const u = [0, 1, 2].map((k) => b.position[k] - a.position[k]);
        const v = [0, 1, 2].map((k) => c.position[k] - a.position[k]);
        const size =
            Math.hypot(
                u[1] * v[2] - u[2] * v[1],
                u[2] * v[0] - u[0] * v[2],
                u[0] * v[1] - u[1] * v[0],
            ) / 2;
        const [r, g, blue] = [0, 1, 2].map(
            (k) => (a.colour[k] + b.colour[k] + c.colour[k]) / 3,
        );
        area += size;
        luma += size * (0.2126 * r + 0.7152 * g + 0.0722 * blue);
    }
    return luma / area;
}

test("the birch's far level hangs the near level's leaf cards, each in its place and colour", async () => {
    const near = await readParts(livingBirchModel);
    const far = await readParts(livingBirchFarModel);
    //  Its far crown hung fewer, larger sprays of its own, a sixth darker,
    //  so a crown's outline, gaps and light changed as it swapped.
    expect(far.leaves.map(readKey).sort()).toEqual(
        near.leaves.map(readKey).sort(),
    );
});

test("the birch's far level bakes its bark as bright as its near level", async () => {
    const near = await readParts(livingBirchModel);
    const far = await readParts(livingBirchFarModel);
    //  Its far bark baked 0.63 of the near bark's brightness, so every
    //  trunk went grey at 50 m. The far bark leaves out the near level's
    //  twigs, a shade darker than the trunk and under a pixel past the
    //  switch, so it reads up to a tenth lighter.
    expect(Math.abs(readLuma(far.bark) / readLuma(near.bark) - 1)).toBeLessThan(
        0.1,
    );
});

test("each birch level draws one primitive on an atlas of its own size", async () => {
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const sizes: Record<string, number[][]> = {};
    for (const model of [livingBirchModel, livingBirchFarModel] as const) {
        const document = await io.read(
            fileURLToPath(
                new URL(`../../public/${models[model].path}`, import.meta.url),
            ),
        );
        const primitives = document
            .getRoot()
            .listMeshes()
            .flatMap((mesh) => mesh.listPrimitives());
        sizes[model] = primitives.map(
            (primitive) =>
                primitive.getMaterial()?.getBaseColorTexture()?.getSize() ?? [],
        );
    }
    //  The near level's UVs read the 2,048 px atlas, so the far level's
    //  1,024 px image on its mesh would show its leaves where its bark is.
    expect(sizes).toEqual({
        [livingBirchModel]: [[2048, 1024]],
        [livingBirchFarModel]: [[1024, 1024]],
    });
});
