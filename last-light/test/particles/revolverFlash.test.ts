// @vitest-environment node
import { MaterialLoader, Texture, type Material } from "three";
import { describe, expect, it } from "vitest";
import muzzleFlash from "../../src/particles/muzzle-flash.json";
import revolverFlashFile from "../../src/particles/revolver-flash.json";
import { revolverFlash } from "../../src/particles/effectFiles";
import { nightScreenExposure } from "../../src/scenes/forestLooks";
import { readNightGlowFactor } from "../../src/effects/heldGlow";

//  The revolver's flash draws in no more batches than the rifle's: the
//  scene's particles put each system in a batch with every system whose
//  settings three.quarks' `BatchedRenderer.equals` (0.17.1) reads as one,
//  each field of it below. The game takes no three.quarks of its own, and
//  a parsed effect waits on sprites a test never decodes, so the file's
//  settings are read here: one texture and one geometry for each uuid in a
//  file, as its parse makes, and each material through three's loader,
//  which fills the blend fields the file leaves out.

interface EffectSystem {
    material: string;
    renderMode: number;
    renderOrder: number;
    layers: number;
    uTileCount: number;
    vTileCount: number;
    blendTiles: boolean;
    softParticles: boolean;
    softFarFade: number;
    softNearFade: number;
    instancingGeometry: string;
}

interface EffectObject {
    ps?: EffectSystem;
    children?: readonly EffectObject[];
}

interface EffectFile {
    materials: readonly Record<string, unknown>[];
    textures: readonly { uuid: string }[];
    object: EffectObject;
}

/** The batches `effect` draws in, as three.quarks groups its systems. */
function countBatches(effect: EffectFile) {
    const loader = new MaterialLoader();
    loader.setTextures(
        Object.fromEntries(
            effect.textures.map(({ uuid }) => [uuid, new Texture()]),
        ),
    );
    const materials = new Map<unknown, Material>(
        effect.materials.map((material) => [
            material.uuid,
            loader.parse(material),
        ]),
    );
    const batches: string[] = [];
    const visit = (object: EffectObject) => {
        const ps = object.ps;
        if (ps) {
            const material = materials.get(ps.material);
            if (!material) throw new Error(`no material ${ps.material}`);
            const { map } = material as Material & { map?: Texture | null };
            const key = JSON.stringify([
                material.side,
                material.blending,
                material.blendSrc,
                material.blendDst,
                material.blendEquation,
                material.premultipliedAlpha,
                material.transparent,
                material.depthTest,
                material.type,
                material.alphaTest,
                map?.uuid ?? null,
                //  The engine batches by the weight too.
                material.userData.exposureWeight ?? null,
                ps.renderMode,
                ps.blendTiles,
                ps.softParticles,
                ps.softFarFade,
                ps.softNearFade,
                ps.uTileCount,
                ps.vTileCount,
                ps.instancingGeometry,
                ps.renderOrder,
                ps.layers,
            ]);
            if (!batches.includes(key)) batches.push(key);
        }
        for (const child of object.children ?? []) visit(child);
    };
    visit(effect.object);
    return batches.length;
}

describe("the revolver's flash", () => {
    it("draws in no more batches than the rifle's flash", () => {
        expect(countBatches(muzzleFlash)).toBe(3);
        expect(countBatches(revolverFlashFile)).toBeLessThanOrEqual(3);
        expect(countBatches(revolverFlash)).toBe(
            countBatches(revolverFlashFile),
        );
    });

    it("holds its flame through the frame's exposure at the look the night gave it, and half its flare", () => {
        //  The flare's core, halo and sparks keep half the exposure, to clip
        //  by day; the tongue holds whole.
        expect(
            revolverFlash.materials.map(
                (material) => material.userData.exposureWeight,
            ),
        ).toEqual([0.5, 0.5, 0, 0.5]);
        const core = revolverFlash.object.children.find(
            (child) => child.name === "revolver-flash:core",
        );
        const coreFile = revolverFlashFile.object.children.find(
            (child) => child.name === "revolver-flash:core",
        );
        expect(core?.ps.startColor.a?.r).toBeCloseTo(
            (coreFile?.ps.startColor.a?.r ?? 0) * readNightGlowFactor(0.5),
            9,
        );
        const tongue = revolverFlash.object.children.find(
            (child) => child.name === "revolver-flash:tongue",
        );
        const tongueFile = revolverFlashFile.object.children.find(
            (child) => child.name === "revolver-flash:tongue",
        );
        expect(tongue?.ps.startColor.a?.r).toBeCloseTo(
            (tongueFile?.ps.startColor.a?.r ?? 0) * nightScreenExposure,
            9,
        );
    });
});
