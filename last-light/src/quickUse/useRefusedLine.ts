import { useCharacter, useWorldRead } from "@spawnite/engine";
import { readGameSeconds } from "@spawnite/engine/core";
import { useEffect } from "react";
import {
    readHealCooldownSeconds,
    readRefusedLine,
    useRefusedPress,
} from "./quickPage";

/** The line the newest refused press shows now, or null. A press whose line
 *  is over is dropped, so a cooldown that comes after the one it names
 *  shows no old line. */
export function useRefusedLine() {
    const character = useCharacter();
    const refused = useRefusedPress((state) => state.refused);
    const line = useWorldRead((read) =>
        refused && character
            ? readRefusedLine(refused, {
                  nowSeconds: readGameSeconds(read),
                  cooldownSeconds: readHealCooldownSeconds(character),
              })
            : null,
    );
    useEffect(() => {
        if (refused && line === null)
            useRefusedPress.setState((state) =>
                state.refused === refused ? { refused: null } : state,
            );
    }, [refused, line]);
    return line;
}
