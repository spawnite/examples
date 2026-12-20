import { usePlayer, useWorldRead } from "@spawnite/engine";
import { TutorialTarget } from "@spawnite/engine/tutorials";
import { findWalkSpot, walkTutorial } from "../controls/tutorials";
import { findSeated } from "./crew";

/** Metres round the walk step's spot its hole frames: a stretch of ground
 *  a tap reads as the spot, short of the trees beside it. */
const walkHoleRadius = 1;

/** The walk step's pointer: the ground beside the first tree, where a
 *  tap walks the player's islander. */
export function WalkTutorialTarget() {
    const self = usePlayer();
    const spot = useWorldRead((world) => {
        const player = findSeated(world, self);
        return player ? findWalkSpot(world, player) : null;
    });
    if (!spot) return null;
    return (
        <TutorialTarget
            tutorial={walkTutorial}
            position={spot}
            radius={walkHoleRadius}
        />
    );
}
