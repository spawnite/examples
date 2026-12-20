import { playSound, preloadSound } from "@spawnite/engine";
import { emberTake, feed, fruitPlop, steam } from "@spawnite/assets/sounds";

//  The ember drop's four sounds (C-03), the library's nearest, each its
//  catalog row's licence: a soft plop where one lands, the coal's
//  `ember-take` scoop as one is picked up, the fire's feed as a pocket
//  banks at the lantern, and a short hiss as one goes out. Each plays once
//  through the engine's one-shot on the effects bus, which carries the
//  player's volume. Provisional, for Saturday's play check.

/** A sound of the ember drop. */
export enum EmberSound {
    Land = "land",
    Take = "take",
    Bank = "bank",
    Out = "out",
}

/** A sound's file, its pitch and its volume. */
interface EmberSoundRecipe {
    url: string;
    pitch: number;
    volume: number;
}

const recipes: Record<EmberSound, EmberSoundRecipe> = {
    //  Pitched down, so the island's fruit lands as a coal in the grass.
    [EmberSound.Land]: { url: fruitPlop, pitch: 0.7, volume: 0.5 },
    [EmberSound.Take]: { url: emberTake, pitch: 1.1, volume: 0.7 },
    [EmberSound.Bank]: { url: feed, pitch: 1, volume: 0.8 },
    [EmberSound.Out]: { url: steam, pitch: 1.4, volume: 0.25 },
};

/** How far each play's pitch strays from its recipe's, either way: 4%. */
const pitchSpread = 0.04;
/** Metres within which a sound plays at full volume, and past which it is
 *  silent: estimates, the drop heard across the rim's band. */
const nearMetres = 4;
const heardWithin = 45;

for (const url of new Set(Object.values(recipes).map(({ url }) => url)))
    preloadSound(url, { placed: true });

/** Plays `sound` once from `at`, a little higher or lower each time. */
export function playEmberSound(
    sound: EmberSound,
    at: { x: number; y: number; z: number },
) {
    const { url, pitch, volume } = recipes[sound];
    playSound(url, {
        pitch: [pitch * (1 - pitchSpread), pitch * (1 + pitchSpread)],
        volume,
        position: at,
        minDistance: nearMetres,
        maxDistance: heardWithin,
    });
}
