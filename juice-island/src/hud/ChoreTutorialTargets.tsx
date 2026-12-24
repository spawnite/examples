import { usePlayer, useWorldRead } from "@spawnite/engine";
import { IslandTutorialTarget } from "./IslandTutorialTarget";
import { OrderKind, type TeachableChore } from "../workers/helpers";
import { sockets } from "../land/layout";
import {
    choreTutorials,
    findChorePointer,
    readChoreHole,
} from "../controls/tutorials";
import { findSeated } from "./crew";
import { usePointedChores, type ChoreHintsProps } from "./useIsPointerDue";
import { IslandPicture } from "./IslandPicture";

/** The picture beside each chore's hole, what the chore moves. */
export function readChoreCue(chore: TeachableChore, index: number): string {
    if (chore === OrderKind.Pick) return `${sockets[index].fruit}-tree`;
    if (chore === OrderKind.Hold) return "faster-press";
    if (chore === OrderKind.Carry) return "juice-bottle";
    return "boat";
}

export interface ChoreTutorialTargetProps {
    chore: TeachableChore;
    hasGoal: boolean;
}

/** The pointer of `chore`'s tutorial: the thing whose tap does it. */
function ChoreTutorialTarget({ chore, hasGoal }: ChoreTutorialTargetProps) {
    const self = usePlayer();
    //  None while the player's own order of the chore runs, so the dim
    //  goes with the tap rather than holding as the room's step ends.
    const index = useWorldRead((world) => {
        const player = findSeated(world, self);
        return player ? findChorePointer(world, player, chore) : -1;
    });
    if (index < 0) return null;
    const { position, radius } = readChoreHole(chore, index);
    return (
        <IslandTutorialTarget
            tutorial={choreTutorials[chore]}
            position={position}
            radius={radius}
            // The goal already shows the picture. A second one beside the
            // hand can look like a tree growing on a neighbouring plot.
            cue={
                !hasGoal && (
                    <IslandPicture
                        picture={readChoreCue(chore, index)}
                        label=""
                        className="size-12"
                    />
                )
            }
        />
    );
}

/** The chores' tutorials' pointers, one for each chore whose tap waits. */
export function ChoreTutorialTargets({ chore: goal }: ChoreHintsProps) {
    const pointed = usePointedChores(goal);
    return (
        <>
            {pointed.map((chore) => (
                <ChoreTutorialTarget
                    key={chore}
                    chore={chore}
                    hasGoal={goal !== undefined}
                />
            ))}
        </>
    );
}
