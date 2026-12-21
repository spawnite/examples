import { Html } from "@react-three/drei";
import {
    findCharacter,
    findQueuedWalk,
    PathTrait,
    readTrait,
} from "@spawnite/engine/core";
import { Text, Views, usePlayer, useWorldRead } from "@spawnite/engine";
import { useActiveTutorial } from "@spawnite/engine/tutorials";
import { IslandTutorialTarget } from "./IslandTutorialTarget";
import { findWalkSpot, walkTutorial } from "../controls/tutorials";
import { findSeated } from "./crew";

/** Metres round the walk step's spot its hole frames: a stretch of ground
 *  a tap reads as the spot, short of the trees beside it. */
const walkHoleRadius = 1;

/** The walk step's pointer: the ground beside the first tree, where a
 *  tap walks the player's islander. */
export function WalkTutorialTarget() {
    const self = usePlayer();
    const isPointing = useActiveTutorial() === walkTutorial;
    const spot = useWorldRead((world) => {
        const player = findSeated(world, self);
        if (!player) return null;
        const target = findWalkSpot(world, player);
        const islander = findCharacter(world, player);
        if (!target || !islander) return null;
        // The room completes the step on arrival. Retire the hand as soon
        // as the page accepts this walk, and restore it if the walk stops.
        const path = readTrait(islander, PathTrait);
        const to =
            findQueuedWalk(world, islander)?.to ??
            (path?.corners.length ? path.destination : null);
        return to && Math.hypot(to.x - target[0], to.z - target[2]) < 1
            ? null
            : target;
    });
    if (!spot) return null;
    return (
        <>
            <IslandTutorialTarget
                tutorial={walkTutorial}
                position={spot}
                radius={walkHoleRadius}
            />
            {isPointing && (
                <Views>
                    <Html
                        center
                        position={spot}
                        zIndexRange={[10, 0]}
                        style={{ pointerEvents: "none" }}
                    >
                        <Text
                            as="span"
                            className="island-walk-point"
                            aria-hidden
                        >
                            {""}
                        </Text>
                    </Html>
                </Views>
            )}
        </>
    );
}
