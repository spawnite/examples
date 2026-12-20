import {
    readPlayerId,
    TransformTrait,
    type HitContext,
    type HitRule,
} from "@spawnite/engine/core";
import { AbilityProjectileTrait } from "@spawnite/engine/abilities";
import { isInClaimLightAt } from "../pvp/light";
import { homeThrowerBrand, isThrowerBrand, pineThrowerBrand } from "./claw";
import { isHomeLead, isSealedOn, SiegeShadeTrait, SiegeTrait } from "./siege";
import { isPineSiege } from "../pine/eventTrait";
import { findRunningPine } from "../pine/fight";
import { isInPineFight } from "../pine/reach";

//  The ward's rule on a ward night's creatures: a blow lands only on a
//  player of the creature's own night's roster whose feet stand outside
//  every lit ward, so a wind-up on a player who steps into the light lands
//  nothing (Q2, M-4). The Pine's blows use its fight's edge and keep the
//  ward. The rule answers on a page as it does in the room.

/** Why the ward refuses a ward night's creature's hit on a player. */
export enum WardRefusal {
    /** The player's feet stand inside a lit ward. */
    InWard = "in-ward",
    /** The player is not on the roster of the night the creature came for:
     *  for the Pine, the player is out of its fight. */
    OffNight = "off-night",
}

/** Why a ward night's creature's hit on a player does not land; null for
 *  every other hit. A brand whose thrower is gone names its own
 *  projectile as the hit's instigator. The Pine's brand keeps its own
 *  name, so it still reads the fight when the caster is gone, and a home
 *  night's brand lands on nobody then. */
function findWardRefusal({
    world,
    target,
    targetPlayer,
    instigator,
}: HitContext): WardRefusal | null {
    const creature = instigator?.entity.get(SiegeShadeTrait);
    if (!targetPlayer) return null;
    if (!creature) {
        const ability = instigator?.entity.get(AbilityProjectileTrait)?.ability;
        if (!isThrowerBrand(ability)) return null;
        if (ability === pineThrowerBrand.name) {
            const pine = findRunningPine(world);
            return pine && isInPineFight(pine, target)
                ? null
                : WardRefusal.OffNight;
        }
        //  A home brand whose thrower is gone lands on nobody: it no
        //  longer says which night threw it, and the arenas round a
        //  player can belong to another night.
        //  ponytail: a projectile keeps no origin once its caster goes.
        //  the origin could read its own night's rules if it persisted.
        if (ability === homeThrowerBrand.name) return WardRefusal.OffNight;
        return isInLight(world, target) ? WardRefusal.InWard : null;
    }
    const encounter = creature.siege;
    if (!encounter?.has(SiegeTrait)) return null;
    const sealedRoster = creature.sealedRoster;
    if (sealedRoster && !isSealedOn(sealedRoster, readPlayerId(targetPlayer)))
        return WardRefusal.OffNight;
    if (isPineSiege(encounter))
        return isInPineFight(encounter, target) ? null : WardRefusal.OffNight;
    //  A home night's creatures strike in the light from its first wave.
    if (!isHomeLead(encounter)) return null;
    return isInLight(world, target) ? WardRefusal.InWard : null;
}

/** Whether `target`'s feet stand in a claim's light. */
function isInLight(world: HitContext["world"], target: HitContext["target"]) {
    const feet = target.get(TransformTrait)?.position;
    return !!feet && isInClaimLightAt(world, feet.x, feet.z);
}

/** The ward's hit rule, on a creature's blow and a thrower's brand alike:
 *  a player's shot has no creature behind it, so it meets no refusal. */
export const wardHitRule: HitRule = {
    refusals: [WardRefusal.InWard, WardRefusal.OffNight],
    findRefusal: findWardRefusal,
};
