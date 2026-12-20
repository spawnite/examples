import { useStoredPieces } from "@spawnite/engine/building";
import { palm } from "../land/building";

/** How many palms the island's storage holds, for the Decor tab's Take
 *  out and the tool that takes them out. */
export function useStoredPalms(): number {
    return (
        useStoredPieces().find(
            (group) => group.piece === palm && group.variant === "",
        )?.count ?? 0
    );
}
