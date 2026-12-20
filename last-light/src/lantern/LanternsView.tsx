import type { PropsWithChildren } from "react";
import { LadderScreen } from "../hud/LadderScreen";
import { CompassStrip } from "../map/CompassStrip";
import { MapScreen } from "../map/MapScreen";
import { WorldMarks } from "../map/WorldMarks";
import { LanternPanel } from "./LanternPanel";
import { PlantTool } from "./PlantTool";
import { PackedCard } from "./PackedCard";
import { LastLightInventoryWindow } from "../inventory/InventoryPane";
import { CraftQueueHud } from "./CraftQueueHud";
import { KeyHints } from "../hud/KeyHints";
import { MenuRows } from "../hud/MenuRows";
import { RespawnConfirm } from "../hud/RespawnConfirm";

/** The lanterns plugin's component: the plant tool, the valley's map, the
 *  lantern's window, the inventory window with crafting in its pane and
 *  the craft queue over play, the map's marks in the world and on the
 *  compass, the strip of the menu's keys at first play and the menu's
 *  rows, beside the game's own children.
 *  Each lantern draws
 *  through its prefab's view. */
export function LanternsView({ children }: PropsWithChildren) {
    return (
        <>
            {children}
            <PlantTool />
            <MapScreen />
            <LadderScreen />
            <WorldMarks />
            <CompassStrip />
            <LanternPanel />
            <PackedCard />
            <LastLightInventoryWindow />
            <CraftQueueHud />
            <KeyHints />
            <MenuRows />
            <RespawnConfirm />
        </>
    );
}
