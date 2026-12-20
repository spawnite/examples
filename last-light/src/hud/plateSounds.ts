import { preloadSound } from "@spawnite/engine";
import { emberTake } from "@spawnite/assets/sounds";
import { BeatKind, type PlateBeat } from "./plateBeats";

//  What the result plate sounds as each beat lands: a dry knock for a
//  row, a little higher each row as a count climbs, a lower one for a
//  total, the embers taken with a heavier knock for the pay, one bell for
//  the level, softer for a level held again, and a glass tink for each
//  thing it opened. A lost night's rows and totals knock quietly and
//  nothing else sounds. The files are built by
//  scripts/sounds/reward_sounds.py.

export const resultRowSound = "/assets/sounds/result-row.mp3";
export const resultLevelSound = "/assets/sounds/result-level.mp3";
export const resultUnlockSound = "/assets/sounds/result-unlock.mp3";

preloadSound([resultRowSound, resultLevelSound, resultUnlockSound, emberTake]);

/** One sound a beat plays. */
export interface BeatSound {
    url: string;
    pitch: number;
    volume: number;
}

/** The rows' knock climbs this much a row, for the first eight rows. */
const rowClimb = 0.03;
const rowClimbRows = 7;

/** The sounds `beat` plays as it lands on a plate of a night held or not,
 *  and on a held one, whether it raised the level. */
export function readBeatSounds(
    beat: PlateBeat,
    { isHeld, isRaised }: { isHeld: boolean; isRaised: boolean },
): BeatSound[] {
    const climb = Math.min(beat.index, rowClimbRows) * rowClimb;
    if (!isHeld)
        return beat.kind === BeatKind.Row || beat.kind === BeatKind.Total
            ? [{ url: resultRowSound, pitch: 0.85, volume: 0.35 }]
            : [];
    switch (beat.kind) {
        case BeatKind.Row:
            return [{ url: resultRowSound, pitch: 1 + climb, volume: 0.7 }];
        case BeatKind.Total:
            return [
                {
                    url: resultRowSound,
                    pitch: 0.82 + beat.index * 0.02,
                    volume: 0.6,
                },
            ];
        case BeatKind.Pay:
            return [
                { url: emberTake, pitch: 1, volume: 0.8 },
                { url: resultRowSound, pitch: 0.7, volume: 0.7 },
            ];
        case BeatKind.Level:
            return [
                {
                    url: resultLevelSound,
                    pitch: 1,
                    volume: isRaised ? 0.9 : 0.55,
                },
            ];
        case BeatKind.Unlock:
            return [
                {
                    url: resultUnlockSound,
                    pitch: 1 + beat.index * 0.06,
                    volume: 0.7,
                },
            ];
        case BeatKind.Action:
            return [];
    }
}
