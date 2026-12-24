import { readTrait, usePlayer, useWorldRead } from "@spawnite/engine";
import { TutorialsTrait } from "@spawnite/engine/tutorials";
import {
    choreTutorials,
    isTeaching,
    plantTutorial,
    walkTutorial,
} from "../controls/tutorials";
import {
    OrderKind,
    teachableChores,
    type TeachableChore,
} from "../workers/helpers";
import { useHud } from "./hudStore";
import { findSeated } from "./crew";

export const choreStepNames = new Set<string>(
    teachableChores.map((chore) => choreTutorials[chore].name),
);

export interface ChoreHintsProps {
    /** The live goal's chore, null for a different goal, omitted outside the guide. */
    chore?: TeachableChore | null;
}

/** Only the offscreen boat's button brings the dock into view. A second
 *  hand at the edge would point at a different place for the same job. */
export function usePointedChores(chore?: TeachableChore | null) {
    const isOffscreen = useHud((state) => state.isBoatOutOfSight);
    return teachableChores.filter(
        (candidate) =>
            (chore === undefined || candidate === chore) &&
            !(candidate === OrderKind.Load && isOffscreen),
    );
}

/** The engine hides a pointer if a button covers its target. Check the
 *  room's list before the hand appears so a tag cannot keep it hidden. */
export function useIsPointerDue(
    chore?: TeachableChore | null,
    isPlantTarget = true,
) {
    const self = usePlayer();
    const pointed = usePointedChores(chore);
    return useWorldRead((world) => {
        const player = findSeated(world, self);
        if (!player || !isTeaching(player)) return false;
        return !!readTrait(player, TutorialsTrait)?.eligible.some(
            (name) =>
                (isPlantTarget && name === plantTutorial.name) ||
                name === walkTutorial.name ||
                pointed.some((each) => choreTutorials[each].name === name),
        );
    });
}
