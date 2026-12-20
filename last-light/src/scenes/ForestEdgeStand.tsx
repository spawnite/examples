import { ForestEdge } from "./ForestEdge";
import { SceneTime } from "./sceneTime";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** The stand on the forest edge, on the ground `spawnite map query --at
 *  20,60` reads, facing 129 degrees into the stand. */
export const stand = { position: [20, -20.9, 60] as const, facing: 2.25 };

/** The forest edge by day with every character spawning at the stand: the
 *  place the perf rounds' stand walk reads, under the running day.
 *  A scene of its own, since a room places its players where its scene
 *  spawns them, and a scenario on a room game places none. Its clock opens
 *  at the noon look's hour, so each run reads the same light. */
export function ForestEdgeStand() {
    return (
        <ForestEdge
            spawn={{ position: [...stand.position], facing: stand.facing }}
            time={SceneTime.Day}
        />
    );
}
