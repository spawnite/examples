import { useLoading, useMenu } from "@spawnite/engine";
import { useActiveTutorial } from "@spawnite/engine/tutorials";
import { useStore } from "zustand";
import { Sheet, useHud } from "./hudStore";

/** Timed hints wait until the player can see the island.
 *  ponytail: check each cover until the engine exposes its modal stack. */
export function useIsIslandCovered() {
    const isTeaching = useActiveTutorial() !== null;
    const isCovered = useLoading((state) => state.covered);
    const isSheetOpen = useHud(
        (state) => state.sheet !== Sheet.None || state.isConfirming,
    );
    const isMenuOpen = useStore(useMenu, (state) => state.open);
    return isTeaching || isCovered || isSheetOpen || isMenuOpen;
}
