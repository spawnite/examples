import type { Side } from "../rules/sides";

//  The match's end as a page hears it, from the room's phase and the
//  tuning's celebration alone. Each page hears its result as the room ends
//  the match, by default 1.5 s after the winning point. The plate waits for
//  the drawn cars. The music follows 2 s after the win. A crowd swells
//  in with the win and falls away as the board opens. A winner hears
//  the crowd near, a loser hears the loss phrase and a spectator hears
//  the crowd from far off. A sting plays at most once a match. A page
//  that arrives late plays none.

/** Seconds the crowd swells in over from the win, and falls away over
 *  from the board's opening. */
const crowdSwellSeconds = 0.4;
const crowdFallSeconds = 1.2;
/** Seconds past its moment after which a sting plays nothing, as the
 *  engine's late limit for a delayed play: a sting heard late reads as
 *  another sound. */
const lateSeconds = 0.25;

/** Seconds from the verdict to the music. By then the horn has hit
 *  or the three falling notes have sounded. */
export const endMusicSeconds = 2;

/** Seconds the music waits from the loss's phrase's start, on a page whose
 *  phrase started: its three falling notes sound by 1.4 s and its held
 *  last note is 8 dB down by 2 s, so the song's strong point rises under
 *  its tail and never masks it. */
export const lossMusicHoldSeconds = 2;

/** The losing page's sound at the match's end. */
export enum LossSound {
    /** The winners' crowd heard from the far side of the arena. */
    FarCrowd = "far-crowd",
    /** A short phrase in the hero track's key on the verdict, with no
     *  crowd. */
    Phrase = "phrase",
}

/** The loss's sound, the phrase while the pick is provisional: the far
 *  crowd is one line away. */
export const lossSound: LossSound = LossSound.Phrase;

/** A sting at the verdict. */
export enum EndSting {
    Win = "win",
    Loss = "loss",
}

/** The match's end on one frame. */
export interface EndMoment {
    isOver: boolean;
    winner: Side | null;
    /** The game seconds the match was won at. */
    phaseAtSeconds: number;
    /** Seconds since it was won on the page's own clock, which the board
     *  opens by. */
    elapsedSeconds: number;
    /** Seconds since it was won at the room's newest state the page holds,
     *  which tells a page that hears of the win late. The page's own clock
     *  can run ahead of it. */
    roomElapsedSeconds: number;
    /** The side of the page's own car, or null for none. */
    ownSide: Side | null;
    celebrationSeconds: number;
}

/** What plays on one frame: the sting due, or null, whether the page met
 *  the match's end on it, played or skipped, and the crowd's volume, 1
 *  being its file. */
export interface EndSounds {
    sting: EndSting | null;
    isMet: boolean;
    crowd: number;
}

/** What a page heard of the match's end: the match it last saw, and the
 *  sounds it reads into, made once. */
export interface EndHeard {
    phaseAtSeconds: number | null;
    sounds: EndSounds;
}

/** Nothing heard yet. */
export function createEndHeard(): EndHeard {
    return {
        phaseAtSeconds: null,
        sounds: { sting: null, isMet: false, crowd: 0 },
    };
}

/** Whether the page's own side won: a page with no car won nothing. */
export function isOwnWin(ownSide: Side | null, winner: Side | null) {
    return ownSide !== null && ownSide === winner;
}

/** Whether the page's own side lost: a page with no car lost nothing. */
export function isOwnLoss(ownSide: Side | null, winner: Side | null) {
    return ownSide !== null && winner !== null && ownSide !== winner;
}

/** Whether the page hears the crowd: every page but a loser's under the
 *  phrase. */
export function isCrowdHeard(
    ownSide: Side | null,
    winner: Side | null,
    loss: LossSound = lossSound,
) {
    return !(loss === LossSound.Phrase && isOwnLoss(ownSide, winner));
}

/** Whether a page on `ownSide` hears the loss's phrase: a loser's page
 *  under it. */
export function isLossPhraseHeard(
    ownSide: Side | null,
    winner: Side | null,
    loss: LossSound = lossSound,
) {
    return loss === LossSound.Phrase && isOwnLoss(ownSide, winner);
}

/** The sting of a page on `ownSide`: the win's on a winner's page, the
 *  loss's on a loser's under the phrase, and none on any other. */
export function readEndSting(
    ownSide: Side | null,
    winner: Side | null,
    loss: LossSound = lossSound,
): EndSting | null {
    if (isOwnWin(ownSide, winner)) return EndSting.Win;
    return isLossPhraseHeard(ownSide, winner, loss) ? EndSting.Loss : null;
}

/** The crowd's share of full `elapsedSeconds` after the win: swelling in,
 *  held, then falling away from the board's opening at
 *  `celebrationSeconds`. */
export function readCrowdShare(
    elapsedSeconds: number,
    celebrationSeconds: number,
) {
    const swell = elapsedSeconds / crowdSwellSeconds;
    const fall = 1 - (elapsedSeconds - celebrationSeconds) / crowdFallSeconds;
    return Math.max(0, Math.min(1, swell, fall));
}

/** This frame's sounds of the match's end, written into `heard.sounds`,
 *  and the frame noted in `heard`, the loser's page hearing `loss`. */
export function stepEndSounds(
    heard: EndHeard,
    moment: Readonly<EndMoment>,
    loss: LossSound = lossSound,
): EndSounds {
    const { sounds } = heard;
    sounds.sting = null;
    sounds.isMet = false;
    sounds.crowd = 0;
    if (!moment.isOver || moment.winner === null) {
        heard.phaseAtSeconds = null;
        return sounds;
    }
    if (heard.phaseAtSeconds !== moment.phaseAtSeconds) {
        heard.phaseAtSeconds = moment.phaseAtSeconds;
        sounds.isMet = true;
        //  On the room's clock: the page's own clock may already lead it.
        if (moment.roomElapsedSeconds < lateSeconds)
            sounds.sting = readEndSting(moment.ownSide, moment.winner, loss);
    }
    if (isCrowdHeard(moment.ownSide, moment.winner, loss))
        sounds.crowd = readCrowdShare(
            moment.elapsedSeconds,
            moment.celebrationSeconds,
        );
    return sounds;
}

/** How a world's page met the loss's phrase at a match's end: the game
 *  second the match was won, and the game second the phrase started, or
 *  null where it played none, late, undecoded or on another side. */
interface LossCue {
    phaseAtSeconds: number;
    startedAt: number | null;
}

const lossCues = new WeakMap<object, LossCue>();

/** Notes how `world`'s page met the loss's phrase of the match won at
 *  `phaseAtSeconds`. */
export function noteLossCue(
    world: object,
    phaseAtSeconds: number,
    startedAt: number | null,
) {
    lossCues.set(world, { phaseAtSeconds, startedAt });
}

/** Whether the music of the match won at `phaseAtSeconds` plays on
 *  `world`'s page at game second `now`: from `endMusicSeconds` after the
 *  win, and on a page whose loss's phrase started, not before
 *  `lossMusicHoldSeconds` after its start. */
export function isEndMusicDue(
    world: object,
    phaseAtSeconds: number,
    now: number,
): boolean {
    if (now - phaseAtSeconds < endMusicSeconds) return false;
    const cue = lossCues.get(world);
    return (
        cue?.phaseAtSeconds !== phaseAtSeconds ||
        cue.startedAt === null ||
        now - cue.startedAt >= lossMusicHoldSeconds
    );
}
