import type { BotPoint, Entity, SceneBot } from "@spawnite/engine/core";
import { townGroundHeight, townPlaces } from "../maps/townPlaces";

/** Metres from the well a bot wanders, inside the square's cobbles. */
const squareReach = { x: 8, z: 5.5 };

/** Seconds a bot walks toward one point before it picks the next. */
const wanderSeconds = 6;

/** Each bot's point in the square and the seconds left before the next. */
const wanders = new Map<Entity, { point: BotPoint; left: number }>();

/** A load test's or a playtest's player: it wanders the square round the
 *  well, as players meeting there do, and never walks down the road
 *  home, which would send it back to its farm. */
export const bot: SceneBot = {
    destination({ character, moveSeconds }) {
        let wander = wanders.get(character);
        if (!wander || (wander.left -= moveSeconds) <= 0) {
            const [wellX, , wellZ] = townPlaces.well;
            wander = {
                point: [
                    wellX + (Math.random() * 2 - 1) * squareReach.x,
                    townGroundHeight,
                    wellZ + (Math.random() * 2 - 1) * squareReach.z,
                ],
                left: wanderSeconds,
            };
            wanders.set(character, wander);
        }
        return wander.point;
    },
};
