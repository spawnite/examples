// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { expect, it } from "vitest";
import { WeaponId } from "../../src/weapons/arms";
import { rifleModel } from "../../src/weapons/gunModels";
import { rifleFits, rifleParts } from "../../src/weapons/rifleFits";
import { propMaterials } from "../../src/forest/propMaterials";
import { MeshStandardMaterial } from "three";

it.each([
    [WeaponId.SingleShotRifle, 3],
    [WeaponId.RifledSingleShot, 5],
    [WeaponId.Rifle, 6],
    [WeaponId.HeartwoodRifle, 9],
] as const)("%s draws its parts in %i primitives", async (gun, count) => {
    const parts = [
        rifleModel.body,
        rifleModel.bolt,
        ...rifleParts
            .filter((part) => rifleFits[gun][part])
            .map((part) => rifleModel[part]),
    ];
    const io = new NodeIO();
    let total = 0;
    for (const { model } of parts) {
        const document = await io.read(
            join(import.meta.dirname, `../../public/assets/${model}.glb`),
        );
        const primitives = document
            .getRoot()
            .listMeshes()
            .flatMap((mesh) => mesh.listPrimitives());
        const hasLens = model === rifleModel.scope.model;
        expect(primitives, model).toHaveLength(hasLens ? 2 : 1);
        const lenses = primitives.filter(
            (primitive) =>
                primitive.getMaterial()?.getName() === "blackwood-rifle-lens",
        );
        expect(lenses, model).toHaveLength(hasLens ? 1 : 0);
        if (hasLens) {
            const lens = propMaterials[model](
                new MeshStandardMaterial({ name: "blackwood-rifle-lens" }),
            );
            expect(lens.transparent).toBe(true);
            expect(lens.opacity).toBeLessThan(1);
            expect(lens.depthWrite).toBe(false);
        }
        total += primitives.length;
    }
    expect(total).toBe(count);
});
