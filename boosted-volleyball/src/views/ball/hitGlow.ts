import { Color } from "three";
import { Side } from "../../rules/sides";
import { writeRimHue } from "./ballRim";

/** The glow of a hit with no car, which has no side: amber. */
export const noSideGlow = new Color(1, 0.3, 0.035);

/** Writes into `out` the glow of a hit by `side`'s car, in the rim's hot
 *  hue, which stands off the sand where the court's orange pales,
 *  `intensity` bright and lifted toward white by `heat`: amber for a hit
 *  with no car. */
export function writeHitGlow(
    out: Color,
    side: Side | null,
    intensity: number,
    heat = 0,
) {
    return writeRimHue(out, side, noSideGlow)
        .lerp(white, heat)
        .multiplyScalar(intensity);
}

export const white = new Color(1, 1, 1);

/** A colour's lift toward white of `heat`, made paler by a hit's `pale`,
 *  as its look gives it. */
export function readPaler(heat: number, pale: number) {
    return 1 - (1 - heat) * (1 - pale);
}
