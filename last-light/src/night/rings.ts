//  A home's level from outside: the look of its spark rings, which the
//  night's light mask draws inside each home's light from the ring count
//  `src/night/light.ts` gives it.

/** A home's spark rings, one for each spark its group spent (B-23), as
 *  the light mask draws them inside its light: the warm #ffc68a the night
 *  mask's rim draws in, so a band reads as the light's ring rather than a
 *  pale stripe, from its edge inward at about 1.7 m apart in a level-7
 *  home's 19 m, each a sharp edge and a soft tail (est., a play check). */
export const homeRings = {
    color: "#ffc68a",
    spacing: 0.09,
    tail: 0.55,
} as const;

/** The rings' intensity at night, clear but under the lamp's own pool,
 *  and by day, a faint trace in the sun (est., a play check). */
export const nightRingIntensity = 0.19;
export const dayRingIntensity = 0.15;
