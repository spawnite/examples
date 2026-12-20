import type {
    Look,
    LookDaylightKeyframe,
    LookDaylightKeyframes,
    MoonPath,
} from "@spawnite/engine";
import { diorama } from "@spawnite/engine/looks/diorama";
import { Color, type ColorRepresentation } from "three";

//  The diorama look's moon turns with its sun, so at night it stands north
//  of the farm's camera, which looks north: every wall and roof the camera
//  sees stands in the moon's shadow, lit by the fill alone, and a house
//  with no lantern of its own goes black. HD-2D's Octopath and Eastward
//  light a night scene from the camera's side so a face keeps its shape;
//  Unity, Unreal, Godot and PlayCanvas leave a moon to the game, and
//  Roblox turns its own with the sun (from memory).
/** The look's turn of every bearing about up, which the rig adds to a
 *  moon path's own. */
const lookNorthOffsetRadians = diorama.northOffsetRadians ?? 0;

/** Where the farm's moon stands at its peak, in the world: 0 is +z, the
 *  camera's side of every map, turned a third of a right angle toward +x
 *  so a wall facing the camera keeps its corner's shade. */
const moonWorldBearingRadians = 0.55;

/** The farm's moon: up over the camera's shoulder from four hours before
 *  sunset to four after sunrise, as the engine's own moon is, and holding
 *  its bearing through the night, so its light and its cached shadow turn
 *  slowly. It peaks near the look's highest sun, so a roof sloped away
 *  from the camera still catches it. */
export const farmMoonPath: MoonPath = {
    riseHour: 15.2,
    setHour: 10,
    bearingRadians: moonWorldBearingRadians - lookNorthOffsetRadians,
    peakElevationRadians: 1.15,
    bearingSpanRadians: 0.3,
};

//  The diorama's moon and night fill are a saturated blue, #6080ff and
//  #3656c0, about 14 parts blue to 1 of red. Under them a red roof or a
//  brick wall reflects almost nothing and a pale cobble turns electric
//  blue. Less saturation at the same luminance keeps the night blue and
//  dark and lets a warm material keep its hue.
/** The share of their saturation the night's fill and moon keep. */
const nightSaturation = 0.65;

/** The night's share past which a key's fill is the night's: from the
 *  dusk after sunset to the dawn before sunrise, so the day, the sunset
 *  and the sunrise keep the look's own. */
const nightFillShare = 0.5;

//  A moon over the camera's shoulder lights every face the camera sees,
//  where the look's lit only the tops, so at the look's strength the
//  farm's night read as a late evening.
/** The share of the look's moon the farm's keeps in the deep night. */
const moonStrength = 0.55;

/** `color` with `nightSaturation` of its saturation, at its own linear
 *  luminance. */
function desaturate(color: ColorRepresentation) {
    const linear = new Color(color);
    const luminance = 0.2126 * linear.r + 0.7152 * linear.g + 0.0722 * linear.b;
    return linear.lerp(
        new Color(luminance, luminance, luminance),
        1 - nightSaturation,
    );
}

/** A diorama key with the farm's night: its fill desaturated past dusk,
 *  its moon desaturated where the moon lights it whole, and dimmed in the
 *  deep night. The day's keys, the sunset's and the sunrise's stay as
 *  the look has them. */
function readFarmKey(key: LookDaylightKeyframe): LookDaylightKeyframe {
    if (key.nightShare < nightFillShare) return key;
    const isMoonlit = key.moonShare === 1;
    return {
        ...key,
        fillSkyColor: desaturate(key.fillSkyColor),
        fillGroundColor: desaturate(key.fillGroundColor),
        ...(isMoonlit && { sunColor: desaturate(key.sunColor) }),
        ...(isMoonlit &&
            key.nightShare === 1 && {
                sunIntensity: key.sunIntensity * moonStrength,
            }),
    };
}

//  A look's `daylight` may be left out, classic colours or keyframes, and
//  `in` narrows a union only to the members that declare the key beside
//  the rest intersected with it, so the check asserts the keyframed shape.
/** Throws unless `daylight`, the diorama look's day, is keyframed, as the
 *  farm's night reads its keyframes. */
function requireKeyframedDaylight(
    daylight: Look["daylight"],
): asserts daylight is LookDaylightKeyframes {
    if (daylight === undefined)
        throw new Error(
            "The farm's night reads the diorama look's daylight keyframes, and the look sets no daylight: give farmLook a daylight of its own.",
        );
    if (!("keyframes" in daylight))
        throw new Error(
            "The farm's night reads the diorama look's daylight keyframes, and the look's daylight is classic colours: derive the farm's night from those colours instead.",
        );
}

const dioramaDaylight = diorama.daylight;
requireKeyframedDaylight(dioramaDaylight);

/** The diorama's day with the farm's night: a less saturated fill and
 *  moon after dusk, and a dimmer moon in the deep night. */
export const farmDaylight: LookDaylightKeyframes = {
    ...dioramaDaylight,
    keyframes: dioramaDaylight.keyframes.map(readFarmKey),
};
