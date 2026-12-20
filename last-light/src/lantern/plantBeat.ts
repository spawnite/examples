import { MathUtils } from "three";

//  The moment a lantern is planted, on every page that sees it planted:
//  the post rises out of the ground and settles, then its flame catches.
//  The claim, the ward and the lantern's light are the room's at the press,
//  so the moment moves only what the page draws: the post, and the flame's
//  card. Provisional values, for a play check.

/** Seconds the post takes to rise out of the ground and settle. */
export const postRiseSeconds = 0.35;
/** Seconds into the moment the flame starts to catch, and when it stands
 *  whole: the moment's end. */
export const flameCatchFromSeconds = 0.25;
export const plantMomentSeconds = 0.45;

/** Metres the post starts below its foot: its height to the lamp's arm,
 *  so nothing of it shows above the ground at the press. */
export const postSunkMetres = 1.9;
/** How far past its foot the post rises before it settles, a share of the
 *  rise: a small overshoot, so it lands rather than stops. */
const postOvershoot = 1;

/** Seconds of fuel a just-planted lantern may have burnt and still read
 *  as planted: a page sees the room's planting a few ticks after it. */
const freshFuelSeconds = 1.5;

/** Whether a lantern first drawn once the page plays, `fuelSeconds` left
 *  of a full tank of `tankSeconds`, its clock running unless `isPaused`,
 *  was planted just now: the room stamps a full tank at the planting, and
 *  one a room sends again later, as after a reconnect, has burnt fuel
 *  since. */
export function isFreshPlanting(
    fuelSeconds: number,
    tankSeconds: number,
    isPaused: boolean,
) {
    return !isPaused && tankSeconds - fuelSeconds <= freshFuelSeconds;
}

/** Metres the post stands above its foot `seconds` into the moment:
 *  `-postSunkMetres` at the press, past 0 a little, then 0 from
 *  `postRiseSeconds` on. */
export function readPostRise(seconds: number) {
    if (seconds >= postRiseSeconds) return 0;
    const share = MathUtils.clamp(seconds / postRiseSeconds, 0, 1);
    //  An ease out with an overshoot, as an ease-out-back curve.
    const step = share - 1;
    const eased =
        1 + (postOvershoot + 1) * step ** 3 + postOvershoot * step ** 2;
    return -postSunkMetres * (1 - eased);
}

/** The flame's height `seconds` into the moment, a share of its own:
 *  none until the post has nearly settled, then whole at the moment's end. */
export function readFlameCatch(seconds: number) {
    return MathUtils.smoothstep(
        seconds,
        flameCatchFromSeconds,
        plantMomentSeconds,
    );
}
