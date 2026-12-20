import {
    createQuery,
    ReadOnly,
    readEach,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { PineEventTrait } from "../pine/eventTrait";

const pineSieges = createQuery(ReadOnly(PineEventTrait));

/** Whether the Pine's fight holds the bells: from its first wave to the
 *  event's end, a home's ring starts no night and no place is offered. A
 *  page reads it from the Pine's siege it holds, to name the Pine on a
 *  wait's line. */
export function isPineHoldingBells(world: World) {
    let isHolding = false;
    readEach(world, pineSieges, ([pine]) => {
        if (pine.end === "" && pine.firstWaveAtSeconds >= 0) isHolding = true;
    });
    return isHolding;
}

//  The worlds whose bench rings its own homes inside the Pine's fight.
const benchRingsInPine = new WeakSet<World>();

/** Lets `world`'s bench ring its own homes inside the Pine's fight, as
 *  `BENCH_RING_IN_PINE` asks, so a row keeps homes rising beside the Pine.
 *  A player's order and the Play tools stay held. */
export function letBenchRingInPine(world: World) {
    benchRingsInPine.add(world);
}

/** Whether the Pine's fight holds the clock's bells and the bench's own
 *  rings: as it holds a player's, unless the bench lifted it. */
export function isBenchRingHeld(world: World) {
    return !benchRingsInPine.has(world) && isPineHoldingBells(world);
}

/** Whether `world`'s bench rings its own homes inside the Pine's fight. */
export function canBenchRingInPine(world: World) {
    return benchRingsInPine.has(world);
}

//  The night each lantern's bell was last stamped by its world's bench, so
//  the clock tells the bench's stamp from a Play tools' one in the fight.
const benchStamps = new WeakMap<World, Map<Entity, number>>();

/** Notes that `world`'s bench stamped `lantern`'s bell for `night`. */
export function markBenchStamp(world: World, lantern: Entity, night: number) {
    let stamps = benchStamps.get(world);
    if (!stamps) benchStamps.set(world, (stamps = new Map()));
    stamps.set(lantern, night);
}

/** Forgets any bench mark on `lantern`, as a new stamp replaces it. */
export function forgetBenchStamp(world: World, lantern: Entity) {
    benchStamps.get(world)?.delete(lantern);
}

/** Whether `lantern`'s stamp for `night` is the bench's own. */
export function isBenchStamp(world: World, lantern: Entity, night: number) {
    return benchStamps.get(world)?.get(lantern) === night;
}
