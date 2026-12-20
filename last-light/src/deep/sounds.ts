import {
    playSound,
    preloadSound,
    type PlaySoundOptions,
} from "@spawnite/engine";
import { down, feed, manHurt, revive, upgrade } from "@spawnite/assets/sounds";

//  The knockout's and the homecoming's sounds: CC0 files of the library,
//  each with its source in its row in `packages/assets/catalog.json`. The
//  blow's is the woodsman's own grunt; the rest are Kenney's recordings,
//  pitched for the Deep. Each plays once through the engine's one-shot,
//  on the effects bus, which the knockout muffles.

/** A sound of the knockout and the homecoming. */
export enum DeepSound {
    /** A blow lands on the player. */
    Hurt = "hurt",
    /** The player goes down. */
    KnockedOut = "knocked-out",
    /** The player stands again, by a touch or at home. */
    Stood = "stood",
    /** A lantern takes embers, from where it stands. */
    Fed = "fed",
    /** A home's lantern rises a level, from where it stands. */
    Raised = "raised",
}

/** A sound's file, its pitch and its volume. */
interface DeepSoundRecipe {
    url: string;
    pitch: number;
    volume: number;
}

const recipes: Record<DeepSound, DeepSoundRecipe> = {
    //  Under the guns' hit and kill, which the player's ear follows first:
    //  provisional, for the Deep's play check.
    [DeepSound.Hurt]: { url: manHurt, pitch: 1, volume: 0.55 },
    [DeepSound.KnockedOut]: { url: down, pitch: 0.8, volume: 0.8 },
    [DeepSound.Stood]: { url: revive, pitch: 1, volume: 0.7 },
    [DeepSound.Fed]: { url: feed, pitch: 0.9, volume: 0.8 },
    //  A rising chime, low, long and full, so the light's growth is the
    //  light's sound.
    [DeepSound.Raised]: { url: upgrade, pitch: 0.5, volume: 0.9 },
};

/** How far each play's pitch strays from its recipe's, either way: 4%. */
const pitchSpread = 0.04;

/** Metres within which a placed sound plays whole, and at which it falls
 *  silent: a lantern heard across its yard. */
const placedReach = { minDistance: 3, maxDistance: 30 } as const;

//  Loaded under the loading screen, so the first knockout is not late.
//  The lantern's feed and rise play from the lantern, placed; the rest
//  play to the player alone.
const placedSounds: ReadonlySet<DeepSound> = new Set([
    DeepSound.Fed,
    DeepSound.Raised,
]);
for (const sound of Object.values(DeepSound))
    preloadSound(recipes[sound].url, { placed: placedSounds.has(sound) });

/** Plays `sound` once, a little higher or lower each time, from `position`
 *  where it is given and heard the same everywhere otherwise. Silent before
 *  the player's first input, as the browser holds audio until then. */
export function playDeepSound(
    sound: DeepSound,
    position?: PlaySoundOptions["position"],
) {
    const { url, pitch, volume } = recipes[sound];
    playSound(url, {
        pitch: [pitch * (1 - pitchSpread), pitch * (1 + pitchSpread)],
        volume,
        ...(position ? { position, ...placedReach } : {}),
    });
}
