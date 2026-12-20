import { playSound, preloadSound } from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";
import { ashenStrain } from "@spawnite/assets/sounds";

//  The runner's rising tone over its fuse: the common's strain, played in
//  overlapping steps each higher and louder than the last, so the swell
//  climbs about an octave to the burst.
//  ponytail: the engine's one-shot holds one pitch a play, so the rise is
//  a stair of plays rather than one sweep; a pitch ramp on `playSound`,
//  as Web Audio's playbackRate ramps, would make the rise one play.

/** One step of the tone: where in the fuse it starts, as a share of it,
 *  its pitch and its volume. Estimates for the play check. */
const steps = [
    { at: 0, pitch: 1, volume: 0.45 },
    { at: 0.2, pitch: 1.2, volume: 0.55 },
    { at: 0.4, pitch: 1.42, volume: 0.65 },
    { at: 0.6, pitch: 1.7, volume: 0.78 },
    { at: 0.8, pitch: 2.05, volume: 0.9 },
] as const;

/** Metres within which it sounds whole, and at which it falls silent: a
 *  wind-up's. */
const fullMetres = 3;
const reachMetres = 30;

preloadSound(ashenStrain, { placed: true });

/** The step of the tone in force `intoSeconds` into a fuse of
 *  `fuseSeconds`, from 0 at the plant; -1 before it and once the fuse ran,
 *  so a page that first sees the runner after its burst plays none. */
export function readToneStep(intoSeconds: number, fuseSeconds: number) {
    if (intoSeconds < 0 || intoSeconds >= fuseSeconds) return -1;
    let index = 0;
    while (
        index + 1 < steps.length &&
        steps[index + 1].at * fuseSeconds <= intoSeconds
    )
        index++;
    return index;
}

/** Plays step `index` of the tone from `runner`, stopping once it is gone,
 *  burst or killed. The herd plays each as the fuse, read on the room's
 *  clock, reaches it, so the tone keeps time with the burst, and a page
 *  that sees the plant late starts at the step in force. */
export function playSwellToneStep(runner: Entity, index: number) {
    const { pitch, volume } = steps[index];
    playSound(ashenStrain, {
        entity: runner,
        stopWithEntity: true,
        pitch,
        volume,
        minDistance: fullMetres,
        maxDistance: reachMetres,
    });
}
