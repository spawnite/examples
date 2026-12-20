import type { Tuning } from "../tuning/defaults";

//  How hard a hit was, in one measure the hit's sound and its look share, so
//  a hit never sounds heavy and looks light: its tier by the tuning's two
//  cut points, and the flight's flame heat between the medium cut and the
//  strength the flame is whole at.

/** A hit's tier, for its sound file, its contact and its rumble. */
export enum HitTier {
    Light = "light",
    Medium = "medium",
    Heavy = "heavy",
}

/** What a hit's strength reads. */
export interface HitStrengthInput {
    /** How fast the car's body and the ball closed at the contact, metres a
     *  second. */
    closingSpeed: number;
    /** How fast the ball left, metres a second. */
    speed: number;
    /** How well a roll was timed under the timed response, 0 to 1, and 0
     *  under the collision's. */
    timing: number;
}

/** How hard a hit was, metres a second: the middle of the blow and the speed
 *  the ball left with, as their geometric mean. The blow alone would read a
 *  glancing smash as a tap, and the speed alone a ball carried along on the
 *  car as a smash. The timed response makes a roll's speed of its timing and
 *  not of the blow, which can be none from a standstill. */
export function measureStrength({
    closingSpeed,
    speed,
    timing,
}: HitStrengthInput) {
    return Math.max(Math.sqrt(closingSpeed * speed), timing * speed);
}

/** The tier of a hit of `strength`, by the tuning's cut points. */
export function readHitTier(
    strength: number,
    tuning: Pick<Tuning, "hitMediumStrength" | "hitHeavyStrength">,
): HitTier {
    if (strength < tuning.hitMediumStrength) return HitTier.Light;
    if (strength < tuning.hitHeavyStrength) return HitTier.Medium;
    return HitTier.Heavy;
}

/** The flight's flame heat for a hit of `strength`, 0 to 1: none to the
 *  medium cut, rising in a straight line to whole at the flame's
 *  strength. */
export function readHitHeat(
    strength: number,
    tuning: Pick<Tuning, "hitMediumStrength" | "hitFlameStrength">,
) {
    const { hitMediumStrength: from, hitFlameStrength: to } = tuning;
    return Math.min(Math.max((strength - from) / (to - from), 0), 1);
}

/** How far into its own tier a hit of `strength` stands, 0 to 1, for a
 *  contact's size and brightness within its tier: 0 for a light touch, the
 *  medium tier from its cut to the heavy cut, and the heavy tier from its
 *  cut to where the flame is whole, whole at once where that is no higher. */
export function readTierShare(
    strength: number,
    tuning: Pick<
        Tuning,
        "hitMediumStrength" | "hitHeavyStrength" | "hitFlameStrength"
    >,
) {
    const tier = readHitTier(strength, tuning);
    if (tier === HitTier.Light) return 0;
    const [from, to] =
        tier === HitTier.Medium
            ? [tuning.hitMediumStrength, tuning.hitHeavyStrength]
            : [tuning.hitHeavyStrength, tuning.hitFlameStrength];
    if (to <= from) return 1;
    return Math.min(Math.max((strength - from) / (to - from), 0), 1);
}
