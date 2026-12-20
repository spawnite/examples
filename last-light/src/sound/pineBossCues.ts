import {
    AudioBusName,
    defineSoundConcurrency,
    playSound,
    preloadSound,
} from "@spawnite/engine";
import {
    bruteHurt,
    bruteRoar,
    bruteRumble,
    bruteSlam,
    nightfallToll,
} from "@spawnite/assets/sounds";
import { BossCue } from "./pineBoss";
import { playEndCue, type CuePoint } from "./wardCues";
import { WardCue } from "./wardNight";

//  The Pine's boss's sounds, the library's nearest, each its catalog row's
//  licence (CC0), pitched down for the guardian's size as its voice is.
//  A low toll heard the same across the fight as the event calls it. From
//  where it stands, on the effects bus: a roar where a page first sees it,
//  a rumble under its wind-up's growl that carries to 45 m, a ground hit
//  on release and a hurt cry as it kneels. Its rise roars in its own
//  voice. The Pine held after it
//  strikes the ward night's held sting. Each level and reach is an
//  estimate, for the play check.

/** A placed cue's file, pitch, volume and the metres within which it
 *  plays whole and past which it is silent. */
interface PlacedRecipe {
    url: string;
    pitch: number;
    volume: number;
    reach: { minDistance: number; maxDistance: number };
}

const placedRecipes: Record<
    Exclude<BossCue, BossCue.Held | BossCue.Call>,
    PlacedRecipe
> = {
    [BossCue.Arrival]: {
        url: bruteRoar,
        pitch: 0.7,
        volume: 0.8,
        reach: { minDistance: 20, maxDistance: 150 },
    },
    [BossCue.Tell]: {
        url: bruteRumble,
        pitch: 0.8,
        volume: 0.75,
        reach: { minDistance: 8, maxDistance: 45 },
    },
    [BossCue.Slam]: {
        url: bruteSlam,
        pitch: 0.8,
        volume: 0.42,
        reach: { minDistance: 8, maxDistance: 55 },
    },
    [BossCue.Kneel]: {
        url: bruteHurt,
        pitch: 0.7,
        volume: 0.85,
        reach: { minDistance: 10, maxDistance: 80 },
    },
};

/** The toll as the event calls the boss, heard the same everywhere. */
const arrivalToll = { url: nightfallToll, pitch: 0.6, volume: 0.35 } as const;

/** One of each of the boss's cues at once, the newer cutting the older. */
const bossVoices = defineSoundConcurrency({ name: "pine boss", maxCount: 2 });

for (const url of new Set(Object.values(placedRecipes).map(({ url }) => url)))
    preloadSound(url, { placed: true });
//  The arrival's toll plays to the player alone, unplaced.
preloadSound(arrivalToll.url);

/** Plays `cue` of the boss standing at `at`. */
export function playBossCue(cue: BossCue, at: CuePoint | undefined) {
    if (cue === BossCue.Held) {
        playEndCue(WardCue.Held);
        return;
    }
    if (cue === BossCue.Call) {
        playSound(arrivalToll.url, {
            pitch: arrivalToll.pitch,
            volume: arrivalToll.volume,
            bus: AudioBusName.Interface,
        });
        return;
    }
    if (!at) return;
    const { url, pitch, volume, reach } = placedRecipes[cue];
    playSound(url, {
        pitch,
        volume,
        position: [at.x, at.y, at.z],
        ...reach,
        concurrency: bossVoices,
    });
}
