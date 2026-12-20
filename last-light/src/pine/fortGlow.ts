/** The lamps' share by which a fort glow, a lantern's core or a brazier's
 *  halo, stands whole: it fades in from none below it, through the dusk's
 *  start, rather than switching on at it, and goes over about 15 s of
 *  the morning with no step. */
const glowWholeFrom = 0.3;

/** A fort glow's strength at the lamps' `share`, 0 to 1: none only where
 *  the lamps give none, eased up to whole at `glowWholeFrom`. */
export function readFortGlow(share: number) {
    const along = Math.min(Math.max(share / glowWholeFrom, 0), 1);
    return along * along * (3 - 2 * along);
}
