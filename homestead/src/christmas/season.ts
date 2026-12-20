import { readUnixSeconds, useWorld, useWorldRead } from "@spawnite/engine";
import { useState } from "react";
import { create } from "zustand";
import { isChristmasSeasonAt, readPageSeason } from "./calendar";

/** Whether the devtools hold the season on at any date. Never saved. */
export const useChristmasSwitch = create<{ isForced: boolean }>(() => ({
    isForced: false,
}));

/** Turns the devtools' hold on the season on or off, and says which. */
export function toggleChristmas() {
    const isForced = !useChristmasSwitch.getState().isForced;
    useChristmasSwitch.setState({ isForced });
    return isForced;
}

/** Whether the maps wear the season now: held on by the devtools, else
 *  as the page's address says, else by the date the page opened on. */
export function useIsChristmas() {
    //  ponytail: read once a mount, so a page left open past midnight on
    //  the season's edge keeps the day it opened on until its next map.
    const [byPage] = useState(readPageSeason);
    const isForced = useChristmasSwitch((state) => state.isForced);
    return isForced || byPage;
}

/** Whether the maps a player plays alone wear the season at this moment,
 *  as `useIsChristmas` reads it, for code outside a view, such as a run
 *  through skipped time. */
export const readIsChristmas = () =>
    useChristmasSwitch.getState().isForced || readPageSeason();

//  A shared map's pines stand solid in the room, so every page must draw
//  the season the room steps, at the same tick: one page's own date or
//  hold would show a pine the room has not stood, or hide one it has. So
//  a shared map reads the room's clock, by the UTC calendar, as Roblox's
//  live events key off the server's time, and no page's hold reaches it.
/** Whether a shared map wears the season: by the room's Unix clock, the
 *  same on the room and on every page at every tick. */
export function useIsSharedChristmas() {
    const world = useWorld();
    return useWorldRead(() => isChristmasSeasonAt(readUnixSeconds(world)));
}
