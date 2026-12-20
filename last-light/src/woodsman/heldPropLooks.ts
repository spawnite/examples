import { Color, type Material, type MeshStandardMaterial } from "three";
import {
    float,
    materialColor,
    mix,
    positionGeometry,
    sin,
    smoothstep,
    vec3,
} from "three/tsl";
import type { ModelMaterial } from "@spawnite/engine";
import { gameTime } from "@spawnite/engine/nodes";
import { paintedProp } from "../forest/propMaterials";
import { flareClothFrom } from "./heldPropHolds";

//  The lit flare's look: its file's painted material with the resin-soaked
//  head burning, from a dull red where the cloth starts to a yellow core at
//  its tip, flickering. It lights nothing round it: the head's own
//  emission and, far off, the engine's glow sprite carry it, so the
//  night's light pool keeps its count.

/** The burning head's colours, linear: its dull rim and its hot core. */
const rim = new Color("#c02a0a");
const core = new Color("#ffb438");

/** The head's light at its hottest, as an emissive surface's intensity:
 *  over the bloom's threshold, as the coal's core is. */
export const flareHeadLight = 3;

/** The far glint of a lit flare: the engine's glow sprite at the head,
 *  a little wider than the head so it reads from 8 m, in its hot orange. */
export const flareGlint = {
    color: "#ff7a2a",
    intensity: 3,
    size: 0.12,
    minPixels: 5,
} as const;

/** `painted`'s twin with the flare's head burning. */
function createLitTwin(painted: Material): Material {
    const twin = painted.clone() as MeshStandardMaterial & {
        emissiveNode: unknown;
        colorNode: unknown;
    };
    twin.name = `${painted.name}-lit`;
    //  Along the flare's length from where its cloth starts to its tip, in
    //  the file's own axes: an instanced draw writes each copy's matrix
    //  into the local position, so the geometry's is read.
    const along = smoothstep(
        flareClothFrom,
        flareClothFrom + 0.08,
        positionGeometry.y,
    );
    const burning = smoothstep(
        flareClothFrom - 0.005,
        flareClothFrom + 0.01,
        positionGeometry.y,
    );
    //  A slow flicker, two beats out of step.
    const flicker = float(0.85).add(
        sin(gameTime.mul(11))
            .mul(0.08)
            .add(sin(gameTime.mul(17.3)).mul(0.07)),
    );
    const heat = mix(
        vec3(rim.r, rim.g, rim.b),
        vec3(core.r, core.g, core.b),
        along,
    );
    twin.emissiveNode = heat.mul(burning.mul(flicker).mul(flareHeadLight));
    //  The burning cloth chars dark under its glow.
    twin.colorNode = mix(materialColor.rgb, vec3(0.02, 0.01, 0.005), burning);
    return twin;
}

/** What the lit flare wears in place of its file's material: the props'
 *  painted surface, its head burning. The engine keeps one result per
 *  file material, so every keeper's lit flare shares it. */
export const litFlareMaterial: ModelMaterial = (original) =>
    createLitTwin(paintedProp(original));
