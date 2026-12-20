// @vitest-environment node
import { createHash } from "node:crypto";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { describe, expect, it } from "vitest";
import models from "../../src/models.json";

//  Each material slot of a model is a draw of its own. The keeper's pack is
//  on every back in a room, and the chests and the hero pine stand in the
//  scenes a player meets most, so each draws in as few slots as its look
//  allows: one, and two for the hero pine, whose needles are cut out of
//  their atlas and whose bark is not. The crafting table's tiers share the
//  chests' oak, so a home's chests and tables wear one material.

const slots: Record<string, string[]> = {
    "pack-rucksack": ["pack-canvas"],
    "pack-rucksack-far": ["pack-canvas"],
    "home-chest": ["home-oak-wood"],
    "home-stairs": ["home-wood"],
    "home-garden-bed": ["home-wood"],
    "home-crafting-table": ["home-oak-wood"],
    "home-crafting-table-2": ["home-oak-wood"],
    "home-crafting-table-3": ["home-oak-wood"],
    "landmark-chest-body": ["home-oak-wood"],
    "landmark-chest-lid": ["home-oak-wood"],
    "hero-pine": ["bark", "foliage"],
    "home-doorway": ["home-opening-wood"],
    "home-window": ["home-opening-wood"],
    "home-kiln": ["home-mixed-stone"],
    "home-roof-gable": ["home-gable-shakes"],
    "camp-cart": ["home-cart-wood"],
    "watchpost-fire": ["home-mixed-stone"],
    "watchpost-woodpile": ["home-wood"],
    "watchpost-crate": ["home-wood"],
    "watchpost-bedroll": ["home-wood"],
    "watchpost-barrel": ["home-wood"],
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

async function readFile(id: string) {
    const path = (models as Record<string, { path: string }>)[id]?.path;
    expect(path, id).toBeDefined();
    return io.read(join(import.meta.dirname, "../../public", path));
}

/** The materials `id`'s file draws, by its primitives. */
async function readSlots(id: string) {
    const document = await readFile(id);
    const primitives = document
        .getRoot()
        .listMeshes()
        .flatMap((mesh) => mesh.listPrimitives());
    return {
        //  Each primitive's material, null where it names none.
        materials: new Set(primitives.map((p) => p.getMaterial())),
        primitiveCount: primitives.length,
        triangles: primitives.reduce(
            (sum, p) => sum + p.getIndices()!.getCount() / 3,
            0,
        ),
    };
}

describe("the models' material slots", () => {
    it.each(Object.entries(slots))(
        "%s uses its expected material slots",
        async (id, names) => {
            const { materials, primitiveCount } = await readSlots(id);
            expect(primitiveCount).toBe(names.length);
            expect(
                [...materials]
                    .map((material) => material?.getName() ?? "none")
                    .sort((a, b) => a.localeCompare(b)),
            ).toEqual(names);
        },
    );

    it("draw the chests, the landmark chest's lid and the tables in one material, so one object dresses them", async () => {
        const [closed, ...parts] = await Promise.all(
            [
                "home-chest",
                "landmark-chest-body",
                "landmark-chest-lid",
                "home-crafting-table",
                "home-crafting-table-2",
                "home-crafting-table-3",
            ].map(async (id) => {
                const [material] = (await readSlots(id)).materials;
                return material!;
            }),
        );
        for (const part of parts) {
            expect(part.getName()).toBe(closed.getName());
            expect(part.equals(closed)).toBe(true);
        }
    });

    //  A home piece is drawn many times, so each table tier keeps within
    //  the chest's and the kiln's triangles.
    it.each([
        "home-crafting-table",
        "home-crafting-table-2",
        "home-crafting-table-3",
    ])("%s keeps within the chest's and the kiln's triangles", async (id) => {
        const [{ triangles }, chest, kiln] = await Promise.all(
            [id, "home-chest", "home-kiln"].map(readSlots),
        );
        expect(triangles).toBeGreaterThanOrEqual(chest.triangles);
        expect(triangles).toBeLessThanOrEqual(kiln.triangles);
    });

    it("draw the pack's far level at a small share of its near triangles", async () => {
        const near = await readSlots("pack-rucksack");
        const far = await readSlots("pack-rucksack-far");
        expect(far.triangles / near.triangles).toBeLessThan(0.1);
    });
});

//  The separate source slots supply the reference paint roles. A face's
//  original position and UV identify it regardless of the export order.
it.each([
    [
        "home-doorway",
        "fbae4415f4bffa7332603cbf9e344ab8ff3c31bb4389b7d086da9b744d651cea",
    ],
    [
        "home-window",
        "b9673bf158407ac532c54232bbc18a62de8260132b5a924b71d7311d92eaf81d",
    ],
    [
        "home-roof-gable",
        "3e39a58fe0da27d1e3ed900967f39f06a33970ce9b54f0dbeccbba1ba68e9ca9",
    ],
    [
        "home-kiln",
        "de57b91101b32c8234ab26faea4da790406c7c7f376ec9f5635914b3d6f0cde6",
    ],
    [
        "camp-cart",
        "1e12c9ba21c1af2f7c3f3adb4f0d6d9bf6ce2dfef058a1bfd61b2c844079f426",
    ],
    [
        "watchpost-fire",
        "b7dea614fe46a0287749628f34ffab36767385354c9877c72f6d88efa3c8e060",
    ],
] as const)(
    "%s keeps the original paint on each face",
    async (id, reference) => {
        const document = await readFile(id);
        const [primitive] = document.getRoot().listMeshes()[0].listPrimitives();
        const paint = primitive.getAttribute("_HOME_PAINT")!.getArray()!;
        const positions = primitive.getAttribute("POSITION")!.getArray()!;
        const uvs = primitive.getAttribute("TEXCOORD_0")!.getArray()!;
        const indices = primitive.getIndices()!.getArray()!;
        const faces = [];
        for (let offset = 0; offset < indices.length; offset += 3) {
            const vertices = indices.subarray(offset, offset + 3);
            const role = paint[vertices[0]];
            expect(paint[vertices[1]], id).toBe(role);
            expect(paint[vertices[2]], id).toBe(role);
            const corners = Array.from(vertices, (vertex) => {
                const place = positions.subarray(vertex * 3, vertex * 3 + 3);
                const uv = uvs.subarray(vertex * 2, vertex * 2 + 2);
                return [...place, ...uv]
                    .map((coordinate) => Math.round(coordinate * 1e6))
                    .join(",");
            });
            faces.push(`${role}:${corners.sort().join(";")}`);
        }
        const paintByFace = createHash("sha256")
            .update(faces.sort().join("\n"))
            .digest("hex");
        expect(paintByFace).toBe(reference);
    },
);
