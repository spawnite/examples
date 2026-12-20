import {
    Color,
    type DataTexture,
    type Material,
    type MeshStandardMaterial,
    type Texture,
} from "three";
import { gunGlowUvs } from "../../src/weapons/gunGlow";

/** The bytes of a glow map, which `createGunGlowMap` makes in memory. */
export function readTexels(map: Texture | null) {
    const { data, width, height } = (map as DataTexture).image;
    return { data: data!, width, height };
}

/** The linear emission at the texel where the bake places `region` faces. */
export function readGlow(material: Material, region: keyof typeof gunGlowUvs) {
    const { emissive, emissiveMap } = material as MeshStandardMaterial;
    const { data, width, height } = readTexels(emissiveMap);
    const [u, v] = gunGlowUvs[region];
    const at = (Math.floor(v * height) * width + Math.floor(u * width)) * 4;
    return new Color(data[at] / 255, data[at + 1] / 255, data[at + 2] / 255)
        .convertSRGBToLinear()
        .multiply(emissive);
}
