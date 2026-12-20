import { useCharacter, useHas } from "@spawnite/engine";
import { DownedTrait } from "@spawnite/engine/core";

/** Whether the local player's character is knocked out: it walks, turns
 *  and fires nothing then, so the HUD drops what it cannot use. */
export function useIsDowned() {
    return useHas(useCharacter(), DownedTrait);
}
