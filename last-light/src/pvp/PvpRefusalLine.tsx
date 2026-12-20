import { useState } from "react";
import {
    findCharacter,
    Hud,
    readGameSeconds,
    readLocalPlayer,
    readSecondsSince,
    Slot,
    useEvent,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { ShotJudgedEvent } from "@spawnite/engine/core";
import { refusalLineSeconds } from "../night/NightRefusalLine";
import { Notice } from "../hud/Notice";
import { findRefusedPass, formatPvpRefusalLine } from "./refusalLine";

//  The HUD's line for the local player's newest shot that passed a player
//  it could not hurt, for a few seconds, in the place the night's refused
//  orders use: why, naming nobody.

/** A line on the HUD and the tick it came. */
interface Shown {
    line: string;
    atSeconds: number;
}

/** The line over the local player's view after a refused shot. */
export function PvpRefusalLine() {
    const world = useWorld();
    const [shown, setShown] = useState<Shown | null>(null);
    useEvent(ShotJudgedEvent, ({ record: shot }) => {
        const player = readLocalPlayer(world);
        const own = player ? findCharacter(world, player) : null;
        if (!own || shot.shooter !== own) return;
        const pass = findRefusedPass(world, own, shot.origin, shot.end);
        if (!pass) return;
        setShown({
            line: formatPvpRefusalLine(pass),
            atSeconds: readGameSeconds(world),
        });
    });
    const line = useWorldRead((read) =>
        shown && readSecondsSince(read, shown.atSeconds) < refusalLineSeconds
            ? shown.line
            : null,
    );
    if (line === null) return null;
    return (
        <Hud>
            <Notice slot={Slot.Bottom}>{line}</Notice>
        </Hud>
    );
}
