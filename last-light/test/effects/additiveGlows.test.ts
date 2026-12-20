// @vitest-environment node
import { AdditiveBlending, type Material } from "three";
import { describe, expect, it } from "vitest";
import { createEmberGlowMaterial } from "../../src/landmarks/BurntCampYards";
import {
    createFacingLanternCore,
    createLanternCores,
} from "../../src/lantern/LanternCore";
import {
    createBrandFlashMaterial,
    createBrandMarkMaterial,
} from "../../src/pine/WardenBrand";

//  A glow added over the frame falls to black at its card's or disc's
//  edge. The scene's fog blends a fogged fragment toward the fog's colour,
//  so it turns that black into the fog's colour and adds it: a lighter
//  square round a far lamp. Every added glow takes no fog.

const glows: [string, () => Material][] = [
    ["a lantern's core", () => createFacingLanternCore().material],
    ["a row of lantern cores", () => createLanternCores(2).material],
    ["a burnt camp's ember glow", createEmberGlowMaterial],
    ["the Warden's brand mark", createBrandMarkMaterial],
    ["the Warden's brand flash", createBrandFlashMaterial],
];

describe("the glows added over the frame", () => {
    it.each(glows)("%s is added and takes no fog", (_, create) => {
        const material = create() as Material & { fog: boolean };
        expect(material.blending).toBe(AdditiveBlending);
        expect(material.fog).toBe(false);
        material.dispose();
    });
});
