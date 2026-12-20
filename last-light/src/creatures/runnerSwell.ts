//  The runner's swell: planted at the lantern for its fuse, its trail out,
//  the fire gathers into its chest, which brightens and grows with the
//  heat this gives until it bursts.

/** What a frame of the swell reads: seconds into it, -1 outside it, and
 *  its heat, 0 at the plant to 1 at the fuse's end. */
export interface SwellResult {
    swell: number;
    heat: number;
}

/** The swell of every creature that is not a planted runner, one record
 *  for all of them, which nothing writes. */
const outOfSwell: Readonly<SwellResult> = Object.freeze({
    swell: -1,
    heat: 0,
});

/** The swell of a runner whose room bursts it `untilSeconds` on, -1 while
 *  it runs, over a fuse of `fuseSeconds`. Read from the room's clock, so a
 *  page that sees the plant a stream's delay late starts part way, in time
 *  with the burst. */
export function readSwell(
    untilSeconds: number,
    fuseSeconds: number,
): Readonly<SwellResult> {
    if (untilSeconds < 0) return outOfSwell;
    const into = Math.max(0, fuseSeconds - untilSeconds);
    return { swell: into, heat: Math.min(1, into / fuseSeconds) };
}

/** The runner lights the ground even on the approach. The light gains
 *  most of its strength in the second half of the fuse. */
export function readRunnerCandela(swell: number, fuseSeconds: number) {
    const heat = Math.max(0, swell) / fuseSeconds;
    return 8 + 10 * heat * heat;
}
