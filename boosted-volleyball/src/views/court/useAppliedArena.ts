import { useQueryFirst, useTrait, useWorld } from "@spawnite/engine";
import { useMemo } from "react";
import { ArenaTrait, readArena } from "../../arena/arena";

/** The arena as last applied, read again each time it is rebuilt: what
 *  the court's surfaces, stands, shore and light mask are drawn from. */
export function useAppliedArena() {
    const world = useWorld();
    const record = useQueryFirst(ArenaTrait);
    const version = useTrait(record, ArenaTrait)?.version ?? 0;
    //  The numbers change only when the arena is rebuilt.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => readArena(world), [world, version]);
}
