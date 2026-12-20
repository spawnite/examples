import type { Entity, World } from "@spawnite/engine/core";

//  Which homes a member returned to still wait to stand, by lantern, as
//  the wake last found them: the valley's room reads it, so no home places
//  past its floor while one waits, and so does the bell, so a home meets
//  no night half built. A piece the building kit refuses, such as one a
//  body stands in, and past the home's floor a piece that waits for the
//  valley's room, leave its home waiting on nothing here.

const waking = new WeakMap<World, ReadonlySet<Entity>>();

/** Holds a newly activated home until the wake judges it on its next turn. */
export function markWakingHome(world: World, lantern: Entity) {
    const before = waking.get(world);
    if (before?.has(lantern)) return;
    const next = new Set(before);
    next.add(lantern);
    waking.set(world, next);
}

/** Records the lanterns whose homes still wait to stand on `world`. */
export function setWakingHomes(world: World, lanterns: ReadonlySet<Entity>) {
    const before = waking.get(world);
    let isSame = (before?.size ?? 0) === lanterns.size;
    if (isSame)
        for (const lantern of lanterns)
            if (!before?.has(lantern)) {
                isSame = false;
                break;
            }
    if (isSame) return false;
    if (lanterns.size === 0) waking.delete(world);
    else waking.set(world, new Set(lanterns));
    return true;
}

/** Whether a returning home on `world` still waits to stand. */
export function isHomeReturning(world: World): boolean {
    return (waking.get(world)?.size ?? 0) > 0;
}

/** Whether `lantern`'s home still waits to stand. */
export function isHomeWaking(world: World, lantern: Entity): boolean {
    return waking.get(world)?.has(lantern) ?? false;
}
