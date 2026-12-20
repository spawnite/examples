//  The reads a footstep's sound takes: which file of a set plays, how loud
//  a step at a speed is, and, for the herd, whose bodies the engine bakes
//  and poses no skeleton for, the landings of a stride a frame crossed.

/** Metres past which a step is silent: a player hears a woodsman walk up
 *  from about a lantern's light away, as far as another player's gun
 *  mechanism carries (`weapons/sounds.ts`, `heardMechanismMetres`), so
 *  it is also how far a body out of view keeps its clips' clocks
 *  (`game.ts`, `unposedClipDistance`). An estimate to tune by ear. */
export const heardStepMetres = 25;

/** Metres a second under which a step makes no sound, so a turn on the
 *  spot or a shuffle stays quiet, as the flecks keep. */
export const quietStepSpeed = 0.6;

/** A step's volume at a walk's and at a run's speed, metres a second, and
 *  in a straight line between: a run lands harder. An estimate to tune by
 *  ear. */
const walkStep = { speed: 1.5, volume: 0.45 };
const runStep = { speed: 5, volume: 0.8 };

/** Which of `count` files plays next, never `last`, the one before, so a
 *  walk never repeats one sample twice running; any of them where `last`
 *  is -1. `random` draws from 0 up to 1. */
export function pickVariant(
    last: number,
    count: number,
    random: () => number = Math.random,
): number {
    if (count <= 1) return 0;
    if (last < 0 || last >= count) return Math.floor(random() * count);
    const pick = Math.floor(random() * (count - 1));
    return pick >= last ? pick + 1 : pick;
}

/** A step's volume at `speed`, metres a second: none under
 *  `quietStepSpeed`, rising from a walk's to a run's and holding past it. */
export function readStepVolume(speed: number): number {
    if (!(speed >= quietStepSpeed)) return 0;
    const share = Math.min(
        1,
        Math.max(
            0,
            (speed - walkStep.speed) / (runStep.speed - walkStep.speed),
        ),
    );
    return walkStep.volume + share * (runStep.volume - walkStep.volume);
}

/** How many of a looped clip's `landings`, each a share of its
 *  `cycleSeconds` from its start, a frame crossed from `fromSeconds` to
 *  `toSeconds`, each the clip's time, every whole cycle between counted.
 *  A time under the one before is the loop starting over, a landing the
 *  frame lands on counts, and a `fromSeconds` under 0 is before the
 *  clip's start, so a landing at its start counts. */
export function countBeats(
    fromSeconds: number,
    toSeconds: number,
    cycleSeconds: number,
    landings: readonly number[],
): number {
    if (toSeconds === fromSeconds) return 0;
    //  In cycles, so a landing `at` falls at each whole number plus `at`.
    let from = fromSeconds / cycleSeconds;
    let to = toSeconds / cycleSeconds;
    if (to < from) {
        from %= 1;
        to = (to % 1) + 1;
    }
    //  The cycle of the last time `at` was reached by `time`, -1 before
    //  the clip's start. A billionth of a cycle over, so a landing a time
    //  stands on exactly reads as reached where the division rounds it a
    //  hair short.
    const reached = (time: number, at: number) =>
        time < 0 ? -1 : Math.floor(time - at + 1e-9);
    let count = 0;
    for (const at of landings) count += reached(to, at) - reached(from, at);
    return count;
}

/** The `most` of `items` nearest by `distanceOf`, within `reach` metres,
 *  nearest first. */
export function pickNearest<T>(
    items: Iterable<T>,
    distanceOf: (item: T) => number,
    most: number,
    reach: number,
): T[] {
    const near: { item: T; distance: number }[] = [];
    for (const item of items) {
        const distance = distanceOf(item);
        if (distance <= reach) near.push({ item, distance });
    }
    near.sort((a, b) => a.distance - b.distance);
    return near.slice(0, most).map(({ item }) => item);
}
