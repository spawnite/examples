// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { describe, expect, it } from "vitest";
import { WeaponId } from "../../src/weapons/arms";
import { revolverModel } from "../../src/weapons/gunModels";
import { readRevolverRefits } from "../../src/weapons/HeldRevolver";
import { readPieces } from "./readGunPart";

const baseParts = [
    revolverModel.frame.model,
    revolverModel.barrelAssembly.model,
    revolverModel.hammer.model,
];

async function readFile(model: string) {
    const document = await new NodeIO().read(
        join(import.meta.dirname, `../../public/assets/${model}.glb`),
    );
    return document
        .getRoot()
        .listMeshes()
        .flatMap((mesh) => mesh.listPrimitives());
}

describe("the held revolver's parts", () => {
    it.each([
        [WeaponId.Revolver, 3],
        [WeaponId.DoubleActionRevolver, 5],
        [WeaponId.BlackwoodRevolver, 6],
        [WeaponId.HeartwoodRevolver, 7],
    ] as const)("%s draws its parts in %i primitives", async (gun, count) => {
        const parts = [
            ...baseParts,
            ...readRevolverRefits(gun).map(({ model }) => model),
        ];
        expect(parts).toHaveLength(count);
        for (const model of parts) {
            const primitives = await readFile(model);
            expect(primitives, model).toHaveLength(1);
        }
    });

    it("keep each merged piece where the bake recorded it, so the model tests read it", async () => {
        for (const model of [
            revolverModel.frame.model,
            revolverModel.barrelAssembly.model,
            ...readRevolverRefits(WeaponId.HeartwoodRevolver).map(
                ({ model }) => model,
            ),
        ]) {
            const [primitive] = await readFile(model);
            const positions = primitive.getAttribute("POSITION")!.getArray()!;
            const indices = primitive.getIndices()!.getArray()!;
            const pieces = readPieces(model);
            expect(pieces, model).toBeDefined();
            const total = pieces!.reduce((sum, p) => sum + p.triangles, 0);
            expect(total, model).toBe(indices.length / 3);
            //  A vertex two pieces shared would be named by the last alone.
            const owners = new Map<number, string>();
            let triangle = 0;
            for (const piece of pieces!) {
                const low = [Infinity, Infinity, Infinity];
                const high = [-Infinity, -Infinity, -Infinity];
                for (let k = 0; k < piece.triangles * 3; k++) {
                    const vertex = indices[triangle * 3 + k];
                    const owner = owners.get(vertex) ?? piece.material;
                    expect(owner, `${model} vertex ${vertex}`).toBe(
                        piece.material,
                    );
                    owners.set(vertex, piece.material);
                    for (let axis = 0; axis < 3; axis++) {
                        const value = positions[vertex * 3 + axis];
                        low[axis] = Math.min(low[axis], value);
                        high[axis] = Math.max(high[axis], value);
                    }
                }
                for (let axis = 0; axis < 3; axis++) {
                    expect(low[axis], piece.material).toBeCloseTo(
                        piece.min[axis],
                        4,
                    );
                    expect(high[axis], piece.material).toBeCloseTo(
                        piece.max[axis],
                        4,
                    );
                }
                triangle += piece.triangles;
            }
        }
    });
});
