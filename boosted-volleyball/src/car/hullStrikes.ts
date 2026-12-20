import type { Entity, World } from "@spawnite/engine/core";

//  The hull's hard strikes the page's own prediction of its car meets, for
//  the pad's rumble alone. They stay on the page, off the car's record, so
//  a strike the page and the room judge either side of the line never
//  rewinds the car for a cue no step reads.

/** The latest hull strike hard enough to rumble: its closing speed, m/s,
 *  and its tick's game seconds, -1 before any. */
export interface HullStrike {
    speed: number;
    atSeconds: number;
}

/** The closing speed a hull strike must reach to be kept, m/s: the pad's
 *  rumble line, so a softer contact a tick later never hides a hard strike
 *  a page has not drawn yet. */
export const hardStrikeSpeed = 7;

/** A record with no strike yet. */
export function createHullStrike(): HullStrike {
    return { speed: 0, atSeconds: -1 };
}

/** Keeps the tick's hardest strike, `speed`, on `strike` where it is hard
 *  enough to rumble. */
export function noteHullStrike(
    strike: HullStrike,
    speed: number,
    atSeconds: number,
) {
    if (speed < hardStrikeSpeed) return;
    strike.speed = speed;
    strike.atSeconds = atSeconds;
}

const pageStrikes = new WeakMap<World, Map<Entity, HullStrike>>();

/** Notes a tick's hardest strike of `car` on the page's own record. */
export function notePageHullStrike(
    world: World,
    car: Entity,
    speed: number,
    atSeconds: number,
) {
    if (speed < hardStrikeSpeed) return;
    let strikes = pageStrikes.get(world);
    if (!strikes) pageStrikes.set(world, (strikes = new Map()));
    let strike = strikes.get(car);
    if (!strike) strikes.set(car, (strike = createHullStrike()));
    noteHullStrike(strike, speed, atSeconds);
}

/** The page's latest hard strike of `car`, or null before any. */
export function readPageHullStrike(
    world: World,
    car: Entity,
): Readonly<HullStrike> | null {
    return pageStrikes.get(world)?.get(car) ?? null;
}
