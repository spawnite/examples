import { sine } from "@spawnite/engine/core";
import { chestLidSeconds, readChestLidTurn, stepChestLid } from "./chestLid";

//  A camp chest's opening as one moment, in milliseconds from the press's
//  answer: the latch clicks and the lid rattles on it, the lid is thrown
//  back, warm light and embers spill from the hollow as it clears, then
//  each stack the chest held shows one at a time, stands to be read, and
//  goes to the bag. The pay is in the bag from the answer on; the moment
//  only shows it. Chosen from a study of shipped games' chest openings:
//  a beat of anticipation, a weighted
//  release, then a quiet readable receipt, about 2 s to the last stack, an
//  estimate the play check tunes.

export const chestMoment = {
    /** The latch and the rattle before the lid swings. */
    swingAtMs: 250,
    /** The lid's swing, the hinge's own time in src/landmarks/chestLid.ts. */
    lidMs: chestLidSeconds * 1_000,
    /** Light and embers spill as the lid clears the rim. */
    spillAtMs: 420,
    /** The inner glow's life from the spill. */
    glowMs: 1_400,
    /** The first stack shows once the lid rests. */
    firstStackMs: 720,
    stackStepMs: 130,
    /** Every stack stands this long after the last shows. */
    holdMs: 1_200,
    /** Each stack's trip to the bag, a step after the one before it. */
    toBagMs: 420,
    bagStepMs: 90,
} as const;

/** When each of `count` stacks shows and leaves for the bag. */
export function listChestStackTimes(
    count: number,
): { showAtMs: number; bagAtMs: number }[] {
    const { firstStackMs, stackStepMs, holdMs, bagStepMs } = chestMoment;
    const lastShownMs = firstStackMs + (count - 1) * stackStepMs;
    return Array.from({ length: count }, (_, index) => ({
        showAtMs: firstStackMs + index * stackStepMs,
        bagAtMs: lastShownMs + holdMs + index * bagStepMs,
    }));
}

/** Radians the lid lifts off the rim `ms` into the moment: two short
 *  knocks of about 3° against the latch before it gives, shut otherwise. */
export function readLidRattle(ms: number): number {
    const { swingAtMs } = chestMoment;
    if (ms <= 0 || ms >= swingAtMs) return 0;
    const share = ms / swingAtMs;
    //  Two half sines, the second a little higher, as a lid that strains.
    const bump = sine(share * 2 * Math.PI);
    const height = share < 0.5 ? 2.2 : 3.2;
    return (Math.abs(bump) * height * Math.PI) / 180;
}

/** The lid `sinceAnswerMs` into the moment while its latch holds it: the
 *  rattle's lift in radians, or null once it may swing, and for a chest
 *  that opened with no moment on this page, such as one already emptied. */
export function readLidHold(sinceAnswerMs: number | null): number | null {
    if (sinceAnswerMs === null || sinceAnswerMs >= chestMoment.swingAtMs)
        return null;
    return readLidRattle(sinceAnswerMs);
}

/** The lid a frame `delta` seconds after one at `share` of its swing.
 *  An emptied chest whose answer this page heard `sinceAnswerMs` ago keeps
 *  to the moment's clock: held on its latch with the rattle's turn, then
 *  swung by the time past the latch, so frames far apart still put it
 *  where the clock says. A chest with no moment, or offered again, steps
 *  toward open or shut by its frames. */
export function stepChestOpening(
    share: number,
    isEmptied: boolean,
    sinceAnswerMs: number | null,
    delta: number,
): { share: number; turn: number } {
    if (isEmptied && sinceAnswerMs !== null) {
        const hold = readLidHold(sinceAnswerMs);
        if (hold !== null) return { share, turn: hold };
        const swung =
            (sinceAnswerMs - chestMoment.swingAtMs) / chestMoment.lidMs;
        const next = Math.min(1, Math.max(share, swung));
        return { share: next, turn: readChestLidTurn(next) };
    }
    const next = stepChestLid(share, isEmptied, delta);
    return { share: next, turn: readChestLidTurn(next) };
}

/** The hollow's glow `sinceSpillMs` after the spill, from 0 to 1: up in
 *  about 60 ms, then falling away to dark by `glowMs`. */
export function readChestGlow(sinceSpillMs: number): number {
    const { glowMs } = chestMoment;
    if (sinceSpillMs <= 0 || sinceSpillMs >= glowMs) return 0;
    const rise = 60;
    if (sinceSpillMs < rise) return sinceSpillMs / rise;
    const left = 1 - (sinceSpillMs - rise) / (glowMs - rise);
    return left * left;
}
