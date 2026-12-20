import {
    GradingStage,
    type LookDaylightKeyframe,
    type LookPick,
} from "@spawnite/engine";
import { diorama } from "@spawnite/engine/looks/diorama";
import { Color, MathUtils, type ColorRepresentation } from "three";

//  Stardew Valley's mines, Core Keeper's caves and Dinkum's deep mine
//  hold one light at every hour: a dim cool dark that the scene's own
//  lamps, crystals and mushrooms light, with only a door or a crack in
//  the roof showing the hour outside. Unity, Unreal and Godot light a
//  cave by leaving its directional light out and placing local lights;
//  Roblox sets `Lighting.Ambient` low. The engine's interior level drops
//  the sky and the weather but keeps the day's light unless the scene
//  brings its own, so a cave brings this look: the diorama's grade and
//  bloom over one keyframe held all day.

/** The cave's light at every hour: no key light, a dim violet-grey fill from
 *  above over a warm dark from below, no fog, and the night's share
 *  whole, so every lamp, torch and glowing surface burns at its night's
 *  strength whatever the hour. */
export const caveDaylight: Omit<LookDaylightKeyframe, "hour"> = {
    skyTopColor: "#000000",
    skyHorizonColor: "#000000",
    skyBottomColor: "#000000",
    cloudCoverage: 0,
    sunColor: "#000000",
    sunIntensity: 0,
    fillSkyColor: "#a094b0",
    fillGroundColor: "#7a5640",
    fillIntensity: 3.2,
    fogDensity: 0,
    exposure: 1.7,
    shadowIntensity: 0.6,
    shadowRadius: 3.2,
    sunGlow: 0,
    moonShare: 1,
    nightShare: 1,
};

/** The hours the diorama look's sun rises and sets, which a cave's door
 *  and its shafts follow: the engine's arc, 0 and 20, without its keys. */
const outsideDay = {
    sunriseHour: diorama.daylight?.sunriseHour ?? 0,
    sunsetHour: diorama.daylight?.sunsetHour ?? 20,
};

/** A cave's look: the diorama look under `caveDaylight` at every hour,
 *  with no fog. A scene draws a cave's map under it with the Landscape's
 *  `sun={false}`, so no key light casts, and its lamps light the rest. */
export const caveLook: LookPick = {
    base: diorama,
    daylight: {
        //  The same light at two hours: the rig blends between keyframes,
        //  so two equal ones hold it all day.
        keyframes: [
            { hour: 0, ...caveDaylight },
            { hour: 12, ...caveDaylight },
        ],
        ...outsideDay,
    },
    fog: false,
    //  A room's walls and its far ledge are the picture, so no tilt-shift
    //  blurs them, and the vignette only shades the black past the walls.
    depthOfField: false,
    vignette: { darkness: 0.25 },
    //  The diorama's teal in the shadows cools a night outdoors; a cave is
    //  all shadow, so its shadows lean violet and its light stays warm.
    grading: {
        stage: GradingStage.AfterToneMapping,
        splitToning: {
            shadows: [0.03, -0.01, 0.05],
            highlights: [0.06, 0.03, -0.02],
        },
    },
};

/** Hours the light outside takes to come up after the sun rises, and to
 *  go after it sets: the diorama's twilight, which its keys blend over. */
export const outsideTwilightHours = 1;

/** How much of the day's light reaches a cave from outside at `hour`,
 *  0 at night to 1 by day, easing over the twilight either side of the
 *  diorama look's sunrise and sunset. */
export function measureOutsideDaylight(hour: number) {
    const { sunriseHour, sunsetHour } = outsideDay;
    const half = outsideTwilightHours / 2;
    const wrapped = ((hour % 24) + 24) % 24;
    const rising = MathUtils.smoothstep(
        wrapped,
        sunriseHour - half,
        sunriseHour + half,
    );
    const setting =
        1 - MathUtils.smoothstep(wrapped, sunsetHour - half, sunsetHour + half);
    return Math.min(rising, setting);
}

/** The colour of the light outside a cave at `hour`: `day` by day,
 *  `night` by night, blended through the twilight, into `target`. */
export function readOutsideLight(
    hour: number,
    day: ColorRepresentation,
    night: ColorRepresentation,
    target: Color,
) {
    const share = measureOutsideDaylight(hour);
    return target.set(night).lerp(scratch.set(day), share);
}

const scratch = new Color();
