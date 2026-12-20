import type { Material } from "three";
import { diffuseColor, min, smoothstep, vertexColor } from "three/tsl";
import type { Node } from "three/webgpu";

//  Two surfaces seen in their own shade from the map camera, the walkers'
//  shirts and the boat's sail, glow a little of their own colour, so they
//  read bright from the tycoon camera. Each glow is the material's
//  `emissiveNode`, which three copies onto the node material it draws the
//  material with.

/** A material with an emissive node slot. */
type GlowMaterial = Material & { emissiveNode?: Node | null };

/** Makes `material` glow `share` of its own colour, its vertex colours and
 *  each copy's colour in it. Its emissive colour stays black. */
export function glowOwnColour(material: GlowMaterial, share: number) {
    material.emissiveNode = diffuseColor.rgb.mul(share);
}

/** Makes `material`'s near-white faces glow `share` of their vertex
 *  colour: the faces whose every channel is past 0.6, whole past 0.7.
 *  A material with no vertex colours glows nowhere. */
export function glowWhiteFaces(material: GlowMaterial, share: number) {
    if (!("vertexColors" in material) || material.vertexColors !== true) return;
    const colour = vertexColor();
    material.emissiveNode = colour.rgb
        .mul(share)
        .mul(smoothstep(0.6, 0.7, min(colour.r, min(colour.g, colour.b))));
}
