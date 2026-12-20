import { wardenZoneData } from "../weapons/wardenZones";
import { pineBossStrike, pineKneel } from "./bossRules";
import { readPineWaveFact } from "./lines";
import { lastRoundWaves, timedWaves } from "./rules";

//  What a page announces of the Pine's fight, from what it sees of it each
//  frame: the siege's call as its bell is rung, each stage's start with a
//  bell stroke and a line, the Warden's rise as the last round starts,
//  each wind-up of its strike and each strike stopped, the gap that offers
//  its kneel, the kneel as the Warden drops to its knee, with a deep sound
//  and a dip of the fort's lights, and its rise. A frame that starts the page's hearing, its first or a
//  join's, announces nothing that already stood. `src/pine/PineCalls.tsx`
//  shows them.

/** A line the page shows over play: its title and the short line under
 *  it, empty for none. */
export interface PineCall {
    key: string;
    title: string;
    line: string;
    /** Seconds it shows for, `pineCallSeconds` where none is given. */
    seconds?: number;
}

/** What the siege's call, a stage's start and a kneel sound. */
export enum PineCallCue {
    /** The Pine's bell rung, as its siege is called. */
    Ring = "ring",
    /** The Pine's bell struck once, as a stage opens. */
    Bell = "bell",
    /** The deep sound at the Warden as it drops to its knee. */
    Drop = "drop",
}

/** Seconds a line shows for, on the game's clock. */
export const pineCallSeconds = 4;

/** Seconds `call` shows for. */
export const readCallSeconds = (call: PineCall) =>
    call.seconds ?? pineCallSeconds;

/** The line shown and the game second it showed at. */
export interface ShownCall {
    call: PineCall | null;
    atSeconds: number;
}

/** `shown`'s line at `nowSeconds` and how far into its seconds it stands,
 *  or null once they have passed: timed by the game's clock, so a held or
 *  slowed world keeps it as long as its play does. */
export function readShownCall(
    { call, atSeconds }: ShownCall,
    nowSeconds: number,
) {
    const elapsedSeconds = nowSeconds - atSeconds;
    return call && elapsedSeconds < readCallSeconds(call)
        ? { call, elapsedSeconds }
        : null;
}

/** The share of the kneel clip's length the drop lands at, where the
 *  knee meets the ground: the animation work's 1 s fall lands the knee at
 *  0.8 s. */
const dropShare = 0.8;

/** Seconds into its kneel the Warden's knee meets the ground: a share of
 *  the clip's own length, read from its zones' timeline, which its bake
 *  writes from the clip, so a longer fall moves it with no change here. */
export const readKneelDropSeconds = () =>
    dropShare * (wardenZoneData.timelines.kneel.at(-1)?.[0] ?? 0);

const stageLines: readonly string[] = [
    "The Ashen come for the flame",
    "Runners, throwers and heavies join",
    "They come faster",
];

const lastRoundLines: readonly string[] = [
    "Biters and runners come for the flame",
    "Heavies and throwers come for the walls",
];

/** The line as stage `wave`, from 1, opens: a timed wave, or one of the
 *  last round's. */
export function readStageCall(wave: number): PineCall {
    if (wave <= timedWaves)
        return {
            key: `stage-${wave}`,
            title: readPineWaveFact(wave, wave - 1),
            line: stageLines[wave - 1] ?? "",
        };
    const last = wave - timedWaves;
    return {
        key: `stage-${wave}`,
        title: `Last round, wave ${last} of ${lastRoundWaves}`,
        line: lastRoundLines[last - 1] ?? "",
    };
}

/** The line as the Warden is called for the last round. */
export const bossCall: PineCall = {
    key: "boss",
    title: "The Warden rises at the tree",
    line: "Hold the roads. Stop its strikes",
};

/** The line as the Warden winds up a strike on the tree, gone as the
 *  strike lands. */
