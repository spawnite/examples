import { Hud, useWorldRead } from "@spawnite/engine";
import { readLocalPlayer, readPlayerId } from "@spawnite/engine/core";
import { StatusLine, StatusTone } from "../hud/StatusLine";
import { readHelpedNight } from "./siege";

//  The local player's line in the status block while they help a
//  neighbour's night: their fire is held to the night's level (N2-25), in
//  the lamp line's style, as Guild Wars 2 tells a visitor they are scaled down to
//  the zone.

/** The helper's line, while the local player helps a night. */
export function HelperReadout() {
    const detail = useWorldRead((world) => {
        const player = readLocalPlayer(world);
        const helped = player && readHelpedNight(world, readPlayerId(player));
        if (!helped) return null;
        return `Your fire is held to level ${helped.level}`;
    });
    if (detail === null) return null;
    return (
        <Hud>
            <StatusLine
                order={1.25}
                icon="lock"
                label="Helping"
                tone={StatusTone.Rest}
                detail={detail}
            />
        </Hud>
    );
}
