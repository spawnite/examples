import {
    addOrSetTrait,
    ControlledTrait,
    createQuery,
    defineTrait,
    readEach,
    readGameSeconds,
    readSecondsUntil,
    removeTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { isInPineDark } from "./rules";

/** Game seconds a player can still trade blows after leaving the dark. */
const pineStaySeconds = 5;

/** On a character who entered this event's dark. Only crossing the edge
 *  changes this record, so pages can judge aim assist without a per-tick stamp. */
const PineFightTrait = defineTrait(
    "pineFight",
    { event: null as Entity | null, leavesAtSeconds: -1 },
    { entities: ["event"], types: { leavesAtSeconds: "float64" } },
);

const fighters = createQuery(ControlledTrait, TransformTrait);

/** Whether `character` stands in the dark or is still in the fight it left. */
export function isInPineFight(event: Entity, character: Entity) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) return false;
    if (isInPineDark(feet.x, feet.z)) return true;
    const kept = character.get(PineFightTrait);
    return (
        kept?.event === event &&
        (kept.leavesAtSeconds < 0 ||
            readSecondsUntil(character, PineFightTrait, kept.leavesAtSeconds) >
                0)
    );
}

/** Notes each entry and exit for the event that has laid its dark. */
export function keepPineFighters(step: AuthoritativeStep, event: Entity) {
    const now = readGameSeconds(step);
    readEach(step.world, fighters, ([, { position }], character) => {
        const kept = character.get(PineFightTrait);
        if (isInPineDark(position.x, position.z)) {
            if (kept?.event !== event || kept.leavesAtSeconds >= 0)
                addOrSetTrait(step, character, PineFightTrait, {
                    event,
                    leavesAtSeconds: -1,
                });
        } else if (kept?.event === event && kept.leavesAtSeconds < 0) {
            addOrSetTrait(step, character, PineFightTrait, {
                event,
                leavesAtSeconds: now + pineStaySeconds,
            });
        } else if (
            kept &&
            (kept.event !== event || now >= kept.leavesAtSeconds)
        ) {
            removeTrait(step, character, PineFightTrait);
        }
    });
}
