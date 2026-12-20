import { create } from "zustand";
import type { RefusalOf } from "@spawnite/engine/core";
import type { lanterns } from "./lanterns.plugin";

/** Every refusal the plant command may get: the game's and the engine's. */
export type PlantToolRefusal = RefusalOf<typeof lanterns.commands.plant>;

//  The plant tool's state on the player's page: whether the player holds
//  the lantern out, and what the ghost's aim reads, for the HUD.

export interface PlantToolState {
    /** Whether the lantern is out to plant. */
    isHolding: boolean;
    /** Why the lantern may not stand where the ghost is, or null. */
    refusal: PlantToolRefusal | null;
    /** Whether the ghost stands on ground the aim reached. */
    isAimed: boolean;
    /** Whether a plant command waits for the room's answer. */
    isPending: boolean;
    /** What the sign names the nearest land the ghost would crowd, such as
     *  "Ada's home", or null where it crowds none. */
    blocker: string | null;
}

export const usePlantTool = create<PlantToolState>(() => ({
    isHolding: false,
    refusal: null,
    isAimed: false,
    isPending: false,
    blocker: null,
}));
