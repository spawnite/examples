import {
    box,
    requireAuthority,
    spawn,
    type createGameWorld,
} from "@spawnite/engine/core";

/** Lays a floor at the market's height, for a world with no island: a
 *  character with nothing under it falls. */
export function layMarketFloor(world: ReturnType<typeof createGameWorld>) {
    spawn(requireAuthority(world), {
        position: [0, 0.3, 0],
        collider: { shape: box({ size: [200, 1, 200] }) },
    });
}
