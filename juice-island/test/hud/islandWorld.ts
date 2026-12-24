import {
    createGameWorld,
    mountHeadlessScene,
    WorldStanding,
    type PlayerEntity,
} from "@spawnite/engine";
import {
    addPlayer,
    setHeldWorld,
    settleHeadlessScene,
    setWorldStanding,
} from "@spawnite/engine/testing";
import { game } from "../../src/tapGame";
import { topLevel } from "../../src/land/levels";
import { IslandChain } from "../../src/scenes/IslandChain";
import { settleAtLevel } from "../island";

//  The island's stations with no room, and the page's own player, Ada, on
//  it: what a test of a HUD sheet draws over.

const unmounts: (() => Promise<void>)[] = [];

/** Ada visiting a player's island, or a public one the game's creator
 *  owns. */
export interface Visiting {
    isPublic: boolean;
    /** The world's settings, such as `visitorsBuild`. */
    settings?: unknown;
}

/** The island, with Ada a visitor where `visiting` names the island,
 *  settled at `level`: the top level, which opens every sheet, unless a
 *  test of the levels names one. */
export async function mountIsland(visiting?: Visiting, level = topLevel) {
    const world = createGameWorld(game);
    const island = await mountHeadlessScene(IslandChain, world);
    settleAtLevel(world, level);
    unmounts.push(async () => {
        await island.unmount();
        world.destroy();
    });
    //  The settle runs its work before it resolves.
    let ada!: PlayerEntity;
    await settleHeadlessScene(island, () => {
        ada = addPlayer(world, { name: "Ada" });
        if (!visiting) return;
        setHeldWorld(world, {
            isCreatorOwned: visiting.isPublic,
            settings: visiting.settings,
        });
        setWorldStanding(world, ada, WorldStanding.Visitor);
    });
    return { world, ada, island };
}

/** Unmounts and destroys every island a test mounted. */
export async function unmountIslands() {
    for (const unmount of unmounts.splice(0)) await unmount();
}
