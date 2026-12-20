import { MatchPhase } from "../rules/matchState";

//  The count before a serve as a page hears it: a tick on each number the
//  count shows and a brighter sound on GO!, on the page's own clock, which
//  draws the numbers, so each sound lands with its number. Every serve's
//  count sounds, the first's 3, 2, 1 and a later serve's shorter one, and
//  a page that reaches a beat more than half a second late plays none of it.

/** Seconds past a beat's start after which its sound plays nothing: half
 *  a beat, past which a tick reads as the next one. A later serve's count
 *  reaches the page a network trip after it began, so its one tick is
 *  always a little late, and GO! never is. */
const lateSeconds = 0.5;

/** A beat of the count: the number it shows, or GO! as the serve goes
 *  live. */
export type CountBeat = number | "go";

/** The beat `leftSeconds` before the serve goes live, on a count of
 *  `countSeconds`, and how long ago it began; null before the count's
 *  first beat, as while the first count waits for the pages. */
export function readCountBeat(
    leftSeconds: number,
    countSeconds: number,
): { beat: CountBeat; sinceSeconds: number } | null {
    if (leftSeconds > countSeconds) return null;
    if (leftSeconds <= 0) return { beat: "go", sinceSeconds: 0 - leftSeconds };
    const beat = Math.ceil(leftSeconds);
    //  A count whose length is no whole number starts its first beat short.
    return { beat, sinceSeconds: Math.min(beat, countSeconds) - leftSeconds };
}

/** What a page heard of the serve's count it follows. */
export interface CountHeard {
    /** When the count it follows began, from the record, or null while it
     *  follows none. */
    countAtSeconds: number | null;
    /** The last beat it reached, played or passed late. */
    beat: CountBeat | null;
}

/** A page that has heard no count. */
export function createCountHeard(): CountHeard {
    return { countAtSeconds: null, beat: null };
}

/** What the count's sound reads each frame. */
export interface CountMoment {
    phase: MatchPhase;
    /** When the match's phase began, from the record. */
    phaseAtSeconds: number;
    /** Seconds until the serve goes live on the page's clock: negative
     *  once it has, and Infinity while the first count waits. */
    leftSeconds: number;
    /** Seconds the count's numbers run. */
    countSeconds: number;
}

/** The beat whose sound plays this frame, or null, noting what the page
 *  heard. A count is followed from its countdown phase into the play its
 *  GO! starts, so GO! sounds once whichever of the two the page reaches it
 *  in. A page that joins in play hears no GO! of a count it never saw. */
export function stepCountSound(
    heard: CountHeard,
    moment: CountMoment,
): CountBeat | null {
    if (moment.phase === MatchPhase.Countdown) {
        if (heard.countAtSeconds !== moment.phaseAtSeconds) {
            heard.countAtSeconds = moment.phaseAtSeconds;
            heard.beat = null;
        }
    } else if (moment.phase !== MatchPhase.Playing) {
        heard.countAtSeconds = null;
        heard.beat = null;
        return null;
    }
    if (heard.countAtSeconds === null) return null;
    const reached = readCountBeat(moment.leftSeconds, moment.countSeconds);
    if (reached === null || reached.beat === heard.beat) return null;
    heard.beat = reached.beat;
    return reached.sinceSeconds <= lateSeconds ? reached.beat : null;
}
