import { ForestEdge } from "./ForestEdge";
import { stand } from "./ForestEdgeStand";
import { HeldClock } from "./ForestEdgeStandNoon";
import { ForestDark } from "./forestLooks";
import { SceneTime } from "./sceneTime";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** Where every character spawns, 1.1 m past the Blackwood at (13, 61)
 *  and far enough to the side for the follow camera to keep part of the
 *  keeper behind the trunk. The height comes from the Forest Edge map at
 *  (11.79, 61.23). */
export const behindTrunk = {
    position: [11.79, -22.92, 61.23] as const,
    facing: stand.facing,
};

/** The forest edge in the Deep at night, every character spawning past
 *  one of the Deep's dark trunks, with the clock
 *  held at the night's opening hour: the place the hiding check's Deep
 *  reads. A scene of its own, since a scenario names no `SCENE_DARK` for
 *  the room. */
export function DeepHeld() {
    return (
        <ForestEdge
            spawn={{
                position: [...behindTrunk.position],
                facing: behindTrunk.facing,
            }}
            time={SceneTime.Night}
            dark={ForestDark.Deep}
        >
            <HeldClock />
        </ForestEdge>
    );
}
