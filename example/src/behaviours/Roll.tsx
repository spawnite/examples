import {
    defineBehaviour,
    RunContext,
    defineMachine,
    TransformTrait,
    useBehaviour,
    type Position,
} from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";

/** Metres across the ground the ball's middle may drift from its spot
 *  and still rest there: more than a body settling moves, less than a
 *  push. */
const spotReach = 0.1;

/** Whether the ball stands further than `spotReach` from its spot. */
function isOffItsSpot(ball: Entity): boolean {
    const position = ball.get(TransformTrait)?.position;
    const roll = ball.get(RollMachine.trait);
    if (!position || !roll) return false;
    return (
        Math.hypot(position.x - roll.spotX, position.z - roll.spotZ) > spotReach
    );
}

/** The ball's roll: resting on its spot until the character walks into it,
 *  then pushed until it returns. The machine checks the transform with
 *  `when`, so a push and a kick take the same path. */
export const RollMachine = defineMachine({
    id: "roll",
    description: "The ball rests on its spot or rolls away until it returns.",
    initial: "resting",
    context: { spotX: 0, spotY: 0, spotZ: 0 },
    states: {
        resting: { when: [[isOffItsSpot, "pushed"]] },
        pushed: { when: [[(ball) => !isOffItsSpot(ball), "resting"]] },
    },
});

export const RollBehaviour = defineBehaviour({
    name: "roll",
    trait: RollMachine.trait,
    runsOn: RunContext.Client,
    wiki: "/behaviours/roll/",
    source: "src/behaviours/Roll.tsx",
    description: "Says whether the ball rests on its spot or was pushed.",
});

export interface RollProps {
    /** Where the ball rests, as its Entity's `position`. */
    spot: Position;
}

/** Puts the roll machine on its entity. */
export function Roll({ spot: [x, y, z] }: RollProps) {
    useBehaviour(RollBehaviour, { spotX: x, spotY: y, spotZ: z });

    return null;
}
