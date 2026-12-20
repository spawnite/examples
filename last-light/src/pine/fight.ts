import {
    addTrait,
    createQuery,
    defineTrait,
    DownedTrait,
    findCharacter,
    findEntity,
    HealthTrait,
    readGameSeconds,
    readPlayers,
    Reach,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { isRunning, SiegeTrait } from "../night/siege";
import { PineEventTrait } from "./eventTrait";
import { isInPineFight } from "./reach";

const pineSieges = createQuery(PineEventTrait, SiegeTrait, TransformTrait);

/** On a character that fell in the Pine's fight, from the fall until it
 *  stands again: its stand is the Pine's whatever the event does since.
 *  The room's alone; a page reads the stand from the respawn point. */
export const PineFallTrait = defineTrait(
    "pineFall",
    {},
    { reach: Reach.Authority },
);

/** The running Pine event, if any. */
export function findRunningPine(world: World): Entity | undefined {
    return findEntity(world, pineSieges, isRunning);
}

/** Whether the event's fight lasted through this step. */
function endedThisStep(world: World, siege: Entity) {
    const event = siege.get(PineEventTrait);
    return (
        (event?.firstWaveAtSeconds ?? -1) >= 0 &&
        event?.endedAtSeconds === readGameSeconds(world)
    );
}

/** A fall counts through the fight's final step, even if the reap follows
 *  on the next step. */
export function isPineFall(world: World, character: Entity) {
    return (
        character.has(PineFallTrait) ||
        findEntity(
            world,
            pineSieges,
            (siege) =>
                (isRunning(siege) || endedThisStep(world, siege)) &&
                isInPineFight(siege, character),
        ) !== undefined
    );
}

/** Marks a lethal hit after the reap on the Pine's final step. The next
 *  reap can still apply the Pine's bag and respawn rules. */
export function keepLatePineFalls(step: AuthoritativeStep, siege: Entity) {
    const world = step.world;
    if (!endedThisStep(world, siege)) return;
    for (const player of readPlayers(world)) {
        const character = findCharacter(world, player);
        if (
            character &&
            (character.get(HealthTrait)?.current ?? 1) <= 0 &&
            !character.has(DownedTrait) &&
            !character.has(PineFallTrait) &&
            isInPineFight(siege, character)
        )
            addTrait(step, character, PineFallTrait);
    }
}
