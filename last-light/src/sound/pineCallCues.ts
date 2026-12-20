import { playSound, preloadSound } from "@spawnite/engine";
import {
    deepEntry,
    nightfallToll,
    nightWarning,
} from "@spawnite/assets/sounds";
import { PineCallCue } from "../pine/calls";
import type { CuePoint } from "./wardCues";

//  The Pine's calls heard, from the library's CC0 files, each its catalog
//  row's licence. The siege's call is the nightfall's deep toll rung three
//  times from the Pine's post, a great bell rung to arms, heard across the
//  plaza and the fort. A stage's bell is the home night's bell struck
//  lower, a bigger bell, from the post. The Warden's drop to its knee is
//  the Deep's entry swell pitched down, a sub thump under a low beating
//  cluster, from where it kneels, as the fort's lights dip. Each level,
//  reach and spacing is an estimate, for the play check.

const recipes: Record<
    PineCallCue,
    {
        url: string;
        pitch: number;
        volume: number;
        reach: { minDistance: number; maxDistance: number };
        /** Times it is struck, `strikeSeconds` apart; once where left out. */
        strikes?: number;
        strikeSeconds?: number;
    }
> = {
    [PineCallCue.Ring]: {
        url: nightfallToll,
        pitch: 1,
        volume: 0.8,
        reach: { minDistance: 12, maxDistance: 140 },
        strikes: 3,
        strikeSeconds: 1.1,
    },
    [PineCallCue.Bell]: {
        url: nightWarning,
        pitch: 1.2,
        volume: 0.7,
        reach: { minDistance: 12, maxDistance: 140 },
    },
    [PineCallCue.Drop]: {
        url: deepEntry,
        pitch: 0.55,
        volume: 0.9,
        reach: { minDistance: 15, maxDistance: 120 },
    },
};

for (const { url } of Object.values(recipes))
    preloadSound(url, { placed: true });

/** Plays `cue` from `at`, the post for a bell and the Warden for its
 *  drop, struck as many times as its recipe says. */
export function playPineCallCue(cue: PineCallCue, at: CuePoint | undefined) {
    if (!at) return;
    const {
        url,
        pitch,
        volume,
        reach,
        strikes = 1,
        strikeSeconds = 0,
    } = recipes[cue];
    for (let strike = 0; strike < strikes; strike++)
        playSound(url, {
            pitch,
            volume,
            position: [at.x, at.y, at.z],
            ...reach,
            ...(strike > 0 && { delaySeconds: strike * strikeSeconds }),
        });
}
