import { create } from "zustand";

/** The bag's tab the player last pressed, which the bag opens on again
 *  while no storage is open, null before any press. */
export const useBagTab = create(() => ({
    last: null as string | null,
}));
