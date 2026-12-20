import {
    readGameSeconds,
    readGameSecondsAfter,
    type Entity,
    type HitContext,
    type HitRule,
    type TickSource,
    type World,
} from "@spawnite/engine/core";

//  A solo defender's get-up grace: from the night's one get-up until
//  `soloGetUp.graceAfterClipSeconds` past its clip, no hit lands on the
//  defender's health, unless a round leaves their gun first. The room's
//  own, kept by world beside the downs' wait, which a checkpoint does not
//  carry either.

/** Why the grace refuses a hit on a player. */
export enum GraceRefusal {
    /** The player stood from a solo get-up within its grace and has not
     *  fired since. */
    GetUpGrace = "get-up-grace",
}

/** The game seconds each graced character's grace ends at, by world. */
const graceEnds = new WeakMap<World, Map<Entity, number>>();

/** Starts `character`'s get-up grace on `source`'s tick, for `seconds`. */
export function startGetUpGrace(
    source: TickSource,
    character: Entity,
    seconds: number,
) {
    const world = "tick" in source ? source.world : source;
    let ends = graceEnds.get(world);
    if (!ends) {
        ends = new Map();
        graceEnds.set(world, ends);
    }
    ends.set(character, readGameSecondsAfter(source, seconds));
}

/** Ends `character`'s get-up grace, as a round leaves its gun. */
export function endGetUpGrace(world: World, character: Entity) {
    graceEnds.get(world)?.delete(character);
}

/** Whether `character` stands in its get-up grace on `world`'s tick. */
export function isInGetUpGrace(world: World, character: Entity) {
    const end = graceEnds.get(world)?.get(character);
    return end !== undefined && readGameSeconds(world) < end;
}

/** Forgets every grace on `world` that has run out or whose character is
 *  gone, once a step. */
export function sweepGetUpGraces(world: World) {
    const ends = graceEnds.get(world);
    if (!ends) return;
    const now = readGameSeconds(world);
    for (const [character, end] of ends)
        if (!character.isAlive() || now >= end) ends.delete(character);
}

/** The grace's refusal of a hit that lands on a graced player. A pick, a
 *  chase's or an aim's, asks with no damage and meets none, so the
 *  creatures keep the defender as their target. */
function findGraceRefusal({
    world,
    target,
    targetPlayer,
    damage,
}: HitContext): GraceRefusal | null {
    if (!targetPlayer || !damage) return null;
    return isInGetUpGrace(world, target) ? GraceRefusal.GetUpGrace : null;
}

/** The grace's hit rule, on every hit on a graced player's character. */
export const graceHitRule: HitRule = {
    refusals: [GraceRefusal.GetUpGrace],
    findRefusal: findGraceRefusal,
};