export const windUpCall: PineCall = {
    key: "wind-up",
    title: "Stop its strike: shoot its head",
    line: "",
    seconds: pineBossStrike.windUpSeconds,
};

/** The line as a strike is stopped. */
export const stoppedCall: PineCall = {
    key: "stopped",
    title: "Strike stopped",
    line: "",
};

/** The line as the gap that offers the Warden's kneel opens. */
export const kneelGapCall: PineCall = {
    key: "kneel-gap",
    title: "Shoot the Warden to make it kneel",
    line: "On its knee it strikes nothing through the last wave",
};

/** The line as the Warden drops into its kneel `kneel`, from 1. */
export const readKneelCall = (kneel: number): PineCall => ({
    key: `kneel-${kneel}`,
    title: "The Warden kneels through the last wave",
    line: "",
});

/** The line as it rises from its kneel `kneel`. */
export const readRiseCall = (kneel: number): PineCall => ({
    key: `rise-${kneel}`,
    title: "The Warden rises",
    line: "",
});

/** What a page sees this frame of the Pine's fight: whether its player
 *  stands in its dark, its stage, its wave and its waves in all, its
 *  timed waves cleared, whether the Warden streams to it, its kneels,
 *  its kneel's end, -1 while it stands, the game second its strike on the
 *  tree lands at, -1 for none, and whether the siege stands in its gather
 *  with its bell rung a moment ago. */
export interface SeenPine {
    isNear: boolean;
    isWave: boolean;
    wave: number;
    waves: number;
    wavesDone: number;
    hasBoss: boolean;
    kneels: number;
    kneelEndsAtSeconds: number;
    blowAtSeconds: number;
    isFreshRing: boolean;
}

/** What a page heard of the fight last frame, and the kneel whose drop it
 *  still waits on, by its game second, -1 for none. */
export interface HeardPine extends SeenPine {
    dropAtSeconds: number;
    dropKneel: number;
}

export const createHeardPine = (): HeardPine => ({
    isNear: false,
    isWave: false,
    wave: 0,
    waves: 0,
    wavesDone: 0,
    hasBoss: false,
    kneels: 0,
    kneelEndsAtSeconds: -1,
    blowAtSeconds: -1,
    isFreshRing: false,
    dropAtSeconds: -1,
    dropKneel: 0,
});

/** The cues and the line `seen` brings at game second `nowSeconds` after
 *  `heard`, and `heard` moved on to it. `seen` is null where the page sees
 *  no running Pine's event; `isBaseline` marks a frame that starts the
 *  page's hearing. */
