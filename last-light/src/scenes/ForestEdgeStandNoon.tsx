import {
    pauseDayClock,
    useAuthorityEffect,
    useLandscapeEntity,
} from "@spawnite/engine";
import { ForestEdge } from "./ForestEdge";
import { stand } from "./ForestEdgeStand";
import { SceneTime } from "./sceneTime";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** Holds the scene's day clock at the hour it opened on: where it ran, a
 *  page that loaded for minutes met a later sun than its room opened. No
 *  cleanup: the clock goes with the Landscape, which unmounts first, and a
 *  second pause holds it as one does. */
export function HeldClock() {
    const ground = useLandscapeEntity();
    useAuthorityEffect(
        (authority) => pauseDayClock(authority, { ground }),
        [ground],
    );
    return null;
}

/** The stand of ForestEdgeStand with its sun held at the noon look's hour:
 *  the place the hiding check's day stand reads, so each run reads the
 *  same light. */
export function ForestEdgeStandNoon() {
    return (
        <ForestEdge
            spawn={{ position: [...stand.position], facing: stand.facing }}
            time={SceneTime.Day}
        >
            <HeldClock />
        </ForestEdge>
    );
}
