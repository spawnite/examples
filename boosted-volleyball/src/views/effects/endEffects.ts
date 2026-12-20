import { EndBeat } from "../../rules/celebration";

//  When the winners' burst and confetti fire on this page, as a step over
//  its frames: one burst as the line-up shows, a shower that opens dense
//  and thins to a throw every `confettiSeconds`, and both again when the
//  clock goes back, as a replay sought back does.

/** Seconds after the room set the winners on their marks, on this page's
 *  clock, that the burst may still open, so a page that joins later sees
 *  none: the page shows the line-up at most 0.5 s after it first sees the
 *  record, and its clock may run up to 0.75 s ahead of the room's. */
const burstLate = 1.6;
/** Seconds before the way home the confetti stops, so no fleck it threw,
 *  at most 2.6 s old, lives on into the next play. */
const confettiStop = 3;
/** Seconds between two throws of confetti. */
export const confettiSeconds = 0.3;

/** What the page has fired for one match end, `at` its record's time:
 *  whether its burst has opened, the seconds into the end its confetti
 *  started at, its throws so far, and the game seconds of its last frame. */
export interface EndEffectsPlayed {
    at: number;
    isBurst: boolean;
    from: number;
    throws: number;
    lastNow: number;
}

/** One frame of a match end: the record's time, the seconds into the
 *  end, the game seconds, the room's placement where the page shows the
 *  line-up or null, the beat as the page shows it, and the seconds to the
 *  way home. */
export interface EndEffectsFrame {
    at: number;
    since: number;
    now: number;
    lineUpAt: number | null;
    beat: EndBeat;
    secondsLeft: number;
}

/** What fires on `frame`: the burst, and a throw of confetti, the opening
 *  one dense, with the throws before it, which pick its colour, and what
 *  the page has fired after it. A frame with no line-up shown fires
 *  nothing and forgets the history, so a replay sought back before the
 *  placement plays both again. */
export function stepEndEffects(
    played: EndEffectsPlayed | null,
    frame: EndEffectsFrame,
): {
    played: EndEffectsPlayed | null;
    isBurst: boolean;
    confetti: { isOpening: boolean; index: number } | null;
} {
    const { at, since, now, lineUpAt, beat, secondsLeft } = frame;
    if (lineUpAt === null || beat === EndBeat.None)
        return { played: null, isBurst: false, confetti: null };
    const from =
        played && played.at === at && now >= played.lastNow
            ? played
            : { at, isBurst: false, from: since, throws: 0, lastNow: now };
    const isEarly = now - lineUpAt < burstLate;
    const isCelebration = beat === EndBeat.Celebration;
    const isBurst = !from.isBurst && isCelebration && isEarly;
    const due = Math.floor((since - from.from) / confettiSeconds) + 1;
    const isThrow = from.throws < due && secondsLeft > confettiStop;
    return {
        played: {
            ...from,
            isBurst: from.isBurst || isCelebration,
            throws: isThrow ? due : from.throws,
            lastNow: now,
        },
        isBurst,
        confetti: isThrow
            ? { isOpening: from.throws === 0 && isEarly, index: from.throws }
            : null,
    };
}
