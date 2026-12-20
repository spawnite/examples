import type { Entity, World } from "@spawnite/engine/core";

//  The lanterns whose night's result card this page still owes its player:
//  not judged yet, waiting behind another night, or on screen. The day's
//  track writes them each step, and a lantern's rise waits on its own. A
//  view reads it in a frame, so no render hangs on it.

const waiting = new WeakMap<object, Set<Entity>>();

/** Keeps `lanterns` as the ones in `world` whose result waits. */
export function keepWaitingResults(
    world: World,
    lanterns: readonly (Entity | null)[],
) {
    const kept = waiting.get(world) ?? new Set<Entity>();
    waiting.set(world, kept);
    kept.clear();
    for (const lantern of lanterns) if (lantern) kept.add(lantern);
}

/** Whether `lantern`'s night's result waits for this page's player. */
export const isResultWaiting = (world: World, lantern: Entity) =>
    waiting.get(world)?.has(lantern) ?? false;
