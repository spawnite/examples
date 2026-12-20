import { AudioBusName, playSound, preloadSound } from "@spawnite/engine";
import { nightfallToll, nightWarning } from "@spawnite/assets/sounds";

//  The day track's sounds: a distant bell's toll at each warning before
//  the night, and a lower toll as it falls, as Don't Starve and Valheim
//  mark the dusk with a cue of their own (from memory). Heard once each,
//  never looped, so the track settles after it.

preloadSound([nightWarning, nightfallToll]);

/** Plays the warning's toll `secondsLeft` before the night, or the
 *  nightfall's at 0: the day track's `onWarning`. */
export function playNightWarning(secondsLeft: number) {
    playSound(secondsLeft === 0 ? nightfallToll : nightWarning, {
        volume: secondsLeft === 0 ? 0.8 : 0.6,
        bus: AudioBusName.Interface,
    });
}
