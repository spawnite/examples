import { useMemo } from "react";
import { useTrait, type Entity } from "@spawnite/engine";
import { isParting, readCutClearings, WorldMarksTrait } from "../worldDamage";

/** The clearings the standing cuts of `holder`, a map's marks, part in its
 *  cover: the same list until a cut lands or fades. */
export function useCutClearings(holder: Entity | undefined) {
    const marks = useTrait(holder, WorldMarksTrait)?.marks;
    //  Keyed by the standing cuts alone, so a fade elsewhere parts nothing
    //  anew.
    const cuts = (marks ?? []).filter(isParting);
    const key = cuts.map((mark) => mark.id).join();
    return useMemo(
        () => cuts.flatMap(readCutClearings),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [key],
    );
}
