import { Color, type Material, type MeshStandardMaterial } from "three";
import {
    dot,
    float,
    materialColor,
    materialMetalness,
    materialRoughness,
    mix,
    smoothstep,
    vec3,
} from "three/tsl";
import type { ModelMaterial } from "@spawnite/engine";
import { ToolFinish } from "./toolFinish";

//  The upgraded tools' looks: the starter tool's own file, its wood
//  repainted as the Deep's two woods are, Blackwood glossy black with
//  embers in its grain and along the steel's honed edge, Heartwood pale
//  bone with red veins, from the trunks' palette in
//  `models/premium_trunk_kit.py`. The wood is where the file's metalness
//  map reads no metal, the grain its own shading, so a tier needs no
//  texture of its own.

/** Linear colour of an sRGB hex, as a shader constant. */
const linear = (hex: string) => {
    const { r, g, b } = new Color(hex);
    return vec3(r, g, b);
};

/** Each finish's colours, sRGB: the wood's dark grain and its pale body,
 *  the stain its grain lines take, and the glow they carry. */
const finishes = {
    [ToolFinish.Blackwood]: {
        grain: "#0b0908",
        body: "#241e1b",
        line: "#3a120a",
        glow: "#ff6408",
        /** How far up the wood's shading its grain lines reach. */
        lineWidth: 0.4,
        /** The glow's strength in the grain's lines and along the edge. */
        lineGlow: 1.2,
        edgeGlow: 2,
        roughness: 0.22,
    },
    [ToolFinish.Heartwood]: {
        grain: "#8a6a4c",
        body: "#f0d6ac",
        line: "#a00c06",
        glow: "#ff2a06",
        lineWidth: 0.3,
        lineGlow: 0.9,
        edgeGlow: 0,
        roughness: 0.78,
    },
} as const;

type DeepFinish = keyof typeof finishes;

/** `original`'s twin in `finish`: its steel as it was, its wood repainted. */
function createFinishTwin(original: Material, finish: DeepFinish): Material {
    const look = finishes[finish];
    const twin = original.clone() as MeshStandardMaterial & {
        colorNode: unknown;
        roughnessNode: unknown;
        emissiveNode: unknown;
    };
    twin.name = `${original.name}-${finish}`;
    //  The wood: where the metalness map reads no metal.
    const wood = float(1).sub(smoothstep(0.2, 0.5, materialMetalness));
    //  The file's own shading of its grain, from its darkest lines to its
    //  lit face: both files' wood spans a linear luminance of about 0.01
    //  to 0.24, its median 0.05 (measured from their base colour maps).
    const shade = smoothstep(
        0.012,
        0.11,
        dot(materialColor.rgb, vec3(0.2126, 0.7152, 0.0722)),
    );
    //  The grain's lines: where that shading is under the finish's
    //  `lineWidth`, its darkest grain.
    const line = float(1).sub(smoothstep(0, look.lineWidth, shade));
    const repainted = mix(
        mix(linear(look.grain), linear(look.body), shade),
        linear(look.line),
        line.mul(0.85),
    );
    twin.colorNode = mix(materialColor.rgb, repainted, wood);
    twin.roughnessNode = mix(materialRoughness, float(look.roughness), wood);
    //  The steel's honed edge, the file's least rough metal.
    const edge = float(1)
        .sub(wood)
        .mul(float(1).sub(smoothstep(0.37, 0.43, materialRoughness)));
    twin.emissiveNode = linear(look.glow).mul(
        wood.mul(line).mul(look.lineGlow).add(edge.mul(look.edgeGlow)),
    );
    return twin;
}

/** What a tool in `finish` wears in place of its file's material, or
 *  undefined for the starter's own. */
export function readToolMaterial(
    finish: ToolFinish,
): ModelMaterial | undefined {
    if (finish === ToolFinish.Starter) return undefined;
    return toolMaterials[finish];
}

//  One function per finish, so a view hands the same one every render:
//  the engine keeps one result per function and file material, which
//  every keeper's tool of that tier then shares in one instanced draw.
const toolMaterials: Readonly<Record<DeepFinish, ModelMaterial>> = {
    [ToolFinish.Blackwood]: (original) =>
        createFinishTwin(original, ToolFinish.Blackwood),
    [ToolFinish.Heartwood]: (original) =>
        createFinishTwin(original, ToolFinish.Heartwood),
};
