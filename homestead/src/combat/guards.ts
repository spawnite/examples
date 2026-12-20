import {
    cosine,
    defineEvent,
    defineTrait,
    emitEvent,
    measureLength,
    TransformTrait,
    type Entity,
    type PredictedStep,
} from "@spawnite/engine/core";
import type { GroundPoint } from "./swordplay";

/** A body whose front turns a blow aside: the way it faces on the ground,
 *  a unit vector, and the full width of the front it guards. */
export const GuardTrait = defineTrait("guard", {
    facingX: 0,
    facingZ: -1,
    guardRadians: 0,
});

/** A blow a body's guard turned aside: it landed nothing. */
export const BlowGuardedEvent = defineEvent("blowGuarded", {
    x: 0,
    y: 0,
    z: 0,
});

/** Whether `entity`'s guard turns a blow whose attacker stands along
 *  (`towardX`, `towardZ`) from it: the side the blow reaches, not where it
 *  was aimed. Where it does, tells the world on the step that decides
 *  outcomes, and the blow lands nothing: no damage, credit or hit. */
export function guardBlow(
    step: PredictedStep,
    entity: Entity,
    toward: GroundPoint,
) {
    const guard = entity.get(GuardTrait);
    if (!guard || guard.guardRadians <= 0) return false;
    const length = measureLength(toward.x, toward.z);
    if (length === 0) return false;
    const along =
        (toward.x * guard.facingX + toward.z * guard.facingZ) / length;
    if (along < cosine(guard.guardRadians / 2)) return false;
    const at = entity.get(TransformTrait)?.position;
    if (step.authoritative && at)
        emitEvent(
            step,
            BlowGuardedEvent,
            { x: at.x, y: at.y, z: at.z },
            { entity },
        );
    return true;
}
