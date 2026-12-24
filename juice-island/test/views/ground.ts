import { createElement } from "react";
import { Landscape, mountHeadlessScene } from "@spawnite/engine";
import { createGameWorld } from "@spawnite/engine/core";
import { game } from "../../src/tapGame";

/** The island's ground alone, mounted headless as the room mounts it, so
 *  a read of the map's material answers as it does on a page. */
export async function mountIslandGround() {
    const world = createGameWorld(game);
    const { unmount } = await mountHeadlessScene(
        () => createElement(Landscape, { map: "island" }),
        world,
    );
    return {
        world,
        async remove() {
            await unmount();
            world.destroy();
        },
    };
}
