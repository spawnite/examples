import { MenuItem, MenuItemPlacement } from "@spawnite/engine";
import {
    inventory,
    openInventoryWindow,
    useInventoryWindow,
} from "@spawnite/engine/inventory";
import { groups } from "../group/groups.plugin";
import { openGroupPanel } from "../group/GroupPanel";
import { lanterns } from "../lantern/lanterns.plugin";
import { openMap } from "../map/MapScreen";
import { night } from "../night/night.plugin";
import { openLadder } from "./LadderScreen";
import {
    openRespawnConfirm,
    readRespawnRowLabel,
    useRespawnConfirm,
} from "./RespawnConfirm";
import { useResultReopen } from "./resultReopen";

//  The game's windows as named rows in the Escape menu, as Roblox's and
//  Guild Wars 2's menus keep a clickable way to each panel beside its key.
//  The group, inventory, map and lantern levels, which a player moves between,
//  stand above the engine's rows, as a native game's pause menu lists its
//  map before its options. The result stays under
//  them. Each row presses what its key presses and draws that key in a
//  cap at its end, which the engine reads from the bindings, so a key
//  `controls()` moves shows moved.

/** The rows' places in the menu, in the order they stand within their
 *  placement. */
export enum MenuRowOrder {
    Group = 10,
    Inventory = 20,
    Map = 30,
    Levels = 40,
    Result = 50,
    Respawn = 60,
}

/** The menu's rows for the group, the inventory, the map, the lantern's
 *  levels, the last held night's result while it can reopen, and Respawn
 *  while the local player stands alive. The looks are the engine's Shop
 *  row, beside the game controls. */
export function MenuRows() {
    const hasInventory = useInventoryWindow((state) => state.windows > 0);
    const reopenResult = useResultReopen((state) => state.reopen);
    const respawnMode = useRespawnConfirm((state) => state.mode);
    return (
        <>
            <MenuItem
                label="Group"
                input={groups.actions.open}
                order={MenuRowOrder.Group}
                placement={MenuItemPlacement.Top}
                onPress={openGroupPanel}
            />
            {hasInventory && (
                <MenuItem
                    label="Inventory"
                    input={inventory.actions.toggleInventory}
                    order={MenuRowOrder.Inventory}
                    placement={MenuItemPlacement.Top}
                    onPress={openInventoryWindow}
                />
            )}
            <MenuItem
                label="Map"
                input={lanterns.actions.map}
                order={MenuRowOrder.Map}
                placement={MenuItemPlacement.Top}
                onPress={() => openMap()}
            />
            <MenuItem
                label="Lantern levels"
                placement={MenuItemPlacement.Top}
                input={lanterns.actions.ladder}
                order={MenuRowOrder.Levels}
                onPress={openLadder}
            />
            {reopenResult && (
                <MenuItem
                    label="The night's result"
                    input={night.actions.result}
                    order={MenuRowOrder.Result}
                    onPress={reopenResult}
                />
            )}
            {respawnMode !== null && (
                <MenuItem
                    label={readRespawnRowLabel(respawnMode)}
                    order={MenuRowOrder.Respawn}
                    onPress={openRespawnConfirm}
                />
            )}
        </>
    );
}
