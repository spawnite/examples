import {
    findEntityWorld,
    TransformTrait,
    type AuthoritativeStep,
    type Entity as EntityHandle,
} from "@spawnite/engine/core";
import { InventoryTrait } from "@spawnite/engine/inventory";
import { isActPlayable } from "../characters";

//  The building plugin's verbs return the piece or a refusal from a
//  closed set, as Unreal's CommitAbility reports why an ability did not
//  commit, so a press and a scripted worker read one result. The kit's
//  own actions, a stage built, a swing and a planting, do the same.
/** Why one of the kit's actions, `advanceBuildStage`, `strikeGatherable`
 *  or `plantGatherable`, did nothing. Each leaves the target, the actor's
 *  bag and wallet, the world's random stream and its events as they
 *  were. */
export enum VillageRefusal {
    /** The target or the actor is destroyed, or was never spawned. */
    EntityUnavailable = "entity-unavailable",
    /** The target and the actor belong to different worlds, or neither to
     *  the step's. */
    DifferentWorld = "different-world",
    /** The actor cannot act: it is the target, it has no body or bag, or
     *  it is a controlled prop that cannot play the act. */
    InvalidActor = "invalid-actor",
    /** The target is not the kind the action works on. */
    InvalidTarget = "invalid-target",
    /** The actor's last swing still plays. */
    ActorBusy = "actor-busy",
    /** A strike on a source that is not whole. */
    NotWhole = "not-whole",
    /** A last strike whose most yield the actor's bag has no room for. */
    InventoryFull = "inventory-full",
    /** A strike on a source whose yield or drop names no registered item,
     *  or no whole, nonnegative amount or chance from 0 to 1. */
    InvalidYield = "invalid-yield",
    /** A strike whose hits are no whole number of at least one. */
    InvalidHits = "invalid-hits",
    /** A planting on a spot that is not a planted tree's. */
    NotPlantable = "not-plantable",
    /** A planting on a spot that is not empty. */
    SpotOccupied = "spot-occupied",
    /** A paid planting by an actor whose bag holds no seed. */
    SeedMissing = "seed-missing",
    /** A build on a site already built. */
    AlreadyBuilt = "already-built",
    /** A build whose expected stage is not the site's. */
    StaleStage = "stale-stage",
    /** A build on a site that already rose a stage this step. */
    SiteBusy = "site-busy",
    /** A build by an actor who lacks part of the stage's share. */
    InsufficientResources = "insufficient-resources",
    /** A build on a site whose cost or stages are no whole, finite,
     *  nonnegative amount. */
    InvalidCost = "invalid-cost",
}

/** One of the kit's actions refused, and why. */
export interface VillageRefusalResult {
    refusal: VillageRefusal;
}

/** Why `actor` cannot act on `target` in `step`'s world, or null where
 *  both stand in it, alive, and the actor has a body and a bag and can
 *  play the act, as `isActPlayable` reads it. Each action reads it before
 *  it reads a price, draws or writes anything. A game that keeps several
 *  maps in one world checks the map, the reach and whose work it is
 *  before it calls, as the kit knows none of them. */
export function findParticipantRefusal(
    step: AuthoritativeStep,
    target: EntityHandle,
    actor: EntityHandle,
): VillageRefusal | null {
    const targetWorld = findEntityWorld(target);
    const actorWorld = findEntityWorld(actor);
    if (!targetWorld || !actorWorld) return VillageRefusal.EntityUnavailable;
    if (targetWorld !== step.world || actorWorld !== step.world)
        return VillageRefusal.DifferentWorld;
    if (
        actor === target ||
        !actor.has(TransformTrait) ||
        !actor.has(InventoryTrait) ||
        !isActPlayable(actor)
    )
        return VillageRefusal.InvalidActor;
    return null;
}
