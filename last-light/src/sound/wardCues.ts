import {
    AudioBusName,
    defineSoundConcurrency,
    playSound,
    preloadSound,
    SoundConcurrencyRule,
} from "@spawnite/engine";
import {
    bruteSlam,
    lanternGutter,
    nightfallToll,
    nightWarning,
    ashenRoar,
} from "@spawnite/assets/sounds";
import { WardCue } from "./wardNight";

//  The ward night's sounds, the library's nearest, each its catalog row's
//  licence (CC0), pitched and levelled per cue as `src/night/emberSounds.ts`
//  does. The bell and the low flame play from the lantern, a wave from
//  each lane's mouth in the dark, a blow from the rim where it lands, all
//  on the effects bus; the night's end is heard the same everywhere, on the
//  interface bus, beside its result card. Each cue joins a concurrency of
//  its own. No strike's loudest 400 ms as played is over the revolver's
//  whole shot, -23.6 LUFS, and the drain's loop sits 6 dB under it:
//  `ffmpeg`'s ebur128 read of each file at its pitch. Provisional,
//  for the play check.

/** A cue played from a place: the bell, a wave and the low flame. */
export type PlacedWardCue =
    WardCue.Bell | WardCue.Wave | WardCue.Side | WardCue.LowFlame;
/** A cue heard the same everywhere: the night's end. */
export type EndWardCue = WardCue.Held | WardCue.Lost;

/** A placed one-shot's file, its pitch and its volume, and the metres
 *  within which it plays whole and past which it is silent. */
interface PlacedRecipe {
    url: string;
    pitch: number;
    volume: number;
    reach: { minDistance: number; maxDistance: number };
}

/** A sting's file, its pitch and its volume, and the seconds after the
 *  first play a second strike comes, for one struck twice. */
interface EndRecipe {
    url: string;
    pitch: number;
    volume: number;
    againAfterSeconds?: number;
}

const placedRecipes: Record<PlacedWardCue, PlacedRecipe> = {
    //  The day track's distant toll, a fifth up and close: the lantern's
    //  own bell struck, heard across the yard and a little past the rim.
    [WardCue.Bell]: {
        url: nightWarning,
        pitch: 1.5,
        volume: 0.6,
        reach: { minDistance: 6, maxDistance: 70 },
    },
    //  An Ashen's roar, a little lower, from the side the wave comes from,
    //  in place of a horn.
    [WardCue.Wave]: {
        url: ashenRoar,
        pitch: 0.85,
        volume: 0.6,
        reach: { minDistance: 15, maxDistance: 90 },
    },
    //  The gutter at half its pitch, from the lantern: the big flame
    //  itself faltering.
    //  The wave's roar, quieter, from the side its stream moved to.
    [WardCue.Side]: {
        url: ashenRoar,
        pitch: 0.95,
        volume: 0.45,
        reach: { minDistance: 15, maxDistance: 90 },
    },
    [WardCue.LowFlame]: {
        url: lanternGutter,
        pitch: 0.55,
        volume: 0.81,
        reach: { minDistance: 6, maxDistance: 45 },
    },
};

const endRecipes: Record<EndWardCue, EndRecipe> = {
    //  The bell again, high and struck twice: the night came through.
    [WardCue.Held]: {
        url: nightWarning,
        pitch: 2,
        volume: 0.45,
        againAfterSeconds: 0.35,
    },
    //  The nightfall's toll, lower and longer: the flame went out.
    [WardCue.Lost]: { url: nightfallToll, pitch: 0.75, volume: 0.4 },
};

/** A heavy's blow on the ward: a heavy body's fall pitched down, a dull
 *  thump on the light, under the heavy's own grunt and smash. */
const blowRecipe = {
    url: bruteSlam,
    pitch: 0.75,
    volume: 0.41,
    reach: { minDistance: 4, maxDistance: 40 },
} as const;

/** How far each play's pitch strays from its recipe's, either way: 4%. A
 *  sting keeps its pitch, so it reads the same each night. */
const pitchSpread = 0.04;

/** The night's end: one sting at once, the newer cutting the older, and
 *  kept over the placed cues where the page's ceiling is full. */
const endings = defineSoundConcurrency({
    name: "ward end",
    maxCount: 2,
    resolutionRule: SoundConcurrencyRule.StopOldest,
    priority: 2,
});

/** Each placed cue's voices in flight at once: a bell and another
 *  lantern's, the four lanes' mouths, and a low flame and another's. */
const concurrencies: Record<
    PlacedWardCue,
    ReturnType<typeof defineSoundConcurrency>
> = {
    [WardCue.Bell]: defineSoundConcurrency({
        name: "ward bell",
        maxCount: 2,
    }),
    [WardCue.Wave]: defineSoundConcurrency({
        name: "ward wave",
        maxCount: 4,
    }),
    [WardCue.Side]: defineSoundConcurrency({
        name: "ward side",
        maxCount: 4,
    }),
    [WardCue.LowFlame]: defineSoundConcurrency({
        name: "ward low flame",
        maxCount: 2,
    }),
};

/** Heavies' blows on wards: three at once, the farthest cut first, and
 *  one each 0.12 s, so a crowd of heavies on one rim thumps as a few. */
const blows = defineSoundConcurrency({
    name: "ward blow",
    maxCount: 3,
    cooldownSeconds: 0.12,
});

for (const url of new Set([
    ...Object.values(placedRecipes).map(({ url }) => url),
    blowRecipe.url,
]))
    preloadSound(url, { placed: true });
//  The night's end plays to the player alone, unplaced.
for (const { url } of Object.values(endRecipes)) preloadSound(url);

/** A point in the world, in metres. */
export interface CuePoint {
    x: number;
    y: number;
    z: number;
}

/** Plays `cue` once from `at`, a little higher or lower each time. */
export function playPlacedCue(cue: PlacedWardCue, at: CuePoint) {
    const { url, pitch, volume, reach } = placedRecipes[cue];
    playSound(url, {
        pitch: [pitch * (1 - pitchSpread), pitch * (1 + pitchSpread)],
        volume,
        position: [at.x, at.y, at.z],
        ...reach,
        concurrency: concurrencies[cue],
    });
}

/** Plays the night's end `cue`, heard the same everywhere, at one pitch. */
export function playEndCue(cue: EndWardCue) {
    const { url, pitch, volume, againAfterSeconds } = endRecipes[cue];
    const options = {
        pitch,
        volume,
        bus: AudioBusName.Interface,
        concurrency: endings,
    };
    playSound(url, options);
    if (againAfterSeconds !== undefined)
        playSound(url, { ...options, delaySeconds: againAfterSeconds });
}

/** Plays a heavy's blow on the ward once, from `at` on the rim. */
export function playWardBlow(at: CuePoint) {
    const { url, pitch, volume, reach } = blowRecipe;
    playSound(url, {
        pitch: [pitch * (1 - pitchSpread), pitch * (1 + pitchSpread)],
        volume,
        position: [at.x, at.y, at.z],
        ...reach,
        concurrency: blows,
    });
}
