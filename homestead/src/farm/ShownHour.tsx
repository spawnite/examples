import { setLightingHour, useWorld } from "@spawnite/engine";
import { useEffect } from "react";

/** What `ShownHour` takes. */
export interface ShownHourProps {
    /** The hour the scene's map shows, as `mapShownHours` gives it, or
     *  undefined for a map on the farm's clock. */
    hour: number | undefined;
}

/** Stands the page's sun and sky at the hour the scene's map shows,
 *  whatever the farm's clock reads. A map with no hour of its own
 *  leaves them on the clock. */
export function ShownHour({ hour }: ShownHourProps) {
    const world = useWorld();
    useEffect(() => {
        if (hour === undefined) return;
        setLightingHour(world, hour);
        return () => setLightingHour(world, null);
    }, [world, hour]);
    return null;
}
