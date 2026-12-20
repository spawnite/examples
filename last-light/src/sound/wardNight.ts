import { SiegeStage, type SiegeRecord } from "../night/siege";
import { heavyWardBlow } from "../night/table";

//  Each frame reads the room's ward night for the bell, low flame, a held
//  or lost night, and a heavy's blow; the room's `SideOpenedEvent` names
//  each wave's and side's call. A page that joins mid-night plays only
//  cues for changes it observes.
//  `WardNightSounds.tsx` plays the cues.

/** A cue of the ward night, each a one-shot. */
export enum WardCue {
    /** The lantern's bell, struck as its night is called. */
    Bell = "bell",
    /** A wave's first creatures show: a creature's call from where. */
    Wave = "wave",
    /** The first creature of a wave's new side shows: its call from
     *  there. */
    Side = "side",
    /** The flame falls under `lowFlameShare` of full. */
    LowFlame = "low-flame",
    Held = "held",
    Lost = "lost",
}

/** What the cues read of a siege's record. */
export type SiegeHearing = Pick<
    SiegeRecord,
    "stage" | "wave" | "waves" | "flame" | "fullFlame" | "rungAtSeconds"
>;

/** The share of full under which the flame warns, and the share it must
 *  rise past before it can warn again, so an ember banked near the line
 *  does not warn twice. Estimates for the play check. */
export const lowFlameShare = 0.25;
export const lowFlameRearmShare = 0.4;

/** Unix seconds after its bell within which a night that reaches the page
 *  after the page's first frame still strikes its bell, so a record held
 *  up on the way still sounds and one long gone never does. A night the
 *  page held from its first frame strikes none, however fresh. */
export const bellFreshSeconds = 10;

/** The stages a night is fought in. */
const foughtStages: readonly SiegeStage[] = [
    SiegeStage.Ready,
    SiegeStage.Wave,
    SiegeStage.Gap,
];

/** What a page last heard of one siege. */
export interface HeardSiege {
    /** Whether the page has read the siege's record once. */
    isSeen: boolean;
    stage: SiegeStage;
    /** Whether the low flame warned and has not risen past the rearm. */
    isLowWarned: boolean;
    hasHeldCue: boolean;
}

export const createHeardSiege = (): HeardSiege => ({
    isSeen: false,
    stage: SiegeStage.Ready,
    isLowWarned: false,
    hasHeldCue: false,
});

const noCues: readonly WardCue[] = [];

const readShare = ({ flame, fullFlame }: SiegeHearing) =>
    fullFlame > 0 ? flame / fullFlame : 1;

/** Takes this frame's `record` of a siege at the page's `nowUnixSeconds`
 *  and answers the cues it owes since the frame before. The first read owes
 *  only the bell of a night still in its gathering and rung within
 *  `bellFreshSeconds`, and none where `isBaseline`: the page's first
 *  frame, whose nights were there before it. */
export function stepHeardSiege(
    heard: HeardSiege,
    record: SiegeHearing,
    nowUnixSeconds: number,
    isBaseline = false,
): readonly WardCue[] {
    const share = readShare(record);
    const isFought = foughtStages.includes(record.stage);
    if (!heard.isSeen) {
        heard.isSeen = true;
        heard.stage = record.stage;
        heard.isLowWarned = share < lowFlameShare;
        const isFresh =
            !isBaseline &&
            record.stage === SiegeStage.Ready &&
            record.rungAtSeconds >= 0 &&
            nowUnixSeconds - record.rungAtSeconds <= bellFreshSeconds;
        return isFresh ? [WardCue.Bell] : noCues;
    }
    let cues: WardCue[] | undefined;
    const owe = (cue: WardCue) => (cues ??= []).push(cue);
    if (isFought && !heard.isLowWarned && share < lowFlameShare) {
        owe(WardCue.LowFlame);
        heard.isLowWarned = true;
    } else if (heard.isLowWarned && share >= lowFlameRearmShare)
        heard.isLowWarned = false;
    if (foughtStages.includes(heard.stage)) {
        const isFinalFall =
            heard.stage === SiegeStage.Wave &&
            record.stage === SiegeStage.Gap &&
            record.waves > 0 &&
            record.wave >= record.waves;
        if (
            !heard.hasHeldCue &&
            (isFinalFall || record.stage === SiegeStage.Held)
        ) {
            owe(WardCue.Held);
            heard.hasHeldCue = true;
        } else if (record.stage === SiegeStage.Lost) owe(WardCue.Lost);
    }
    heard.stage = record.stage;
    return cues ?? noCues;
}

