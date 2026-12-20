import { MathUtils } from "three";

//  The beat a home gives as its lantern rises a level, on every page that
//  draws it: the flame, its light and its glass swell and settle, with one
//  sound. A rise settles as its night ends, behind the result card, so the
//  moment waits for the card to go. Provisional values, for a play check.

/** Seconds a rise's moment waits at the least: the result card opens a
 *  frame or two after the rise, so this is past that frame. */
export const riseLeadSeconds = 0.25;

/** Seconds the swell takes to rise, stands at its peak, and settles. */
const riseGrowSeconds = 0.5;
const risePeakSeconds = 0.25;
const riseSettleSeconds = 1.25;
/** Seconds the swell lasts. */
export const riseSwellSeconds =
    riseGrowSeconds + risePeakSeconds + riseSettleSeconds;

/** How much taller the flame stands at the swell's peak, a share of its
 *  own, and how much more light and glow the lamp gives, a share of its
 *  night's, at any hour. */
export const riseSwellFlame = 1;
export const riseSwellLight = 1.5;
export const riseSwellGlow = 0.4;

/** Whether a rise of `raisedAtSeconds` starts its moment at `nowSeconds`,
 *  on a page whose player has a result to continue past or not. */
export function isRiseDue(
    raisedAtSeconds: number,
    nowSeconds: number,
    isResultWaiting: boolean,
) {
    return !isResultWaiting && nowSeconds - raisedAtSeconds >= riseLeadSeconds;
}

/** The swell's share `seconds` after its moment starts, 0 to 1. */
export function readRiseSwell(seconds: number) {
    const grown = MathUtils.smoothstep(seconds, 0, riseGrowSeconds);
    const settled = MathUtils.smoothstep(
        seconds,
        riseGrowSeconds + risePeakSeconds,
        riseSwellSeconds,
    );
    return grown - settled;
}
