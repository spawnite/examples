import type { Position } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { findPlayersCharacter, readFoot } from "./guide";

/** What `isPlayerNear` takes: the point on the ground and the metres
 *  round it that count as near. */
export interface PlayerNearOptions {
    place: Position;
    reach: number;
}

/** Whether the player's character stands within `reach` metres of
 *  `place` across the ground, its height left out: what a card over a
 *  place reads to show only to a player close by. */
export function isPlayerNear(
    world: World,
    { place, reach }: PlayerNearOptions,
) {
    const at = readFoot(findPlayersCharacter(world));
    if (!at) return false;
    return Math.hypot(at[0] - place[0], at[2] - place[2]) < reach;
}
