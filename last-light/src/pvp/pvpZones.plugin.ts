import { definePlugin } from "@spawnite/engine/core";
import { PvpZonesView } from "./PvpZonesView";

//  The dark where player damage is on, on the player's page: the HUD's line
//  on crossing into it and its standing tag while there. The zone itself is
//  `isInPvpZone`, and the forest edge's scene stands the wedge's line
//  of stones.

/** The PvP zones' page. */
export const pvpZones = definePlugin(() => ({
    name: "pvp-zones",
    description:
        "Shows the line on crossing into the wedge of the dark where player damage is on, and a standing tag while there.",
    component: PvpZonesView,
}));
