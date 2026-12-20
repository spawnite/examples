import { flameCatchFromSeconds } from "./plantBeat";

//  The planting's clearing as one clock, on every page that sees a lantern
//  planted: its iron strikes the earth as its post rises, and as its flame
//  catches (`plantBeat.ts`) a ring of embers runs out from its foot to the
//  land's edge, and each sapling and young tree on the land burns away as
//  the ring reaches it. The night's arrival spreads its ground and burns a
//  home away out from the lantern the same way. Only the page's picture
//  moves: the room clears the land at the press. Provisional values, for
//  the play check.

/** The sweep's timing and look: seconds from the planting to the ring's
 *  start, as the flame catches; seconds it takes to reach the land's edge;
 *  seconds it fades over once there; and metres of glow it trails inward. */
export const plantSweep = {
    delaySeconds: flameCatchFromSeconds,
    seconds: 1.6,
    fadeSeconds: 0.45,
    trailMetres: 2.2,
} as const;

/** Seconds from the planting to the ring's last glow: the planting's
 *  beat ends then. */
export const sweepEndSeconds =
    plantSweep.delaySeconds + plantSweep.seconds + plantSweep.fadeSeconds;

/** Seconds a sapling takes to burn down into the ground once the ring
 *  reaches it. */
export const burnSeconds = 0.42;

/** The ring's share of its run at `seconds` since the planting, 0 to 1. */
const readRun = (seconds: number) =>
    Math.min(
        Math.max((seconds - plantSweep.delaySeconds) / plantSweep.seconds, 0),
        1,
    );

/** Metres the ring stands from the lantern's foot `seconds` after the
 *  planting, on a land of `radius` metres: fast from the foot, easing into
 *  the edge, as a fire's front slows as it spreads. */
export function readSweepRadius(seconds: number, radius: number) {
    const run = readRun(seconds);
    const left = 1 - run;
    return radius * (1 - left * left);
}

/** Seconds after the planting the ring reaches `distance` metres from the
 *  foot on a land of `radius` metres; its end for a distance past the edge. */
export function readSweepArrival(distance: number, radius: number) {
    const share = Math.min(Math.max(distance / radius, 0), 1);
    return (
        plantSweep.delaySeconds +
        plantSweep.seconds * (1 - Math.sqrt(1 - share))
    );
}

/** The ring's glow `seconds` after the planting, 0 to 1: up over its
 *  first 0.2 s, whole as it runs, fading once it reaches the edge. */
export function readSweepGlow(seconds: number) {
    const from = seconds - plantSweep.delaySeconds;
    if (from <= 0) return 0;
    const rise = Math.min(from / 0.2, 1);
    const past = from - plantSweep.seconds;
    const fade = past <= 0 ? 1 : Math.max(1 - past / plantSweep.fadeSeconds, 0);
    return rise * fade;
}

/** One planting as a page plays it: its lantern's foot, the seconds since
 *  the page took it, counted on the page's frames, and whether it is over.
 *  The ring, its embers and each sapling's burn all read this one clock,
 *  so a sapling burns as the ring reaches it. */
export interface PlantingBeat {
    x: number;
    z: number;
    seconds: number;
    isOver: boolean;
}

/** Seconds a new clearing waits for its planting's beat before it draws
 *  the land cleared with no burn: the lantern's view takes the planting a
 *  frame or two after the clearing's view sees the land. A clearing no
 *  planting plays, as after a resync, is cleared once this has passed. */
export const beatGraceSeconds = 0.6;

/** Metres from a clearing's middle a beat's lantern may stand and be its
 *  planting: the clearing stands on the lantern's foot. */
const beatReach = 0.5;

const beats = new WeakMap<object, PlantingBeat[]>();

/** Starts the beat of a planting `world`'s page plays at `x`, `z`. */
export function startPlantingBeat(world: object, x: number, z: number) {
    let playing = beats.get(world);
    if (!playing) beats.set(world, (playing = []));
    const beat: PlantingBeat = { x, z, seconds: 0, isOver: false };
    playing.push(beat);
    return beat;
}

/** Ends `beat` on `world`'s page, as its ring fades or its view goes. */
export function endPlantingBeat(world: object, beat: PlantingBeat) {
    beat.isOver = true;
    const playing = beats.get(world);
    const index = playing?.indexOf(beat) ?? -1;
    if (playing && index >= 0) playing.splice(index, 1);
}

/** The beat of the planting `world`'s page plays at `x`, `z`, if any. */
export function findPlantingBeat(world: object, x: number, z: number) {
    return beats.get(world)?.find((beat) => {
        const dx = beat.x - x;
        const dz = beat.z - z;
        return dx * dx + dz * dz <= beatReach * beatReach;
    });
}
