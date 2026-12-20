import { useAction, useWorld } from "@spawnite/engine";
import { balls } from "../ball/balls";
import { pressSet } from "../ball/set";

//  The set on the player's screen: its key sends the press. The key's cap
//  and state stand on the meters' plate.

/** The set's key sends the press, whatever the ball. */
export function SetPress() {
    const world = useWorld();
    useAction(balls.actions.set, { onPress: () => pressSet(world) });
    return null;
}

/** The set's part of the screen the court mounts: its key. */
export function SetHud() {
    return <SetPress />;
}
