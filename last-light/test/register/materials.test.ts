import {
    BufferAttribute,
    DataTexture,
    Mesh,
    PlaneGeometry,
    RGBAFormat,
} from "three";
import { describe, expect, it } from "vitest";
import { createDarkMaterial } from "../../src/register/Dark";
import { createShadeMaterial } from "../../src/register/Shades";
import { buildNodeShaders, nodeBackends } from "@spawnite/testing/node-build";

//  The register test's dark and shades as node materials three builds on
//  both backends, each reading the clock it is handed, and every shade
//  reading its size and seed from uniforms, so the shades share a program.

describe("the dark", () => {
    it.each(nodeBackends)("builds on %s", (_, webgl) => {
        const { material, time } = createDarkMaterial({
            centre: { x: 0, z: 0 },
            inner: 6,
            outer: 40,
            depth: 0.8,
            density: 1.4,
            colour: "#050608",
            warm: "#ff9a40",
        });
        const geometry = new PlaneGeometry(1, 1);
        geometry.setAttribute(
            "ground",
            new BufferAttribute(new Float32Array(4), 1),
        );
        const mesh = new Mesh(geometry, material);
        const built = buildNodeShaders(material, { webgl, object: mesh });
        expect(built.uniforms.has(time)).toBe(true);
        geometry.dispose();
        material.dispose();
    });
});

describe("a shade", () => {
    it.each(nodeBackends)("builds on %s", (_, webgl) => {
        const branch = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
        const { material, time, size, seed } = createShadeMaterial({
            colour: "#101418",
            litColour: "#6a5a48",
            lantern: { x: 0, z: 0 },
            radius: 6,
            fray: 0.5,
            branch,
        });
        const built = buildNodeShaders(material, { webgl });
        for (const uniform of [time, size, seed])
            expect(built.uniforms.has(uniform)).toBe(true);
        branch.dispose();
        material.dispose();
    });

    it("shares its shader with every other shade", () => {
        const branch = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
        const look = {
            colour: "#101418",
            litColour: "#6a5a48",
            lantern: { x: 0, z: 0 },
            radius: 6,
            fray: 0.5,
            branch,
        };
        const first = createShadeMaterial(look);
        const second = createShadeMaterial(look);
        first.seed.value = 1.2;
        second.seed.value = 4.8;
        const [a, b] = [first, second].map(
            ({ material }) =>
                buildNodeShaders(material, { webgl: false }).fragment,
        );
        expect(a).toBe(b);
        first.material.dispose();
        second.material.dispose();
        branch.dispose();
    });
});
