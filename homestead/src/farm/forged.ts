import {
    ControlledTrait,
    defineTrait,
    type World,
} from "@spawnite/engine/core";
import { GatherableKind, type ReadSwingHits } from "../kits/diorama-village";

//  The smith's three tools, the ones forged and what they change, apart
//  from the forge's rules in forge.ts so the stall, the store, the quay
//  and the mine's rules read them with no loop between them.

/** What the smith will forge once the mine gives ore. */
export enum ForgeTool {
    Pickaxe = "pickaxe",
    Axe = "axe",
    WateringCan = "watering-can",
}

/** On the world: the tools the smith has forged for the player. The
 *  player's, not a map's, so the land save keeps it beside the maps. */
export const ForgedTrait = defineTrait("forged", {
    tools: (): ForgeTool[] => [],
});

/** Whether the smith has forged `tool` on `world`. */
export const isForged = (world: World, tool: ForgeTool) =>
    world.get(ForgedTrait)?.tools.includes(tool) ?? false;

/** Whether the smith has forged any tool on `world`: the mine's chapter's
 *  third pip. */
export const isAnyForged = (world: World) =>
    (world.get(ForgedTrait)?.tools.length ?? 0) > 0;

//  Made once, as the quay reads the foundry's gate each step.
const forgeTools = Object.values(ForgeTool);

/** Whether the smith has forged every one of the three tools on
 *  `world`. */
export const isEveryToolForged = (world: World) =>
    forgeTools.every((tool) => isForged(world, tool));

/** The tool that swings at each kind. */
const swingTools: Record<GatherableKind, ForgeTool> = {
    [GatherableKind.Tree]: ForgeTool.Axe,
    [GatherableKind.Boulder]: ForgeTool.Pickaxe,
};

/** The hits a forged axe's or pickaxe's swing lands. */
export const forgedSwingHits = 2;

/** The hits a press's swing lands: two with the forged tool for the
 *  kind, one otherwise. A villager keeps a tool of their own. */
export const readSwingHits: ReadSwingHits = ({ world, swinger, kind }) =>
    swinger.has(ControlledTrait) && isForged(world, swingTools[kind])
        ? forgedSwingHits
        : 1;
