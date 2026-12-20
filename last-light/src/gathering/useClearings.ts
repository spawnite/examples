import { useEffect, useMemo, useRef } from "react";
import { useLoading, useWorld, useWorldRead } from "@spawnite/engine";
import {
    readHomeClearings,
    writeClearingsKey,
    type Clearing,
} from "./clearing";

/** The homes' clearings a view reads: every one now, the ones this page
 *  saw planted since its last change, and a count of changes for a key.
 *  None is fresh before the page plays, so a page that joins draws the
 *  cleared land as it is while its welcome's lanterns arrive. Once it
 *  plays, every new home's land is fresh, whoever planted it, and the
 *  clearing's view reads whether this page plays its planting
 *  (`lantern/sweepBeat.ts`): one caught up on, as after a resync, draws
 *  cleared. */
export interface HeldClearings {
    clearings: readonly Clearing[];
    fresh: readonly Clearing[];
    change: number;
}

/** The world's clearings, the same object while its homes' lands stay. */
export function useClearings(): HeldClearings {
    const world = useWorld();
    const key = useWorldRead(() => writeClearingsKey(readHomeClearings(world)));
    //  The clearings the last commit drew, so a render run twice, as a dev
    //  page's StrictMode runs one, reads the same fresh ones.
    const drawnRef = useRef<HeldClearings | null>(null);
    const held = useMemo((): HeldClearings => {
        const clearings = readHomeClearings(world);
        const before = drawnRef.current;
        const fresh =
            before && useLoading.getState().ready
                ? clearings.filter(
                      (clearing) =>
                          !before.clearings.some(
                              (old) =>
                                  old.x === clearing.x &&
                                  old.z === clearing.z &&
                                  old.radius === clearing.radius,
                          ),
                  )
                : [];
        return { clearings, fresh, change: (before?.change ?? 0) + 1 };
        //  The key stands for the lands the read gives.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, world]);
    useEffect(() => {
        drawnRef.current = held;
    }, [held]);
    return held;
}
