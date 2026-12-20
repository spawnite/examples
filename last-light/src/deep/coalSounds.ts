import { playSound, preloadSound } from "@spawnite/engine";
import { emberTake } from "@spawnite/assets/sounds";

//  The ember coal's sounds: the library's CC0 `ember-take`, a crackle and
//  a warm scoop, its source in its catalog row. Each plays once through
//  the engine's one-shot, from the coal, on the effects bus, which carries
//  the player's volume.

/** A sound of the ember coal. */
export enum CoalSound {
    /** The coal taken into the bag. */
    Take = "take",
}

/** A sound's file, its pitch and its volume. */
interface CoalSoundRecipe {
    url: string;
    pitch: number;
    volume: number;
}

const recipes: Record<CoalSound, CoalSoundRecipe> = {
    //  Provisional, for the Deep's play check.
    [CoalSound.Take]: { url: emberTake, pitch: 1, volume: 0.7 },
};

/** How far each play's pitch strays from its recipe's, either way: 4%. */
const pitchSpread = 0.04;
/** Metres within which a coal's sound plays at full volume, and past
 *  which it is silent: an estimate. */
const nearMetres = 3;
const heardWithin = 45;

for (const url of new Set(Object.values(recipes).map(({ url }) => url)))
    preloadSound(url, { placed: true });

/** Plays `sound` once from `at`, a little higher or lower each time. */
export function playCoalSound(
    sound: CoalSound,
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
