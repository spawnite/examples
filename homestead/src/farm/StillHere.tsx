import { useEffect, useState } from "react";
import {
    isPlayingAlone,
    readPlayers,
    useAuthorityEffect,
    useWorld,
} from "@spawnite/engine";
import { isMarkDue, markHere, stillHereSeconds } from "./lastHere";
import { isDoorGoing } from "./townDoorStore";
import { TownDoorTrait } from "./townDoorTrait";

/** Marks the player here every 20 seconds while a menu holds the farm still,
 *  so the time in it doesn't count as closed. It writes the mark alone and
 *  takes no step, since a step would let a creature strike the farmer the
 *  menu holds. */
export function StillHere() {
    const world = useWorld();
    const [turns, setTurns] = useState(0);
    useEffect(() => {
        //  A recording hears of each effect below as a write, so a farm that
        //  runs, and marks the player in its own steps, seldom starts one.
        const timer = setInterval(() => {
            if (isMarkDue(world)) setTurns((turn) => turn + 1);
        }, stillHereSeconds * 1000);
        return () => clearInterval(timer);
    }, [world]);
    //  Each mark is an effect of its own, not the timer's: a recording hears
    //  of a write between two steps as the effect starts.
    useAuthorityEffect(
        (authority) => {
            if (turns === 0 || !isPlayingAlone(world)) return;
            //  A hidden tab's farm stands as still as a closed one's.
            if (globalThis.document?.visibilityState === "hidden") return;
            //  The door sends only from a record that reads as stored,
            //  and holds the farm until the platform settles the load.
            if (
                isDoorGoing() ||
                readPlayers(world).some((player) => player.has(TownDoorTrait))
            )
                return;
            markHere(authority, world);
        },
        [world, turns],
    );
    return null;
}
