import {
    destroy,
    readEach,
    readUnixSeconds,
    type AuthoritativeStep,
    type Entity,
    type Query,
} from "@spawnite/engine/core";

//  What lies on the ground for a while, a chunk, a cargo bag or an ember
//  coal, goes once the Unix second it carries passes, so a room closed for
//  a while finds it gone on its first step, as the design computes fuel
//  and ruin from timestamps.

//  Scratch, written in place each call, so a step builds no closure.
const expired: Entity[] = [];
let now = 0;
let readGoneAt: (entity: Entity) => number = () => Infinity;

function collectExpired(_traits: unknown, entity: Entity) {
    if (readGoneAt(entity) <= now) expired.push(entity);
}

/** Destroys each entity of `query` whose Unix second to go at, as
 *  `readEntityGoneAt` reads it, has come. Pass a reader kept at module
 *  scope, so a step builds none. */
export function destroyExpired(
    step: AuthoritativeStep,
    query: Query,
    readEntityGoneAt: (entity: Entity) => number,
) {
    now = readUnixSeconds(step);
    readGoneAt = readEntityGoneAt;
    expired.length = 0;
    readEach(step.world, query, collectExpired);
    for (const entity of expired) destroy(step, entity);
}
