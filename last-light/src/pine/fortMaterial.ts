import {
    Color,
    DataTexture,
    LinearFilter,
    MeshStandardMaterial,
    RGBAFormat,
    type Material,
} from "three";
import type { ModelMaterial } from "@spawnite/engine";
import { homeProp, paintFortTimber } from "../forest/propMaterials";

/** The palisade and its far level wear one material object for their
 *  timber, its bark and hewn grain along the models' UVs and its paint in
 *  their corner colours, so both levels draw as one batch. The near
 *  level's roofs wear the home's split shakes, from its shake atlas. */
let timber: Material | undefined;
let shakes: Material | undefined;

/** The lanterns' light on the timber at night, with no light of the
 *  renderer's: `models/pine_fort_kit.py` bakes each corner's summed
 *  lantern light into its second UV's u, over `lampHeadroom`, and this
 *  ramp, the timber's light map, turns it into the lamps' warmth by the
 *  night's share. A lit wall then reads its own grain and paint under the
 *  lamp.
 *  ponytail: three's own light map on the dressed material, since the
 *  engine's painted surface has no baked-light input; a painted-surface
 *  option that reads a baked attribute by a value the game sets lifts it. */
const lampWarmth = new Color("#ffb04c");
const rampTexels = 64;
/** The light map's strength at full night; three's light map is
 *  irradiance, so a white texel at 1 lights a face as a sky of 1 does. */
const lampGain = 9;
/** The summed light u holds at 1, the kit's `light_headroom`. */
const lampHeadroom = 2;
/** How soft the response is, the kit's `lamp_knee`. */
const lampKnee = 1.3;
/** Steps of the night's share the ramp is rewritten at. */
const shareSteps = 48;

/** How bright the baked light `u`, 0 to 1, reads on the wood, 0 to 1: it
 *  eases toward full, so a lamp's dim tail along the wall still shows
 *  and two pools that meet stay apart from the lamps' own bright cores. */
export function readLampResponse(u: number) {
    return 1 - Math.exp(-lampKnee * lampHeadroom * Math.min(Math.max(u, 0), 1));
}

const ramp = new DataTexture(
    new Uint8Array(rampTexels * 4),
    rampTexels,
    1,
    RGBAFormat,
);
ramp.channel = 1;
ramp.magFilter = LinearFilter;
ramp.minFilter = LinearFilter;
ramp.generateMipmaps = false;
let rampStep = -1;
writeRamp(0);

function writeRamp(step: number) {
    if (step === rampStep) return;
    rampStep = step;
    const share = step / shareSteps;
    const data = ramp.image.data as Uint8Array;
    for (let index = 0; index < rampTexels; index += 1) {
        const light = share * readLampResponse(index / (rampTexels - 1));
        data[index * 4] = Math.round(255 * lampWarmth.r * light);
        data[index * 4 + 1] = Math.round(255 * lampWarmth.g * light);
        data[index * 4 + 2] = Math.round(255 * lampWarmth.b * light);
        data[index * 4 + 3] = 255;
    }
    ramp.needsUpdate = true;
}

/** Sets the lanterns' light on the timber to the night's `share`, 0 by
 *  day and 1 at full night. */
export function setFortLampShare(share: number) {
    writeRamp(Math.round(Math.min(Math.max(share, 0), 1) * shareSteps));
}

function dressTimber(original: Material) {
    const painted = paintFortTimber(original);
    if (painted instanceof MeshStandardMaterial) {
        painted.lightMap = ramp;
        painted.lightMapIntensity = lampGain;
    }
    return painted;
}

export const pineFortModel = "pine-fort-palisade";
export const pineFortFarModel = "pine-fort-palisade-far";
export const pineFortMaterial: ModelMaterial = (original) =>
    original.name === "home-shake-wood"
        ? (shakes ??= homeProp(original))
        : (timber ??= dressTimber(original));
