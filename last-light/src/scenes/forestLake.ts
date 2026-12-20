import type { ModelMaterial, SeaOptions } from "@spawnite/engine";
import { float, mix, uniform } from "three/tsl";
import { type Node, NodeMaterial } from "three/webgpu";

/** How much of its received shadow the lake sheds: 1 while the moon
 *  stands over it, 0 under the sun, blended with the lake's moon. The moon stands 5.4 degrees up over the
 *  far bank, so the bank's pines shade the whole map lake under it, and
 *  the moon's path shows only where the panorama paints it. Under the
 *  sun, the lake keeps its shadows, so the dusk's sun,
 *  as low, keeps the shade the pines lay on the water. Unity's, Unreal's
 *  and three's water take the light's shadow as any surface does, with a
 *  per-object switch and no per-hour one (memory); a painted moon's path
 *  asks for one here. A uniform, written each frame, so its blend
 *  builds no shader. The lake is decoration: a glint on it hides nothing,
 *  and every quality level draws it alike. */
const shadowShed = uniform(0);

/** The shadow a lake's pixel receives, lifted by `shadowShed`. */
const shedShadow = (shadow: Node<"float">) => mix(shadow, float(1), shadowShed);

/** The lake's water, its received shadow lifted by `shadowShed`. */
const shedLakeShadow: ModelMaterial = (original) => {
    //  The engine's water is a node material on every backend.
    if (original instanceof NodeMaterial)
        //  The cast: @types/three types the hook as taking nothing, where
        //  three's ShadowNode calls it with the shadow it lays.
        original.receivedShadowNode = shedShadow as unknown as () => Node;
    return original;
};

/** Sheds `share` of the lake's shadow: whole under the moon, none under
 *  the sun. */
export function setLakeMoonShare(share: number) {
    shadowShed.value = share;
}

/** The lake the map's sea fills in the valley below the spawn, as the
 *  set E frame draws it: a mountain lake's blue, on the map alone. */
export const valleyLake: SeaOptions = {
    material: shedLakeShadow,
    //  A step lighter and greyer than the deep #0e3c7a and its #3c6cae
    //  horizon. The darker blue made the lake too dark in the preview.
    //  Aim toward the lighter blue in pick-b's lake (79,131,181). The shore's water reads 101,133,154 at
    //  noon at High under AgX, against 95,138,173 before it. The far bank and the trees
    //  across the bay still mirror darker than the water round them.
    color: "#1c487c",
    shallowColor: "#2e6699",
    horizonColor: "#4572a8",
    shallowDepth: 2.5,
    //  A brighter dusk reflection was hard to look at. Raising the lake's
    //  roughness above the engine's calm 0.15 (Unity HDRP's far smoothness
    //  0.85), lays the highlight as a column, and the glints stand along it
    //  in a band a little narrower than the engine's 0.16. At the highlight
    //  0.05 and the glints 0.1, shore-sun-dusk's path reads a 99th-percentile
    //  luma of 238 at High and 222 at Low under AgX, against 255 with 7%
    //  blown at the engine's highlight of 1 and the scene's glints of 0.6,
    //  and set D's dusk path's 240 with none. The moon's
    //  path at night, which read as a blown cluster through the trunks
    //  (the night workstream, pass 6), softens with it. The moon's own
    //  values are `moonlitLake`'s.
    roughness: 0.3,
    sparkleIntensity: 0.1,
    sparkleSpreadRadians: 0.12,
    //  The engine's own glint size and cone, the cone's cosine 0.992,
    //  named so the moon's water blends from them.
    sparkleSize: 0.5,
    sparkleConeHalfAngleRadians: 0.12656,
    directSpecularIntensity: 0.05,
    //  Clear in the shallows, so the sand shows through and the waterline
    //  is soft: the ground's triangles meet the water out of sight.
    absorptionDistance: 0.8,
    //  No foam: a lake has no surf. Valheim's lake shore is a dark wet band
    //  with no line, and Sea of Thieves' foam is a beach's; the 0.15 m line
    //  drew a bold white stroke round the whole beach (checkpoint 4). The
    //  waterline is the reflection's edge, and the sand under the water
    //  keeps 0.55 of its light, as soaked sand does against dry, Unreal's
    //  Color Scale Behind Water. The map paints the wet sand above it.
    shoreFoamWidth: 0,
    foamDepth: 0,
    colorScaleBehindWater: 0.55,
    //  Under the engine's 1, Roblox's WaterReflectance at about half: the
    //  sky's mirror whole at a grazing view hid the sand in the shallows
    //  and read the lake as a flat sky blue, too blue.
    reflectionIntensity: 0.55,
    //  The far shore mirrors as the field and the stand it is: the field's
    //  warm olive and the spruces' dark green, as albedos.
    reflectedGroundColor: "#6b6a45",
    reflectedCanopyColor: "#2a3a26",
    infinite: false,
};

/** The lake while the moon stands over it, through the night:
 *  its path a soft, broken column of glints from the far shore toward the
 *  river, as set D's `night-walk.jpg` draws it. Only the highlight, its
 *  roughness and the glints differ from the day's water, so the blend
 *  between the two builds nothing. */
export const moonlitLake: SeaOptions = {
    ...valleyLake,
    //  The white cells under the moon are the highlight's peaks, clipped
    //  where a ripple sends the moon to the eye at any strength. A rougher
    //  lake spreads each peak, as a ruffled lake's path widens and dims,
    //  and a stronger highlight keeps the path's level, as `walk-night` at
    //  High measures it. Unity HDRP's and Unreal's water take the
    //  moon's highlight from the sun's specular, scaled only by the light
    //  (memory), so a game lifts it for its weaker light.
    roughness: 0.42,
    directSpecularIntensity: 0.18,
    //  A glint draws only where its cell spans two pixels, and the map
    //  lake under the moon lies 160 to 300 m out at a grazing view, where
    //  0.5 m cells span under one: at 3 m the column reaches the far shore
    //  at High and Low. A narrower cone than the engine's 0.127 keeps the
    //  near water, where a glint must lean furthest, nearly dark.
    sparkleSize: 3,
    sparkleIntensity: 0.3,
    sparkleConeHalfAngleRadians: 0.1,
};

/** The members the two waters differ in, which `writeMoonLake` blends. */
const moonMembers = [
    "roughness",
    "directSpecularIntensity",
    "sparkleSize",
    "sparkleIntensity",
    "sparkleConeHalfAngleRadians",
] as const;

/** A lake for `writeMoonLake` to write each frame: the day's water. */
export const createLake = (): SeaOptions => ({ ...valleyLake });

/** Writes into `lake` the water `share` of the way to the moon's, 0 the
 *  day's and 1 the moon's: a roughness switched while the lake shows
 *  would step its mirror of the sky, so the two blend. The sea reads these
 *  members each frame, so a write needs no render of the Landscape. */
export function writeMoonLake(lake: SeaOptions, share: number) {
    for (const member of moonMembers) {
        const day = valleyLake[member] ?? 0;
        lake[member] = day + ((moonlitLake[member] ?? day) - day) * share;
    }
}
