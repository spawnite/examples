import type { World } from "@spawnite/engine/core";
import { isEveryToolForged } from "./forged";
import { isMouthOpen } from "./mineDoors";
import { MineDoor } from "./mineRooms";

//  The mine inside's design opens the foundry's ship and the ores' sale
//  at one moment, so the
//  player never sells or ships what the smith still needs. Nothing saves
//  it: both conditions are lasting facts the land save keeps already,
//  and neither can be undone.
/** Whether the foundry trades on `world`: the smith has forged all three
 *  tools and the gallery's door stands open. From then a docking ship
 *  may bring the foundry's order, and copper and iron ore sell. */
export const isFoundryOpen = (world: World) =>
    isEveryToolForged(world) && isMouthOpen(world, MineDoor.Ledge);
