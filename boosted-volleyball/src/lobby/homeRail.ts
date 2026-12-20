import { useEffect } from "react";
import { create } from "zustand";

//  The rail's destinations as data: their order, the one on screen, and
//  where the shoulders step. The screen on show is a page's own state, a
//  store so the lobby's camera and its plates read it beside the home.

/** A destination on the rail. */
export enum RailTab {
    Home = "home",
    Garage = "garage",
    Shop = "shop",
    Rank = "rank",
}

/** Every destination from left to right, including those without a screen. */
export const railOrder: readonly RailTab[] = [
    RailTab.Home,
    RailTab.Garage,
    RailTab.Shop,
    RailTab.Rank,
];

/** A shoulder's way along the rail. */
export enum RailStep {
    Previous = "previous",
    Next = "next",
}

/** What one shoulder press reads. */
export interface RailStepOptions {
    current: RailTab;
    step: RailStep;
    /** The destinations whose screens are built, Home among them. */
    openTabs: ReadonlySet<RailTab>;
}

/** The destination a shoulder press lands on: the nearest open one that
 *  way, wrapping at the ends, or `current` where no other is open. */
export function readSteppedRailTab(options: RailStepOptions): RailTab {
    const count = railOrder.length;
    const start = railOrder.indexOf(options.current);
    const delta = options.step === RailStep.Next ? 1 : -1;
    for (let offset = 1; offset < count; offset++) {
        const tab = railOrder[(start + delta * offset + count) % count];
        if (tab !== undefined && options.openTabs.has(tab)) return tab;
    }
    return options.current;
}

/** The destination on screen, Home on each page's first draw. */
export interface RailTabStore {
    tab: RailTab;
    setTab: (tab: RailTab) => void;
}

/** The page's rail destination. */
export const useRailTab = create<RailTabStore>()((set) => ({
    tab: RailTab.Home,
    setTab: (tab) => set({ tab }),
}));

/** Brings the rail back to Home once the lobby's menu gives way, as when
 *  a match starts, so the player comes back to the modes and the Play the
 *  search names. */
export function useHomeTabOffMenu(isMenu: boolean) {
    useEffect(() => {
        if (!isMenu) useRailTab.getState().setTab(RailTab.Home);
    }, [isMenu]);
}
