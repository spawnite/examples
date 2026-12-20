import {
    defineSoundConcurrency,
    preloadSound,
    SoundConcurrencyRule,
} from "@spawnite/engine";

//  The hammer's sounds: the one file that picks which recording plays.
//  Each of the three takes of each, A to C, is in public/assets/sounds and
//  its catalog row, so a swap is this file alone.

/** A piece seating as it is placed: a low log thunk. */
export const placeSound = "/assets/sounds/home-place-a.mp3";

/** A piece coming away as it is taken down: a hollow clack and loose
 *  boards. */
export const takeDownSound = "/assets/sounds/home-take-down-a.mp3";

/** Metres the sounds carry: whole within 3 m, gone past 30, as a nearby
 *  player hears a neighbour build. */
export const homeSoundReach = { minDistance: 3, maxDistance: 30 };

/** At most three at once, so a home that stands or falls in one step
 *  sounds as a few knocks, not dozens. */
export const homeSoundLimit = defineSoundConcurrency({
    name: "home-hammer",
    sounds: [placeSound, takeDownSound],
    maxCount: 3,
    resolutionRule: SoundConcurrencyRule.PreventNew,
});

preloadSound([placeSound, takeDownSound], { placed: true });
