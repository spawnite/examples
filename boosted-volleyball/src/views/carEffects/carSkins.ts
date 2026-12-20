import { sine } from "@spawnite/engine/core";
import { Color, type ColorRepresentation } from "three";
import predator from "./predator.json";
import type { PlumeKind } from "./Plumes";

//  What each sold skin adds to its car's effects, keyed by the skin so the
//  stock car keeps its own. Night Tide: a tight stream of water off its
//  booster, and water off its rear wheels and on the sand
//  (`skinLayer.ts`), the same on both sides. Apex GT: twin afterburners
//  from its side exits, each a pale core cut into shock diamonds in a
//  lime sheath, hot tips, light on the sand, sparks as they
//  light, and two thin trails left in the world.

/** The skins a car can wear, the stock car's included. */
export enum CarSkin {
    Stock = "stock",
    NightTide = "night-tide",
    ApexGt = "apex-gt",
}

/** Each skin's model, by its key in `models.json`. */
const skinByModel: ReadonlyMap<string, CarSkin> = new Map([
    ["rally-buggy-night-tide", CarSkin.NightTide],
    ["rally-buggy-apex-gt", CarSkin.ApexGt],
]);

/** The skin a car whose model is `modelKey` wears: the stock car's for any
 *  model no skin names. */
export function findCarSkin(modelKey: string) {
    return skinByModel.get(modelKey) ?? CarSkin.Stock;
}

/** Night Tide's jet: a sea green body, never a neon cyan, so an orange
 *  car wearing it never reads as a blue car's boost, round a white core.
 *  Linear. */
export const nightTide = {
    plume: new Color(0.03, 0.4, 0.38),
    core: new Color(0.82, 0.95, 1),
};

// The same sRGB accent feeds the baked lamps and livery in predator.py.
// Scale the linear light once here. The sand and both jets add together
// in chase view, so keep the centre paler without matching the ball.
const lime = new Color(predator.accent);
const white = new Color(1, 1, 1);
function predatorLight(brightness: number, whiteShare = 0) {
    return lime.clone().lerp(white, whiteShare).multiplyScalar(brightness);
}

/** Apex GT's afterburners: its silencer is a closed can, so its boost
 *  leaves both side exits, not the stock nozzle. */
export const apexGt = {
    /** The lime span of the trim's UV1 palette, shared with the
     *  model's heat_palette. The tail lamp core uses another row. */
    heatPalette: {
        minU: 0.84375,
        maxU: 0.9375,
        v: 0.0625,
        core: 0.859375,
        filament: 0.8775,
        edge: 0.90625,
    },
    /** Keep the part that turns with the car about one collar wide.
     *  Beyond that the trail follows the path the outlet took. */
    plumeScale: { across: 0.86, along: 0.21 },
    /** How far each plume is lifted off its pipe, as the rise of its unit
     *  way out: the pipes point down and back toward the chase camera,
     *  which would run a long plume off the bottom of its frame. */
    plumeRise: 0.54,
    /** The body carries the team colour. Both teams burn lime. */
    sheath: predatorLight(0.495),
    core: predatorLight(0.522, 0.42),
    spark: predatorLight(0.55, 0.09),
    // In chase view green carries most of the luminance. Keep even
    // the hottest filament and braking lens below the white ball.
    match: {
        bevel: predatorLight(0.48, 0.004),
        ridge: predatorLight(0.68, 0.18),
    },
    inspection: {
        bevel: predatorLight(1.71, 0.004),
        ridge: predatorLight(3.8, 0.24),
    },
    tailCore: 1.8,
    brakeLight: 0.7,
    /** Full widths in metres. The two narrow jets meet beyond one
     *  car length. Their soft outer edges die away before the core. */
    trail: {
        headWidth: 0.26,
        mergedWidth: 0.64,
        spreadFrom: 1.25,
        spreadTo: 2.65,
        lifeSeconds: 0.56,
        /** Start inside the plume, along its length. */
        from: 0.22,
        ink: predatorLight(0.11, 0.004),
    },
    /** The backfire as the boost lights: seconds it swells over. */
    backfire: { seconds: 0.12 },
};

/** Predator's 2.4 second breath fades as the exhausts heat up. The
 *  boost signal stays visible with reduced motion. */
export function readHeatGain(
    seconds: number,
    heat: number,
    reducedMotion: boolean,
    isShowroom = false,
) {
    // Keep one phase and peak. The close front view needs a brighter trough.
    const floor = isShowroom ? 0.45 : 0.08;
    const idle = reducedMotion
        ? 1
        : floor +
          (0.9 - floor) * 0.5 * (1 + sine(seconds * ((2 * Math.PI) / 2.4)));
    return idle + (1.5 - idle) * heat;
}

/** The plume `skin` burns, its sheath where it burns an
 *  afterburner, or null where the car burns its side's own. */
export function readSkinPlumeColor(skin: CarSkin): Color | null {
    switch (skin) {
        case CarSkin.Stock:
            return null;
        case CarSkin.NightTide:
            return nightTide.plume;
        case CarSkin.ApexGt:
            return apexGt.sheath;
    }
}

/** The core `skin` burns where its boost is an afterburner
 *  or a stream, else undefined. */
export function readSkinPlumeCore(skin: CarSkin) {
    if (skin === CarSkin.ApexGt) return apexGt.core;
    if (skin === CarSkin.NightTide) return nightTide.core;
    return undefined;
}

/** What `skin`'s booster burns. */
export function readSkinPlumeKind(skin: CarSkin): PlumeKind {
    switch (skin) {
        case CarSkin.Stock:
            return "flame";
        case CarSkin.NightTide:
            return "stream";
        case CarSkin.ApexGt:
            return "afterburner";
    }
}

/** The plume `skin` burns, else `glowColor`, the side's own. */
export function readCarPlumeColor(
    skin: CarSkin,
    glowColor: ColorRepresentation,
) {
    return readSkinPlumeColor(skin) ?? glowColor;
}

/** Whether a boost lighting fires the shared fire layer's orange cone of
 *  burning gas for `skin`: the stock car's alone, as a skin's boost burns
 *  its own colour, water or its own backfire, from its first frame. */
export function isSkinStartFireShown(skin: CarSkin) {
    return skin === CarSkin.Stock;
}

/** How far a backfire has swelled the boost `seconds` after it lit, 0 to
 *  1: at once, then falling away. */
export function readBackfire(seconds: number) {
    const share = seconds / apexGt.backfire.seconds;
    if (share < 0 || share >= 1) return 0;
    return (1 - share) * (1 - share);
}