/** The welcomes the page had taken as the view last looked, across
 *  frames: `WelcomesTrait`'s count, null before the view's first frame. */
export interface HearingStart {
    welcomes: number | null;
}

export const createHearingStart = (): HearingStart => ({ welcomes: null });

/** Answers whether this frame's nights were there before the view could
 *  hear them, so nothing they hold is cued: the view's first frame, and
 *  each frame whose world took a welcome since the last, its join, a
 *  rejoin or a resync, which replaced the whole stream. `welcomes` is the
 *  page's `WelcomesTrait` count, 0 in a game played alone. As Holdfast's
 *  `useWelcomed` reads it. */
export function stepHearingStart(start: HearingStart, welcomes: number) {
    const isBaseline = start.welcomes !== welcomes;
    start.welcomes = welcomes;
    return isBaseline;
}

/** What a page last heard of one heavy's blows on the ward. */
export interface HeardBlow {
    isSeen: boolean;
    /** The record's game seconds of its next blow last frame, -1 for none. */
    atSeconds: number;
    /** The game seconds of the last blow it played, -1 for none. */
    playedAtSeconds: number;
}

export const createHeardBlow = (): HeardBlow => ({
    isSeen: false,
    atSeconds: -1,
    playedAtSeconds: -1,
});

/** Seconds a landing's next blow may stray from one interval on: the room
 *  writes it at the landing's tick, so a tick's rounding. */
const nextBlowSlack = 0.1;
/** Seconds after a blow landed past which the page no longer sounds it,
 *  such as after a stalled frame: a late thump reads as a new blow. A run
 *  a flinch cancelled whose new blow falls one interval on started again
 *  the interval less the wind-up after the old one, 2.8 s, so the page
 *  always sees it too late to sound. */
const lateBlowSeconds = 0.5;

/** Takes this frame's `wardBlowAtSeconds` of a heavy at the page's
 *  `nowSeconds`, and answers whether its blow lands: as the page's clock
 *  reaches it, with the heavy's own blow voice, or, where the clock had
 *  not, as the room writes the next blow one `heavyWardBlow` interval on,
 *  once a blow and within `lateBlowSeconds` of it. A run a flinch ends
 *  lands nothing, a run that started again shows as a later next blow and
 *  lands nothing either, and the first read lands nothing it missed.
 *  ponytail: a flinch the page hears of just after its clock reached the
 *  blow still sounds that blow, as the heavy's own voice does; a
 *  landed-blow count on the room's record would lift it. */
export function stepHeardBlow(
    blow: HeardBlow,
    atSeconds: number,
    nowSeconds: number,
): boolean {
    let landedAt = -1;
    if (!blow.isSeen) {
        blow.isSeen = true;
        if (atSeconds >= 0 && nowSeconds >= atSeconds)
            blow.playedAtSeconds = atSeconds;
    } else if (
        blow.atSeconds >= 0 &&
        blow.playedAtSeconds !== blow.atSeconds &&
        Math.abs(atSeconds - blow.atSeconds - heavyWardBlow.intervalSeconds) <=
            nextBlowSlack
    )
        landedAt = blow.atSeconds;
    else if (
        atSeconds >= 0 &&
        nowSeconds >= atSeconds &&
        blow.playedAtSeconds !== atSeconds
    )
        landedAt = atSeconds;
    blow.atSeconds = atSeconds;
    if (landedAt < 0) return false;
    //  Marked heard even when too late, so it never sounds later still.
    blow.playedAtSeconds = landedAt;
    return nowSeconds - landedAt <= lateBlowSeconds;
}

/** A point on the ground, in metres. */
export interface GroundPoint {
    x: number;
    z: number;
}

/** Where a heavy at `at` strikes the ward round `post`: the rim `radius`
 *  from the post, toward the heavy. */
export function readWardPoint(
    post: GroundPoint,
    at: GroundPoint,
    radius: number,
): GroundPoint {
    const dx = at.x - post.x;
    const dz = at.z - post.z;
    const away = Math.hypot(dx, dz) || 1;
    return {
        x: post.x + (dx / away) * radius,
        z: post.z + (dz / away) * radius,
    };
}
