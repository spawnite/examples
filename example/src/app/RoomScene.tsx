import { useEffect, useRef } from "react";
import {
    isAuthoritative,
    NetworkIdTrait,
    readRequestedScene,
    sendCommand,
    usePlayer,
    useScenes,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import { runs, RunSceneTrait } from "../behaviours/runs.plugin";

/** The room can send the private choice after the lobby opens. Once the
 *  page has shown Run, a late update must never undo Back to lobby. */
export function RoomScene() {
    const world = useWorld();
    const player = usePlayer();
    const networkId = player?.get(NetworkIdTrait)?.id;
    const isPlaying = useTrait(player, RunSceneTrait)?.isPlaying;
    const { active, go } = useScenes();
    const seat = useRef<string | null>(null);
    const previous = useRef<string | null>(null);

    useEffect(() => {
        if (!networkId || isAuthoritative(world)) return;
        if (active !== "lobby" && active !== "run") return;
        //  A welcome recreates the local entity even for the same seat.
        //  Only a new player in the room starts over in the lobby.
        if (seat.current !== networkId) {
            const replaced = seat.current !== null;
            seat.current = networkId;
            previous.current = null;
            if (
                replaced &&
                active === "run" &&
                readRequestedScene() !== "run"
            ) {
                go("lobby");
                return;
            }
        }
        if (previous.current === active) return;
        const first = previous.current === null;
        if (first && active === "lobby") {
            if (isPlaying && readRequestedScene() === null) go("run");
            return;
        }
        previous.current = active;
        if (first && (isPlaying || readRequestedScene() !== null)) return;
        void sendCommand(world, runs.commands.setPlaying, {
            isPlaying: active === "run",
        });
    }, [active, go, isPlaying, networkId, world]);

    return null;
}
