import { readTrait, usePlayer, useWorldRead } from "@spawnite/engine";
import { TutorialsTrait } from "@spawnite/engine/tutorials";
import {
    choreTutorials,
    isTeaching,
    plantTutorial,
    walkTutorial,
} from "../controls/tutorials";
import { teachableChores } from "../workers/helpers";
import { findSeated } from "./crew";

export const choreStepNames = new Set<string>(
    teachableChores.map((chore) => choreTutorials[chore].name),
);

/** The engine hides a pointer if a button covers its target. Check the
 *  room's list before the hand appears so a tag cannot keep it hidden. */
export function useIsPointerDue() {
    const self = usePlayer();
    return useWorldRead((world) => {
        const player = findSeated(world, self);
        if (!player || !isTeaching(player)) return false;
        return !!readTrait(player, TutorialsTrait)?.eligible.some(
            (name) =>
                name === plantTutorial.name ||
                name === walkTutorial.name ||
                choreStepNames.has(name),
        );
    });
}