export function stepPineCalls(
    heard: HeardPine,
    seen: SeenPine | null,
    nowSeconds: number,
    isBaseline: boolean,
): { cues: PineCallCue[]; call: PineCall | null } {
    const cues: PineCallCue[] = [];
    let call: PineCall | null = null;
    if (!seen || isBaseline) {
        //  A stream's start keeps nothing a former stream scheduled.
        Object.assign(heard, createHeardPine(), seen ?? {});
        return { cues, call };
    }
    if (seen.isNear) {
        //  The bell a page hears rung, never one rung before it came.
        if (seen.isFreshRing && !heard.isFreshRing) cues.push(PineCallCue.Ring);
        if (seen.isWave && seen.wave > heard.wave) {
            cues.push(PineCallCue.Bell);
            call = readStageCall(seen.wave);
        }
        if (seen.wavesDone >= timedWaves && heard.wavesDone < timedWaves)
            call = bossCall;
        const isSeenAgain = seen.hasBoss && heard.hasBoss;
        //  A wind-up starts, or ends short of its blow: stopped.
        if (isSeenAgain && seen.blowAtSeconds > nowSeconds) {
            if (heard.blowAtSeconds < 0) call = windUpCall;
        } else if (
            isSeenAgain &&
            seen.isWave &&
            seen.blowAtSeconds < 0 &&
            heard.blowAtSeconds > nowSeconds
        )
            call = stoppedCall;
        const isKneelGap = (pine: SeenPine) =>
            !pine.isWave && pine.waves > 1 && pine.wave === pine.waves - 1;
        if (
            isKneelGap(seen) &&
            !isKneelGap(heard) &&
            seen.hasBoss &&
            seen.kneelEndsAtSeconds < 0
        )
            call = kneelGapCall;
        if (
            isSeenAgain &&
            seen.kneels > heard.kneels &&
            seen.kneelEndsAtSeconds >= 0
        ) {
            heard.dropKneel = seen.kneels;
            heard.dropAtSeconds =
                seen.kneelEndsAtSeconds -
                pineKneel.seconds +
                readKneelDropSeconds();
        }
        if (
            isSeenAgain &&
            heard.kneelEndsAtSeconds >= 0 &&
            seen.kneelEndsAtSeconds < 0
        )
            call = readRiseCall(seen.kneels);
    }
    //  A drop belongs to the Warden and the kneel that scheduled it: one
    //  that left the page's view, or a kneel since, plays it no more.
    if (!seen.hasBoss || seen.kneels !== heard.dropKneel)
        heard.dropAtSeconds = -1;
    if (heard.dropAtSeconds >= 0 && nowSeconds >= heard.dropAtSeconds) {
        //  A drop the page reaches late, past the line's own time, plays
        //  nothing.
        if (
            seen.isNear &&
            nowSeconds - heard.dropAtSeconds < pineCallSeconds &&
            seen.kneelEndsAtSeconds >= 0
        ) {
            cues.push(PineCallCue.Drop);
            call = readKneelCall(heard.dropKneel);
        }
        heard.dropAtSeconds = -1;
    }
    const { dropAtSeconds, dropKneel } = heard;
    Object.assign(heard, seen, { dropAtSeconds, dropKneel });
    return { cues, call };
}

/** The share of their light the fort's lanterns and the Pine's crown keep
 *  `seconds` after the Warden's knee meets the ground: they gutter to a
 *  quarter over a tenth of a second, hold there most of a second, and
 *  flare back past full before they settle, under two seconds in all; 1
 *  outside it. */
export function readKneelDipShare(seconds: number) {
    if (seconds < 0 || seconds >= kneelDip.settleAt) return 1;
    if (seconds < kneelDip.downSeconds)
        return 1 - (1 - kneelDip.low) * (seconds / kneelDip.downSeconds);
    if (seconds < kneelDip.flareAt) return kneelDip.low;
    if (seconds < kneelDip.peakAt)
        return (
            kneelDip.low +
            (kneelDip.peak - kneelDip.low) *
                ((seconds - kneelDip.flareAt) /
                    (kneelDip.peakAt - kneelDip.flareAt))
        );
    return (
        kneelDip.peak -
        (kneelDip.peak - 1) *
            ((seconds - kneelDip.peakAt) /
                (kneelDip.settleAt - kneelDip.peakAt))
    );
}

/** The dip's shape in seconds from the drop, and its low and its flare's
 *  peak as shares of the light (est., for the play check). */
export const kneelDip = {
    low: 0.25,
    peak: 1.4,
    downSeconds: 0.1,
    flareAt: 1,
    peakAt: 1.25,
    settleAt: 1.7,
} as const;

/** Where one timed stage stands, as its pip by the flame's bar shows it. */
export enum StagePip {
    Done = "done",
    Running = "running",
    Next = "next",
}

/** The three timed stages' pips: those cleared, the one that runs, and
 *  those to come. Between two stages the next one waits; from the
 *  Warden's call all three are done. */
export function readStagePips({
    isWave,
    wave,
    isFinal,
}: {
    isWave: boolean;
    wave: number;
    isFinal: boolean;
}): StagePip[] {
    return Array.from({ length: timedWaves }, (_, index) => {
        const stage = index + 1;
        if (isFinal || stage < wave || (stage === wave && !isWave))
            return StagePip.Done;
        return stage === wave ? StagePip.Running : StagePip.Next;
    });
}
