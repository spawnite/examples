// @vitest-environment node
import { DataTexture } from "three";
import { describe, expect, it } from "vitest";
import { creatureFiles } from "../../src/creatures/kinds";
import { createShadeCoreMaterial } from "../../src/creatures/shadeMaterials";

//  The core's material, which the watcher's body draws with.

describe("the core's material", () => {
    const material = createShadeCoreMaterial(
        new DataTexture(),
        creatureFiles.watcher,
    );

    it("takes no specular, so no light draws a gloss on it", () => {
        expect(material.specularIntensity).toBe(0);
    });
});
