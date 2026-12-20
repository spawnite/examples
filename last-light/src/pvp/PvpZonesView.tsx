import type { PropsWithChildren } from "react";
import { Views } from "@spawnite/engine";
import { PvpZoneLine } from "./PvpZoneLine";
import { PvpZoneTag } from "./PvpZoneTag";

/** The PvP zones plugin's component, beside the game's own children. */
export function PvpZonesView({ children }: PropsWithChildren) {
    return (
        <>
            {children}
            <Views>
                <PvpZoneLine />
                <PvpZoneTag />
            </Views>
        </>
    );
}
