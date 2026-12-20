// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    MeshBasicMaterial,
    MeshStandardMaterial,
    Texture,
    type Material,
} from "three";
import { readExposureWeight } from "@spawnite/engine";
import {
    propMaterials,
    readLongGunProp,
    revolverTiers,
} from "../../src/forest/propMaterials";
import { readFinishedGunProp } from "../../src/weapons/gunFinishes";
import { GunFamily } from "../../src/weapons/gunFamily";
import { GunFinish } from "../../src/weapons/gunFinish";
import { revolverModel, rifleModel } from "../../src/weapons/gunModels";

//  A finish dresses a gun part from its tier's own material, one material
//  for each tier, finish and part, so every copy of one look batches, and
//  a plain gun keeps the tier's material and its batch.

/** A part's baked file material, as `models/gun_bake.py` writes it. */
const bakedPart = (name: string) =>
    new MeshStandardMaterial({
        name,
        map: new Texture(),
        roughnessMap: new Texture(),
        metalnessMap: new Texture(),
        emissiveMap: new Texture(),
    });

const frame = {
    family: GunFamily.Revolver,
    at: revolverModel.frame.at,
    isLined: true,
};
const hammer = {
    family: GunFamily.Revolver,
    at: revolverModel.hammer.at,
    isLined: false,
};

describe("a finished gun part", () => {
    it("is the tier's own material when plain", () => {
        const base = revolverTiers.heartwood.frame;
        expect(readFinishedGunProp(base, GunFinish.Plain, frame)).toBe(base);
    });

    it("is one material for each tier, finish and part", () => {
        const original = bakedPart("revolver-refit-finish");
        const tier = revolverTiers.heartwood.frame;
        const ember = readFinishedGunProp(tier, GunFinish.EmberLine, frame);
        expect(readFinishedGunProp(tier, GunFinish.EmberLine, frame)).toBe(
            ember,
        );
        expect(ember(original)).toBe(ember(original));
        const looks = new Set<Material>([
            tier(original),
            ember(original),
            readFinishedGunProp(tier, GunFinish.Bone, frame)(original),
            readFinishedGunProp(
                revolverTiers.blackwood.frame,
                GunFinish.EmberLine,
                frame,
            )(original),
            readFinishedGunProp(tier, GunFinish.EmberLine, hammer)(original),
            readFinishedGunProp(tier, GunFinish.EmberLine, {
                ...hammer,
                isCapped: true,
            })(original),
        ]);
        expect(looks.size).toBe(6);
    });

    it("keeps its tier's baked maps, its resin's glow and the glow's hold through the exposure", () => {
        const original = bakedPart("revolver-refit-finish");
        const tier = revolverTiers.heartwood.frame(
            original,
        ) as MeshStandardMaterial;
        for (const finish of [GunFinish.EmberLine, GunFinish.Bone]) {
            const worn = readFinishedGunProp(
                revolverTiers.heartwood.frame,
                finish,
                frame,
            )(original) as MeshStandardMaterial;
            expect(worn.map, finish).toBe(tier.map);
            expect(worn.metalnessMap, finish).toBe(tier.metalnessMap);
            expect(worn.emissiveMap, finish).toBe(tier.emissiveMap);
            expect(worn.emissive.equals(tier.emissive), finish).toBe(true);
            expect(readExposureWeight(worn), finish).toBe(
                readExposureWeight(tier),
            );
            //  Drawn over the maps in the shader: no texture of its own.
            expect(worn.colorNode, finish).toBeTruthy();
        }
    });

    it("leaves a lit resin part and the scope's glass as the tier dresses them", () => {
        const resin = new MeshBasicMaterial({ name: "rifle-sight-resin" });
        const lens = new MeshStandardMaterial({ name: "blackwood-rifle-lens" });
        const scope = {
            family: GunFamily.Rifle,
            at: rifleModel.scope.at,
            isLined: false,
        };
        const tier = readLongGunProp(1);
        for (const finish of [GunFinish.EmberLine, GunFinish.Bone])
            for (const original of [resin, lens])
                expect(
                    readFinishedGunProp(tier, finish, scope)(original),
                    `${finish} ${original.name}`,
                ).toBe(tier(original));
    });

    it("dresses a part with no tier material from its registered one", () => {
        const original = bakedPart("revolver-baked");
        const worn = readFinishedGunProp(
            propMaterials[revolverModel.hammer.model],
            GunFinish.EmberLine,
            hammer,
        )(original) as MeshStandardMaterial;
        expect(worn.colorNode).toBeTruthy();
        expect(worn).not.toBe(
            propMaterials[revolverModel.hammer.model](original),
        );
    });
});
