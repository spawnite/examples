import { Vector3 } from "three";
import { requireAuthority, spawnCharacter } from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";

//  A player joined with a character spawned for them, as a room's join
//  spawns one: the inventory gives such a character the start kit on its
//  first step, where a character a test brings takes none.

/** What `joinKeeper` takes: the player's name and where the character
 *  stands and faces. */
export interface JoinKeeperOptions {
    name: string;
    position?: Vector3;
    facing?: number;
}

/** Joins a player named `name` and spawns their keeper at `position`. */
export function joinKeeper(
    world: Parameters<typeof requireAuthority>[0],
    { name, position = new Vector3(), facing = 0 }: JoinKeeperOptions,
) {
    const player = addPlayer(world, { name, account: name });
    const character = spawnCharacter(requireAuthority(world), player, {
        position,
        facing,
    });
    return { player, character };
}
