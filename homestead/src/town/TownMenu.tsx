import {
    isTeleportAvailable,
    MenuItem,
    MenuItemPlacement,
    sendCommand,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { town } from "./town.plugin";

/** The town's row in the engine's menu, Go home under Play, which does
 *  what the road home does, and none where no return can run, as on a
 *  recording played back. A page's alone: a room adds no menu row. */
export function TownMenu() {
    const world = useWorld();
    const canGoHome = useWorldRead(isTeleportAvailable);
    if (!canGoHome) return null;
    return (
        <MenuItem
            label="Go home"
            placement={MenuItemPlacement.Top}
            onPress={() => void sendCommand(world, town.commands.goHome, {})}
        />
    );
}
