import { defineTrait, type World } from "@spawnite/engine";

//  The facts the hoe's goal reads, apart from the views that draw it, as
//  gladeGoals.ts keeps the axe's.

/** Where the farm's hoe stands. */
export enum HoeState {
    /** In the soil by the home plot, to take once the farm is clear. */
    Standing = "standing",
    /** Taken from beside the plot, so the farming lesson follows. */
    Taken = "taken",
    /** Held from a farm saved before the hoe stood there, which farmed
     *  already and takes no lesson. */
    Kept = "kept",
}

/** The hoe by the home plot, which a press pulls out of the soil. */
export const HoeStandTrait = defineTrait("hoeStand");

/** On the world: where the farm's hoe stands. A new farm sets it back. */
export const HoeTrait = defineTrait("hoe", { state: HoeState.Standing });

/** Whether the player holds the hoe, which farming on the farm waits on. */
export const isHoeTaken = (world: World) =>
    (world.get(HoeTrait)?.state ?? HoeState.Standing) !== HoeState.Standing;

/** Whether the player's hoe came with a farm that farmed before it stood
 *  by the plot, so the lesson's own steps pass. */
export const isHoeKept = (world: World) =>
    world.get(HoeTrait)?.state === HoeState.Kept;
