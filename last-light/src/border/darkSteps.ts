import { measureLength } from "@spawnite/engine/core";
import { borderStopInset, borderWidth, type Valley } from "../lantern/valley";

//  Where the border's dark closes, by distance alone: steps a metre apart,
//  each holding the same share more than the last, so no step needs a fade
//  in time.

/** Steps the dark closes in. */
export const borderSteps = 25;

/** Metres before the stop the dark is whole. */
const wholeBeforeStop = 8;

const readFullSmokeRadius = (radius: number) =>
    radius - borderStopInset - wholeBeforeStop;

/** Whether the point is on the keeper's side of the fully opaque smoke. */
export function isBeforeFullSmoke(
    { radius, pine }: Valley,
    x: number,
    z: number,
) {
    return (
        radius === undefined ||
        measureLength(x - pine.x, z - pine.z) < readFullSmokeRadius(radius)
    );
}

/** Metres from the Pine where each step starts on `valley`'s circle, empty
 *  on a square map: from the border's start to where the dark is whole. */
export function listBorderStepStarts({ radius }: Valley): number[] {
    if (radius === undefined) return [];
    const first = radius - borderWidth;
    const depth = readFullSmokeRadius(radius) - first;
    return Array.from(
        { length: borderSteps },
        (_, step) => first + (step * depth) / (borderSteps - 1),
    );
}

/** The step a place `out` metres from the Pine stands in, -1 before the
 *  first. */
export function readBorderStep(starts: readonly number[], out: number) {
    let step = -1;
    while (step + 1 < starts.length && out >= starts[step + 1]) step++;
    return step;
}

/** The share of the dark step `step` holds: none before the first, whole in
 *  the last. */
export const readStepShare = (step: number) => (step + 1) / borderSteps;

/** The step the dark's volumes hold, which the smoke over the sky reads, so
 *  the two are one step however a place rounds. */
export interface HeldStep {
    /** Whether `place` stands in step `step`, for that step's volume. */
    contains: (step: number, place: { x: number; z: number }) => boolean;
    /** The share of the dark drawn: of the step the volumes last found, or
     *  of `eye`'s before they have looked. */
    readShare: (eye: { x: number; z: number }) => number;
}

/** A held step of `starts` round `middle`. */
export function createHeldStep(
    starts: readonly number[],
    middle: { x: number; z: number },
): HeldStep {
    let held: number | null = null;
    const readStep = ({ x, z }: { x: number; z: number }) =>
        readBorderStep(starts, measureLength(x - middle.x, z - middle.z));
    return {
        contains: (step, place) => (held = readStep(place)) === step,
        readShare: (eye) => readStepShare(held ?? readStep(eye)),
    };
}
